// Нормализация: всё, что пишется не так, как произносится.
//
// По doc/tz.md шаг 2. Ошибки здесь слышны сразу и портят впечатление
// сильнее, чем качество голоса: «дollar sign four nine» в первой же
// строке убивает доверие надёжнее любого робота.
//
// Порядок правил важен и не случаен. Почта раньше ссылок, валюта раньше
// чисел, диапазоны раньше чисел — иначе более общее правило съест частное.

import { intToWords, yearToWords, ordinalToWords, numberToWords } from "./words.js?ver=0.6.3";
import { normalizeRu } from "./normalize-ru.js?ver=0.6.3";
import { normalizeDe } from "./normalize-de.js?ver=0.6.3";

const CURRENCY = {
  "$": ["dollar", "dollars"],
  "€": ["euro", "euros"],
  "£": ["pound", "pounds"],
  "¥": ["yen", "yen"],
};

const MAGNITUDE = { k: "thousand", m: "million", b: "billion" };

// «in» намеренно нет: это обычное английское слово, и оно встречается
// в тексте куда чаще, чем дюймы.
const UNITS = {
  km: ["kilometre", "kilometres"], m: ["metre", "metres"], cm: ["centimetre", "centimetres"],
  mm: ["millimetre", "millimetres"], kg: ["kilogram", "kilograms"], g: ["gram", "grams"],
  lb: ["pound", "pounds"], lbs: ["pound", "pounds"], oz: ["ounce", "ounces"],
  ft: ["foot", "feet"], mi: ["mile", "miles"], ml: ["millilitre", "millilitres"],
  l: ["litre", "litres"], kb: ["kilobyte", "kilobytes"], mb: ["megabyte", "megabytes"],
  gb: ["gigabyte", "gigabytes"], tb: ["terabyte", "terabytes"],
  hz: ["hertz", "hertz"], khz: ["kilohertz", "kilohertz"], ghz: ["gigahertz", "gigahertz"],
};

const ABBR = [
  [/\be\.\s?g\./gi, "for example"],
  [/\bi\.\s?e\./gi, "that is"],
  [/\betc\./gi, "and so on"],
  [/\bvs\.?/gi, "versus"],
  [/\bapprox\./gi, "approximately"],
  [/\bMr\./g, "Mister"], [/\bMrs\./g, "Missus"], [/\bMs\./g, "Miz"],
  [/\bDr\./g, "Doctor"], [/\bProf\./g, "Professor"], [/\bSt\./g, "Saint"],
  [/\bNo\.\s*(?=\d)/g, "number "],
];

// Сущности, которые разворачиваются в слова, нужно отделять пробелами —
// иначе «&lt;tag&gt;» склеится в «less thantaggreater than».
// Апострофы и кавычки, наоборот, пробелов не терпят: «don&#39;t».
const ENTITIES = {
  amp: " and ", nbsp: " ", lt: " less than ", gt: " greater than ",
  mdash: " — ", ndash: " — ", hellip: "…",
  quot: '"', "#39": "'", apos: "'",
  laquo: '"', raquo: '"', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'",
};

const plural = (n, [one, many]) => (Math.abs(n) === 1 ? one : many);

/**
 * Правила выбираются по языку голоса, а не текста: именно голос будет
 * читать то, что здесь получится. Английские слова в русской фразе
 * («в two thousand twenty-six году») хуже любых цифр.
 *
 * Язык без своих правил получает только чистку. Цифры остаются цифрами:
 * espeak-ng прочтёт их на языке голоса сам, пусть и без падежей.
 *
 * @param {string} text
 * @param {{dictionary?: Record<string,string>, lang?: string}} [opts]
 *        dictionary — словарь произношения (Pro), lang — язык голоса
 */
export function normalize(text, opts = {}) {
  let s = String(text ?? "");

  // Словарь сайта идёт первым: владелец знает про свои бренды больше правил
  if (opts.dictionary) s = applyDictionary(s, opts.dictionary);

  const lang = opts.lang || "en";
  if (lang === "en") return normalizeEn(s);
  if (lang === "ru") return normalizeRu(s);
  if (lang === "de") return normalizeDe(s);
  return clean(s);
}

/** Чистка без единого слова: для языков, у которых своих правил пока нет. */
function clean(text) {
  let s = text.replace(/&(#?\w+);/g, (m, name) => {
    const plain = { amp: "&", nbsp: " ", mdash: " — ", ndash: " — ", hellip: "…", quot: '"', "#39": "'", apos: "'",
      laquo: '"', raquo: '"', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'" };
    return plain[name.toLowerCase()] ?? " ";
  });
  s = s.replace(/\b(\d{1,3})(?:[ \u00a0](\d{3}))+\b/g, (m) => m.replace(/[ \u00a0]/g, ""));
  s = s.replace(/\[\/?[a-z0-9_-]+(?:\s[^\]]*)?\]/gi, " ");
  s = s.replace(/\[\d+\]/g, " ");
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ");
  // Путь ссылки вслух нечитаем, остаётся только адрес сайта
  s = s.replace(/\bhttps?:\/\/(?:www\.)?([^\s/]+)(\/\S*)?/gi, "$1");
  s = s.replace(/[«»“”„"]/g, '"').replace(/[*_`#|~^]/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

function normalizeEn(text) {
  let s = text;

  s = s.replace(/&(#?\w+);/g, (m, name) => {
    const key = name.toLowerCase();
    return key in ENTITIES ? ENTITIES[key] : m;
  });

  // Разряды через пробел: «2 000» это одно число, а не «два» и «ноль».
  // Отдельным правилом, потому что общее правило чисел их не видит.
  s = s.replace(/\b(\d{1,3})(?:[ \u00a0](\d{3}))+\b/g, (m) => m.replace(/[ \u00a0]/g, ""));

  // Остатки шорткодов и сноски. Безопаснее прочитать меньше, чем прочитать
  // вслух [su_button] — см. doc/testing.md §2.
  s = s.replace(/\[\/?[a-z0-9_-]+(?:\s[^\]]*)?\]/gi, " ");
  s = s.replace(/\[\d+\]/g, " ");

  // Эмодзи и прочие пиктограммы
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ");

  // Почта раньше ссылок: в адресе есть точки, которые правило ссылок съест
  s = s.replace(/\b([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)\b/g,
    (m, user, host) => `${spellDots(user)} at ${spellDots(host)}`);

  // Ссылки: путь опускаем, он нечитаем вслух
  s = s.replace(/\bhttps?:\/\/(?:www\.)?([^\s/]+)(\/\S*)?/gi, (m, host) => spellDots(host));
  s = s.replace(/\bwww\.([^\s/]+)(\/\S*)?/gi, (m, host) => spellDots(host));

  // Время: 3:30 pm
  s = s.replace(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/gi, (m, h, min, ampm) => {
    const hh = intToWords(Number(h));
    const mm = min === "00" ? "o'clock" : Number(min) < 10
      ? `oh ${intToWords(Number(min))}` : intToWords(Number(min));
    return `${hh} ${mm}${ampm ? " " + ampm.toLowerCase().split("").join(" ") : ""}`;
  });

  // Валюта. $1.5M раньше, чем $1.5 — иначе останется висячая буква
  const sym = Object.keys(CURRENCY).map(c => "\\" + c).join("");
  s = s.replace(new RegExp(`([${sym}])\\s?([\\d,.]+)\\s?([kmb])\\b`, "gi"),
    (m, c, num, mag) => `${numberToWords(num)} ${MAGNITUDE[mag.toLowerCase()]} ${CURRENCY[c][1]}`);
  s = s.replace(new RegExp(`([${sym}])\\s?([\\d,]+(?:\\.\\d+)?)`, "g"),
    (m, c, num) => `${numberToWords(num)} ${plural(parseFloat(num.replace(/,/g, "")), CURRENCY[c])}`);

  // Проценты
  s = s.replace(/([\d,]+(?:\.\d+)?)\s?%/g, (m, num) => `${numberToWords(num)} percent`);

  // Диапазоны — только между числами, чтобы не тронуть тире в тексте
  s = s.replace(/\b(\d[\d,]*(?:\.\d+)?)\s?[–—-]\s?(\d[\d,]*(?:\.\d+)?)\b/g,
    (m, a, b) => `${numberToWords(a)} to ${numberToWords(b)}`);

  // Единицы измерения
  const unitKeys = Object.keys(UNITS).sort((a, b) => b.length - a.length).join("|");
  s = s.replace(new RegExp(`\\b([\\d,]+(?:\\.\\d+)?)\\s?(${unitKeys})\\b`, "gi"),
    (m, num, unit) => {
      const value = parseFloat(num.replace(/,/g, ""));
      return `${numberToWords(num)} ${plural(value, UNITS[unit.toLowerCase()])}`;
    });

  // Градусы
  s = s.replace(/([\d,]+(?:\.\d+)?)\s?°\s?([CF])\b/g,
    (m, num, scale) => `${numberToWords(num)} degrees ${scale === "C" ? "celsius" : "fahrenheit"}`);

  s = ABBR.reduce((acc, [re, to]) => acc.replace(re, to), s);

  // Порядковые
  s = s.replace(/\b(\d+)(st|nd|rd|th)\b/gi, (m, n) => ordinalToWords(Number(n)));

  // Годы — по паре, как их и произносят: nineteen ninety-eight.
  //
  // Только там, где это действительно год. Иначе «2000 words» превратится
  // в «twenty hundred words»: отличить год от количества можно лишь
  // по соседним словам, и угадывать здесь нельзя.
  s = s.replace(
    /\b(in|since|by|from|until|during|before|after|copyright|©)\s+(1[5-9]\d{2}|20[0-4]\d)\b/gi,
    (m, lead, y) => `${lead} ${yearToWords(Number(y))}`);
  s = s.replace(/\b(1[5-9]\d{2}|20[0-4]\d)\s*(AD|BC|CE|BCE)\b/g,
    (m, y, era) => `${yearToWords(Number(y))} ${era.split("").join(" ")}`);

  // Всё остальное числовое
  s = s.replace(/\b\d[\d,]*(?:\.\d+)?\b/g, (m) => numberToWords(m));

  // Одиночные символы, которые модель прочитает буквой или проглотит
  s = s.replace(/\s*&\s*/g, " and ");
  s = s.replace(/[«»""„"]/g, '"');
  s = s.replace(/[*_`#|~^]/g, " ");

  return s.replace(/\s+/g, " ").trim();
}

/** site.com → site dot com */
function spellDots(host) {
  return host.replace(/\./g, " dot ").replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
}

/** Словарь произношения сайта: как пишется → как произносится (Pro). */
export function applyDictionary(text, dictionary) {
  let s = text;
  // Длинные записи раньше коротких: «WP Engine» не должно распасться на «WP»
  for (const key of Object.keys(dictionary).sort((a, b) => b.length - a.length)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Границы слова по всем буквам, а не только латинским: иначе запись
    // «Яндекс» срабатывала бы внутри слова «Яндекса»
    s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "giu"), dictionary[key]);
  }
  return s;
}

/** Нормализация блоков целиком. */
export function normalizeBlocks(blocks, opts) {
  return blocks
    .map(b => ({ ...b, text: normalize(b.text, opts) }))
    .filter(b => b.text.length > 0);
}
