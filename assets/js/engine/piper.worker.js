// Синтез на Piper. Тот же протокол сообщений, что у synth.worker.js,
// и это не совпадение: движок выбирает воркер через `workerUrl`, а дальше
// не знает, с кем разговаривает. Поэтому любое сообщение, которое умеет
// один, обязан уметь другой — load, synth, encode, cancel наружу,
// loaded, loadProgress, chunkDone, done, cancelled, encoded,
// encodeProgress, error внутрь.
//
// Чем Piper отличается от Kokoro по сути:
//
//   1. Модель принимает не текст, а номера фонем espeak-ng. Поэтому здесь
//      есть фонемизатор, а у Kokoro он спрятан внутри её библиотеки.
//   2. Квантизации нет: один файл на голос, 63,2 МБ, и выбирать нечего.
//   3. Видеокарта не используется вовсе. У WebGPU в onnxruntime-web нет
//      ядра `GatherND` для int64, а номера фонем приходят именно так:
//      «Unsupported data type: 7». Это отсутствующее ядро рантайма,
//      обойти нечем. И не нужно — на WASM Piper быстрее, чем Kokoro
//      на видеокарте (doc/validation.md, замер Piper).
//
// Из третьего следует, что здесь нет ни сторожа зависания, ни отката
// с WebGPU на WASM, ни разговора про dtype. Нечему зависать.

import { encodeMp3 } from "./mp3.js?ver=0.6.3";
import { idsFor, phonemesOf } from "./phonemes.js?ver=0.6.3";
import { installAll } from "./polyfills.js?ver=0.6.3";

const patched = installAll();

let ort = null;
let phonemize = null;
let session = null;
let config = null;
let loadedKey = null;
let cancelled = false;

const post = (msg, transfer) => self.postMessage(msg, transfer || []);

/**
 * Отдать ход очереди сообщений. На процессоре расчёт куска не отпускает
 * поток: его await разрешается микрозадачей, и «cancel» от экрана ждал бы
 * в очереди до конца всей статьи. Stop тогда не останавливал ничего.
 * На видеокарте это пряталось: ожидание GPU само пропускает сообщения.
 */
const breathe = () => new Promise((r) => setTimeout(r, 0));

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === "load")   return await load(msg);
    if (msg.type === "synth")  return await synth(msg);
    if (msg.type === "encode") return await encode(msg);
    if (msg.type === "cancel") { cancelled = true; return; }
  } catch (err) {
    post({ type: "error", message: String(err?.message || err) });
  }
};

/**
 * Загрузка голоса.
 *
 * `modelId` здесь — не имя репозитория на Hugging Face, как у Kokoro,
 * а полный адрес файла весов. Настройки лежат рядом под тем же именем
 * с `.json` на конце: так их раскладывает сам `rhasspy/piper-voices`,
 * и выдумывать своё соглашение незачем.
 */
async function load({ modelId, libUrl, wasmBase, phonemizerUrl }) {
  if (loadedKey === modelId && session) {
    return post({ type: "loaded", ms: 0, cached: true, voices: [voiceName(modelId)] });
  }

  const t0 = performance.now();
  if (patched.length) post({ type: "polyfilled", what: patched });

  ort = ort || await import(libUrl);
  ({ phonemize } = await import(phonemizerUrl));

  // Явная пара «загрузчик и рантайм», та же причина, что в synth.worker.js:
  // по общему префиксу рантайм допишет имя с расширением .mjs, а оно
  // на многих серверах отдаётся как octet-stream и не импортируется.
  if (wasmBase !== null) {
    const base = wasmBase || new URL("../../wasm/", import.meta.url).href;
    const name = "ort-wasm-simd-threaded.jsep";
    // Версия — из адреса воркера: иначе после обновления рантайм из кеша
    const ver = wasmBase ? "" : new URL(import.meta.url).search;
    ort.env.wasm.wasmPaths = { mjs: `${base}${name}.loader.js${ver}`, wasm: `${base}${name}.wasm${ver}` };
  }
  // Один поток: в админке WordPress нет заголовков COOP и COEP, значит
  // SharedArrayBuffer недоступен. Просить больше потоков, чем дадут,
  // значит получить предупреждение в консоли и те же числа.
  ort.env.wasm.numThreads = 1;

  config = await fetchJson(`${modelId}.json`);

  // Качаем сами, а не отдаём адрес рантайму: иначе не из чего считать
  // продвижение, а голос весит 63 МБ и молчать всё это время нельзя.
  const weights = await fetchWithProgress(modelId);

  // Прежний голос отпускаем до создания нового. Иначе каждая смена голоса
  // в библиотеке Pro оставляла бы в памяти вкладки ещё одну модель.
  if (session) {
    try { await session.release(); } catch { /* уже отпущена */ }
    session = null;
    loadedKey = null;
  }
  session = await ort.InferenceSession.create(weights, { executionProviders: ["wasm"] });
  loadedKey = modelId;

  post({
    type: "loaded",
    ms: performance.now() - t0,
    cached: false,
    voices: [voiceName(modelId)],
    sampleRate: config.audio?.sample_rate ?? 22050,
  });
}

function voiceName(modelId) {
  return modelId.split("/").pop().replace(/\.onnx$/, "");
}

/**
 * Свой кеш для голосов Piper.
 *
 * Kokoro кладёт в постоянный кеш сама библиотека. Piper качаем мы, обычным
 * fetch, и без этого кеша голос держался бы только в HTTP-кеше браузера,
 * который вычищается когда угодно и не обещает работы без сети. А на экране
 * написано «Downloaded once… works offline», и это должно быть правдой.
 *
 * В кеш попадает только докачанный целиком файл. Не хватило места — голос
 * всё равно работает, просто в следующий раз скачается снова.
 */
const VOICE_CACHE = "codeep-voice-voices";

async function fromCache(url) {
  if (typeof caches === "undefined") return null;
  try { return (await (await caches.open(VOICE_CACHE)).match(url)) || null; } catch { return null; }
}

async function toCache(url, body, type) {
  if (typeof caches === "undefined") return;
  try {
    await (await caches.open(VOICE_CACHE)).put(url, new Response(body, { headers: { "Content-Type": type } }));
  } catch { /* нет места: скачается снова в следующий раз */ }
}

async function fetchJson(url) {
  const hit = await fromCache(url);
  if (hit) return hit.json();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the voice settings did not load (HTTP ${res.status})`);
  const text = await res.text();
  await toCache(url, text, "application/json");
  return JSON.parse(text);
}

/**
 * Загрузка с продвижением.
 *
 * `Content-Length` может не прийти — тогда total остаётся нулём, и экран
 * покажет «качается» без доли. Это лучше, чем врать долей от выдуманного
 * размера: человек ждёт 63 МБ и имеет право видеть правду или ничего.
 */
async function fetchWithProgress(url) {
  const hit = await fromCache(url);
  if (hit) {
    const buf = new Uint8Array(await hit.arrayBuffer());
    post({ type: "loadProgress", file: url, loaded: buf.length, total: buf.length });
    return buf;
  }
  const out = await download(url);
  await toCache(url, out, "application/octet-stream");
  return out;
}

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the voice did not load (HTTP ${res.status})`);

  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body) return await res.arrayBuffer();

  const reader = res.body.getReader();
  const parts = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    post({ type: "loadProgress", file: url, loaded, total });
  }

  const out = new Uint8Array(loaded);
  let off = 0;
  for (const part of parts) { out.set(part, off); off += part.length; }
  return out;
}

async function synth({ chunks, startAt = 0 }) {
  if (!session) throw new Error("the voice is not loaded");
  cancelled = false;

  const sr = config.audio?.sample_rate ?? 22050;
  const inf = config.inference || {};
  const scales = Float32Array.from([
    inf.noise_scale ?? 0.667,
    inf.length_scale ?? 1,
    inf.noise_w ?? 0.8,
  ]);
  const espeakVoice = config.espeak?.voice || "en-us";

  const t0 = performance.now();

  for (let i = startAt; i < chunks.length; i++) {
    await breathe();
    if (cancelled) return post({ type: "cancelled", at: i });

    const chunk = chunks[i];
    const ids = idsFor(await phonemesOf(chunk.text, espeakVoice, phonemize), config);

    const feeds = {
      input: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor("float32", scales, [3]),
    };
    // Многоголосые модели ждут ещё и номер говорящего. У большинства
    // голосов Piper его нет, поэтому спрашиваем саму сессию.
    if (session.inputNames.includes("sid")) {
      feeds.sid = new ort.Tensor("int64", BigInt64Array.from([0n]), [1]);
    }

    const out = await session.run(feeds);
    const raw = out[session.outputNames[0]].data;
    const pcm = raw instanceof Float32Array ? raw : Float32Array.from(raw);

    // Пауза приклеивается к куску здесь, а не при сшивке: тогда докачка
    // после закрытия вкладки даёт побайтово тот же файл, что непрерывный
    // прогон. Один в один с synth.worker.js, и ломать это нельзя.
    const silence = Math.round(sr * (chunk.pauseMs || 0) / 1000);
    const piece = new Float32Array(pcm.length + silence);
    piece.set(pcm, 0);

    post({
      type: "chunkDone",
      index: i,
      total: chunks.length,
      sampleRate: sr,
      elapsedMs: performance.now() - t0,
      pcm: piece,
    }, [piece.buffer]);
  }

  post({ type: "done", totalMs: performance.now() - t0, chunks: chunks.length });
}

// Кодирование здесь же и тем же кодом, что у Kokoro: mp3 от движка
// не зависит, а две копии разошлись бы на первой же правке битрейта.
async function encode({ pcm, sampleRate, bitrate }) {
  const t0 = performance.now();
  const blob = await encodeMp3(pcm, sampleRate, {
    bitrate,
    onProgress: (f) => post({ type: "encodeProgress", fraction: f }),
  });
  post({ type: "encoded", blob, bytes: blob.size, ms: performance.now() - t0 });
}
