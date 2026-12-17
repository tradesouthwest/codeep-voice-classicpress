// Фонемы espeak-ng → номера, которые понимает модель Piper.
//
// Порядок действий повторяет сам Piper (src/piper/phonemize_espeak.py):
// убрать переключатели языка, разложить по NFD, склеить дифтонги. Модели
// учились ровно на такой последовательности, и любой пропущенный шаг
// слышно: вместо фонемы приходит чужой номер или не приходит никакого.

/**
 * Переключатели языка: «pɭaɡʲˈin (en)wˈɜːd pɹˈɛs(ru)».
 *
 * espeak-ng вставляет их вокруг слова на чужом языке, а в русской статье
 * про сайты такое слово есть почти в каждом абзаце. Скобки и буквы внутри
 * них в алфавите Piper есть, поэтому без чистки голос произносит их вслух.
 */
export function stripLanguageSwitches(phonemes) {
  return String(phonemes ?? "").replace(/\([^)]+\)/g, "");
}

/**
 * Текст → фразы со знаком препинания в конце.
 *
 * espeak-ng отдаёт фонемы без знаков, а модели Piper учились со знаками:
 * на запятой они делают паузу, на вопросе поднимают тон. Без знаков речь
 * слипается в одну фразу и слова на стыках теряются. Замер 25.11.2026,
 * 24 русских абзаца, распознавание Whisper: ошибок в словах 10,9 % без
 * знаков и 6,1 % со знаками; у самого Piper 5,9 %.
 *
 * Поэтому режем сами, озвучиваем фонемами каждую фразу, а знак возвращаем.
 * Точка и запятая внутри числа и точка после инициала — не конец фразы.
 *
 * @returns {Array<{text: string, mark: string}>}
 */
export function splitClauses(text) {
  const out = [];
  const s = String(text ?? "").replace(/[()[\]]/g, ", ").replace(/\s+[—–]\s+/g, ", ").replace(/["«»“”„]/g, " ");
  const push = (raw, mark) => {
    const clean = raw.replace(/\s+/g, " ").trim();
    if (/[\p{L}\p{N}]/u.test(clean)) out.push({ text: clean, mark });
    // Фраза из одних знаков: сильный знак важнее запятой перед ним
    else if (out.length && /[.!?]/.test(mark)) out[out.length - 1].mark = mark;
  };

  let from = 0;
  for (const m of s.matchAll(/[.,;:!?…]+(?=\s|$)/gu)) {
    const run = m[0];
    if (run === "." && /(?:^|\s)\p{Lu}$/u.test(s.slice(from, m.index))) continue;
    const mark = run.includes("?") ? "?" : run.includes("!") ? "!" : run.includes(".") || run.includes("…") ? "." : run[0];
    push(s.slice(from, m.index), mark);
    from = m.index + run.length;
  }
  // Заголовок и обрывок без знака читаем как законченную фразу
  const rest = s.slice(from);
  if (/[\p{L}\p{N}]/u.test(rest)) push(rest, ".");
  else if (out.length && /[,;:]/.test(out[out.length - 1].mark)) out[out.length - 1].mark = ".";
  return out;
}

/** Фразы и их фонемы → одна строка фонем со знаками. */
export function joinClauses(clauses, lines) {
  return clauses.map((c, i) => stripLanguageSwitches(lines[i]).trim() + c.mark).join(" ");
}

/**
 * Фонемы текста вместе со знаками.
 *
 * Все фразы уходят в фонемизатор одним вызовом, через пустую строку:
 * для espeak это граница, и на фразу приходит ровно одна строка. Если
 * строк пришло другое число, спрашиваем по одной фразе: медленнее, но
 * знак не окажется у чужой фразы.
 *
 * @param {(text: string, voice: string) => Promise<string[]>} phonemize
 */
export async function phonemesOf(text, voice, phonemize) {
  const clauses = splitClauses(text);
  if (!clauses.length) return "";
  const all = await phonemize(clauses.map((c) => c.text).join("\n\n"), voice);
  if (Array.isArray(all) && all.length === clauses.length) return joinClauses(clauses, all);

  const lines = [];
  for (const c of clauses) {
    const part = await phonemize(c.text, voice);
    lines.push(Array.isArray(part) ? part.join(" ") : String(part));
  }
  return joinClauses(clauses, lines);
}

/**
 * Строка фонем → список фонем.
 *
 * `clusters` приходит из json голоса. Голоса, переобученные под Piper 1.5,
 * держат дифтонг одной фонемой («aɪ» — один номер), прежние двумя, и знает
 * об этом только файл голоса. Длинное сочетание важнее короткого.
 */
export function splitPhonemes(phonemes, clusters) {
  const chars = [...stripLanguageSwitches(phonemes).normalize("NFD")];
  if (!Array.isArray(clusters) || !clusters.length) return chars;

  const known = new Set(clusters.map((c) => c.join("\u0000")));
  const longest = Math.max(...clusters.map((c) => c.length));

  const out = [];
  for (let i = 0; i < chars.length;) {
    let len = 1;
    for (let n = Math.min(longest, chars.length - i); n > 1; n--) {
      if (known.has(chars.slice(i, i + n).join("\u0000"))) { len = n; break; }
    }
    out.push(chars.slice(i, i + len).join(""));
    i += len;
  }
  return out;
}

/**
 * Фонемы в номера.
 *
 * Карта берётся из json голоса, а не из своей таблицы: у разных голосов
 * алфавит может отличаться, и спорить с файлом бессмысленно.
 *
 * Между фонемами вставляется `_`, и это не украшение — модель училась
 * на такой последовательности. Без прокладки она выдаёт звук, но не речь.
 * Порядок: `^ _ фонема _ фонема _ … $`.
 *
 * Неизвестный символ выбрасывается, а не заменяется: подставить вместо
 * него чужую фонему значит соврать про произношение, а остановиться
 * с ошибкой — уронить озвучку статьи из-за одного знака.
 */
export function idsFor(phonemes, config) {
  const map = config?.phoneme_id_map || {};
  const pad = map["_"]?.[0] ?? 0;
  const ids = [map["^"]?.[0] ?? 1, pad];
  for (const ph of splitPhonemes(phonemes, config?.vowel_clusters)) {
    const got = map[ph];
    if (!got) continue;
    ids.push(got[0], pad);
  }
  ids.push(map["$"]?.[0] ?? 2);
  return ids;
}
