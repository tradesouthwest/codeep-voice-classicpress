// Русская нормализация: числа, даты, деньги, единицы и сокращения словами.
//
// espeak-ng умеет прочитать цифры и сам, но без падежей: «в 2026 году»
// у него «двадцать шесть году», а «20%» — «двадцать процент». Здесь падеж
// выводится из того, что уже написано рядом: из формы слова «год», из
// предлога перед числом, из окончания существительного после него.
//
// Чего не знаем наверняка, то не угадываем: число остаётся в именительном
// падеже. Так оно звучит сухо, но понятно, а неверный падеж режет ухо.
//
// Порядок правил важен и не случаен: даты раньше годов, годы раньше
// порядковых, деньги и единицы раньше голых чисел.

import { cardinal, decimal, digits, ordinal, pluralForm, prefix } from "./words-ru.js?ver=0.6.3";

const L = "\\p{L}";
const NOT_AFTER = `(?<![${L}\\d])`;      // слева не буква и не цифра
const NOT_BEFORE = `(?![${L}\\d])`;      // справа тоже
const re = (src, flags = "giu") => new RegExp(src, flags);

const MONTHS = "января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря";
const MONTH_LIST = MONTHS.split("|");

/** [одна, две, пять, род] */
const CURRENCY = {
  "$": ["доллар", "доллара", "долларов", "m"],
  "€": ["евро", "евро", "евро", "m"],
  "£": ["фунт", "фунта", "фунтов", "m"],
  "¥": ["иена", "иены", "иен", "f"],
  "₽": ["рубль", "рубля", "рублей", "m"],
  "₴": ["гривна", "гривны", "гривен", "f"],
  "₸": ["тенге", "тенге", "тенге", "m"],
  "֏": ["драм", "драма", "драмов", "m"],
};
const COINS = {
  "$": ["цент", "цента", "центов", "m"], "€": ["цент", "цента", "центов", "m"],
  "₽": ["копейка", "копейки", "копеек", "f"], "₴": ["копейка", "копейки", "копеек", "f"],
};
const SCALE = {
  "тыс": ["тысяча", "тысячи", "тысяч", "f"],
  "млн": ["миллион", "миллиона", "миллионов", "m"],
  "млрд": ["миллиард", "миллиарда", "миллиардов", "m"],
  "трлн": ["триллион", "триллиона", "триллионов", "m"],
};
const BYTE = (p) => [`${p}байт`, `${p}байта`, `${p}байт`, "m"];
const HERTZ = (p) => [`${p}герц`, `${p}герца`, `${p}герц`, "m"];
const METRE = (p) => [`${p}метр`, `${p}метра`, `${p}метров`, "m"];
const GRAM = (p) => [`${p}грамм`, `${p}грамма`, `${p}граммов`, "m"];
const LITRE = (p) => [`${p}литр`, `${p}литра`, `${p}литров`, "m"];
const HOUR = ["час", "часа", "часов", "m"];
const MINUTE = ["минута", "минуты", "минут", "f"];
const SECOND = ["секунда", "секунды", "секунд", "f"];
const UNITS = {
  "%": ["процент", "процента", "процентов", "m"],
  "км/ч": ["километр в час", "километра в час", "километров в час", "m"],
  "км": METRE("кило"), "km": METRE("кило"), "см": METRE("санти"), "cm": METRE("санти"),
  "мм": METRE("милли"), "mm": METRE("милли"), "м": METRE(""),
  "кг": GRAM("кило"), "kg": GRAM("кило"), "мг": GRAM("милли"), "г": GRAM(""), "гр": GRAM(""),
  "л": LITRE(""), "мл": LITRE("милли"),
  "кб": BYTE("кило"), "kb": BYTE("кило"), "мб": BYTE("мега"), "mb": BYTE("мега"),
  "гб": BYTE("гига"), "gb": BYTE("гига"), "тб": BYTE("тера"), "tb": BYTE("тера"),
  "гц": HERTZ(""), "hz": HERTZ(""), "кгц": HERTZ("кило"), "khz": HERTZ("кило"),
  "мгц": HERTZ("мега"), "mhz": HERTZ("мега"), "ггц": HERTZ("гига"), "ghz": HERTZ("гига"),
  "мс": ["миллисекунда", "миллисекунды", "миллисекунд", "f"],
  "сек": SECOND, "мин": MINUTE, "ч": HOUR,
  "шт": ["штука", "штуки", "штук", "f"], "чел": ["человек", "человека", "человек", "m"],
  "px": ["пиксель", "пикселя", "пикселей", "m"], "пикс": ["пиксель", "пикселя", "пикселей", "m"],
  "руб": ["рубль", "рубля", "рублей", "m"], "р": ["рубль", "рубля", "рублей", "m"],
  "коп": ["копейка", "копейки", "копеек", "f"],
  "°c": ["градус Цельсия", "градуса Цельсия", "градусов Цельсия", "m"],
  "°с": ["градус Цельсия", "градуса Цельсия", "градусов Цельсия", "m"],
  "°": ["градус", "градуса", "градусов", "m"],
};

// Без флага g: у такого выражения test() помнит место прошлой находки
// и через раз отвечает «нет».
/** Предлоги и слова, после которых число стоит в родительном. */
const GENITIVE = re(`(?<![${L}])(?:до|от|из|без|около|более|менее|больше|меньше|свыше|порядка|после|кроме|выше|ниже|среди|для|течение)\\s+$`, "iu");
const PREPOSITIONAL = re(`(?<![${L}])(?:в|во|на|о|об|при)\\s+$`, "iu");
const DATIVE = re(`(?<![${L}])(?:к|ко)\\s+$`, "iu");
const ACCUSATIVE = re(`(?<![${L}])(?:на|по)\\s+$`, "iu");

const before = (s, i) => s.slice(Math.max(0, i - 40), i);

const ENTITIES = {
  amp: " и ", nbsp: " ", lt: " меньше ", gt: " больше ", mdash: " — ", ndash: " — ", hellip: "…",
  quot: '"', "#39": "'", apos: "'", laquo: '"', raquo: '"', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'",
  "#8211": " — ", "#8212": " — ", "#8217": "'", "#8220": '"', "#8221": '"', "#160": " ",
};

/** Окончания адресов, которые по-русски произносят своим словом. */
const ZONES = { ru: "ру", com: "ком", net: "нет", org: "орг", рф: "эр эф" };

function spellHost(host) {
  return host.split(".").map((p, i, all) => (i === all.length - 1 && ZONES[p.toLowerCase()]) || p)
    .join(" точка ").replace(/[-_]/g, " ");
}

/** Точка сокращения, если она же и конец предложения. */
const endDot = (s, i) => (/^\s*$/.test(s.slice(i)) || /^\s+["«(]?[\p{Lu}]/u.test(s.slice(i)) ? "." : "");

/** Слова после числа: сначала пропускаем согласованные прилагательные. */
function nounAfter(rest) {
  const words = /^\s+([\p{L}-]+)(?:\s+([\p{L}-]+))?/u.exec(rest);
  if (!words) return { first: "", noun: "" };
  const first = words[1].toLowerCase();
  const adjective = /(?:ых|их|ые|ие|ым|им|ыми|ими)$/.test(first) && first.length > 3;
  return { first, noun: adjective && words[2] ? words[2].toLowerCase() : first };
}

const FEMININE_SOFT = /(?:ость|запись|часть|модель|область|ночь|роль|сеть|цель|связь|дверь|речь|мышь|ступень|вещь|тетрадь)$/;

/** Падеж и род голого числа по соседним словам. */
function shape(n, s, start, end) {
  const lead = before(s, start);
  const { first, noun } = nounAfter(s.slice(end));
  const form = pluralForm(n);
  const last = Math.trunc(n) % 10;

  let kase = "nom";
  if (form !== 0 && /(?:ах|ях)$/.test(noun)) kase = "gen";          // в пяти случаях
  else if (form !== 0 && /(?:ами|ями)$/.test(noun)) kase = "ins";    // с пятью файлами
  else if (form !== 0 && DATIVE.test(lead)) kase = "dat";            // к пяти часам
  else if (GENITIVE.test(lead)) kase = "gen";
  else if (/(?<!\p{L})с\s+$/iu.test(lead) && /^\s+до\s/iu.test(s.slice(end))) kase = "gen";

  let gender = "m";
  if (form === 0) {
    if (/(?:ая|яя)$/.test(first) || FEMININE_SOFT.test(noun)) gender = "f";
    else if (/(?:ое|ее)$/.test(first)) gender = "n";
    else if (/(?:ую|юю)$/.test(first) || (/[ую]$/.test(first) && !DATIVE.test(lead))) gender = "acc";
    else if (kase === "gen" && /[иы]$/.test(noun)) gender = "f";
    else if (/[ая]$/.test(first) && kase === "nom") gender = "f";
    else if (/[оеё]$/.test(first) && !PREPOSITIONAL.test(lead)) gender = "n";
  } else if (last === 2 && /[иы]$/.test(noun)) {
    gender = "f";
  }
  return { kase, gender };
}

function number(n, kase, gender) {
  if (gender === "acc") return cardinal(n, "nom", "f").replace(/одна$/, "одну");
  return cardinal(n, kase, gender);
}

/** Число с единицей: «20%», «5 млн», «$1,5 млн», «3,5 км». */
function quantity(text, unit, kase) {
  const clean = text.replace(".", ",");
  if (clean.includes(",")) {
    if (clean === "1,5") {
      return kase === "gen" ? `полутора ${unit[2]}` : `${unit[3] === "f" ? "полторы" : "полтора"} ${unit[1]}`;
    }
    return `${decimal(clean, kase)} ${unit[1]}`;
  }
  const n = parseInt(clean, 10);
  const form = pluralForm(n);
  const noun = kase === "gen" ? unit[form === 0 ? 1 : 2] : unit[form];
  return `${cardinal(n, kase, unit[3])} ${noun}`;
}

const ABBR = [
  [/(?<!\p{L})и\s+т\.\s?д\./giu, "и так далее"],
  [/(?<!\p{L})и\s+т\.\s?п\./giu, "и тому подобное"],
  [/(?<!\p{L})т\.\s?е\./giu, "то есть"],
  [/(?<!\p{L})т\.\s?к\./giu, "так как"],
  [/(?<!\p{L})в\s+т\.\s?ч\./giu, "в том числе"],
  [/(?<!\p{L})и\s+др\./giu, "и другие"],
  [/(?<!\p{L})и\s+пр\./giu, "и прочее"],
  [/(?<!\p{L})н\.\s?э\./giu, "нашей эры"],
  [/(?<!\p{L})напр\./giu, "например"],
  [/(?<!\p{L})см\.(?=\s)/giu, "смотрите"],
  [/(?<!\p{L})стр\.(?=\s?\d|\s)/giu, "страница"],
  [/(?<!\p{L})рис\.(?=\s?\d|\s)/giu, "рисунок"],
  [/(?<!\p{L})ул\.(?=\s)/giu, "улица"],
  [/(?<!\p{L})им\.(?=\s)/giu, "имени"],
  [/(?<!\p{L})ок\.(?=\s?\d)/giu, "около"],
];

const ORD_FORM = {
  "й": "m.nom", "ый": "m.nom", "ий": "m.nom", "ой": "m.nom", "я": "f.nom", "ая": "f.nom",
  "е": "n.nom", "ое": "n.nom", "го": "m.gen", "ого": "m.gen", "его": "m.gen", "му": "m.dat", "ому": "m.dat",
  "м": "m.prep", "ом": "m.prep", "ым": "m.ins", "ю": "f.acc", "ую": "f.acc",
  "х": "pl.gen", "ых": "pl.gen", "ми": "pl.ins", "ыми": "pl.ins", "ые": "pl.nom",
};

const ROMAN = { I: 1, V: 5, X: 10, L: 50 };
function roman(text) {
  let out = 0;
  for (let i = 0; i < text.length; i++) {
    const v = ROMAN[text[i]];
    out += v < (ROMAN[text[i + 1]] || 0) ? -v : v;
  }
  return out;
}

/** Год в форме, которую задаёт слово «год» после него. */
function yearWord(word, lead) {
  switch (word.toLowerCase()) {
    case "год": return ["m.nom", "год"];
    case "года": return ["m.gen", "года"];
    case "годом": return ["m.ins", "годом"];
    case "году": return [DATIVE.test(lead) || /(?<!\p{L})по\s+$/iu.test(lead) ? "m.dat" : "m.prep", "году"];
    default: // «г.»: форму подсказывает только предлог
      if (PREPOSITIONAL.test(lead)) return ["m.prep", "году"];
      if (DATIVE.test(lead)) return ["m.dat", "году"];
      return ["m.gen", "года"];
  }
}

const dayForm = (lead) => (DATIVE.test(lead) ? "m.dat" : ACCUSATIVE.test(lead) ? "n.nom" : "m.gen");

export function normalizeRu(text) {
  let s = String(text ?? "");

  s = s.replace(/&(#?\w+);/g, (m, name) => {
    const key = name.toLowerCase();
    return key in ENTITIES ? ENTITIES[key] : m;
  });
  s = s.replace(/[\u00a0\u202f\u2009]/g, " ");

  // Шорткоды, сноски, эмодзи: то же, что в английском, и по той же причине
  s = s.replace(/\[\/?[a-z0-9_-]+(?:\s[^\]]*)?\]/gi, " ");
  s = s.replace(/\[\d+\]/g, " ");
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ");

  // Разряды через пробел: «2 000» это одно число
  s = s.replace(/(?<![\d.,])(\d{1,3})((?: \d{3})+)(?!\d)/g, (m) => m.replace(/ /g, ""));

  // Почта раньше ссылок: в ней есть точки, которые правило ссылок съест
  s = s.replace(/(?<![\w.])([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)/g,
    (m, user, host) => `${user.replace(/\./g, " точка ").replace(/[-_+]/g, " ")} собака ${spellHost(host)}`);
  s = s.replace(/https?:\/\/(?:www\.)?([^\s/?#]*[\p{L}\d])(?:[/?#][^\s]*?)?(?=[.,;:!?)"»]*(?:\s|$))/giu, (m, host) => spellHost(host));
  s = s.replace(/(?<![\p{L}\d])www\.([^\s/]*[\p{L}\d])(?:\/[^\s]*?)?(?=[.,;:!?)"»]*(?:\s|$))/giu, (m, host) => spellHost(host));

  // Даты: 25.11.2026, 25 ноября 2026 года, с 5 по 7 ноября, 5–7 ноября
  s = s.replace(/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*(?:года(?!\p{L})|г\.))?(?![\d.]\d)/giu, (m, d, mo, y, i, all) => {
    const month = MONTH_LIST[Number(mo) - 1];
    if (!month || Number(d) < 1 || Number(d) > 31) return m;
    const dot = /г\.$/i.test(m) ? endDot(all, i + m.length) : "";
    return `${ordinal(Number(d), dayForm(before(all, i)))} ${month} ${ordinal(Number(y), "m.gen")} года${dot}`;
  });
  s = s.replace(re(`(?<![${L}])с\\s+(\\d{1,2})\\s+по\\s+(\\d{1,2})\\s+(${MONTHS})${NOT_BEFORE}`),
    (m, a, b, month) => `с ${ordinal(Number(a), "m.gen")} по ${ordinal(Number(b), "n.nom")} ${month}`);
  s = s.replace(re(`${NOT_AFTER}(\\d{1,2})\\s?[–—-]\\s?(\\d{1,2})\\s+(${MONTHS})${NOT_BEFORE}`),
    (m, a, b, month) => `${ordinal(Number(a), "m.gen")}, ${ordinal(Number(b), "m.gen")} ${month}`);
  s = s.replace(re(`${NOT_AFTER}(\\d{1,2})\\s+(${MONTHS})${NOT_BEFORE}`),
    (m, d, month, i, all) => (Number(d) < 1 || Number(d) > 31 ? m : `${ordinal(Number(d), dayForm(before(all, i)))} ${month}`));
  s = s.replace(re(`(?<![${L}])(${MONTHS})\\s+(\\d{4})(\\s*(?:года(?![${L}])|г\\.))?${NOT_BEFORE.replace("\\d", "")}`),
    (m, month, y, tail, i, all) => {
      const dot = tail && /г\.$/i.test(tail) ? endDot(all, i + m.length) : "";
      return `${month} ${ordinal(Number(y), "m.gen")} года${dot}`;
    });
  // «в марте 2026 года», «в марте 2026»
  s = s.replace(re(`(?<![${L}])(январ[ея]|феврал[ея]|март[еа]?|апрел[ея]|ма[ея]|июн[ея]|июл[ея]|август[еа]?|сентябр[еь]|октябр[еь]|ноябр[еь]|декабр[еь])\\s+(\\d{4})(\\s*(?:года(?![${L}])|г\\.))?(?![\\d${L}])`),
    (m, month, y, tail, i, all) => {
      const dot = tail && /г\.$/i.test(tail) ? endDot(all, i + m.length) : "";
      return `${month} ${ordinal(Number(y), "m.gen")} года${dot}`;
    });

  // Годы. Диапазоны раньше одиночных
  s = s.replace(re(`${NOT_AFTER}(\\d{4})\\s?[–—-]\\s?(\\d{4})\\s*(?:(годах|годов|год[ыуа])(?![${L}])|(гг\\.|г\\.))`), (m, a, b, full, short, i, all) => {
    const lead = before(all, i);
    const word = full || short;
    const w = word.toLowerCase();
    const prep = w === "годах" || w === "году" || (/^г/.test(w) && w.endsWith(".") && PREPOSITIONAL.test(lead));
    const gen = w === "годов" || w === "года";
    const f = prep ? "m.prep" : gen ? "m.gen" : "m.nom";
    const noun = w.endsWith(".") ? (prep ? "годах" : "годы") + endDot(all, i + m.length) : word;
    return `${ordinal(Number(a), f)}, ${ordinal(Number(b), f)} ${noun}`;
  });
  s = s.replace(re(`(?<![${L}])с\\s+(\\d{4})\\s+(?:года\\s+)?(по|до)\\s+(\\d{4})\\s+(год[аы]?)(?![${L}])`),
    (m, a, mid, b, word) => `с ${ordinal(Number(a), "m.gen")} ${mid} ${ordinal(Number(b), /а$/i.test(word) ? "m.gen" : "m.nom")} ${word}`);
  s = s.replace(re(`${NOT_AFTER}(1\\d{3}|20\\d{2})\\s*(год(?:а|у|ом)?(?![${L}])|г\\.)`), (m, y, word, i, all) => {
    const lead = before(all, i);
    const [form, noun] = yearWord(word, lead);
    return `${ordinal(Number(y), form)} ${noun}${word.endsWith(".") ? endDot(all, i + m.length) : ""}`;
  });
  // Короткие годы: «в 782 году». «3 года» и «21 год» — это срок, их не трогаем
  s = s.replace(re(`${NOT_AFTER}(\\d{1,3})\\s+(год(?:у|ом)?)(?![${L}])`), (m, y, word, i, all) => {
    if (/^год$/i.test(word) && pluralForm(Number(y)) === 0) return m;
    const [form, noun] = yearWord(word, before(all, i));
    return `${ordinal(Number(y), form)} ${noun}`;
  });
  // Год без слова «год», но с предлогом и знаком препинания: «в 1693)»
  s = s.replace(re(`(?<![${L}])(в|с|до|от|после|к)\\s+(1[5-9]\\d{2}|20\\d{2})(?=\\s*(?:[),;:!?\\]]|\\.(?!\\d)|—|$))`), (m, p, y) => {
    const form = /^в$/i.test(p) ? "m.prep" : /^к$/i.test(p) ? "m.dat" : "m.gen";
    return `${p} ${ordinal(Number(y), form)}`;
  });
  s = s.replace(re(`(?<![${L}])(в|с|до|от|к)\\s+(1\\d{3}|20\\d{2})\\s+г(?![${L}.])`), (m, p, y) => {
    const form = /^в$/i.test(p) ? ["m.prep", "году"] : /^к$/i.test(p) ? ["m.dat", "году"] : ["m.gen", "года"];
    return `${p} ${ordinal(Number(y), form[0])} ${form[1]}`;
  });

  // Века римскими цифрами
  s = s.replace(/(?<![\p{L}\d])([IVXL]+)\s+(век(?:а|е|у|ом)?|столети(?:е|я|и|ю|ем))(?!\p{L})/gu, (m, num, word) => {
    const form = { век: "m.nom", века: "m.gen", веке: "m.prep", веку: "m.dat", веком: "m.ins",
      столетие: "n.nom", столетия: "m.gen", столетии: "m.prep", столетию: "m.dat", столетием: "m.ins" }[word];
    return `${ordinal(roman(num), form)} ${word}`;
  });

  // Время: 10:30, 9:05, 18:00
  s = s.replace(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g, (m, h, min) =>
    `${cardinal(Number(h))} ${min === "00" ? "ноль ноль" : min[0] === "0" ? `ноль ${cardinal(Number(min))}` : cardinal(Number(min))}`);

  // Порядковые и сложные слова через дефис: 1-й, 2-я, 90-х, 5-ти, 3-дневный
  s = s.replace(re(`${NOT_AFTER}(\\d{1,4})-(${L}+)`), (m, num, tail, i, all) => {
    const n = Number(num);
    const t = tail.toLowerCase();
    const rest = all.slice(i + m.length);
    if (t === "ти" || t === "мя" || t === "ю") {
      if (t === "ти") return cardinal(n, "gen");
      if (t === "мя") return cardinal(n, "ins");
    }
    if (t === "х" && n >= 2 && n <= 4) return cardinal(n, "gen");
    if (t === "е" && /^\s+год/iu.test(rest)) return ordinal(n, "pl.nom");
    if (t === "й" && /^\s+[\p{L}]+[иы](?!\p{L})/iu.test(rest)) return ordinal(n, "f.gen");
    if (t === "м" && !PREPOSITIONAL.test(before(all, i))) return ordinal(n, "m.ins");
    if (ORD_FORM[t]) return ordinal(n, ORD_FORM[t]);
    if (t.length >= 4 && n < 1000) return prefix(n) + tail;
    return m;
  });

  // Размеры: 1024×768
  s = s.replace(/(?<![\p{L}\d])(\d+)\s?[x×х]\s?(\d+)(?![\p{L}\d])/giu, (m, a, b) => `${cardinal(Number(a))} на ${cardinal(Number(b))}`);
  s = s.replace(/(?<!\d)24\/7(?!\d)/g, "двадцать четыре на семь");
  s = s.replace(/№\s?(?=\d)/g, "номер ");
  s = s.replace(/(?<=^|[\s(])[−–-](?=\d)/g, "минус ");
  s = s.replace(/(?<=^|[\s(])\+(?=\d)/g, "плюс ");

  // Деньги со знаком впереди: $49, $1,5 млн, €10. У доллара и фунта запятая
  // перед тремя цифрами — разделитель тысяч, так пишут по-английски.
  const signs = Object.keys(CURRENCY).join("");   // внутри [] экранировать нечего
  s = s.replace(re(`([${signs}])\\s?(\\d+(?:,\\d{3})+(?![\\d])|\\d+(?:[.,]\\d+)?)(?:\\s?(${Object.keys(SCALE).join("|")})(?![${L}])\\.?)?`),
    (m, c, num, mult, i, all) => {
      const gen = GENITIVE.test(before(all, i)) ? "gen" : "nom";
      const clean = /^\d+(?:,\d{3})+$/.test(num) ? num.replace(/,/g, "") : num;
      if (mult) return `${quantity(clean, SCALE[mult.toLowerCase()], gen)} ${CURRENCY[c][2]}`;
      const cents = /^(\d+)[.,](\d{2})$/.exec(clean);
      if (cents && COINS[c]) {
        const tail = Number(cents[2]) ? ` ${quantity(String(Number(cents[2])), COINS[c], gen)}` : "";
        return quantity(cents[1], CURRENCY[c], gen) + tail;
      }
      return quantity(clean, CURRENCY[c], gen);
    });

  // Число, множитель и знак валюты после: 5 млн ₽, 300 ₽
  s = s.replace(re(`${NOT_AFTER}(?<![.,])(\\d+(?:[.,]\\d+)?)\\s?(${Object.keys(SCALE).join("|")})(?![${L}])\\.?\\s?([${signs}]|руб(?:\\.|(?![${L}])))?`),
    (m, num, mult, sign, i, all) => {
      const gen = GENITIVE.test(before(all, i)) ? "gen" : "nom";
      const unit = sign ? ` ${(CURRENCY[sign] || UNITS["руб"])[2]}` : "";
      const tail = /\.$/.test(m) ? endDot(all, i + m.length) : /\s$/.test(m) ? " " : "";
      return quantity(num, SCALE[mult.toLowerCase()], gen) + unit + tail;
    });
  s = s.replace(re(`${NOT_AFTER}(?<![.,])(\\d+)[.,](\\d{2})\\s?(₽|руб(?:\\.|(?![${L}])))`), (m, a, b, sign, i, all) => {
    const tail = /\.$/.test(sign) ? endDot(all, i + m.length) : "";
    return quantity(a, CURRENCY["₽"], "nom") + (Number(b) ? ` ${quantity(String(Number(b)), COINS["₽"], "nom")}` : "") + tail;
  });
  s = s.replace(re(`${NOT_AFTER}(?<![.,])(\\d+(?:[.,]\\d+)?)\\s?([${signs}])`),
    (m, num, c, i, all) => quantity(num, CURRENCY[c], GENITIVE.test(before(all, i)) ? "gen" : "nom"));

  // Единицы и проценты, в том числе диапазоном: 3–5 км, 10–15%
  const keys = Object.keys(UNITS).sort((a, b) => b.length - a.length).map((k) => k.replace("/", "\\/")).join("|");
  s = s.replace(re(`${NOT_AFTER}(?<![.,])(?:(\\d+(?:[.,]\\d+)?)\\s?[–—-]\\s?)?(\\d+(?:[.,]\\d+)?)\\s?(${keys})(?![${L}\\d/])(\\.?)`),
    (m, from, num, key, dot, i, all) => {
      const unit = UNITS[key.toLowerCase()];
      // «в 5 м» и «5 г. Москва» — нет; одиночная буква с точкой слишком двусмысленна
      if (dot && key.length === 1 && key !== "%" && key !== "ч" && key !== "р") return m;
      const gen = GENITIVE.test(before(all, i)) ? "gen" : "nom";
      const head = from ? `${/[.,]/.test(from) ? decimal(from, gen) : cardinal(Number(from), gen, unit[3])}, ` : "";
      // Точка после процента — всегда точка. После сокращения — только конец фразы
      const tail = !dot ? "" : key === "%" || key.startsWith("°") ? "." : endDot(all, i + m.length);
      return head + quantity(num, unit, gen) + tail;
    });

  // Версии: 7.4, 0.5.3. Запятая в русском дробная, а точка — почти всегда версия
  s = s.replace(/(?<![\p{L}\d.,])(\d+(?:\.\d+)+)(?![\d\p{L}])/gu,
    (m) => m.split(".").map((p) => (/^0\d/.test(p) ? digits(p) : cardinal(Number(p)))).join(" точка "));

  // Диапазоны голых чисел: «3–5 минут» читается «три, пять минут»
  s = s.replace(/(?<![\p{L}\d.,])(\d{1,9})\s?[–—-]\s?(\d{1,9})(?![\p{L}\d]|[.,]\d)/gu, (m, a, b, i, all) => {
    const { kase, gender } = shape(Number(b), all, i, i + m.length);
    return `${number(Number(a), kase, gender === "acc" ? "f" : gender)}, ${number(Number(b), kase, gender)}`;
  });

  // Дроби и всё остальное числовое. Числа, слипшиеся с буквами (MP3, H2),
  // не трогаем: их вместе с буквами прочтёт espeak
  s = s.replace(/(?<![\p{L}\d.,])1,5(?![\p{L}\d]|[.,]\d)/gu, (m, i, all) =>
    (/[иы]$/.test(nounAfter(all.slice(i + 3)).noun) ? "полторы" : "полтора"));
  s = s.replace(/(?<![\p{L}\d.,])(\d+,\d+)(?![\p{L}\d]|[.,]\d)/gu,
    (m, num, i, all) => decimal(num, GENITIVE.test(before(all, i)) ? "gen" : "nom"));
  s = s.replace(/(?<![\p{L}\d])(\d+)(?![\p{L}\d])/gu, (m, num, i, all) => {
    if (num.length > 9 || /^0\d/.test(num)) return digits(num);
    const n = Number(num);
    const { kase, gender } = shape(n, all, i, i + num.length);
    return number(n, kase, gender);
  });

  for (const [from, to] of ABBR) {
    s = s.replace(from, (m, ...rest) => {
      const all = rest[rest.length - 1];
      const i = rest[rest.length - 2];
      return to + (m.endsWith(".") && typeof all === "string" ? endDot(all, i + m.length) : "");
    });
  }
  s = s.replace(/(?<!\p{L})г\.\s?(?=\p{Lu})/gu, (m, i, all) =>
    (PREPOSITIONAL.test(before(all, i)) ? "городе " : GENITIVE.test(before(all, i)) ? "города " : "город "));

  s = s.replace(/\s*&\s*/g, " и ");
  s = s.replace(/[«»“”„"]/g, '"');
  s = s.replace(/[*_`#|~^]/g, " ");

  return s.replace(/\s+([.,;:!?…])/g, "$1").replace(/\s+/g, " ").trim();
}
