// Движок озвучки: единственная точка входа для экранов плагина.
// Всё тяжёлое — в Worker, здесь только управление и события.

import { detect, MODEL_BYTES } from "./device.js?ver=0.6.3";
import { chunkBlocks, totalChars, TARGET_CHARS } from "./chunk.js?ver=0.6.3";
import { PROBES, PROBES_SLOW, calibrate, estimateSeconds, charsPerSecond, humanTime, needsWarning, measureEncodeShare, ENCODE_SHARE,
         level, withGpuSeconds } from "./estimate.js?ver=0.6.3";
import { hashBlocks } from "./hash.js?ver=0.6.3";
import { extract } from "./extract.js?ver=0.6.3";
import { normalizeBlocks } from "./normalize.js?ver=0.6.3";
import { langOf, tableNotice } from "./lang.js?ver=0.6.3";
import { DEFAULT_BITRATE, bitrateFor, estimateBytes, fileName } from "./mp3.js?ver=0.6.3";
import { publishAudio } from "./media.js?ver=0.6.3";
import { buildTiming } from "./timing.js?ver=0.6.3";
import * as store from "./store.js?ver=0.6.3";
import { storageInfo, keep, dropOldModels, adoptMoved, isDownloadError } from "./storage.js?ver=0.6.3";

// Наша точная копия onnx-community/Kokoro-82M-v1.0-ONNX: чужой репозиторий
// могут переложить или удалить, и озвучка встала бы у всех разом.
const MODEL_ID = "vlad-grig/Kokoro-82M-v1.0-ONNX";
// Библиотека лежит в плагине, рядом. Не CDN: во-первых, правила каталога,
// во-вторых — с CDN не работает обещание «работает офлайн».
//
// Версия — из собственного адреса, как и у воркера ниже: без неё после
// обновления плагина браузер взял бы прежний файл из кеша.
const VER = new URL(import.meta.url).search;
const LIB_URL = new URL("../vendor/kokoro.js" + VER, import.meta.url).href;
const DEFAULT_VOICE = "af_heart";

/**
 * Сколько ждать первого расчёта, прежде чем считать видеокарту безнадёжной.
 *
 * Первый вызов после загрузки страницы компилирует шейдеры и законно долгий.
 * Но если не уложились и в полторы минуты, значит уже не уложимся: WebGPU
 * где-то встал насмерть, а человек смотрит в никуда.
 *
 * Зависание опаснее ошибки: ошибку видно и можно объяснить, а зависание
 * выглядит как сломанный плагин.
 */
const GPU_WATCHDOG_MS = 90000;

/**
 * Сколько терпеть **молчание** при загрузке модели.
 *
 * Ограничивать загрузку общим временем нельзя: триста мегабайт на медленном
 * канале качаются законно долго. Но пока они качаются, идут сообщения
 * о продвижении. Если их нет ни одного целую минуту — значит не качается,
 * а висит. Safari замирает именно так, ещё до первого расчёта.
 */
const LOAD_SILENCE_MS = 60000;

export class Engine extends EventTarget {
  /**
   * Карта времени для каждого PCM, который отдал synthesize().
   *
   * Экраны зовут publish() со звуком, но без карты: они написаны раньше
   * неё и о ней не знают. Здесь publish() находит её сам, по тому же
   * Float32Array. WeakMap, а не поле: звук статьи весит десятки мегабайт,
   * и держать его ради карты после публикации незачем.
   */
  #timings = new WeakMap();

  /** Идущая загрузка и идущий замер: второй раз то же самое не начинаем. */
  #loading = null;
  #probing = null;

  /** Сколько скачано по каждому файлу голоса. */
  #files = new Map();

  constructor({ modelId = MODEL_ID, libUrl = LIB_URL, workerUrl, dictionary = null,
                wasmBase, phonemizerUrl = null, downloadBytes = null,
                usesGpu = true, lang = null, voiceStyle = null } = {}) {
    super();
    // Словарь произношения сайта (Pro): бренды, фамилии, термины
    this.dictionary = dictionary;
    // undefined — рантайм из плагина; null — пусть библиотека берёт свой
    this.wasmBase = wasmBase;
    this.modelId = modelId;
    // Язык голоса: по нему выбираются правила чтения чисел и сокращений.
    // Обычно он назван в адресе весов; у модели на много языков его там нет,
    // и его называет тот, кто выбрал голос.
    this.lang = lang || langOf(modelId);
    // Голос внутри модели, если модель одна на несколько голосов (Supertonic)
    this.voiceStyle = voiceStyle;
    this.libUrl = libUrl;

    /**
     * Фонемизатор. Нужен только Piper: его модели принимают номера фонем
     * espeak-ng, а не текст. У Kokoro он спрятан внутри её библиотеки,
     * поэтому здесь null и в сообщение load не попадает.
     */
    this.phonemizerUrl = phonemizerUrl;

    /**
     * Вес загрузки, байты. Нужен, чтобы назвать размер до нажатия кнопки.
     *
     * У Kokoro он выводится из dtype, а dtype — из железа (device.js).
     * У Piper выводить не из чего: один файл на голос, квантизации нет,
     * и размер знает только тот, кто этот голос выбрал. Поэтому его
     * передают снаружи.
     */
    this.downloadBytes = downloadBytes;

    /**
     * Умеет ли движок считать на видеокарте.
     *
     * Piper не умеет: у WebGPU в onnxruntime-web нет ядра `GatherND`
     * для int64, а номера фонем приходят именно так. Проверено, см.
     * doc/validation.md, замер Piper. Отсюда и `false` — чтобы экран
     * не обещал ускорения, которого не будет, и не пугал его отсутствием.
     */
    this.usesGpu = usesGpu;

    this.workerUrl = workerUrl || new URL("./synth.worker.js" + VER, import.meta.url);
    this.worker = null;
    this.caps = null;
    this.voices = [];
    this.calibration = null;
    this.encodeShare = ENCODE_SHARE;
  }

  emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }

  /** HTML статьи → блоки. Всё, что не тело, выброшено. */
  fromHtml(html, opts = {}) {
    return extract(html, { tableNotice: tableNotice(this.lang), ...opts });
  }

  /** Подпись текста, который реально уйдёт в модель. */
  hashOf(blocks) { return hashBlocks(this.#prepared(blocks)); }

  /**
   * Блоки → то, что реально пойдёт в модель.
   *
   * Нормализация здесь, а не снаружи, потому что и смета, и хеш, и синтез
   * обязаны видеть один и тот же текст. Иначе смета считает одно, озвучка
   * делает другое, а докачка не узнаёт собственную работу.
   */
  #prepared(blocks) {
    return normalizeBlocks(blocks, { dictionary: this.dictionary, lang: this.lang });
  }

  /** Шаг 1 экрана проверки: ноль байт, только чтение возможностей. */
  async capabilities() {
    this.caps = await detect();

    // Движку без видеокарты незачем знать, что она есть: иначе смета
    // посчитается по скорости, которой он не увидит, а экран пообещает
    // ускорение, которого не будет.
    if (!this.usesGpu) {
      this.caps.device = "wasm";
      this.caps.dtype = null;
      this.caps.gpu = { available: false, reason: "this engine runs on the processor only" };
    }
    if (this.downloadBytes != null) {
      // Вес известен заранее, значит и квантизация у модели одна
      this.caps.downloadBytes = this.downloadBytes;
      this.caps.dtype = null;
    }

    this.emit("capabilities", this.caps);
    return this.caps;
  }

  /** Квантизация на процессоре: выбирать её есть из чего только у Kokoro. */
  #cpuDtype() { return this.downloadBytes != null ? null : "q8"; }

  async #spawn() {
    if (this.worker) return this.worker;
    this.worker = new Worker(this.workerUrl, { type: "module" });
    this.worker.onerror = (e) =>
      this.emit("error", { message: e.message || "the worker failed to start" });
    return this.worker;
  }

  #once(match) {
    return new Promise((resolve, reject) => {
      // Сторож молчания: считаем не общее время, а время без единой вести.
      // Каждое сообщение о продвижении отодвигает срок.
      let silence = null;
      const watch = this.caps?.device === "webgpu";
      const restart = () => {
        if (!watch) return;
        clearTimeout(silence);
        silence = setTimeout(() => {
          cleanup();
          const err = new Error("graphics acceleration stopped responding while loading");
          err.timedOut = true;
          reject(err);
        }, LOAD_SILENCE_MS);
      };
      restart();

      const onMessage = (e) => {
        const m = e.data;
        if (m.type === "error") { cleanup(); reject(new Error(m.message)); return; }
        if (m.type === "loadProgress") { restart(); this.emit("loadProgress", this.#sumUp(m)); return; }
        if (m.type === "fallback") {
          // Видеокарта не поднялась — дальше считаем на процессоре.
          // Голос для него загружается заново, и счёт начинается с нуля.
          this.#files.clear();
          // Смета и предупреждения обязаны знать об этом, иначе покажут
          // время от видеокарты, а ждать придётся вчетверо дольше.
          if (this.caps) {
            this.caps.device = "wasm";
            this.caps.dtype = this.#cpuDtype();
            this.caps.gpu = { available: false, reason: m.reason };
            this.caps.downloadBytes = this.downloadBytes ?? MODEL_BYTES.q8;
          }
          this.emit("fallback", m);
          return;
        }
        if (match(m)) { cleanup(); resolve(m); }
      };
      const onError = (e) => { cleanup(); this.#drop(); reject(workerFailed(e)); };
      const cleanup = () => {
        clearTimeout(silence);
        this.worker?.removeEventListener("message", onMessage);
        this.worker?.removeEventListener("error", onError);
      };
      this.worker.addEventListener("message", onMessage);
      this.worker.addEventListener("error", onError);
    });
  }

  /**
   * Хватит ли места под голос и сохранится ли он. Смотреть до загрузки:
   * после неё уже поздно объяснять, почему качается снова.
   */
  async storage() {
    if (!this.caps) await this.capabilities();
    return storageInfo(this.caps.downloadBytes ?? this.downloadBytes, this.modelId);
  }

  /**
   * Одна полоса на все файлы голоса.
   *
   * Воркер сообщает о каждом файле отдельно, и полоса прыгала: мелкий файл
   * мгновенно доводил её до ста процентов, следующий возвращал к нулю.
   * Складываем, а весом целого считаем обещанный размер загрузки.
   */
  #sumUp(m) {
    this.#files.set(m.file, { loaded: m.loaded, total: Math.max(m.total || 0, m.loaded) });
    let loaded = 0, total = 0;
    for (const f of this.#files.values()) { loaded += f.loaded; total += f.total; }
    return { ...m, loaded, total: Math.max(total, this.caps?.downloadBytes ?? this.downloadBytes ?? 0) };
  }

  /**
   * Загрузка модели. dtype не спрашиваем — он определён железом.
   *
   * Повторный вызов ждёт уже идущую загрузку. Кнопок, которые готовят голос,
   * две, и нажатые подряд они качали его дважды сразу: полоса прыгала между
   * двумя счётчиками, а трафик и память удваивались.
   */
  load() {
    this.#loading ??= this.#load().finally(() => { this.#loading = null; });
    return this.#loading;
  }

  async #load() {
    if (!this.caps) await this.capabilities();
    await adoptMoved().catch(() => {});
    // Ответа не ждём: Firefox на эту просьбу может показать окно и молчать,
    // пока человек его не заметит, а загрузка всё это время стояла бы.
    // Сохранность кеша загрузке не нужна, ошибки keep() глотает сам.
    keep();
    let res;
    try {
      res = await this.#loadOnce();
    } catch (err) {
      if (!err.timedOut || this.caps.device !== "webgpu") throw markDownload(err);
      await this.#giveUpOnGpu(err);
      res = await this.#loadOnce().catch((e) => { throw markDownload(e); });
    }
    // Модель на месте — копии прежних версий больше не нужны. Голос
    // по умолчанию не трогаем, даже если сейчас выбран другой движок:
    // человек может вернуться к нему завтра.
    dropOldModels([MODEL_ID, this.modelId]).catch(() => {});
    return res;
  }

  async #loadOnce() {
    this.#files.clear();
    await this.#spawn();

    const done = this.#once((m) => m.type === "loaded");
    this.worker.postMessage({
      type: "load",
      modelId: this.modelId,
      dtype: this.caps.dtype,
      device: this.caps.device,
      libUrl: this.libUrl,
      wasmBase: this.wasmBase,
      phonemizerUrl: this.phonemizerUrl,
      downloadBytes: this.downloadBytes,
      lang: this.lang,
      voiceStyle: this.voiceStyle,
    });

    const res = await done;
    this.voices = res.voices || [];
    this.emit("loaded", res);
    return res;
  }

  /**
   * Шаг 2 экрана проверки: два предложения разной длины, реальная скорость
   * этой машины. Это не расточительство, а прогрев кеша — загрузка всё равно
   * предстоит, и первый вызов ещё и компилирует шейдеры.
   *
   * Зонда именно два: у каждого вызова модели есть постоянная цена, и по
   * одной точке её не отделить от цены символа. С одной точкой смета
   * промахнулась на 47% при допуске ±30%.
   */
  probe(voice = DEFAULT_VOICE) {
    this.#probing ??= this.#probe(voice).finally(() => { this.#probing = null; });
    return this.#probing;
  }

  async #probe(voice) {
    try {
      return await this.#probeOnce(voice);
    } catch (err) {
      if (!err.timedOut || this.caps?.device !== "webgpu") throw err;
      await this.#giveUpOnGpu(err);
      await this.load();                 // воркер сняли — модель нужна заново
      return await this.#probeOnce(voice);
    }
  }

  /** Видеокарта не ответила вовремя — уходим на процессор и говорим об этом. */
  async #giveUpOnGpu(err) {
    this.#drop();                         // воркер мог зависнуть, снимаем
    this.caps.device = "wasm";
    this.caps.dtype = this.#cpuDtype();
    this.caps.gpu = { available: false, reason: err.message };
    this.caps.downloadBytes = this.downloadBytes ?? MODEL_BYTES.q8;
    this.calibration = null;
    this.emit("fallback", { from: "webgpu", to: "wasm", reason: err.message });
    // Загружать здесь не надо: это делает тот, кто нас позвал. Иначе
    // модель качается дважды.
  }

  async #probeOnce(voice = DEFAULT_VOICE) {
    const samples = [];
    // Без видеокарты берём короткие зонды: длинные там считаются минутами
    const probes = this.caps?.device === "webgpu" ? PROBES : PROBES_SLOW;
    for (const text of probes) {
      const t0 = performance.now();
      // Сторож только на видеокарте: на WASM медленно — это норма, а не сбой
      await this.#run([{ text, pauseMs: 0, block: 0 }], voice, () => {},
                      0, this.caps?.device === "webgpu" ? GPU_WATCHDOG_MS : 0);
      samples.push({ chars: text.length, ms: performance.now() - t0 });
    }
    this.calibration = calibrate(samples);
    this.emit("probe", { calibration: this.calibration, samples });
    return this.calibration;
  }

  /** Смета для конкретной статьи на этой машине. Показывается ДО кнопки. */
  estimate(blocks) {
    const chunks = chunkBlocks(this.#prepared(blocks), TARGET_CHARS);
    const chars = totalChars(chunks);
    const seconds = estimateSeconds(chars, this.calibration, chunks.length, this.encodeShare);
    return {
      chunks: chunks.length,
      chars,
      seconds,
      human: humanTime(seconds),
      warn: needsWarning(seconds),
      level: level(seconds),
      // Что было бы на машине с видеокартой — только если её сейчас нет.
      // Движку, который видеокарту не использует, это обещание запрещено:
      // у него и на машине с ускорением будет ровно столько же.
      withGpu: (!this.usesGpu || this.caps?.gpu?.available) ? null : withGpuSeconds(seconds),
      hasGpu: !!this.caps?.gpu?.available,
      measured: this.calibration != null,
      charsPerSecond: charsPerSecond(this.calibration, chars, chunks.length),
      downloadBytes: this.downloadBytes ?? (this.caps ? MODEL_BYTES[this.caps.dtype] : null),
    };
  }

  /**
   * Что известно про эту статью: доделана, брошена на середине или устарела.
   * Вызывается до кнопки, чтобы предложить «продолжить», а не начать заново.
   */
  async jobState(id, blocks, voice = DEFAULT_VOICE) {
    const hash = hashBlocks(this.#prepared(blocks));
    const job = await store.getJob(id);
    if (!job) return { status: "none", hash };
    if (job.hash !== hash) return { status: "stale", hash, was: job.done, total: job.total };
    if (job.voice !== voice) return { status: "otherVoice", hash, voice: job.voice };
    if (job.done >= job.total) return { status: "done", hash, total: job.total };
    return { status: "partial", hash, done: job.done, total: job.total };
  }

  /**
   * Озвучка статьи.
   *
   * Каждый кусок уходит в хранилище до того, как начнётся следующий:
   * закрытая вкладка стоит одного куска, а не всей работы. Повторный вызов
   * с тем же id и тем же текстом продолжает с места, а не начинает заново.
   */
  async synthesize(blocks, { id = null, voice = DEFAULT_VOICE, resume = true, onChunk } = {}) {
    // Номер исходного блока едет вместе с текстом: нормализация выбрасывает
    // блоки, от которых ничего не осталось, и без него карта времени
    // указала бы не на тот абзац. Хеш смотрит только на тип и текст,
    // поэтому докачка узнаёт свою работу как раньше.
    const prepared = this.#prepared(blocks.map((b, i) => ({ ...b, src: i })));
    const chunks = chunkBlocks(prepared, TARGET_CHARS);
    const hash = hashBlocks(prepared);

    let startAt = 0;
    let pieces = new Array(chunks.length);
    let sampleRate = 24000;

    if (id) {
      // Хранилище черновиков может быть недоступно: приватное окно,
      // запрет сайту хранить данные, полный диск. Озвучке оно не нужно,
      // нужно только докачке. Значит, без него работаем дальше, просто
      // без права закрыть вкладку посередине.
      try {
        const begun = await store.beginJob({
          id, hash, voice, dtype: this.caps?.dtype || null, total: chunks.length,
        });
        if (resume && begun.resumeFrom > 0) {
          const saved = await store.loadChunks(id, begun.resumeFrom);
          startAt = begun.resumeFrom;
          sampleRate = begun.sampleRate || sampleRate;
          saved.forEach((pcm, i) => { if (pcm) pieces[i] = pcm; });
          this.emit("resumed", { from: startAt, total: chunks.length });
        }
      } catch (err) {
        id = null;
        startAt = 0;
        pieces = new Array(chunks.length);
        this.emit("noResume", { reason: String(err?.message || err) });
      }
    }

    if (startAt >= chunks.length) {
      return this.#result(blocks, prepared, chunks, pieces, sampleRate, startAt);
    }

    const synthStart = performance.now();
    await this.#run(chunks, voice, (m) => {
      sampleRate = m.sampleRate;
      pieces[m.index] = m.pcm;
      // Сохраняем до следующего куска, а не в конце
      if (id) store.saveChunk(id, m.index, m.pcm, m.sampleRate).catch(() => {});
      this.emit("progress", {
        index: m.index, total: m.total, elapsedMs: m.elapsedMs,
        remainingMs: m.elapsedMs / (m.index - startAt + 1) * (m.total - m.index - 1),
      });
      onChunk?.({ index: m.index, total: m.total, pcm: m.pcm, sampleRate });
    }, startAt);
    this.lastSynthMs = performance.now() - synthStart;

    return this.#result(blocks, prepared, chunks, pieces, sampleRate, startAt);
  }

  /**
   * Итог озвучки: склеенный звук и карта времени к нему.
   *
   * Карта считается из тех же кусков, что и звук, поэтому после докачки
   * она та же, что после непрерывного прогона. Не сумели посчитать — не
   * беда: `timing: null`, а озвучка из-за неё не падает никогда.
   */
  #result(blocks, prepared, chunks, pieces, sampleRate, resumedFrom) {
    const pcm = concat(pieces);
    let timing = null;
    try {
      timing = buildTiming({
        blocks, chunks, pieces, sampleRate,
        sources: prepared.map((b) => b.src),
      });
      this.#timings.set(pcm, timing);
    } catch {
      timing = null;
    }
    return { pcm, sampleRate, chunks: chunks.length, resumedFrom, timing };
  }

  /**
   * PCM → mp3. Идёт в воркере, поэтому вкладка остаётся отзывчивой.
   */
  async encode(pcm, sampleRate, { bitrate = bitrateFor(sampleRate) } = {}) {
    await this.#spawn();
    const done = new Promise((resolve, reject) => {
      const onMessage = (ev) => {
        const m = ev.data;
        if (m.type === "encodeProgress") return this.emit("encodeProgress", m);
        if (m.type === "encoded") { cleanup(); resolve(m); }
        if (m.type === "error")   { cleanup(); reject(new Error(m.message)); }
      };
      const onError = (e) => { cleanup(); this.#drop(); reject(workerFailed(e)); };
      const cleanup = () => {
        this.worker?.removeEventListener("message", onMessage);
        this.worker?.removeEventListener("error", onError);
      };
      this.worker.addEventListener("message", onMessage);
      this.worker.addEventListener("error", onError);
    });
    // Копия, а не перенос: буфер ещё нужен вызывающему для плеера
    this.worker.postMessage({ type: "encode", pcm, sampleRate, bitrate });
    const res = await done;
    // Уточняем долю кодирования по факту — смета следующей статьи точнее
    if (this.lastSynthMs) {
      const share = measureEncodeShare(this.lastSynthMs, res.ms);
      if (share) this.encodeShare = share;
    }
    return res;
  }

  /**
   * Весь шаг 6: закодировать, положить в медиабиблиотеку, записать
   * метаданные и забыть черновик. Забываем только после того, как файл
   * действительно лёг, — иначе обрыв сети стоит всей работы.
   */
  async publish({ pcm, sampleRate, id, title, postId, nonce, root, voice, hash, timing }) {
    const { blob } = await this.encode(pcm, sampleRate);
    const res = await publishAudio(blob, {
      filename: fileName(title), title, postId, nonce, root,
      voice, model: this.modelId, dtype: this.caps?.dtype,
      hash, seconds: pcm.length / sampleRate,
      // Карту можно передать явно; не передали — берём ту, что посчитана
      // для этого же звука. null значит «карты нет», и сервер сотрёт старую.
      timing: timing === undefined ? (this.#timings.get(pcm) || null) : timing,
    });
    // Файл уже лёг. Не сумели стереть черновик — не повод сообщать об ошибке
    if (id) await this.forget(id).catch(() => {});
    this.emit("published", res);
    return { ...res, blob };
  }

  /** Сколько будет весить mp3 — чтобы назвать размер заранее. */
  audioBytes(seconds, bitrate) { return estimateBytes(seconds, bitrate); }

  /** Забыть работу — после того как mp3 лёг в медиабиблиотеку. */
  forget(id) { return store.dropJob(id); }

  /** Брошенные работы, чтобы предложить продолжить при входе в админку. */
  unfinished() { return store.unfinished(); }

  #run(chunks, voice, onChunk, startAt = 0, watchdogMs = 0) {
    return new Promise((resolve, reject) => {
      let timer = null;
      if (watchdogMs) {
        timer = setTimeout(() => {
          cleanup();
          const err = new Error("graphics acceleration did not respond in time");
          err.timedOut = true;
          reject(err);
        }, watchdogMs);
      }
      const onMessage = (e) => {
        const m = e.data;
        if (m.type === "chunkDone") return onChunk(m);
        if (m.type === "done")      { cleanup(); resolve(m); }
        if (m.type === "cancelled") {
          cleanup();
          const err = new Error("cancelled");
          err.cancelled = true;   // экран покажет это не как ошибку
          reject(err);
        }
        if (m.type === "error")     { cleanup(); reject(new Error(m.message)); }
      };
      const onError = (e) => { cleanup(); this.#drop(); reject(workerFailed(e)); };
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        this.worker?.removeEventListener("message", onMessage);
        this.worker?.removeEventListener("error", onError);
      };
      this.worker.addEventListener("message", onMessage);
      this.worker.addEventListener("error", onError);
      this.worker.postMessage({ type: "synth", chunks, voice, startAt });
    });
  }

  /** Стоп. Сделанное сохранено — куски уже отданы через onChunk. */
  cancel() { this.worker?.postMessage({ type: "cancel" }); }

  /** Снять воркер, не забывая, что его загрузка ещё идёт: её повторят. */
  #drop() { this.worker?.terminate(); this.worker = null; }

  destroy() {
    this.#drop();
    // Ответа от снятого воркера не будет, и ждать его нельзя никому
    this.#loading = null;
    this.#probing = null;
  }
}

/**
 * Воркер не поднялся или упал.
 *
 * Без этого ожидание висело вечно: скрипт воркера не загрузился (его
 * заблокировал плагин безопасности, CDN отдал не тот тип, сайт лёг),
 * воркер сообщил об ошибке, а загрузка модели так и ждала ответа.
 * Экран при этом показывал «downloading…» без конца.
 */
function workerFailed(e) {
  return new Error(e?.message || "the voice engine did not start: its script could not be loaded");
}

/** Сетевой ошибке — код, по которому экран покажет понятный текст. */
function markDownload(err) {
  if (err && !err.timedOut && isDownloadError(err)) err.code = "download";
  return err;
}

function concat(pieces) {
  const total = pieces.reduce((n, p) => n + (p?.length || 0), 0);
  const out = new Float32Array(total);
  let off = 0;
  for (const p of pieces) { if (p) { out.set(p, off); off += p.length; } }
  return out;
}

export { humanTime, chunkBlocks, hashBlocks, extract, normalizeBlocks, fileName, store, buildTiming };
