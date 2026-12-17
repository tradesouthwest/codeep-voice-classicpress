// Синтез в Worker. В главном потоке его держать нельзя: на WASM вкладка
// перестаёт отвечать целиком — проверено, стенд dtypes.html именно так и висел.

import { encodeMp3 } from "./mp3.js?ver=0.6.3";
import { installAll } from "./polyfills.js?ver=0.6.3";

// До импорта библиотеки: она пользуется этим уже при загрузке
const patched = installAll();

let tts = null;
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
    if (msg.type === "load")   return await loadWithFallback(msg);
    if (msg.type === "synth")  return await synth(msg);
    if (msg.type === "encode") return await encode(msg);
    if (msg.type === "cancel") { cancelled = true; return; }
  } catch (err) {
    post({ type: "error", message: String(err?.message || err) });
  }
};

async function load({ modelId, dtype, device, libUrl, wasmBase }) {
  const key = `${modelId}|${dtype}|${device}`;
  if (loadedKey === key && tts) return post({ type: "loaded", ms: 0, cached: true });

  const t0 = performance.now();
  if (patched.length) post({ type: "polyfilled", what: patched });

  const { KokoroTTS, env } = await import(libUrl);

  // Без этой строки transformers.js уходит за .wasm рантайма на jsDelivr,
  // и обещание «работает офлайн» превращается в неправду.
  //
  // Именно env.wasmPaths, а не env.backends.onnx.wasm.wasmPaths: kokoro-js
  // экспортирует не объект transformers, а обёртку ровно с этим свойством.
  // Через backends присваивание уходит в никуда и молча ничего не делает.
  // wasmBase === null означает «пусть библиотека берёт свой рантайм сама».
  // Так работает публичная страница проверки: правила каталога на неё
  // не распространяются, а тридцать мегабайт на лендинге ни к чему.
  if (env && wasmBase !== null) {
    // Явная пара «загрузчик и рантайм», а не общий префикс: иначе библиотека
    // сама допишет имя с расширением .mjs, а оно на многих серверах отдаётся
    // как octet-stream, и импорт модуля падает.
    //
    // Имя одно на оба устройства. Раньше их было два: лёгкая сборка под WASM,
    // `jsep` под WebGPU. С 07.10.2026 в плагине только `jsep` — она считает
    // и то, и другое, а две не помещались в предел каталога рядом
    // с фонемизатором для Piper. Подробности — tools/build-vendor.mjs.
    const base = wasmBase || new URL("../../wasm/", import.meta.url).href;
    const name = "ort-wasm-simd-threaded.jsep";
    // Версия — из адреса воркера: иначе после обновления рантайм из кеша
    const ver = wasmBase ? "" : new URL(import.meta.url).search;
    env.wasmPaths = { mjs: `${base}${name}.loader.js${ver}`, wasm: `${base}${name}.wasm${ver}` };
  }

  tts = await KokoroTTS.from_pretrained(modelId, {
    dtype, device,
    progress_callback: (p) => {
      if (p?.status === "progress" && p.total) {
        post({ type: "loadProgress", file: p.file, loaded: p.loaded, total: p.total });
      }
    },
  });

  loadedKey = key;
  post({ type: "loaded", ms: performance.now() - t0, cached: false, voices: voiceNames() });
}

/**
 * Запуск с запасным путём.
 *
 * WebGPU может не подняться по причинам, которых мы не контролируем:
 * Safari, драйвер, оборванная загрузка рантайма. Падать в этом случае
 * нельзя — на WASM всё работает, просто медленнее. Лучше медленно,
 * чем «no available backend found» в лицо человеку.
 */
async function loadWithFallback(msg) {
  try {
    return await load(msg);
  } catch (err) {
    if (msg.device !== "webgpu") throw err;

    post({
      type: "fallback",
      from: "webgpu", to: "wasm",
      reason: String(err && err.message || err).slice(0, 200),
    });

    // q8 — единственная квантизация, которая на WASM и звучит верно,
    // и не весит лишнего. См. doc/validation.md, замер 1б.
    tts = null;
    loadedKey = null;
    return await load({ ...msg, device: "wasm", dtype: "q8" });
  }
}

// Кодирование здесь же, а не в главном потоке: пять минут речи это
// несколько секунд чистого JS, и вкладка бы заметно подвисла.
async function encode({ pcm, sampleRate, bitrate }) {
  const t0 = performance.now();
  const blob = await encodeMp3(pcm, sampleRate, {
    bitrate,
    onProgress: (f) => post({ type: "encodeProgress", fraction: f }),
  });
  post({ type: "encoded", blob, bytes: blob.size, ms: performance.now() - t0 });
}

function voiceNames() {
  try { return Object.keys(tts.voices || {}); } catch { return []; }
}

async function synth({ chunks, voice, startAt = 0 }) {
  if (!tts) throw new Error("the model is not loaded");
  cancelled = false;

  const t0 = performance.now();

  for (let i = startAt; i < chunks.length; i++) {
    await breathe();
    if (cancelled) return post({ type: "cancelled", at: i });

    const chunk = chunks[i];
    const audio = await tts.generate(chunk.text, { voice });
    const sr = audio.sampling_rate || 24000;
    const pcm = audio.audio instanceof Float32Array ? audio.audio : new Float32Array(audio.audio);

    // Пауза приклеивается к куску здесь, а не при сшивке: тогда докачка
    // после закрытия вкладки даёт побайтово тот же файл, что непрерывный прогон.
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
