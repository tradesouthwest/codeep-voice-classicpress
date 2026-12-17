// Экран озвучки. Всё считается здесь, в браузере владельца сайта.
//
// Устройство экрана — doc/design.md: сначала машина, потом голос, потом
// смета для конкретной статьи, и только после неё кнопка.

import { Engine } from "../engine/engine.js?ver=0.6.3";
import { describe } from "../engine/device.js?ver=0.6.3";
import { humanTime as rawHumanTime, exactTime as rawExactTime } from "../engine/estimate.js?ver=0.6.3";
import { fileName } from "../engine/mp3.js?ver=0.6.3";
import { makeSeekable } from "../engine/seekable.js?ver=0.6.3";
import { skippedSummary, kindName } from "./skipped.js?ver=0.6.3";

const WPV = window.WPV || {};
const MB = 1048576;

// Строки приходят из PHP уже переведёнными — значит экран идёт за языком
// сайта. Запасной вариант на английском на случай, если данные не доехали.
const T = WPV.i18n || {};
// Настройки владельца: голос и подписи к картинкам меняют то, что услышат
const SETTINGS = { voice: "af_heart", captions: "0", ...(WPV.settings || {}) };
const VOICES = WPV.voices || {};
const t = (key, fallback) => T[key] ?? fallback;
/** Единицы времени тоже переводятся — их показывают человеку. */
const UNITS = {
  unknown: t("unitUnknown", "unknown"), seconds: t("unitSeconds", "seconds"),
  min: t("unitMin", "min"), sec: t("unitSec", "sec"),
  minutes: t("unitMinutes", "minutes"), hours: t("unitHours", "hours"),
};
const humanTime = (s) => rawHumanTime(s, UNITS);
const exactTime = (s) => rawExactTime(s, UNITS);

/** Одна цифра после запятой, знак дроби — по языку админки: «1,2» и «1.2». */
function tenths(x) {
  const opts = { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false };
  try {
    return x.toLocaleString(document.documentElement.lang || "en", opts);
  } catch {
    return x.toFixed(1);
  }
}

/**
 * Размер файла. Мегабайты с одним знаком превращают короткую статью
 * в «0.0 MB» — это читается как ошибка, хотя файл на месте.
 */
const fileSize = (bytes) => {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} ${t("unitBytes", "bytes")}`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} ${t("unitKb", "KB")}`;
  return `${tenths(bytes / MB)} ${t("unitMb", "MB")}`;
};
/** Подстановка в духе sprintf: %s по порядку, %1$s по номеру. */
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
  : f(t("failed", "did not work: %s"), e && e.message);

const app = document.getElementById("codeep-voice-app");
// Настройки движка приходят из PHP, через фильтр `codeep_voice_js_data`.
// Пустой объект — всё по умолчанию, и ровно так работает бесплатная версия.
// Из PHP, а не фильтром на стороне JS: движок собирается здесь, в начале
// модуля, и успеть поставить JS-фильтр раньше этой строки дополнение
// не может. Контракт — doc/hooks.md.
const engine = new Engine(WPV.engine || {});

// Движок наружу — для поддержки. Позволяет попросить человека выполнить
// одну строку в консоли и прислать состояние, вместо переписки вслепую.
window.wpVoice = {
  engine,
  state() {
    return {
      device: engine.caps && engine.caps.device,
      dtype: engine.caps && engine.caps.dtype,
      gpu: engine.caps && engine.caps.gpu,
      calibrated: !!engine.calibration,
      voices: engine.voices.length,
      step: (document.getElementById("codeep-voice-voice-progress") || {}).textContent,
      job: (document.getElementById("codeep-voice-job-progress") || {}).textContent,
    };
  },
};

let caps = null;
let ready = false;
// Голос уже лежит в кеше браузера: про разовую загрузку говорить незачем
let voiceCached = false;
// Нажали «подготовить и начать»: человек смотрит на блок работы под списком,
// а ход подготовки пишется в карточку голоса наверху. Пока ждём, дублируем.
let jobWaits = false;
let posts = [];
let current = null;   // { id, title, html, blocks, state, audio }

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * Адрес эндпоинта.
 *
 * При «простых» постоянных ссылках rest_url() отдаёт `?rest_route=/`,
 * и тогда параметры нельзя дописывать через «?» — второй вопросительный
 * знак уедет внутрь имени маршрута, и WordPress ответит «No route was found».
 */
function restUrl(path, params) {
  const url = WPV.root + path;
  const query = params ? String(new URLSearchParams(params)) : "";
  if (!query) return url;
  return url + (url.includes("?") ? "&" : "?") + query;
}

async function api(path, { params, ...opts } = {}) {
  const res = await fetch(restUrl(path, params), {
    credentials: "same-origin",
    ...opts,
    headers: { "X-WP-Nonce": WPV.nonce, ...(opts.headers || {}) },
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try { const body = await res.json(); if (body?.message) message = body.message; } catch {}
    throw new Error(message);
  }
  return res.json();
}

// ── Разметка ──────────────────────────────────────────────────────────────

function shell() {
  app.innerHTML = `
    <div class="codeep-voice-grid">
      <section class="codeep-voice-card" id="codeep-voice-machine">
        <h2>${esc(t("machine", "Your computer"))}</h2>
        <dl class="codeep-voice-rows" id="codeep-voice-caps"><dd>${esc(t("reading", "reading…"))}</dd></dl>
        <p class="codeep-voice-note" id="codeep-voice-caps-note"></p>
      </section>

      <section class="codeep-voice-card" id="codeep-voice-voice">
        <h2>${esc(t("voice", "Voice"))}</h2>
        <p class="codeep-voice-note" id="codeep-voice-voice-note"></p>
        <div class="codeep-voice-warn" id="codeep-voice-storage" hidden></div>
        <div class="codeep-voice-bar" hidden><i></i></div>
        <p class="codeep-voice-note codeep-voice-num" id="codeep-voice-voice-progress" hidden></p>
        <p><button class="button" id="codeep-voice-prepare">${esc(t("prepare", "Prepare the voice"))}</button></p>
        <p class="codeep-voice-note">${esc(t("prepareOptional", "Optional: voicing a post will do this on its own."))}</p>
      </section>
    </div>

    <section class="codeep-voice-card">
      <h2>${esc(t("posts", "Posts"))}</h2>
      <table class="wp-list-table widefat striped codeep-voice-table">
        <thead><tr>
          <th>${esc(t("colPost", "Post"))}</th><th class="codeep-voice-w">${esc(t("colWords", "Words"))}</th><th class="codeep-voice-w">${esc(t("colState", "State"))}</th><th></th>
        </tr></thead>
        <tbody id="codeep-voice-list"><tr><td colspan="4">${esc(t("loading", "loading…"))}</td></tr></tbody>
      </table>
    </section>

    <section class="codeep-voice-card" id="codeep-voice-job" hidden></section>
  `;
}

const STATE = {
  none:  { key: "stateNone",  fallback: "No audio", cls: "none" },
  ready: { key: "stateReady", fallback: "Ready", cls: "ready" },
  stale: { key: "stateStale", fallback: "Out of date", cls: "stale" },
  run:   { key: "stateRun",   fallback: "Working", cls: "run" },
};

function renderList() {
  const tbody = document.getElementById("codeep-voice-list");
  if (!posts.length) {
    tbody.innerHTML = `<tr><td colspan="4">${esc(t("noPosts", "No posts yet."))}</td></tr>`;
    return;
  }
  tbody.innerHTML = posts.map(p => {
    const s = STATE[p.state] || STATE.none;

    const badge = {
      draft: t("statusDraft", "Draft"), pending: t("statusPending", "Pending"),
      private: t("statusPrivate", "Private"), future: t("statusFuture", "Scheduled"),
    }[p.status];

    // Голос сменили в настройках, а файл остался старым — сказать об этом
    // надо здесь: «Ready» без объяснений выглядит так, будто настройка не сработала.
    const other = p.audio && p.audio.voice && p.audio.voice !== SETTINGS.voice
      ? f(t("otherVoiceHint", "Voiced with a different voice: %s"),
          VOICES[p.audio.voice] || p.audio.voice)
      : "";

    // Черновик озвучивать можно, но про плеер сказать надо заранее
    const draftHint = badge && !p.audio
      ? t("draftNote", "Not published yet. The player appears once the post does.")
      : "";

    const hint = p.state === "stale"
      ? t("staleHint", "The post changed after it was voiced")
      : (other || draftHint);
    // Название ведёт в редактор, чтобы было видно, что в статье есть.
    // В новой вкладке: уход с экрана оборвал бы идущую озвучку.
    const title = p.edit
      ? `<a href="${esc(p.edit)}" target="_blank" rel="noopener">${esc(p.title)}</a>`
      : esc(p.title);
    return `<tr data-id="${p.id}">
      <td><strong>${title}</strong>${badge ? ` <span class="codeep-voice-badge">${esc(badge)}</span>` : ""}${
        hint ? `<div class="codeep-voice-hint">${esc(hint)}</div>` : ""}</td>
      <td class="codeep-voice-num">${p.words}</td>
      <td><span class="codeep-voice-state codeep-voice-${s.cls}"><i></i>${esc(t(s.key, s.fallback))}</span></td>
      <td><button class="button codeep-voice-pick" data-id="${p.id}">
        ${esc(p.state === "none" ? t("voiceIt", "Voice it") : t("voiceAgain", "Voice it again"))}</button></td>
    </tr>`;
  }).join("");

  tbody.querySelectorAll(".codeep-voice-pick").forEach(b =>
    b.addEventListener("click", () => pick(Number(b.dataset.id))));
}

// ── Шаги ──────────────────────────────────────────────────────────────────

/**
 * ?codeep_voice_force=wasm — принудительно медленный путь.
 *
 * Нужен, чтобы увидеть разговор для машины без видеокарты, не имея такой
 * машины. Ничего не подделывает: движок действительно переключается на WASM,
 * и всё показанное — правда. Если нажать кнопку, считаться будет тоже медленно.
 */
function forcedMode() {
  return new URLSearchParams(location.search).get("codeep_voice_force");
}

function machineRows() {
  // Движок, который видеокарту не использует, не должен жаловаться на её
  // отсутствие: у Piper её нет в работе ни на какой машине, и «no
  // acceleration» прочиталось бы как поломка. Правда здесь другая —
  // ускорение просто не нужно.
  const notAccelerated = engine.usesGpu
    ? t("devNo", "no acceleration")
    : t("devUnused", "not needed for this voice");

  document.getElementById("codeep-voice-caps").innerHTML =
    describe(caps, {
      gpu: t("devGpu", "Graphics"), cores: t("devCores", "Cores"),
      memory: t("devMemory", "Memory"), download: t("devDownload", "Downloads"),
      accelerated: t("devYes", "acceleration available"),
      notAccelerated,
      gb: t("unitGb", "GB"), mb: t("unitMb", "MB"),
    }).map(r => `<dt>${esc(r.k)}</dt><dd>${esc(r.v)}</dd>`).join("");
}

async function machine() {
  caps = await engine.capabilities();

  if (forcedMode() === "wasm" && caps.gpu.available) {
    caps.device = "wasm";
    caps.dtype = engine.downloadBytes != null ? null : "q8";
    caps.gpu = { available: false, reason: "codeep_voice_force=wasm" };
    caps.downloadBytes = engine.downloadBytes ?? 92_378_000;
    engine.caps = caps;
    app.insertAdjacentHTML("afterbegin",
      `<div class="notice notice-info"><p><strong>codeep_voice_force=wasm</strong>: ` +
      `graphics acceleration is switched off on purpose, to show what a computer ` +
      `without it sees. Remove the parameter from the address to go back.</p></div>`);
  }
  machineRows();
  const note = document.getElementById("codeep-voice-caps-note");
  if (!engine.usesGpu) {
    note.textContent = t("gpuUnused", "This voice runs on the processor. Graphics acceleration is not needed and would not make it faster.");
  } else if (caps.gpu.available) {
    note.textContent = t("gpuYes", "Graphics acceleration is available.");
  } else {
    // Без видеокарты этот голос считает статью больше часа, а быстрый
    // рядом, в настройках. Молчать о нём значит потерять человека.
    note.innerHTML = fastVoiceHint() || esc(t("gpuNo", "No graphics acceleration. It will still work, just slower."));
  }
  document.getElementById("codeep-voice-voice-note").textContent =
    f(t("voiceNote", "Downloaded once, %s. After that the plugin works offline."), downloadSize());
  voiceCached = !!(await engine.storage().catch(() => null))?.cached;
}

/** Вес загрузки голоса словами: «311 MB». */
function downloadSize() {
  return `${Math.round(caps.downloadBytes / MB)} ${t("unitMb", "MB")}`;
}

/**
 * Совет взять быстрый голос, готовой разметкой, либо пустая строка.
 *
 * Голос называет PHP, и только когда совет к месту: выбран Kokoro,
 * а голос для процессора в списке есть. Ссылку видит тот, кому можно
 * менять настройки, остальным хватит названия голоса.
 */
function fastVoiceHint() {
  const fast = WPV.fastVoice;
  if (!fast) return "";
  const text = esc(f(t("fastVoiceHint",
    "No graphics acceleration here, so this voice is slow: a long post can take over an hour. %1$s is made for computers like this: many times faster, a %2$s download, a plainer voice."),
    fast.name, `${Math.round(fast.bytes / MB)} ${t("unitMb", "MB")}`));
  const link = WPV.canSettings && WPV.settingsUrl
    ? ` <a href="${esc(WPV.settingsUrl)}">${esc(t("chooseVoice", "Choose a voice"))}</a>`
    : "";
  return text + link;
}

function voiceProgress(text, fraction) {
  const bar = document.querySelector("#codeep-voice-voice .codeep-voice-bar");
  const line = document.getElementById("codeep-voice-voice-progress");
  bar.hidden = false; line.hidden = false;
  if (fraction != null) bar.firstElementChild.style.width = (fraction * 100).toFixed(1) + "%";
  line.textContent = text;
  if (jobWaits && document.getElementById("codeep-voice-job-bar")) jobProgress(text, fraction);
}

/**
 * Сохранится ли голос. Сказать надо до загрузки: после неё человек уже
 * не поймёт, почему завтра опять качаются триста мегабайт.
 */
async function storageNote() {
  const room = await engine.storage().catch(() => null);
  const box = document.getElementById("codeep-voice-storage");
  if (!room || !room.problem) { box.hidden = true; return; }
  box.textContent = room.problem === "noCache"
    ? t("storageNoCache", "This browser cannot keep the voice for this site, because the admin is not on HTTPS. Voicing still works, but the voice will download again each time you open this screen.")
    : f(t("storageLow", "This browser has room for about %1$s, and the voice needs %2$s. Voicing still works, but the voice will download again next time. A private window or a nearly full disk usually causes this."),
        `${Math.round(room.free / MB)} ${t("unitMb", "MB")}`, `${Math.round(room.needBytes / MB)} ${t("unitMb", "MB")}`);
  box.hidden = false;
}

/**
 * Подготовка голоса. Её просят обе кнопки, «подготовить» и «подготовить
 * и начать»: вторая просьба ждёт ту же подготовку, а не начинает новую.
 */
let preparing = null;
function prepare() {
  preparing ??= prepareVoice().finally(() => { preparing = null; });
  return preparing;
}

async function prepareVoice() {
  const button = document.getElementById("codeep-voice-prepare");
  button.disabled = true;
  await storageNote();
  try {
    engine.addEventListener("loadProgress", onLoadProgress);
    engine.addEventListener("fallback", onFallback);
    voiceProgress(t("downloading", "downloading…"), 0);
    await engine.load();
    engine.removeEventListener("loadProgress", onLoadProgress);
    clearTimeout(showLater);

    // Первый вызов модели компилирует шейдеры — это долго, и молчать нельзя
    voiceProgress(t("measuring", "measuring your computer, the first run can take up to a minute…"), 1);
    await engine.probe();

    ready = true;
    button.textContent = t("prepared", "Voice ready");
    voiceProgress(t("done", "done"), 1);
    if (current) showJob();
  } catch (e) {
    clearTimeout(showLater);
    voiceProgress(failure(e), 0);
    button.disabled = false;
  }
}

/** Видеокарта не поднялась — сказать об этом надо сразу и вслух. */
function onFallback() {
  const hint = fastVoiceHint();
  document.getElementById("codeep-voice-caps-note").innerHTML =
    esc(t("fellBack", "Graphics acceleration did not start on this computer, so the slower path is being used. Everything still works, it just takes longer.")) +
    (hint ? `<br>${hint}` : "");
  machineRows();
}

// Вести идут по сотне в секунду, по одной на каждый кусок из сети.
// Глазу хватает десяти, а экран от лишних перерисовок дёргается.
// Последнюю не теряем, а показываем чуть позже: файлы из кеша приходят
// разом, и без этого полоса стояла бы на первом из них.
let shownAt = 0, showLater = 0;
function onLoadProgress(e) {
  clearTimeout(showLater);
  const wait = 100 - (performance.now() - shownAt);
  if (wait > 0) showLater = setTimeout(showLoaded, wait, e.detail);
  else showLoaded(e.detail);
}

function showLoaded({ loaded, total }) {
  shownAt = performance.now();
  voiceProgress(f(t("downloadedOf", "%1$s of %2$s MB"), tenths(loaded / MB), tenths(total / MB)), total ? loaded / total : null);
}

async function pick(id) {
  const box = document.getElementById("codeep-voice-job");
  box.hidden = false;
  box.innerHTML = `<h2>${esc(t("loadingPost", "Loading the post…"))}</h2>`;
  try {
    const data = await api(`codeep-voice/v1/post/${id}`);
    const skipped = [];
    current = { ...data, skipped, blocks: engine.fromHtml(data.html, { captions: SETTINGS.captions === "1", skipped }) };
    showJob();
  } catch (e) {
    box.innerHTML = `<h2>${esc(t("failed", "did not work: %s").replace("%s", ""))}</h2><p class="codeep-voice-note">${esc(e.message)}</p>`;
  }
  // Блок встаёт под списком, и на ноутбуке это ниже края экрана:
  // без прокрутки кажется, что кнопка ничего не сделала.
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function showJob() {
  const box = document.getElementById("codeep-voice-job");
  const est = engine.estimate(current.blocks);

  const line = est.measured
    ? f(esc(t("estimate", "%1$s chunks · about %2$s")), est.chunks, `<strong>${esc(humanTime(est.seconds))}</strong>`)
    : esc(t("estimateSoon", "The estimate appears once the voice is ready, measured on this computer"));

  box.hidden = false;
  box.innerHTML = `
    <h2>${esc(current.title)}</h2>
    <p class="codeep-voice-est">${line}</p>
    ${skippedReport(current.skipped)}
    ${warningFor(est)}
    <div class="codeep-voice-bar" id="codeep-voice-job-bar" hidden><i></i></div>
    <p class="codeep-voice-note codeep-voice-num" id="codeep-voice-job-progress" hidden></p>
    <p>
      <button class="button button-primary" id="codeep-voice-run">${esc(
        ready ? t("voiceIt", "Voice it")
              : t("prepareAndVoice", "Prepare the voice and start"))}</button>
      <button class="button" id="codeep-voice-stop" hidden>${esc(t("stop", "Stop"))}</button>
    </p>
    ${ready || voiceCached || !caps ? "" : `<p class="codeep-voice-note">${esc(f(t("firstTime",
      "First time only: the voice downloads once (%s), then this computer is measured for about a minute. Progress shows here."),
      downloadSize()))}</p>`}
    <div id="codeep-voice-done"></div>
  `;

  document.getElementById("codeep-voice-run").addEventListener("click", run);
  document.getElementById("codeep-voice-stop").addEventListener("click", (ev) => {
    // Отмена срабатывает после текущего куска — это секунды. Молчать
    // всё это время нельзя, иначе кнопка выглядит сломанной.
    ev.currentTarget.disabled = true;
    jobProgress(t("stopping", "stopping, finishing the current chunk…"), null);
    engine.cancel();
  });

  offerContinue(true);

  if (current.audio?.url) {
    document.getElementById("codeep-voice-done").innerHTML =
      `<p class="codeep-voice-note">${esc(describeFile(current.audio))}</p>
       <audio controls src="${esc(current.audio.url)}"></audio>`;
    makeSeekable(document.querySelector("#codeep-voice-done audio"));
  }
}

/**
 * Что не прозвучит. Без отчёта молчание о коде и таблицах неотличимо
 * от поломки, а с ним человек видит правило и может поспорить с ним
 * на форуме, назвав конкретное место.
 */
function skippedReport(skipped) {
  if (!skipped || !skipped.length) return "";
  // Формы слов выбирает wp.i18n по правилам языка сайта: «2 таблицы»,
  // а не «2 таблиц». Строки и почему они не в PHP: skipped.js
  const i18n = window.wp && window.wp.i18n;
  const summary = skippedSummary(skipped, i18n);
  const items = skipped.map(s =>
    `<li><span class="codeep-voice-badge">${esc(kindName(s.kind, i18n))}</span> ${esc(s.text)}</li>`).join("");
  const captions = skipped.some(s => s.kind === "caption") && WPV.settingsUrl
    ? `<p class="codeep-voice-note"><a href="${esc(WPV.settingsUrl)}">${esc(t("captionsOff", "Image captions can be read too: turn them on in Settings."))}</a></p>`
    : "";
  return `<details class="codeep-voice-skipped">
    <summary>${esc(f(t("skipped", "Not read aloud: %s"), summary))}</summary>
    <ul>${items}</ul>
    <p class="codeep-voice-note">${esc(t("skippedWhy", "Code, tables and images are skipped on purpose. If something here should have been read, please tell us on the support forum."))}
      <a href="https://wordpress.org/support/plugin/codeep-voice-for-posts/" target="_blank" rel="noopener">${esc(t("skippedForum", "Support forum"))}</a></p>${captions}
  </details>`;
}

/** «A file already exists: 8 sec, 56 KB» — и то, и другое по факту. */
function describeFile(audio) {
  const parts = [];
  if (audio.seconds) parts.push(exactTime(audio.seconds));
  const size = fileSize(audio.bytes);
  if (size) parts.push(size);
  return parts.length
    ? f(t("alreadyThere", "A file already exists: %s."), parts.join(", "))
    : t("alreadyThereBare", "A file already exists.");
}

/**
 * Разговор о времени зависит от того, сколько его.
 *
 * До пяти минут молчим. До двадцати — предупреждаем и напоминаем, что это
 * разово. Дальше уговаривать потерпеть нечестно: без видеокартой статья
 * может считаться больше часа, и правильный совет — другая машина.
 */
function warningFor(est) {
  if (!est.measured || est.level === "ok") return "";
  const time = `<strong>${esc(humanTime(est.seconds))}</strong>`;

  if (est.level === "long") {
    return `<div class="codeep-voice-warn">${f(esc(t("warnLong",
      "This will take %s. You can switch tabs but do not close this one. You only do it once, and the file stays for good.")), time)}</div>`;
  }

  // heavy: без видеокарты называем, сколько было бы с ней — это и есть совет
  if (est.withGpu) {
    return `<div class="codeep-voice-warn">` +
      f(esc(t("warnHeavy", "This will take %1$s on this computer, because it has no graphics acceleration. On a machine that has it the same post takes about %2$s.")),
        time, `<strong>${esc(humanTime(est.withGpu))}</strong>`) +
      `<br>` + (fastVoiceHint() || esc(t("warnHeavyWhat",
        "Open this admin screen on that machine if you have one. Otherwise start with a short post, so you see the result without waiting an hour."))) +
      `</div>`;
  }
  return `<div class="codeep-voice-warn">${f(esc(t("warnHeavyGpu",
    "This will take %s. It runs once and the file stays for good, but plan for the wait and do not close this tab.")), time)}</div>`;
}

/**
 * Озвучка этой статьи брошена на середине: остановили, закрыли вкладку,
 * упала сеть. Тогда кнопка говорит «Continue», а не «Voice it»: иначе
 * не видно, что начнётся не с начала. С `note` ещё и показывает, сколько
 * уже сделано, это нужно при открытии статьи, а не сразу после остановки.
 */
async function offerContinue(note) {
  const id = current.id;
  let s;
  try {
    s = await engine.jobState(`post-${id}`, current.blocks, SETTINGS.voice);
  } catch { return; } // черновиков нет, значит и продолжать нечего
  const btn = document.getElementById("codeep-voice-run");
  // Кнопка выключена, значит озвучка уже идёт: строку прогресса не трогаем
  if (!btn || btn.disabled || current.id !== id || s.status !== "partial") return;
  btn.textContent = ready ? t("continue", "Continue")
                          : t("prepareAndContinue", "Prepare the voice and continue");
  if (note) {
    jobProgress(f(t("partial", "%1$s of %2$s chunks were done before. Voicing continues from there."),
                  s.done, s.total), s.done / s.total);
  }
}

function jobProgress(text, fraction) {
  const bar = document.getElementById("codeep-voice-job-bar");
  const line = document.getElementById("codeep-voice-job-progress");
  bar.hidden = false; line.hidden = false;
  if (fraction != null) bar.firstElementChild.style.width = (fraction * 100).toFixed(1) + "%";
  line.textContent = text;
}

async function run() {
  let runBtn = document.getElementById("codeep-voice-run");
  let stopBtn = document.getElementById("codeep-voice-stop");
  runBtn.disabled = true;

  // Голос не готов — готовим сами. Заставлять человека помнить про две
  // кнопки в нужном порядке незачем: он хочет озвучить статью.
  if (!ready) {
    jobProgress(t("preparingFirst", "preparing the voice first…"), 0);
    jobWaits = true;
    try {
      await prepare();
    } catch (e) { /* prepare() сам покажет причину */ }
    jobWaits = false;
    // prepare() перерисовывает блок работы — прежние кнопки уже не в дереве
    runBtn = document.getElementById("codeep-voice-run");
    stopBtn = document.getElementById("codeep-voice-stop");
    if (!ready) { runBtn.disabled = false; return; }
    runBtn.disabled = true;
    runBtn.textContent = t("voiceIt", "Voice it");
  }

  stopBtn.hidden = false;
  stopBtn.disabled = false;
  jobProgress(t("starting", "starting…"), 0);
  const startedAt = performance.now();

  const onProgress = (e) => {
    const { index, total, remainingMs } = e.detail;
    jobProgress(f(t("chunkOf", "chunk %1$s of %2$s · about %3$s left"),
                  index + 1, total, humanTime(remainingMs / 1000)), (index + 1) / total);
  };
  const onEncode = (e) => jobProgress(f(t("encoding", "encoding MP3… %s%%"), Math.round(e.detail.fraction * 100)), 1);

  // Хранилище черновиков недоступно: озвучка идёт, но закрыть вкладку нельзя
  const onNoResume = () => {
    const warn = document.createElement("div");
    warn.className = "codeep-voice-warn";
    warn.textContent = t("noResume", "This browser does not let the plugin save progress, so closing this tab would start the post over. Leave it open until it finishes.");
    document.getElementById("codeep-voice-job-progress").after(warn);
  };

  engine.addEventListener("progress", onProgress);
  engine.addEventListener("encodeProgress", onEncode);
  engine.addEventListener("noResume", onNoResume);

  try {
    const res = await engine.synthesize(current.blocks, { id: `post-${current.id}`, voice: SETTINGS.voice });

    jobProgress(f(t("encoding", "encoding MP3… %s%%"), 0), 1);
    const published = await engine.publish({
      pcm: res.pcm,
      sampleRate: res.sampleRate,
      id: `post-${current.id}`,
      title: current.title,
      postId: current.id,
      nonce: WPV.nonce,
      root: WPV.root.replace(/\/$/, ""),
      voice: SETTINGS.voice,
      hash: engine.hashOf(current.blocks),
    });

    jobProgress(t("done", "done"), 1);
    document.getElementById("codeep-voice-done").innerHTML = `
      <p class="codeep-voice-ok">${esc(f(t("inLibrary", "In the media library: %1$s · took %2$s"),
        fileName(current.title), exactTime((performance.now() - startedAt) / 1000)))}</p>
      <audio controls src="${esc(published.url)}"></audio>`;
    makeSeekable(document.querySelector("#codeep-voice-done audio"));

    await refresh();
  } catch (e) {
    jobProgress(e.cancelled
      ? t("stopped", "stopped, what is done is saved, press again to continue")
      : failure(e), null);
  } finally {
    engine.removeEventListener("progress", onProgress);
    engine.removeEventListener("encodeProgress", onEncode);
    engine.removeEventListener("noResume", onNoResume);
    runBtn.disabled = false;
    stopBtn.hidden = true;
    offerContinue(false);
  }
}

async function refresh() {
  const data = await api("codeep-voice/v1/posts", { params: { per_page: 50 } });
  posts = data.items || [];
  renderList();
}

// ── Старт ─────────────────────────────────────────────────────────────────

// Отзыв открывается в новой вкладке, а здесь просьба должна исчезнуть
// сразу, не дожидаясь перезагрузки. Прячем, а не удаляем: ссылка,
// вынутая из документа, никуда уже не переходит.
document.querySelector(".codeep-voice-review a[target]")?.addEventListener("click", (e) => {
  e.currentTarget.closest(".codeep-voice-review").style.display = "none";
});

(async function start() {
  if (!WPV.root) {
    app.innerHTML = `<div class="notice notice-error"><p>${esc(t("noSettings", "The plugin did not pass its settings. Reload the page."))}</p></div>`;
    return;
  }
  shell();
  document.getElementById("codeep-voice-prepare").addEventListener("click", prepare);

  try {
    await machine();
    await refresh();
  } catch (e) {
    app.insertAdjacentHTML("afterbegin",
      `<div class="notice notice-error"><p>${esc(e.message)}</p></div>`);
  }
})();
