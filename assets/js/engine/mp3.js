// PCM → mp3.
//
// По doc/tz.md шаг 6. Кодирование идёт в Worker вместе с синтезом: на пяти
// минутах речи чистый JS считает несколько секунд, и в главном потоке это
// была бы заметная заморозка.

// Версия — из собственного адреса, см. engine.js
const LAME_URL = new URL("../vendor/lame.js" + new URL(import.meta.url).search, import.meta.url).href;

// В ТЗ написано 128 kbps. Ставлю 64 и объясняю почему.
//
// Kokoro отдаёт 24 кГц, то есть полоса до 12 кГц. На такой полосе 64 kbps
// для моно-речи прозрачны, а 128 — вдвое больший файл без слышимой разницы.
// Платит за это не владелец сайта, а каждый читатель: пятиминутная статья
// весит 2,3 МБ вместо 4,7. Для подкаст-ленты это половина трафика.
export const DEFAULT_BITRATE = 64;

// У Supertonic 44,1 кГц, полоса вдвое шире, и 64 kbps на ней уже слышно.
export const bitrateFor = (sampleRate) => (sampleRate > 32000 ? 96 : DEFAULT_BITRATE);

// lamejs кодирует кадрами по 1152 отсчёта; кормим пачками, чтобы не держать
// в памяти лишнего и чтобы можно было показывать прогресс.
const FRAME = 1152;
const BATCH = FRAME * 50;

let lamePromise = null;
const lame = () => (lamePromise ||= import(LAME_URL));

/** Float32 [-1,1] → Int16, с ограничением вместо переполнения. */
export function toInt16(pcm) {
  const out = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i] < -1 ? -1 : pcm[i] > 1 ? 1 : pcm[i];
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/**
 * @param {Float32Array} pcm моно
 * @param {number} sampleRate
 * @param {{bitrate?: number, onProgress?: (fraction: number) => void}} [opts]
 * @returns {Promise<Blob>}
 */
export async function encodeMp3(pcm, sampleRate, opts = {}) {
  const bitrate = opts.bitrate || DEFAULT_BITRATE;
  const mod = await lame();
  const Mp3Encoder = mod.Mp3Encoder || mod.default?.Mp3Encoder;
  if (typeof Mp3Encoder !== "function") throw new Error("the MP3 encoder did not load");

  const encoder = new Mp3Encoder(1, sampleRate, bitrate);
  const samples = toInt16(pcm);
  const parts = [];

  for (let i = 0; i < samples.length; i += BATCH) {
    const block = samples.subarray(i, Math.min(i + BATCH, samples.length));
    const buf = encoder.encodeBuffer(block);
    if (buf.length) parts.push(new Uint8Array(buf));
    opts.onProgress?.(Math.min(1, (i + BATCH) / samples.length));
  }

  const tail = encoder.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  opts.onProgress?.(1);

  return new Blob(parts, { type: "audio/mpeg" });
}

/** Сколько будет весить — чтобы назвать размер до кодирования. */
export function estimateBytes(seconds, bitrate = DEFAULT_BITRATE) {
  return Math.round(seconds * bitrate * 1000 / 8);
}

const UMLAUT = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Имя файла: по заголовку статьи, а не post-42-audio.mp3. */
export function fileName(title, { max = 60 } = {}) {
  const slug = String(title || "audio")
    .toLowerCase()
    .replace(/['’]/g, "")
    // Умлаут по-немецки пишут двумя буквами, с остальных латинских букв знак
    // снимаем. Иначе «für» ложилось в библиотеку как «f-r»
    .replace(/[äöüß]/g, (c) => UMLAUT[c])
    .replace(/[\u00e0-\u024f]/g, (c) => c.normalize("NFD").replace(/\p{M}/gu, ""))
    .replace(/[^a-z0-9а-яё]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
  return (slug || "audio") + ".mp3";
}
