// Supertonic 3: подготовка текста и размеры.
//
// Всё, что можно проверить без модели, лежит здесь, а не в воркере.
// Порядок чистки повторяет пример авторов (github.com/supertone-inc/supertonic,
// код под MIT): модель училась на тексте, подготовленном именно так.

/** Языки, которые модель читает. Для остальных у неё есть «na». */
export const LANGS = new Set(["en", "ko", "ja", "ar", "bg", "cs", "da", "de", "el", "es", "et", "fi",
  "fr", "hi", "hr", "hu", "id", "it", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv",
  "tr", "uk", "vi"]);

const SWAP = { "–": "-", "‑": "-", "—": "-", "_": " ", "“": '"', "”": '"', "‘": "'", "’": "'", "´": "'",
  "`": "'", "[": " ", "]": " ", "|": " ", "/": " ", "#": " ", "→": " ", "←": " ",
  // Угловые скобки модель понимает как теги: <ru>, <laugh>. Текст статьи
  // не должен уметь ими управлять.
  "<": " ", ">": " " };

/** Текст в том виде, в котором его ждёт модель, вместе с тегом языка. */
export function prepareText(text, lang) {
  let s = String(text ?? "").normalize("NFKD");
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");
  s = [...s].map((c) => SWAP[c] ?? c).join("");
  s = s.replace(/[♥☆♡©\\]/g, "");
  s = s.replace(/ ([,.!?;:'])/g, "$1");
  s = s.replace(/(["'])\1+/g, "$1");
  s = s.replace(/\s+/g, " ").trim();
  if (!/[\p{L}\p{N}]/u.test(s)) return "";
  // Без знака в конце модель не знает, что фраза кончилась, и тянет её
  if (!/[.!?;:,'")\]}…»]$/.test(s)) s += ".";
  const tag = LANGS.has(lang) ? lang : "na";
  return `<${tag}>${s}</${tag}>`;
}

/**
 * Номера символов. Незнакомый символ (-1) выбрасываем: для модели -1
 * это последняя строка её таблицы, то есть чужой звук вместо пропуска.
 */
export function idsFor(prepared, indexer) {
  const ids = [];
  for (const c of prepared) {
    const id = indexer[c.codePointAt(0)];
    if (Number.isInteger(id) && id >= 0) ids.push(id);
  }
  return ids;
}

/** Размеры шума и длина звука по предсказанной длительности. */
export function latentShape(seconds, config) {
  const wavLength = Math.max(1, Math.floor(seconds * config.ae.sample_rate));
  const step = config.ae.base_chunk_size * config.ttl.chunk_compress_factor;
  return {
    wavLength,
    dim: config.ttl.latent_dim * config.ttl.chunk_compress_factor,
    length: Math.floor((wavLength + step - 1) / step),
  };
}

/** Нормальный шум, преобразование Бокса — Мюллера. */
export function noise(size, random = Math.random) {
  const out = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const u = Math.max(1e-4, random());
    out[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
  }
  return out;
}
