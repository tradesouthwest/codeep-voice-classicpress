// Немецкая нормализация: числа, даты, деньги, единицы и сокращения словами.
//
// Падеж порядкового числа выводится из слова слева: «am 3. Oktober» —
// «am dritten», «der 3. Oktober» — «der dritte». Где его не узнать,
// берём форму без артикля, как читают дату сами по себе: «dritter Oktober».
//
// Порядок правил не случаен: сокращения раньше всего, потому что точка
// в «Nr. 5» иначе сойдёт за порядковое число; даты раньше времени и денег,
// деньги и единицы раньше голых чисел.

import { cardinal, decimal, digits, ordinal, year } from "./words-de.js?ver=0.6.3";

const L = "\\p{L}";
const START = `(?<![${L}\\d.,])`;
const END = `(?![${L}\\d])`;
const re = (src, flags = "gu") => new RegExp(src, flags);

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const MONTH_SHORT = { jan: 1, jän: 1, jänner: 1, feb: 2, feber: 2, febr: 2, mär: 3, mrz: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, okt: 10, nov: 11, dez: 12 };
const MONTH_RE = `(?:${MONTHS.join("|")}|Jänner|Feber|(?:Jan|Jän|Feb|Febr|Mär|Mrz|Apr|Jun|Jul|Aug|Sept?|Okt|Nov|Dez)(?:\\.|(?![${L}])))`;
const DAYS = { Mo: "Montag", Di: "Dienstag", Mi: "Mittwoch", Do: "Donnerstag", Fr: "Freitag", Sa: "Samstag", So: "Sonntag" };
const WEEKDAY = "(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonnabend|Sonntag)";

/** Число, как его пишут по-немецки: 1.234,56 и 12 000 и 12'000. */
const NUM = "\\d{1,3}(?:[.'’\\u00a0\\u202f]\\d{3})+(?:,\\d+)?(?!\\d)|\\d+(?:,\\d+)?";

/** Знак и слово: [единственное, множественное, «один»]. */
const CURRENCY = {
  "€": ["Euro", "Euro", "ein"], "EUR": ["Euro", "Euro", "ein"], "Euro": ["Euro", "Euro", "ein"],
  "$": ["Dollar", "Dollar", "ein"], "USD": ["Dollar", "Dollar", "ein"], "US-Dollar": ["US-Dollar", "US-Dollar", "ein"], "Dollar": ["Dollar", "Dollar", "ein"],
  "£": ["Pfund", "Pfund", "ein"], "GBP": ["Pfund", "Pfund", "ein"],
  "CHF": ["Franken", "Franken", "ein"], "Fr\\.": ["Franken", "Franken", "ein"], "Franken": ["Franken", "Franken", "ein"],
  "¥": ["Yen", "Yen", "ein"],
};
const CURRENCY_RE = "US-Dollar|Dollar|Euro|Franken|EUR|USD|GBP|CHF|€|\\$|£|¥";

const SCALE = {
  "Tsd": ["Tausend", "Tausend", "ein"], "Mio": ["Million", "Millionen", "eine"], "Mrd": ["Milliarde", "Milliarden", "eine"], "Bio": ["Billion", "Billionen", "eine"],
  "Million": ["Million", "Millionen", "eine"], "Millionen": ["Million", "Millionen", "eine"],
  "Milliarde": ["Milliarde", "Milliarden", "eine"], "Milliarden": ["Milliarde", "Milliarden", "eine"],
};
const SCALE_RE = "Tsd\\.?|Mio\\.?|Mrd\\.?|Bio\\.(?=\\s)|Millionen|Million|Milliarden|Milliarde";

const same = (w, one = "ein") => [w, w, one];
const UNITS = {
  "km/h": same("Kilometer pro Stunde"), "m/s": same("Meter pro Sekunde"), "km²": same("Quadratkilometer"),
  "m²": same("Quadratmeter"), "qm": same("Quadratmeter"), "m³": same("Kubikmeter"),
  "km": same("Kilometer"), "cm": same("Zentimeter"), "mm": same("Millimeter"), "m": same("Meter"),
  "kg": same("Kilogramm"), "mg": same("Milligramm"), "g": same("Gramm"), "t": ["Tonne", "Tonnen", "eine"],
  "ml": same("Milliliter"), "l": same("Liter"),
  "kB": same("Kilobyte"), "KB": same("Kilobyte"), "MB": same("Megabyte"), "GB": same("Gigabyte"), "TB": same("Terabyte"),
  "Mbit/s": same("Megabit pro Sekunde"), "MBit/s": same("Megabit pro Sekunde"), "Gbit/s": same("Gigabit pro Sekunde"),
  "kHz": same("Kilohertz"), "MHz": same("Megahertz"), "GHz": same("Gigahertz"), "Hz": same("Hertz"),
  "TWh": ["Terawattstunde", "Terawattstunden", "eine"], "GWh": ["Gigawattstunde", "Gigawattstunden", "eine"], "MWh": ["Megawattstunde", "Megawattstunden", "eine"],
  "GW": same("Gigawatt"), "MW": same("Megawatt"), "Nm": same("Newtonmeter"),
  "kWh": ["Kilowattstunde", "Kilowattstunden", "eine"], "Wh": ["Wattstunde", "Wattstunden", "eine"],
  "kW": same("Kilowatt"), "W": same("Watt"), "V": same("Volt"), "mAh": ["Milliamperestunde", "Milliamperestunden", "eine"],
  "ms": ["Millisekunde", "Millisekunden", "eine"], "Sek.": ["Sekunde", "Sekunden", "eine"], "Min.": ["Minute", "Minuten", "eine"],
  "min": ["Minute", "Minuten", "eine"], "Std.": ["Stunde", "Stunden", "eine"], "h": ["Stunde", "Stunden", "eine"],
  "px": same("Pixel"), "dpi": same("dpi"), "°C": same("Grad Celsius"), "° C": same("Grad Celsius"), "°": same("Grad"),
  "%": same("Prozent"), "‰": same("Promille"), "ct": same("Cent"), "Cent": same("Cent"),
};
const UNIT_RE = Object.keys(UNITS).sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + (/[\p{L}]$/u.test(u) ? `(?![${L}\\d])` : "")).join("|");

/**
 * Сокращения. Пробел внутри может быть обычным, неразрывным или узким,
 * а может и не быть вовсе.
 */
const ABBR = [
  ["z\\.~B\\.", "zum Beispiel"], ["d\\.~h\\.", "das heißt"], ["u\\.~a\\.~m\\.", "und anderes mehr"], ["u\\.~a\\.", "unter anderem"],
  ["u\\.~[äÄ]\\.", "und Ähnliches"], ["o\\.~[äÄ]\\.", "oder Ähnliches"], ["o\\.~g\\.", "oben genannte"], ["u\\.~U\\.", "unter Umständen"],
  ["i\\.~d\\.~R\\.", "in der Regel"], ["i\\.~H\\.~v\\.", "in Höhe von"], ["m\\.~E\\.", "meines Erachtens"], ["z\\.~T\\.", "zum Teil"],
  ["z\\.~Zt?\\.", "zurzeit"], ["v\\.~a\\.", "vor allem"], ["s\\.~o\\.", "siehe oben"], ["s\\.~u\\.", "siehe unten"],
  ["v\\.~Chr\\.", "vor Christus"], ["n\\.~Chr\\.", "nach Christus"], ["u\\.~v\\.~m\\.", "und vieles mehr"], ["usw\\.", "und so weiter"],
  ["etc\\.", "et cetera"], ["bzw\\.", "beziehungsweise"], ["bspw\\.", "beispielsweise"], ["ca\\.", "circa"], ["ggf\\.", "gegebenenfalls"],
  ["evtl\\.", "eventuell"], ["inkl\\.", "inklusive"], ["exkl\\.", "exklusive"], ["zzgl\\.", "zuzüglich"], ["abzgl\\.", "abzüglich"],
  ["vgl\\.", "vergleiche"], ["sog\\.", "sogenannte"], ["gem\\.", "gemäß"], ["bzgl\\.", "bezüglich"], ["max\\.", "maximal"], ["min\\.(?=\\s*\\d)", "mindestens"],
  ["e\\.~V\\.", "E-Vau"], ["MwSt\\.?(?!\\p{L})", "Mehrwertsteuer"], ["USt\\.?(?!\\p{L})", "Umsatzsteuer"], ["UStG(?!\\p{L})", "Umsatzsteuergesetz"],
  ["mind\\.", "mindestens"], ["ü\\.(?=\\s*(?:NHN|NN|M\\.))", "über"], ["insb\\.", "insbesondere"], ["Abs\\.(?=\\s*\\d)", "Absatz"], ["Art\\.(?=\\s*\\d)", "Artikel"],
  ["Nr\\.", "Nummer"], ["op\\.(?=\\s*\\d)", "Opus"], ["Abb\\.", "Abbildung"], ["Kap\\.", "Kapitel"], ["Bd\\.(?=\\s*\\d)", "Band"], ["Tab\\.(?=\\s*\\d)", "Tabelle"],
  ["S\\.(?=\\s*\\d)", "Seite"], ["Tel\\.", "Telefon"], ["Dipl\\.-Ing\\.", "Diplomingenieur"], ["Dr\\.", "Doktor"], ["Prof\\.", "Professor"],
  ["Hr\\.(?=\\s+\\p{Lu})", "Herr"], ["Fr\\.(?=\\s+\\p{Lu}\\p{Ll}{2})", "Frau"], ["St\\.(?=\\s+\\p{Lu})", "Sankt"], ["Jh\\.", "Jahrhundert"], ["Jhdt?\\.", "Jahrhundert"],
];
/**
 * Буквы по-немецки. Аббревиатуру без гласных словом не прочесть, и модель
 * на ней сбивается: «PHP und CSS» она глотала целиком.
 */
const LETTER = { A: "A", B: "Be", C: "Ce", D: "De", E: "E", F: "Ef", G: "Ge", H: "Ha", I: "I", J: "Jot", K: "Ka", L: "El", M: "Em",
  N: "En", O: "O", P: "Pe", Q: "Ku", R: "Er", S: "Es", T: "Te", U: "U", V: "Vau", W: "We", X: "Ix", Y: "Ypsilon", Z: "Zet" };
const spell = (w) => [...w.toUpperCase()].map((c) => LETTER[c]).join("-");
/** Гласная есть, но читают всё равно по буквам, а модель читает словом. */
const SPELLED = /(?<![\p{L}\d])(?:GmbH|SAP|FAQ|WCAG)(?![\p{L}\d])/gu;

const SPACE = "[ \\u00a0\\u202f]?";
const ABBR_RULES = ABBR.map(([src, word]) => [re(`(?<![${L}\\d])${src.replace(/~/g, SPACE)}`), word]);

const ENTITIES = {
  amp: " und ", nbsp: " ", lt: " kleiner als ", gt: " größer als ", mdash: " – ", ndash: " – ", hellip: "…", shy: "",
  quot: '"', "#39": "'", apos: "'", laquo: '"', raquo: '"', ldquo: '"', rdquo: '"', bdquo: '"', lsquo: "'", rsquo: "'", sbquo: "'",
  "#8211": " – ", "#8212": " – ", "#8217": "'", "#8218": "'", "#8220": '"', "#8221": '"', "#8222": '"', "#160": " ", "#8239": " ",
  euro: "€", sect: "§", deg: "°", times: "×",
};

const toNumber = (raw) => {
  const [whole, fraction] = raw.replace(/[.'’  ](?=\d{3})/g, "").split(",");
  return { whole, fraction: fraction || "" };
};

/**
 * Точка сокращения, если она же и конец предложения. Заглавная буква здесь
 * ничего не доказывает, с неё начинается любое существительное. Поэтому
 * смотрим на слова, с которых начинают фразу и которые существительными
 * не бывают.
 */
const OPENER = /^\s+["„«(]?(?:Der|Die|Das|Den|Dem|Des|Ein|Eine|Einen|Einem|Es|Er|Sie|Wir|Ihr|Ich|Man|In|Im|Am|An|Auf|Aus|Bei|Mit|Nach|Seit|Von|Vor|Zu|Zum|Zur|Für|Und|Oder|Aber|Doch|Denn|Wenn|Wer|Was|Wie|Wo|Warum|Da|Dann|Danach|Daher|Damit|Dabei|Deshalb|Dies|Diese|Dieser|Dieses|Hier|Heute|Jetzt|Auch|Nur|So|Nun|Alle|Beide|Viele|Einige|Kein|Keine|Ob|Als|Um|Unter|Über|Durch|Ohne|Zwischen|Während|Weil|Trotz|Wegen)(?!\p{L})/u;
const endDot = (s, i) => (/^\s*$/.test(s.slice(i)) || OPENER.test(s.slice(i)) ? "." : "");

/** После этих слов всегда идёт имя или номер, точкой фразу они не кончают. */
const NEVER_LAST = /^(?:Doktor|Professor|Diplomingenieur|Herr|Frau|Sankt|Nummer|Seite|Absatz|Artikel|Band|Tabelle|Abbildung|Kapitel|Opus|vergleiche|sogenannte|circa|zum Beispiel|das heißt|maximal|mindestens|über|beziehungsweise|inklusive|exklusive|zuzüglich|abzüglich|eventuell|gegebenenfalls|beispielsweise|unter anderem|zum Teil|vor allem|insbesondere|bezüglich|gemäß|in Höhe von)$/;

const FEMININE = /(?:ung|heit|keit|schaft|tion|sion|tät|ik|ur|ei|anz|enz|e)$/;
const MASCULINE_E = /^(?:Name|Kunde|Gedanke|Kollege|Experte|Junge|Haufe|Auge|Ende|Interesse|Gebäude|Getränk|Gemüse)$/;

/** «1» перед существительным: «ein Tag», «eine Woche». */
function one(noun) {
  if (!noun || !/^\p{Lu}/u.test(noun)) return "eins";
  return FEMININE.test(noun) && !MASCULINE_E.test(noun) ? "eine" : "ein";
}

/** Число словами, с дробью. */
function say(raw, single = "eins") {
  const { whole, fraction } = toNumber(raw);
  if (fraction) return decimal(whole, fraction);
  if (whole.length > 1 && whole.startsWith("0")) return digits(whole);
  return cardinal(whole, single);
}

/** Число и слово после него в нужном числе. */
function counted(raw, [single, many, article]) {
  const { whole, fraction } = toNumber(raw);
  const isOne = !fraction && Number(whole) === 1;
  return `${say(raw, article)} ${isOne ? single : many}`;
}

function money(raw, [single, many]) {
  const { whole, fraction } = toNumber(raw);
  if (fraction.length !== 2) return fraction ? `${decimal(whole, fraction)} ${many}` : counted(raw, [single, many, "ein"]);
  const cents = Number(fraction);
  const major = Number(whole);
  if (!cents) return counted(whole, [single, many, "ein"]);
  if (!major) return `${cardinal(cents, "ein")} Cent`;
  return `${cardinal(major, "ein")} ${major === 1 ? single : many} ${cardinal(cents)}`;
}

/** Окончание порядкового по слову слева. */
function ending(lead) {
  const words = lead.trimEnd().split(/\s+/);
  const last = (words.at(-1) || "").replace(/^["„«(]+/, "");
  const prev = words.at(-2) || "";
  const low = last.toLowerCase();
  if (/^(?:am|im|zum|zur|vom|beim|dem|den|des|bis|ab|seit|einen|einem|einer|eines|diesem|diesen|dieser|jedem|jeden|meinem|meinen|seinem|seinen|seiner|ihrem|ihren|ihrer|unserem|unseren|unserer|keinen|keinem|keiner)$/.test(low)) return "en";
  if (low === "der") {
    // «in der 2. Auflage», «Ende der 2. Woche» — не именительный
    if (/^(?:in|an|auf|mit|bei|nach|seit|von|aus|zu|unter|über|vor|hinter|neben|zwischen|während|wegen|trotz|laut|ab|innerhalb|außerhalb)$/i.test(prev)) return "en";
    return /^\p{Lu}\p{Ll}/u.test(prev) && last === "der" ? "en" : "e";
  }
  if (/^(?:die|das|ins|ans|aufs|eine|diese|dieses|jede|jedes|jeder|meine|seine|ihre|unsere|keine)$/.test(low)) return "e";
  if (/^(?:ein|mein|sein|ihr|unser|kein)$/.test(low)) return "er";
  // «am Montag, 3. Oktober» и «am Montag, den 3. Oktober»
  if (re(`(?:^|\\s)(?:am|vom|zum|bis)\\s+${WEEKDAY},?$`, "iu").test(lead.trimEnd())) return "en";
  return null;
}

/** После этих слов стоит номер, а не количество: «Paragraf eins», а не «ein». */
const NUMBERED = /(?:Paragraf|Paragrafen|Artikel|Absatz|Nummer|Seite|Kapitel|Band|Teil|Satz|Platz|Rang|Typ|Formel|Opus|Abbildung|Tabelle|Klasse|Stufe|Phase|Version|Punkt|Schritt|Raum|Zimmer|Gleis|Linie|Tag|Woche)\s+$/;

/** Слова, которым номер с точкой подходит и без артикля слева. */
const COUNTED = /^(?:Jahrhundert|Platz|Rang|Auflage|Ausgabe|Fassung|Version|Generation|Kapitel|Teil|Band|Satz|Akt|Schritt|Stufe|Phase|Abschnitt|Stock|Etage|Klasse|Runde|Spieltag|Spiel|Staffel|Folge|Liga|Bundesliga|Mannschaft|Geburtstag|Jahrestag|Semester|Quartal|Halbjahr|Lebensjahr|Weltkrieg|Minute|Stunde|Woche|Tag|Monat|Preis|Sinfonie|Album|Buch|Wahl|Ordnung|Reihe)(?:s|es|e|en|n)?(?!\p{L})/u;

function dayWord(n, lead) { return ordinal(n, ending(lead) ?? "er"); }

const monthWord = (raw) => {
  const key = raw.replace(/\.$/, "");
  if (MONTHS.includes(key) || /^(?:Jänner|Feber)$/.test(key)) return key;
  return MONTHS[MONTH_SHORT[key.toLowerCase()] - 1];
};

const fullYear = (y) => (y.length === 2 ? Number(y) + (Number(y) < 70 ? 2000 : 1900) : Number(y));

function spellHost(host) {
  return host.split(".").join(" Punkt ").replace(/[-_]/g, " ");
}

export function normalizeDe(text) {
  let s = text.replace(/&(#?\w+);/g, (m, name) => ENTITIES[name.toLowerCase()] ?? " ");
  s = s.replace(/[­​]/g, "").replace(/[   ]/g, " ");
  s = s.replace(/\[\/?[a-z0-9_-]+(?:\s[^\]]*)?\]/gi, " ").replace(/\[\d+\]/g, " ");
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ");

  s = s.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => spellHost(m.replace("@", " ät ")).replace(/\s+/g, " "));
  s = s.replace(/\bhttps?:\/\/(?:www\.)?([^\s/<>"]+)(\/\S*)?/gi, (m, host) => spellHost(host.replace(/[.,;:]$/, "")) + (/[.,;:]$/.test(m) ? m.at(-1) : ""));
  s = s.replace(/\bwww\.([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi, (m, host) => spellHost(host));

  // Nutzer:innen, Nutzer*innen: знак внутри слова немой, остаётся короткий шов
  s = s.replace(/(\p{Ll})[:*_·](in(?:nen)?)(?!\p{L})/gu, "$1-$2");

  for (const [rule, word] of ABBR_RULES) s = s.replace(rule, (m, ...a) => word + (NEVER_LAST.test(word) ? "" : endDot(a.at(-1), a.at(-2) + m.length)));
  s = s.replace(/(\p{L})str\.(?=\s*\d|\s+\p{Lu}|\s*[,;)]|\s*$)/gu, "$1straße");
  s = s.replace(re(`(?<![${L}])(Mo|Di|Mi|Do|Fr|Sa|So)\\.?\\s*[-–—]\\s*(Mo|Di|Mi|Do|Fr|Sa|So)(?:\\.|(?![${L}]))`), (m, a, b) => `${DAYS[a]} bis ${DAYS[b]}`);

  // Номер книги и прочие цифры через несколько дефисов: по цифре. Дату
  // вида 2026-11-25 пропускаем, у неё своё правило ниже
  s = s.replace(/(?<![\p{L}\d-])\d+(?:-\d+){2,}(?:-X)?(?![\p{L}\d])/gu, (m) =>
    /^\d{4}-\d{2}-\d{2}$/.test(m) ? m : m.split("-").map((p) => (p === "X" ? "X" : digits(p))).join(", "));

  // Телефон: по цифре. Начинается с плюса или нуля, иначе это просто число.
  s = s.replace(/(?<![\p{L}\d.,-])(?:\+\d{1,3}|0\d{1,5})[ \/()-]{0,2}(?:\(0\))?[ \/()-]{0,2}\d{2,}(?:[ \/-]\d{2,})*(?![\p{L}\d.,]\d)/gu, (m) =>
    (m.startsWith("+") ? "plus " : "") + (m.match(/\d+/g) || []).map(digits).join(", "));

  // Даты. 2026-11-25 и 25.11.2026 и 25.11. и «3. Oktober 2026»
  s = s.replace(/(?<![\d.])(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (m, y, mo, d, at, str) =>
    (+mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31) ? `${dayWord(+d, str.slice(0, at))} ${MONTHS[+mo - 1]} ${year(+y)}` : m);
  s = s.replace(/(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?![\d.]\d|\d)/g, (m, d, mo, y, at, str) =>
    (+mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31) ? `${dayWord(+d, str.slice(0, at))} ${MONTHS[+mo - 1]} ${year(fullYear(y))}` : m);
  // Без года дата похожа на версию в конце фразы: «ab PHP 7.4. Danach …».
  // Поэтому верим только слову слева или записи с ведущим нулём
  s = s.replace(/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(?!\d)/g, (m, d, mo, at, str) => {
    const lead = str.slice(0, at);
    const sure = /^0|\.0/.test(m) || (ending(lead) && !/(?:^|\s)(?:ab|bis)\s+$/i.test(lead)) || /(?:Stand|Datum|Termin):?\s*$/.test(lead) || (/^\s*$/.test(lead) && d.length === 2);
    return sure && +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? `${dayWord(+d, lead)} ${MONTHS[+mo - 1]}${endDot(str, at + m.length)}` : m;
  });
  s = s.replace(re(`(?<![\\d.,])(\\d{1,2})\\.(?:\\s*(?:bis|[-–—])\\s*|\\s+(und|oder)\\s+)(\\d{1,2})\\.\\s+(${MONTH_RE})(?:\\s+(\\d{4}))?`), (m, a, link, b, mo, y, at, str) => {
    const end = ending(str.slice(0, at)) ?? "er";
    return `${ordinal(+a, end)} ${link || "bis"} ${ordinal(+b, end)} ${monthWord(mo)}${y ? ` ${year(+y)}` : ""}`;
  });
  s = s.replace(re(`(?<![\\d.,])(\\d{1,2})\\.\\s*(${MONTH_RE})(?:\\s+(\\d{4})(?![\\d.,]\\d))?`), (m, d, mo, y, at, str) =>
    `${dayWord(+d, str.slice(0, at))} ${monthWord(mo)}${y ? ` ${year(+y)}` : ""}`);
  s = s.replace(re(`(${MONTHS.join("|")}|Sommer|Winter|Herbst|Frühjahr|Frühling|Jahr|Jahre|Jahres|Anfang|Mitte|Ende|seit|anno)\\s+(1[1-9]\\d\\d|20\\d\\d)${END}(?!\\s*(?:${CURRENCY_RE}|${UNIT_RE}))(?![.,]\\d)`), (m, w, y) => `${w} ${year(+y)}`);

  // Время и счёт. «16:9» и «2:1» — не время
  s = s.replace(/(?<![\d:.,])([01]?\d|2[0-4])[:.]([0-5]\d)(?::[0-5]\d)?\s*Uhr\b/g, (m, h, min) => `${cardinal(h, "ein")} Uhr${+min ? ` ${cardinal(min)}` : ""}`);
  s = s.replace(/(?<![\d:.,])([01]?\d|2[0-4])\s*[-–—]\s*([01]?\d|2[0-4])\s*Uhr\b/g, (m, a, b) => `${cardinal(a, "ein")} bis ${cardinal(b, "ein")} Uhr`);
  s = s.replace(/(?<![\d:.,])([01]?\d|2[0-4])\s*Uhr\b/g, (m, h) => `${cardinal(h, "ein")} Uhr`);
  // Длительность: «1:28:52»
  s = s.replace(/(?<![\d:.,])(\d{1,2}):([0-5]\d):([0-5]\d)(?![\d:])(?:\s?(?:Std\.|h)(?!\p{L}))?/gu, (m, h, min, sec) =>
    `${counted(h, UNITS.h)} ${counted(String(+min), UNITS.min)} ${counted(String(+sec), ["Sekunde", "Sekunden", "eine"])}`);
  s = s.replace(/(?<![\d:.,])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g, (m, h, min) => `${cardinal(h, "ein")} Uhr${+min ? ` ${cardinal(min)}` : ""}`);
  s = s.replace(/(?<![\d:.,])(\d{1,3}):(\d{1,3})(?![\d:])/g, (m, a, b) => `${cardinal(a)} zu ${cardinal(b)}`);

  // Годы и диапазоны лет раньше прочих диапазонов
  s = s.replace(/(?<![\d.,])(1[1-9]\d\d|20\d\d)\s*[-–—\/]\s*(1[1-9]\d\d|20\d\d)(?![\d.,]\d)(?!\d)/g, (m, a, b) => `${year(+a)} bis ${year(+b)}`);
  s = s.replace(/(?<![\d.,])(\d{2,4})er(?=[-\s]Jahre|[\s,.;!?)-]|$)/g, (m, n) => `${n.length === 4 ? year(+n) : cardinal(n)}er`);

  // Отрицательное число: минус вплотную к цифре и не внутри слова или диапазона
  s = s.replace(/(^|[\s("„])[-−–](?=\d)/g, "$1minus ");
  s = s.replace(/(\d)\s*±\s*(\d)/g, "$1 plus minus $2").replace(/±/g, " plus minus ");

  // Диапазон: «10–12 Teilnehmer»
  s = s.replace(re(`(?<![${L}\\d.,-])(${NUM})\\s?[-–—]\\s?(${NUM})(?![\\d-])(?!\\.\\d)`), (m, a, b) => `${a} bis ${b}`);

  // Деньги
  s = s.replace(re(`(${CURRENCY_RE})\\s?(${NUM})(?:\\s?(${SCALE_RE})(?![${L}]))?`), (m, c, n, scale) => {
    if (/^\p{L}/u.test(c) && !/^[A-Z]{3}$/.test(c)) return m;
    return scale ? `${counted(n, SCALE[scale.replace(/\.$/, "")])} ${CURRENCY[c][1]}` : money(n, CURRENCY[c]);
  });
  s = s.replace(re(`${START}(${NUM})\\s?(${SCALE_RE})(?![${L}])(?:\\s?(${CURRENCY_RE})(?![${L}]))?`), (m, n, scale, c, at, str) => {
    const dot = !c && m.endsWith(".") ? endDot(str, at + m.length) : "";
    return `${counted(n, SCALE[scale.replace(/\.$/, "")])}${c ? ` ${CURRENCY[c][1]}` : ""}${dot}`;
  });
  s = s.replace(re(`${START}(${NUM})(?:,[-–—]+)?\\s?(${CURRENCY_RE})(?![${L}])`), (m, n, c) => money(n, CURRENCY[c]));
  s = s.replace(re(`(?<![${L}\\d])Mio\\.`), "Millionen").replace(re(`(?<![${L}\\d])Mrd\\.`), "Milliarden");

  // Единицы. «3,5-mm-Buchse» — единица внутри слова через дефис
  s = s.replace(re(`${START}(${NUM})-(${UNIT_RE})(?=-\\p{L})`), (m, n, u) => `${say(n, "ein")} ${UNITS[u][1]}`);
  s = s.replace(re(`${START}(${NUM})\\s?(${UNIT_RE})`), (m, n, u, at, str) => {
    const dot = u.endsWith(".") ? endDot(str, at + m.length) : "";
    return counted(n, UNITS[u]) + dot;
  });
  s = s.replace(/§§\s*/g, "Paragrafen ").replace(/§\s*/g, "Paragraf ");

  // Порядковые. Номер в начале блока — пункт списка, а не порядковое
  s = s.replace(/^\s*(\d{1,2})\.\s+(?=(\p{L}+))/u, (m, n, next) => (COUNTED.test(next) ? m : `${cardinal(n)}. `));
  s = s.replace(/(?<![\d.,])(\d{1,3})\.\s+(und|oder|bis|sowie)\s+(\d{1,3})\.(?=\s+\p{L})/gu, (m, a, link, b, at, str) => {
    const end = ending(str.slice(0, at)) ?? "er";
    return `${ordinal(+a, end)} ${link} ${ordinal(+b, end)}`;
  });
  s = s.replace(/(?<![\d.,])(\d{1,3})\.(?=\s+(\p{L}+))/gu, (m, n, next, at, str) => {
    const end = ending(str.slice(0, at));
    if (end) return ordinal(+n, end);
    // Без слова-подсказки порядковое только перед словом, которое само
    // требует номера: иначе «Es waren 12. Danach …» потеряло бы конец фразы
    if (!COUNTED.test(next)) return m;
    // «im gesamten 19. Jahrhundert»: падеж видно по прилагательному
    if (/\p{Ll}(?:en|em)\s+$/u.test(str.slice(0, at))) return ordinal(+n, "en");
    return ordinal(+n, /^(?:Jahrhundert|Kapitel|Semester|Quartal|Halbjahr|Lebensjahr|Jahr|Album|Spiel|Buch)/.test(next) ? "es" : FEMININE.test(next) ? "e" : "er");
  });

  // Дроби, умножение, версии
  const FRACTION = { "1/2": "ein halb", "1/3": "ein Drittel", "2/3": "zwei Drittel", "1/4": "ein Viertel", "3/4": "drei Viertel", "½": "ein halb", "⅓": "ein Drittel", "⅔": "zwei Drittel", "¼": "ein Viertel", "¾": "drei Viertel" };
  s = s.replace(/(?<![\d/])[1-3]\/[2-4](?![\d/])/g, (m) => FRACTION[m] ?? m).replace(/(\d)\s?([½⅓⅔¼¾])/g, (m, n, f) => `${n} ${FRACTION[f].replace("ein halb", "einhalb").replace(/^ein /, "ein ")}`).replace(/[½⅓⅔¼¾]/g, (m) => FRACTION[m]);
  s = s.replace(/(\d)\s*[×x]\s*(?=\d)/g, "$1 mal ");
  s = s.replace(/(?<![\d.,])\d{1,3}(?:[.'’]\d{3})+(?![\d.]|,\d)/g, (m) => cardinal(m.replace(/\D/g, "")));
  s = s.replace(/(?<![\p{L}\d.,])(\d+(?:\.\d+)+)(?!\d)/gu, (m) => m.split(".").map((p) => (p.length > 1 && p.startsWith("0") ? digits(p) : cardinal(p))).join(" Punkt "));

  // Голые числа. 1100…1999 без точки читаем сотнями: так читают годы,
  // и количества тоже («zwölfhundert Besucher»), поэтому гадать не нужно
  s = s.replace(re(`(?<![${L}\\d.,])(${NUM})(?![\\d${L}])(\\s+(\\p{L}+))?`), (m, n, tail = "", noun, at, str) =>
    (/^1[1-9]\d\d$/.test(n) ? year(+n) : say(n, NUMBERED.test(str.slice(0, at)) ? "eins" : one(noun))) + tail);
  // Буквы вплотную к цифрам: «MP3», «H2O», «A4»
  s = s.replace(/(\p{L})(\d+)/gu, (m, c, n) => `${c} ${say(n)}`).replace(/(\d+)(\p{L})/gu, (m, n, c) => `${say(n)} ${c}`);
  s = s.replace(/\d+/g, (m) => ` ${say(m)} `);

  // «das Set 49 Euro» модель глотает до «das Z 49», а «Küchenset» читает
  // «Küchensit». Замер Whisper, оба голоса: перед числом «Set» 18 из 32,
  // «Sett» 23, «Sätt» 30; составные «-set» 10 из 48, «-sett» 44.
  // Гласные перед «set» ограничены, чтобы не задеть глаголы («Preiset»).
  s = s.replace(/(?<!\p{L})(\p{Lu}\p{Ll}+[^\P{Ll}iuäöü])set(s?)(?!\p{L})/gu, "$1sett$2").replace(/(?<!\p{L})Set(s?)(?!\p{L})/gu, "Sätt$1");
  s = s.replace(SPELLED, spell).replace(/(?<![\p{L}\d])[BCDFGHJKLMNPQRSTVWXZ]{2,5}(?![\p{L}\d])/gu, spell);
  s = s.replace(/\s*&\s*/g, " und ").replace(/(\s)\+(\s)/g, "$1plus$2").replace(/\s=\s/g, " gleich ").replace(/\s~\s?/g, " circa ");
  s = s.replace(/€/g, " Euro").replace(/%/g, " Prozent").replace(/©|®|™/g, " ");
  s = s.replace(/[«»“”„"‚‘]/g, '"').replace(/[*_`#|~^]/g, " ");
  return s.replace(/\s+([.,;:!?])/g, "$1").replace(/\s+/g, " ").trim();
}
