// Немецкие числа словами.
//
// Модель читает цифры и сама, но ошибается как раз там, где ошибка дороже
// всего: «49,99 €» выходило датой, «2026» — «2016», «1848» — «1948».
// Слова она читает ровно, поэтому цифр в неё не попадает вовсе.

const ONES = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf",
  "zwölf", "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"];
const TENS = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
const BIG = [
  [1e12, "Billion", "Billionen"],
  [1e9, "Milliarde", "Milliarden"],
  [1e6, "Million", "Millionen"],
];

/** Больше этого числа читаем по цифре. */
const LIMIT = 1e15;

/** 0…99. `one` — «eins» в конце числа, «ein» внутри слова. */
function below100(n, one = "eins") {
  if (n === 1) return one;
  if (n < 20) return ONES[n];
  const t = Math.trunc(n / 10), u = n % 10;
  return u ? `${u === 1 ? "ein" : ONES[u]}und${TENS[t]}` : TENS[t];
}

function below1000(n, one) {
  const h = Math.trunc(n / 100), rest = n % 100;
  if (!h) return below100(n, one);
  return `${h === 1 ? "ein" : ONES[h]}hundert${rest ? below100(rest, one) : ""}`;
}

/** 2026 → «zweitausendsechsundzwanzig», 1 → `one`. */
export function cardinal(value, one = "eins") {
  const n = Math.trunc(Math.abs(Number(value)));
  if (!Number.isFinite(n) || n >= LIMIT) return digits(String(value));
  if (n === 0) return "null";
  const out = [];
  let rest = n;
  for (const [size, single, many] of BIG) {
    const k = Math.trunc(rest / size);
    if (!k) continue;
    out.push(k === 1 ? `eine ${single}` : `${below1000(k, "eins")} ${many}`);
    rest %= size;
  }
  const k = Math.trunc(rest / 1000), tail = rest % 1000;
  let word = "";
  if (k) word += `${below1000(k, "ein")}tausend`;
  if (tail) word += below1000(tail, one);
  if (word) out.push(word);
  return out.join(" ");
}

/** 1995 → «neunzehnhundertfünfundneunzig». С двухтысячного год читается обычным числом. */
export function year(n) {
  if (n < 1100 || n > 1999) return cardinal(n).replace(/^eintausend/, "tausend");
  const tail = n % 100;
  return `${below100(Math.trunc(n / 100))}hundert${tail ? below100(tail) : ""}`;
}

/** Порядковое: 3 → «dritt» + окончание. */
export function ordinal(n, ending = "e") {
  const special = { 1: "erst", 3: "dritt", 7: "siebt", 8: "acht" };
  const tail = n % 100;
  const head = n - tail;
  const stem = tail === 0
    ? `${cardinal(n)}st`
    : `${head ? cardinal(head) : ""}${special[tail] ?? (tail < 20 ? `${ONES[tail]}t` : `${below100(tail)}st`)}`;
  return stem + ending;
}

/** По цифре: «0800» → «null acht null null». */
export function digits(s) {
  return [...String(s)].filter((c) => c >= "0" && c <= "9").map((c) => ONES[Number(c)]).join(" ");
}

/** Дробь: «3,45» → «drei Komma vier fünf». */
export function decimal(whole, fraction, sign = "Komma") {
  return `${cardinal(whole)} ${sign} ${digits(fraction)}`;
}
