// Числа словами. Отдельный файл, потому что на нём стоит вся нормализация,
// и ошибка здесь слышна в каждой статье с ценой или датой.

const ONES = ["zero","one","two","three","four","five","six","seven","eight","nine",
  "ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen",
  "eighteen","nineteen"];
const TENS = ["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
const SCALE = [[1e9,"billion"],[1e6,"million"],[1e3,"thousand"],[100,"hundred"]];

/** Целое словами: 49 → forty-nine, 1200 → one thousand two hundred. */
export function intToWords(n) {
  n = Math.trunc(n);
  if (!Number.isFinite(n)) return "";
  if (n < 0) return "minus " + intToWords(-n);
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = TENS[Math.floor(n / 10)];
    const r = n % 10;
    return r ? `${t}-${ONES[r]}` : t;
  }
  for (const [value, name] of SCALE) {
    if (n >= value) {
      const head = intToWords(Math.floor(n / value));
      const rest = n % value;
      // «one hundred and five» — так читают вслух, и так естественнее звучит
      const glue = rest && rest < 100 ? " and " : rest ? " " : "";
      return `${head} ${name}${glue}${rest ? intToWords(rest) : ""}`;
    }
  }
  return String(n);
}

/**
 * Год: 1998 → nineteen ninety-eight, 2026 → twenty twenty-six.
 * Читается парами, а не как обычное число — «two thousand twenty-six»
 * тоже верно, но в тексте статьи звучит канцелярски.
 */
export function yearToWords(y) {
  y = Math.trunc(y);
  if (y < 1000 || y > 2999) return intToWords(y);
  const hi = Math.floor(y / 100), lo = y % 100;
  // Круглые тысячи читаются тысячами: 2000 это «two thousand», а не
  // «twenty hundred». А вот 1900 — именно «nineteen hundred».
  if (y % 1000 === 0) return intToWords(y);
  if (y >= 2000 && y < 2010) return `two thousand ${ONES[lo]}`;
  if (lo === 0) return `${intToWords(hi)} hundred`;
  if (lo < 10) return `${intToWords(hi)} oh ${ONES[lo]}`;
  return `${intToWords(hi)} ${intToWords(lo)}`;
}

const ORDINALS = { one:"first", two:"second", three:"third", five:"fifth",
  eight:"eighth", nine:"ninth", twelve:"twelfth" };

/** Порядковое: 1 → first, 21 → twenty-first. */
export function ordinalToWords(n) {
  const words = intToWords(n);
  const parts = words.split(/([- ])/);
  const last = parts[parts.length - 1];
  parts[parts.length - 1] = ORDINALS[last] || (last.endsWith("y")
    ? last.slice(0, -1) + "ieth"
    : last + "th");
  return parts.join("");
}

/** Дробное: 3.5 → three point five. Ноль в конце не глотаем. */
export function decimalToWords(text) {
  const [whole, frac] = String(text).split(".");
  const head = intToWords(parseInt(whole, 10) || 0);
  if (frac == null) return head;
  const digits = frac.split("").map(d => ONES[Number(d)]).join(" ");
  return `${head} point ${digits}`;
}

/** Число из строки словами — с точкой или без. */
export function numberToWords(text) {
  const clean = String(text).replace(/,/g, "");
  return clean.includes(".") ? decimalToWords(clean) : intToWords(parseInt(clean, 10) || 0);
}
