// Хеш исходного текста.
//
// Две работы сразу: опознать незаконченную озвучку при возврате в админку
// и поймать правку статьи. По doc/tz.md шаг 6 — правка делает аудио
// «устаревшим», но старый файл не удаляется, пока не сделан новый.
//
// Правка одних пробелов хешем не считается: перенос строки в редакторе
// не повод пересчитывать двадцать минут работы.

/** Приводит блоки к виду, в котором пробелы и пустые блоки не значат ничего. */
export function canonical(blocks) {
  return blocks
    .map(b => `${b.type || "p"}:${String(b.text ?? "").replace(/\s+/g, " ").trim()}`)
    .filter(line => !/^[a-z]+:$/.test(line))
    .join("\n");
}

/**
 * FNV-1a, 64 бита двумя словами по 32. Криптография здесь не нужна —
 * нужна устойчивость и одинаковый результат в браузере и в тестах.
 */
export function hashText(text) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c; h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + i; h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** Хеш статьи: по нему решается «то же самое» или «устарело». */
export function hashBlocks(blocks) {
  return hashText(canonical(blocks));
}
