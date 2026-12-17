// Русские числа словами: количественные и порядковые, с падежом и родом.
//
// Отдельно от words.js, потому что общего у них нет ничего: у английского
// числительного формы нет, у русского их шесть, и ошибка в падеже слышна
// так же, как ошибка в слове.

/** Падежи: nom, gen, dat, ins. Предложный у числительных совпадает с родительным. */
const CASES = ["nom", "gen", "dat", "ins"];
const at = (c) => Math.max(0, CASES.indexOf(c === "prep" ? "gen" : c));

const ONE = {
  m: ["один", "одного", "одному", "одним"],
  f: ["одна", "одной", "одной", "одной"],
  n: ["одно", "одного", "одному", "одним"],
};
const SMALL = {
  0: ["ноль", "нуля", "нулю", "нулём"],
  2: ["два", "двух", "двум", "двумя"],
  3: ["три", "трёх", "трём", "тремя"],
  4: ["четыре", "четырёх", "четырём", "четырьмя"],
};
// На мягкий знак: пять, пяти, пяти, пятью
const SOFT = { 5: "пят", 6: "шест", 7: "сем", 8: "восем", 9: "девят", 10: "десят",
  11: "одиннадцат", 12: "двенадцат", 13: "тринадцат", 14: "четырнадцат", 15: "пятнадцат",
  16: "шестнадцат", 17: "семнадцат", 18: "восемнадцат", 19: "девятнадцат",
  20: "двадцат", 30: "тридцат" };
const FLAT = { 40: ["сорок", "сорока"], 90: ["девяносто", "девяноста"], 100: ["сто", "ста"] };
const TENS = { 50: "пят", 60: "шест", 70: "сем", 80: "восем" };
const HUNDREDS = {
  200: ["двести", "двухсот", "двумстам", "двумястами"],
  300: ["триста", "трёхсот", "трёмстам", "тремястами"],
  400: ["четыреста", "четырёхсот", "четырёмстам", "четырьмястами"],
  500: "пят", 600: "шест", 700: "сем", 800: "восем", 900: "девят",
};
const BIG = [
  [1e12, "m", ["триллион", "триллиона", "триллиону", "триллионом"], "триллионы", ["триллионов", "триллионов", "триллионам", "триллионами"]],
  [1e9, "m", ["миллиард", "миллиарда", "миллиарду", "миллиардом"], "миллиарды", ["миллиардов", "миллиардов", "миллиардам", "миллиардами"]],
  [1e6, "m", ["миллион", "миллиона", "миллиону", "миллионом"], "миллионы", ["миллионов", "миллионов", "миллионам", "миллионами"]],
  [1e3, "f", ["тысяча", "тысячи", "тысяче", "тысячей"], "тысячи", ["тысяч", "тысяч", "тысячам", "тысячами"]],
];

/** Основа с «ь»: восемь → восьми → восемью. */
function soft(stem, c) {
  if (c === 0) return stem + "ь";
  if (c === 3) return stem + "ью";
  return (stem === "восем" ? "восьм" : stem) + "и";
}

function atom(n, c, gender) {
  if (n === 1) return ONE[gender][c];
  if (n === 2 && c === 0 && gender === "f") return "две";
  if (SMALL[n]) return SMALL[n][c];
  if (SOFT[n]) return soft(SOFT[n], c);
  if (FLAT[n]) return FLAT[n][c === 0 ? 0 : 1];
  if (TENS[n]) {
    const s = TENS[n];
    return c === 0 ? `${s}ьдесят` : c === 3 ? `${s}ьюдесятью` : `${soft(s, 1)}десяти`;
  }
  const h = HUNDREDS[n];
  if (Array.isArray(h)) return h[c];
  if (c === 0) return `${h}ьсот`;
  if (c === 1) return `${soft(h, 1)}сот`;
  if (c === 2) return `${soft(h, 1)}стам`;
  return `${h}ьюстами`;
}

/** Какая форма существительного после числа: 0 — одна, 1 — две, 2 — пять. */
export function pluralForm(n) {
  const a = Math.abs(Math.trunc(n)) % 100;
  if (a > 10 && a < 20) return 2;
  const b = a % 10;
  return b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2;
}

/** Количественное: 21, gen, f → «двадцати одной». */
export function cardinal(n, kase = "nom", gender = "m") {
  n = Math.trunc(n);
  if (!Number.isFinite(n)) return "";
  if (n < 0) return "минус " + cardinal(-n, kase, gender);
  if (n === 0) return SMALL[0][at(kase)];
  const c = at(kase);
  const out = [];
  for (const [value, g, single, few, many] of BIG) {
    if (n < value) continue;
    const head = Math.floor(n / value);
    n %= value;
    const form = pluralForm(head);
    // «тысяча», а не «одна тысяча»: так и говорят вслух
    if (head !== 1) out.push(cardinal(head, kase, g));
    out.push(form === 0 ? single[c] : form === 1 && c === 0 ? (value === 1e3 ? few : single[1]) : many[c]);
  }
  for (const step of [100, 10]) {
    const part = n - (n % step);
    if (step === 10 && n < 20) break;
    if (part) out.push(atom(part, c, gender));
    n %= step;
  }
  if (n) out.push(atom(n, c, gender));
  return out.join(" ");
}

/** Дробь через запятую: «3,5» → «три целых пять десятых», в родительном «трёх целых пяти десятых». */
export function decimal(text, kase = "nom") {
  const [whole, frac = ""] = String(text).replace(".", ",").split(",");
  const w = parseInt(whole, 10) || 0;
  const name = ["", "десят", "сот", "тысячн"][frac.length];
  if (!name) return `${cardinal(w)} запятая ${digits(frac)}`;
  const f = parseInt(frac, 10);
  const one = kase === "gen" ? "ой" : "ая";
  const wholeWord = pluralForm(w) === 0 ? `цел${one}` : "целых";
  const fracWord = pluralForm(f) === 0 ? one : "ых";
  return `${cardinal(w, kase, "f")} ${wholeWord} ${cardinal(f, kase, "f")} ${name}${fracWord}`;
}

/** По цифре: номера и коды, которые числом не читают. */
export function digits(text) {
  return [...String(text)].map((d) => atom(Number(d), 0, "m")).join(" ");
}

// Порядковые. Основа и признак ударного окончания: «второй», но «первый».
const ORD = { 1: "перв", 2: "втор!", 3: "трет", 4: "четвёрт", 5: "пят", 6: "шест!", 7: "седьм!",
  8: "восьм!", 9: "девят", 10: "десят", 11: "одиннадцат", 12: "двенадцат", 13: "тринадцат",
  14: "четырнадцат", 15: "пятнадцат", 16: "шестнадцат", 17: "семнадцат", 18: "восемнадцат",
  19: "девятнадцат", 20: "двадцат", 30: "тридцат", 40: "сороков!", 50: "пятидесят",
  60: "шестидесят", 70: "семидесят", 80: "восьмидесят", 90: "девяност", 100: "сот",
  200: "двухсот", 300: "трёхсот", 400: "четырёхсот", 500: "пятисот", 600: "шестисот",
  700: "семисот", 800: "восьмисот", 900: "девятисот" };
const END = { "m.nom": "ый", "m.gen": "ого", "m.dat": "ому", "m.ins": "ым", "m.prep": "ом",
  "n.nom": "ое", "f.nom": "ая", "f.acc": "ую", "f.gen": "ой",
  "pl.nom": "ые", "pl.gen": "ых", "pl.dat": "ым", "pl.ins": "ыми" };
const THIRD = { "m.nom": "ий", "m.gen": "ьего", "m.dat": "ьему", "m.ins": "ьим", "m.prep": "ьем",
  "n.nom": "ье", "f.nom": "ья", "f.acc": "ью", "f.gen": "ьей",
  "pl.nom": "ьи", "pl.gen": "ьих", "pl.dat": "ьим", "pl.ins": "ьими" };

function ordAtom(n, form) {
  if (n === 3) return ORD[3] + THIRD[form];
  const stem = ORD[n];
  const stressed = stem.endsWith("!");
  return stem.replace("!", "") + (stressed && form === "m.nom" ? "ой" : END[form]);
}

/** Порядковое: 2026, m.prep → «две тысячи двадцать шестом». */
export function ordinal(n, form = "m.nom") {
  n = Math.trunc(n);
  if (n <= 0 || n >= 1e6) return cardinal(n);
  // Ровные тысячи: двухтысячный, десятитысячный
  if (n % 1000 === 0) {
    const t = n / 1000;
    return (t === 1 ? "" : cardinal(t, "gen").replace(/\s/g, "")) + "тысячн" + END[form];
  }
  const head = [];
  const tail = n % 100;
  let last = tail === 0 ? n % 1000 : tail < 20 ? tail : tail % 10 || tail;
  const rest = n - last;
  if (rest) head.push(cardinal(rest));
  return [...head, ordAtom(last, form)].join(" ");
}

/** Приставка сложного слова: 5 → «пяти» (пятиминутный), 100 → «сто». */
export function prefix(n) {
  const flat = { 1: "одно", 40: "сорока", 90: "девяносто", 100: "сто", 1000: "тысяче" };
  if (flat[n]) return flat[n];
  return cardinal(n, "gen").replace(/одного$/, "одно").replace(/\s/g, "");
}
