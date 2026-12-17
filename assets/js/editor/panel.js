/**
 * Панель озвучки в редакторе статьи.
 *
 * Собрана на wp.element без JSX: так в плагине не появляется сборка,
 * и файл остаётся тем, что можно прочитать глазами.
 *
 * Движок подтягивается динамическим import() — и только когда он нужен,
 * то есть когда человек нажал кнопку. Открытый редактор не должен качать
 * триста мегабайт на всякий случай.
 */
(function () {
  const WPV = window.WPV || {};
  const { registerPlugin } = wp.plugins;
  const { createElement: h, useState, useEffect, useRef, Fragment } = wp.element;
  const { Button, Spinner, Notice, PanelRow } = wp.components;
  const { useSelect } = wp.data;

  // Панель документа переехала между версиями — берём ту, что есть
  const DocumentPanel =
    (wp.editor && wp.editor.PluginDocumentSettingPanel) ||
    (wp.editPost && wp.editPost.PluginDocumentSettingPanel);

  if (!DocumentPanel) return;

  const T = WPV.i18n || {};
  const t = (key, fallback) => T[key] ?? fallback;
  const f = (template, ...args) => {
    let i = 0;
    return String(template)
      .replace(/%(\d+)\$s/g, (_, n) => args[Number(n) - 1])
      .replace(/%s/g, () => args[i++])
      .replace(/%%/g, "%");
  };

  /** Сетевая ошибка загрузки голоса — человеческим текстом, остальное как есть. */
  const failure = (e) => e && e.code === "download"
    ? t("downloadFailed", "Could not download the voice from Hugging Face. Check your connection and press the button again. Nothing is lost.")
    : (e && e.message);

  const SETTINGS = { voice: "af_heart", captions: "0", ...(WPV.settings || {}) };
  // Единицы времени переведены на стороне PHP, как и всё остальное
  let humanTimeOf = (s) => Math.round(s) + " s";
  /** Версия в адресе: без неё после обновления модуль придёт из кеша. */
  const engineUrl = (file) => WPV.plugin + "assets/js/engine/" + file + (WPV.ver ? "?ver=" + encodeURIComponent(WPV.ver) : "");
  /** Перемотка записи и там, где сервер не отдаёт файл кусками. */
  const seekable = (el) => {
    if (el) import(engineUrl("seekable.js")).then((m) => m.makeSeekable(el)).catch(() => {});
  };

  import(engineUrl("estimate.js")).then((m) => {
    const u = {
      unknown: t("unitUnknown", "unknown"), seconds: t("unitSeconds", "seconds"),
      min: t("unitMin", "min"), sec: t("unitSec", "sec"),
      minutes: t("unitMinutes", "minutes"), hours: t("unitHours", "hours"),
    };
    humanTimeOf = (s) => m.humanTime(s, u);
  });
  const VOICES = WPV.voices || {};

  // Порог, после которого отправляем на большой экран. Редактор может
  // перезагрузиться под человеком, и длинная работа там рискованна.
  const LONG_SECONDS = 120;

  let enginePromise = null;
  const getEngine = () => {
    if (!enginePromise) {
      enginePromise = import(engineUrl("engine.js"))
        // Те же настройки, что на большом экране, из того же фильтра
        .then((m) => new m.Engine(WPV.engine || {}));
    }
    return enginePromise;
  };

  const MB = 1048576;
  /** Одна цифра после запятой, знак дроби по языку админки. */
  const tenths = (x) => {
    try {
      return x.toLocaleString(document.documentElement.lang || "en",
        { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
    } catch (e) {
      return x.toFixed(1);
    }
  };

  /**
   * Сколько весит голос, до нажатия кнопки и без движка.
   *
   * У Piper и Supertonic вес назван в настройках, у Kokoro он зависит от
   * видеокарты: её спрашивает device.js, один маленький файл без зависимостей.
   */
  let sizePromise = null;
  const downloadBytes = () => {
    if (!sizePromise) {
      const known = WPV.engine && WPV.engine.downloadBytes;
      sizePromise = known
        ? Promise.resolve(known)
        : import(engineUrl("device.js")).then((m) => m.detect()).then((caps) => caps.downloadBytes).catch(() => null);
    }
    return sizePromise;
  };
  // Голос уже готовили на этой странице: про разовую загрузку больше не говорим
  let loadedOnce = false;

  async function api(path) {
    const url = WPV.root + path;
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: { "X-WP-Nonce": WPV.nonce },
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try { const b = await res.json(); if (b && b.message) message = b.message; } catch (e) {}
      throw new Error(message);
    }
    return res.json();
  }

  /**
   * Что происходит с озвучкой — событием на document, для всех желающих.
   *
   * Договор описан в doc/hooks.md, раздел про JS: `codeep-voice:voice-status`
   * с { postId, phase } и подробностями фазы. Панель ничего не ждёт в ответ
   * и без слушателей ведёт себя ровно как раньше.
   */
  const announce = (postId, phase, extra) => {
    document.dispatchEvent(new CustomEvent("codeep-voice:voice-status", {
      detail: Object.assign({ postId: Number(postId), phase }, extra || {}),
    }));
  };

  function Panel() {
    const { postId, isNew, isSaving } = useSelect((select) => {
      const editor = select("core/editor");
      return {
        postId: editor.getCurrentPostId(),
        isNew: editor.isEditedPostNew(),
        isSaving: editor.isSavingPost(),
      };
    }, []);

    const [state, setState] = useState(null);   // данные статьи с сервера
    const [busy, setBusy] = useState("");       // что сейчас происходит
    const [error, setError] = useState("");
    // Остановка по своей кнопке не ошибка: то же место, спокойный цвет
    const [calm, setCalm] = useState(false);
    const [estimate, setEstimate] = useState(null);
    const [bytes, setBytes] = useState(null);   // вес голоса, чтобы назвать его до нажатия
    const [stoppable, setStoppable] = useState(false);
    const engineRef = useRef(null);

    useEffect(() => {
      let alive = true;
      downloadBytes().then((b) => { if (alive) setBytes(b); });
      return () => { alive = false; };
    }, []);

    // Перечитываем после каждого сохранения: текст мог измениться,
    // и тогда аудио стало устаревшим
    useEffect(() => {
      if (!postId || isNew || isSaving) return;
      let alive = true;
      api(`codeep-voice/v1/post/${postId}`)
        .then((data) => { if (alive) { setState(data); setError(""); } })
        .catch((e) => { if (alive) setError(e.message); });
      return () => { alive = false; };
    }, [postId, isNew, isSaving]);

    // Озвучить по просьбе снаружи: событие `codeep-voice:voice-now` на document
    // делает то же, что кнопка «Voice it». Слушатель ставится один раз,
    // а voiceIt пересоздаётся на каждой отрисовке, поэтому он берётся из ref.
    // Стоит до раннего return, иначе порядок хуков разъедется.
    const latest = useRef(null);
    const running = useRef(false);
    useEffect(() => {
      const onRequest = (ev) => {
        const wanted = ev.detail && Number(ev.detail.postId);
        if (!postId || (wanted && wanted !== Number(postId))) return;
        if (running.current) { announce(postId, "busy"); return; }
        if (latest.current) latest.current();
        else announce(postId, "failed", { message: t("notSavedYet", "Publish or save the post first, then voice it.") });
      };
      document.addEventListener("codeep-voice:voice-now", onRequest);
      return () => document.removeEventListener("codeep-voice:voice-now", onRequest);
    }, [postId]);

    if (isNew) {
      return h(DocumentPanel, { name: "codeep-voice-panel", title: t("panelTitle", "Voice") },
        h("p", null, t("notSavedYet", "Publish or save the post first, then voice it.")));
    }

    const audio = state && state.audio;
    const stale = state && state.state === "stale";
    const otherVoice = audio && audio.voice && audio.voice !== SETTINGS.voice;

    const statusLine = () => {
      if (!state) return t("loading", "loading…");
      if (stale) return t("staleHint", "The post changed after it was voiced");
      if (audio) {
        return otherVoice
          ? f(t("otherVoiceHint", "Voiced with a different voice: %s"),
               VOICES[audio.voice] || audio.voice)
          : t("stateReady", "Ready");
      }
      return t("stateNone", "No audio");
    };

    /**
     * Загрузка голоса и замер машины, с ходом загрузки на экране.
     *
     * Без него человек минутами смотрит на спиннер и не знает, что
     * качаются сотни мегабайт. Вестей до сотни в секунду, показываем пять.
     */
    const prepareVoice = async (engine) => {
      let shownAt = 0;
      const onLoad = (ev) => {
        const { loaded, total } = ev.detail;
        const now = Date.now();
        if (now - shownAt < 200 && loaded < total) return;
        shownAt = now;
        setBusy(f(t("downloadedOf", "%1$s of %2$s MB"), tenths(loaded / MB), tenths(total / MB)));
      };
      engine.addEventListener("loadProgress", onLoad);
      try {
        await engine.load();
      } finally {
        engine.removeEventListener("loadProgress", onLoad);
      }
      setBusy(t("measuring", "measuring your computer, the first run can take up to a minute…"));
      await engine.probe();
      loadedOnce = true;
    };

    /** Смета считается один раз, по требованию: ей нужен движок. */
    const measure = async () => {
      setBusy(t("checkMachine", "checking your computer…"));
      setError("");
      try {
        const engine = await getEngine();
        await engine.capabilities();
        await prepareVoice(engine);
        const blocks = engine.fromHtml(state.html, { captions: SETTINGS.captions === "1" });
        setEstimate(engine.estimate(blocks));
      } catch (e) {
        setError(failure(e));
      } finally {
        setBusy("");
      }
    };

    const voiceIt = async () => {
      // Второе нажатие, пока идёт первое, или просьба снаружи посреди работы
      if (running.current) return;
      running.current = true;
      announce(postId, "start");
      setError("");
      setCalm(false);
      let engine = null;
      let onProgress = null;
      try {
        engine = await getEngine();
        await engine.capabilities();

        setBusy(t("preparingFirst", "preparing the voice first…"));
        await prepareVoice(engine);

        // Статью перечитываем, а не берём из состояния панели: просьба
        // приходит сразу после сохранения, и перечитывание после него
        // могло ещё не вернуться. Озвучить надо то, что сохранено сейчас.
        const post = await api(`codeep-voice/v1/post/${postId}`);
        const blocks = engine.fromHtml(post.html, { captions: SETTINGS.captions === "1" });

        onProgress = (ev) => {
          const d = ev.detail;
          setBusy(f(t("chunkShort", "chunk %1$s of %2$s"), d.index + 1, d.total));
          announce(postId, "progress", { index: d.index, total: d.total });
        };
        engine.addEventListener("progress", onProgress);

        // Остановить можно только сам расчёт: загрузку и сохранение
        // движок не прерывает, и кнопка там ничего бы не делала
        engineRef.current = engine;
        setStoppable(true);
        const res = await engine.synthesize(blocks, {
          id: `post-${postId}`, voice: SETTINGS.voice,
        });
        setStoppable(false);

        setBusy(f(t("encoding", "encoding MP3… %s%%"), 0));
        announce(postId, "saving");
        await engine.publish({
          pcm: res.pcm, sampleRate: res.sampleRate,
          id: `post-${postId}`, title: post.title, postId,
          nonce: WPV.nonce, root: WPV.root.replace(/\/$/, ""),
          voice: SETTINGS.voice, hash: engine.hashOf(blocks),
        });

        const fresh = await api(`codeep-voice/v1/post/${postId}`);
        setState(fresh);
        setEstimate(null);
        announce(postId, "done", { audio: fresh.audio || null });
      } catch (e) {
        setCalm(!!e.cancelled);
        setError(e.cancelled ? t("stopped", "stopped") : failure(e));
        announce(postId, e.cancelled ? "stopped" : "failed", { message: failure(e) || "" });
      } finally {
        // Снимаем и после ошибки: иначе следующая попытка получила бы
        // второй слушатель и считала бы каждый кусок дважды
        if (engine && onProgress) engine.removeEventListener("progress", onProgress);
        running.current = false;
        setStoppable(false);
        setBusy("");
      }
    };
    latest.current = voiceIt;

    const stop = () => {
      // Отмена срабатывает после текущего куска, это секунды: молчать нельзя
      setStoppable(false);
      setBusy(t("stopping", "stopping, finishing the current chunk…"));
      if (engineRef.current) engineRef.current.cancel();
    };

    const tooLong = estimate && estimate.seconds > LONG_SECONDS;

    return h(DocumentPanel, { name: "codeep-voice-panel", title: t("panelTitle", "Voice") },
      h(PanelRow, null, h("span", null, statusLine())),

      audio && audio.url
        ? h("audio", { controls: true, ref: seekable, src: audio.url, style: { width: "100%", marginTop: 8 } })
        : null,

      estimate
        ? h("p", { style: { margin: "10px 0 0" } },
            estimate.measured
              ? f(t("estimate", "%1$s chunks · about %2$s"), estimate.chunks, humanTimeOf(estimate.seconds))
              : "")
        : null,

      tooLong
        ? h(Notice, { status: "warning", isDismissible: false, style: { margin: "10px 0 0" } },
            estimate.level === "heavy" && estimate.withGpu
              ? f(t("warnHeavy", "This will take %1$s on this computer, because it has no graphics acceleration. On a machine that has it the same post takes about %2$s."),
                   humanTimeOf(estimate.seconds), humanTimeOf(estimate.withGpu))
              : t("longerHere", "This one is long. Voicing it on the Voice screen is safer, because the editor may reload under you."))
        : null,

      error ? h(Notice, { status: calm ? "info" : "error", isDismissible: false }, error) : null,

      busy
        ? h(Fragment, null,
            h(PanelRow, null, h(Fragment, null, h(Spinner, null), h("span", null, " " + busy))),
            stoppable
              ? h(Button, { variant: "secondary", onClick: stop }, t("stop", "Stop"))
              : null)
        : h("div", { style: { marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" } },
            !estimate && !audio
              ? h(Button, { variant: "secondary", onClick: measure },
                  t("estimateButton", "How long will it take?"))
              : null,
            h(Button, { variant: "primary", onClick: voiceIt, disabled: !state },
              audio ? t("voiceAgain", "Voice it again") : t("voiceIt", "Voice it")),
            h(Button, { variant: "link", href: WPV.screen },
              t("openScreen", "Open the Voice screen"))
          ),

      // Обе кнопки выше качают голос. Сказать сколько надо до нажатия
      !busy && !loadedOnce && bytes
        ? h("p", { style: { margin: "10px 0 0", opacity: 0.75 } },
            f(t("firstTime", "First time only: the voice downloads once (%s), then this computer is measured for about a minute. Progress shows here."),
              Math.round(bytes / MB) + " " + t("unitMb", "MB")))
        : null
    );
  }

  registerPlugin("codeep-voice-panel", { render: Panel, icon: "controls-volumeon" });
})();
