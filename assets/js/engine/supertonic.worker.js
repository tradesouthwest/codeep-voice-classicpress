// Синтез на Supertonic 3. Протокол сообщений тот же, что у synth.worker.js
// и piper.worker.js: движок выбирает воркер через `workerUrl` и дальше
// не знает, с кем говорит.
//
// Чем Supertonic отличается от двух других:
//
//   1. Фонемизатор не нужен: модель читает буквы. Словарей ударений в плагине
//      поэтому нет вовсе.
//   2. Моделей четыре, и работают они по очереди: длительность, текст,
//      восемь шагов очистки шума, звук.
//   3. Видеокарта нужна только двум тяжёлым. Две лёгкие принимают int64,
//      с которым у WebGPU в onnxruntime-web плохо, и считаются за сотую
//      долю секунды на процессоре.
//
// Замер 25.11.2026, Chrome, M4: видеокарта — 9 секунд речи за 0,6 с,
// процессор в один поток — 13,5 секунды за 9,5.

import { encodeMp3 } from "./mp3.js?ver=0.6.3";
import { installAll } from "./polyfills.js?ver=0.6.3";
import { prepareText, idsFor, latentShape, noise } from "./supertonic.js?ver=0.6.3";

const patched = installAll();

/** Шагов очистки и ускорение речи — как у авторов по умолчанию. */
const STEPS = 8;
const SPEED = 1.05;

let ort = null;
let models = null;      // { duration, text, vector, vocoder, config, indexer }
let style = null;       // { ttl, dp }
let lang = "en";
let loadedKey = null;
let cancelled = false;

const post = (msg, transfer) => self.postMessage(msg, transfer || []);

/** Отдать ход очереди, чтобы «cancel» дошёл посреди статьи. */
const breathe = () => new Promise((r) => setTimeout(r, 0));

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === "load")   return await loadWithFallback(msg);
    if (msg.type === "synth")  return await synth(msg);
    if (msg.type === "encode") return await encode(msg);
    if (msg.type === "cancel") { cancelled = true; return; }
  } catch (err) {
    post({ type: "error", message: String(err?.message || err) });
  }
};

/** Видеокарта не поднялась — считаем на процессоре. Медленно, но работает. */
async function loadWithFallback(msg) {
  try {
    return await load(msg);
  } catch (err) {
    if (msg.device !== "webgpu") throw err;
    post({ type: "fallback", from: "webgpu", to: "wasm", reason: String(err?.message || err).slice(0, 200) });
    await release();
    return await load({ ...msg, device: "wasm" });
  }
}

/**
 * Загрузка. `modelId` — полный адрес самого тяжёлого файла: по нему экран
 * узнаёт, лежит ли голос в кеше. Остальные файлы лежат рядом, стили голосов —
 * в соседней папке, так разложен репозиторий авторов.
 */
async function load(msg) {
  const { modelId, libUrl, wasmBase, device, downloadBytes, voiceStyle } = msg;
  const key = `${modelId}|${device}|${voiceStyle}|${msg.lang}`;
  if (loadedKey === key && models) return post({ type: "loaded", ms: 0, cached: true, voices: [voiceStyle] });

  const t0 = performance.now();
  if (patched.length) post({ type: "polyfilled", what: patched });
  await release();

  ort = ort || await import(libUrl);
  // Явная пара «загрузчик и рантайм», та же причина, что в synth.worker.js
  if (wasmBase !== null) {
    const base = wasmBase || new URL("../../wasm/", import.meta.url).href;
    const name = "ort-wasm-simd-threaded.jsep";
    // Версия — из адреса воркера: иначе после обновления рантайм из кеша
    const ver = wasmBase ? "" : new URL(import.meta.url).search;
    ort.env.wasm.wasmPaths = { mjs: `${base}${name}.loader.js${ver}`, wasm: `${base}${name}.wasm${ver}` };
  }
  ort.env.wasm.numThreads = 1;     // в админке нет COOP и COEP, см. piper.worker.js
  ort.env.logLevel = "error";      // иначе про каждую модель две строки в консоль

  const onnx = modelId.slice(0, modelId.lastIndexOf("/") + 1);
  const styles = new URL("../voice_styles/", onnx).href;
  const meter = progressMeter(downloadBytes);

  const config = await json(`${onnx}tts.json`, meter);
  const indexer = await json(`${onnx}unicode_indexer.json`, meter);
  const raw = await json(`${styles}${voiceStyle}.json`, meter);

  const cpu = ["wasm"];
  const heavy = device === "webgpu" ? ["webgpu", "wasm"] : cpu;
  // По одной: скачать, отдать рантайму, забыть. Все четыре разом заняли бы
  // вдвое больше памяти, чем нужно.
  const open = async (file, providers) =>
    ort.InferenceSession.create(await weights(onnx + file, meter), { executionProviders: providers });

  const next = {};
  next.duration = await open("duration_predictor.onnx", cpu);
  next.text = await open("text_encoder.onnx", cpu);
  next.vector = await open("vector_estimator.onnx", heavy);
  next.vocoder = await open("vocoder.onnx", heavy);

  models = { ...next, config, indexer };
  style = { ttl: styleTensor(raw.style_ttl), dp: styleTensor(raw.style_dp) };
  lang = msg.lang || "en";
  loadedKey = key;

  post({ type: "loaded", ms: performance.now() - t0, cached: false, voices: [voiceStyle],
         sampleRate: config.ae.sample_rate });
}

async function release() {
  if (!models) return;
  for (const k of ["duration", "text", "vector", "vocoder"]) {
    try { await models[k]?.release(); } catch { /* уже отпущена */ }
  }
  models = null;
  loadedKey = null;
}

const styleTensor = (s) => new ort.Tensor("float32", Float32Array.from(s.data.flat(Infinity)), s.dims);

/**
 * Общий счётчик на все файлы: человек видит одну полосу, а не семь.
 * Имя одно на всё — движок складывает по именам, а сумма здесь уже готова.
 */
function progressMeter(total) {
  let done = 0;
  return (bytes) => {
    done += bytes;
    post({ type: "loadProgress", file: "voice", loaded: total ? Math.min(done, total) : done, total: total || 0 });
  };
}

/** Тот же кеш, что у голосов Piper, и по той же причине, см. piper.worker.js. */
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

async function json(url, meter) {
  const hit = await fromCache(url);
  let text;
  if (hit) {
    text = await hit.text();
  } else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the voice settings did not load (HTTP ${res.status})`);
    text = await res.text();
    await toCache(url, text, "application/json");
  }
  meter(text.length, url);
  return JSON.parse(text);
}

async function weights(url, meter) {
  const hit = await fromCache(url);
  if (hit) {
    const buf = new Uint8Array(await hit.arrayBuffer());
    meter(buf.length, url);
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the voice did not load (HTTP ${res.status})`);

  // Размер известен — пишем сразу на место. Список кусков со склейкой
  // держал бы в памяти две копии файла на четверть гигабайта.
  const size = Number(res.headers.get("content-length")) || 0;
  let out;
  if (res.body && size) {
    out = new Uint8Array(size);
    let at = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // Сжатый по дороге ответ длиннее, чем объявлено: растём, а не падаем
      if (at + value.length > out.length) {
        const bigger = new Uint8Array(Math.max(out.length * 2, at + value.length));
        bigger.set(out.subarray(0, at));
        out = bigger;
      }
      out.set(value, at);
      at += value.length;
      meter(value.length, url);
    }
    if (at < size) throw new Error("network error: the voice file was cut short");
    if (at !== out.length) out = out.slice(0, at);
  } else {
    out = new Uint8Array(await res.arrayBuffer());
    meter(out.length, url);
  }
  await toCache(url, out, "application/octet-stream");
  return out;
}

const floats = (data, dims) => new ort.Tensor("float32", data, dims);

/** Один кусок текста в звук. */
async function speak(text) {
  const prepared = prepareText(text, lang);
  if (!prepared) return new Float32Array(0);
  const ids = idsFor(prepared, models.indexer);
  const n = ids.length;
  const textIds = new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, n]);
  const textMask = floats(new Float32Array(n).fill(1), [1, 1, n]);

  const seconds = (await models.duration.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask }))
    .duration.data[0] / SPEED;
  const textEmb = (await models.text.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask })).text_emb;

  const { wavLength, dim, length } = latentShape(seconds, models.config);
  const dims = [1, dim, length];
  const latentMask = floats(new Float32Array(length).fill(1), [1, 1, length]);
  const total = floats(Float32Array.from([STEPS]), [1]);

  let latent = noise(dim * length);
  for (let i = 0; i < STEPS; i++) {
    const out = await models.vector.run({
      noisy_latent: floats(latent, dims),
      text_emb: textEmb,
      style_ttl: style.ttl,
      latent_mask: latentMask,
      text_mask: textMask,
      current_step: floats(Float32Array.from([i]), [1]),
      total_step: total,
    });
    latent = Float32Array.from(out.denoised_latent.data);
    await breathe();
    if (cancelled) return null;
  }
  const wav = (await models.vocoder.run({ latent: floats(latent, dims) })).wav_tts.data;
  return Float32Array.from(wav.subarray(0, Math.min(wavLength, wav.length)));
}

async function synth({ chunks, startAt = 0 }) {
  if (!models) throw new Error("the voice is not loaded");
  cancelled = false;
  const sr = models.config.ae.sample_rate;
  const t0 = performance.now();

  for (let i = startAt; i < chunks.length; i++) {
    await breathe();
    if (cancelled) return post({ type: "cancelled", at: i });

    const chunk = chunks[i];
    const pcm = await speak(chunk.text);
    if (pcm === null) return post({ type: "cancelled", at: i });

    // Пауза приклеивается к куску здесь, а не при сшивке, см. synth.worker.js
    const silence = Math.round(sr * (chunk.pauseMs || 0) / 1000);
    const piece = new Float32Array(pcm.length + silence);
    piece.set(pcm, 0);

    post({
      type: "chunkDone", index: i, total: chunks.length, sampleRate: sr,
      elapsedMs: performance.now() - t0, pcm: piece,
    }, [piece.buffer]);
  }
  post({ type: "done", totalMs: performance.now() - t0, chunks: chunks.length });
}

async function encode({ pcm, sampleRate, bitrate }) {
  const t0 = performance.now();
  const blob = await encodeMp3(pcm, sampleRate, {
    bitrate,
    onProgress: (f) => post({ type: "encodeProgress", fraction: f }),
  });
  post({ type: "encoded", blob, bytes: blob.size, ms: performance.now() - t0 });
}
