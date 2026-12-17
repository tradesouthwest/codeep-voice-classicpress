// Что не прозвучит: счётчики и названия пропущенных частей статьи.
//
// Строки живут здесь, а не в PHP. Раньше PHP отдавал пару «одна,
// несколько», и по-русски выходило «2 таблиц»: форм там три
// («1 таблица, 2 таблицы, 5 таблиц»), а в других языках бывает и шесть.
// Теперь форму выбирает wp.i18n по правилам языка, а переводы приходят
// штатно, JSON-файлом языкового пакета WordPress.org. Как он попадает
// на страницу, хотя этот модуль не зарегистрированный скрипт, а импорт:
// Codeep_Voice_Admin::skipped_translations().
//
// Каждый вызов _n() и _x() написан целиком, строковыми литералами,
// и домен тоже: wp i18n make-pot и сборщик каталога на translate.wordpress.org
// видят только литералы. Домен в константе, строка из переменной: и то,
// и другое молча выпадает из каталога, и переводчики строки не увидят.

/** Без wp.i18n: английские формы и ничего лишнего. */
const FALLBACK = {
  _n: (single, plural, n) => (n === 1 ? single : plural),
  _x: (text) => text,
  sprintf: (format, ...args) => {
    let i = 0;
    return String(format).replace(/%(\d+\$)?s/g, () => String(args[i++]));
  },
};

/**
 * «2 таблицы». Число стоит внутри строки, а не перед ней: переводчик
 * вправе поставить его в другое место.
 */
export function countLabel(kind, n, i18n) {
  const { _n } = i18n || FALLBACK;
  const sprintf = (i18n && i18n.sprintf) || FALLBACK.sprintf;
  switch (kind) {
    case "code":
      /* translators: %s: number of code blocks */
      return sprintf(_n("%s code block", "%s code blocks", n, "codeep-voice-for-posts"), n);
    case "table":
      /* translators: %s: number of tables */
      return sprintf(_n("%s table", "%s tables", n, "codeep-voice-for-posts"), n);
    case "image":
      /* translators: %s: number of images */
      return sprintf(_n("%s image", "%s images", n, "codeep-voice-for-posts"), n);
    case "caption":
      /* translators: %s: number of image captions */
      return sprintf(_n("%s image caption", "%s image captions", n, "codeep-voice-for-posts"), n);
    case "embed":
      /* translators: %s: number of embedded items, such as videos */
      return sprintf(_n("%s embed", "%s embeds", n, "codeep-voice-for-posts"), n);
    case "quote":
      /* translators: %s: number of pull quotes */
      return sprintf(_n("%s pull quote", "%s pull quotes", n, "codeep-voice-for-posts"), n);
    case "form":
      /* translators: %s: number of form fields */
      return sprintf(_n("%s form field", "%s form fields", n, "codeep-voice-for-posts"), n);
    case "hidden":
      /* translators: %s: number of pieces of hidden text */
      return sprintf(_n("%s piece of hidden text", "%s pieces of hidden text", n, "codeep-voice-for-posts"), n);
    case "figure":
      /* translators: %s: number of figures */
      return sprintf(_n("%s figure", "%s figures", n, "codeep-voice-for-posts"), n);
    default:
      /* translators: %s: number of other blocks */
      return sprintf(_n("%s other block", "%s other blocks", n, "codeep-voice-for-posts"), n);
  }
}

/**
 * Название без числа, для значка у каждого пропуска в списке.
 * Отдельная строка, а не счётчик для единицы с отрезанной «1 »: в переводе
 * число может стоять не в начале, и отрезать было бы нечего.
 */
export function kindName(kind, i18n) {
  const { _x } = i18n || FALLBACK;
  switch (kind) {
    case "code":    return _x("code block", "skipped part of a post", "codeep-voice-for-posts");
    case "table":   return _x("table", "skipped part of a post", "codeep-voice-for-posts");
    case "image":   return _x("image", "skipped part of a post", "codeep-voice-for-posts");
    case "caption": return _x("image caption", "skipped part of a post", "codeep-voice-for-posts");
    case "embed":   return _x("embed", "skipped part of a post", "codeep-voice-for-posts");
    case "quote":   return _x("pull quote", "skipped part of a post", "codeep-voice-for-posts");
    case "form":    return _x("form field", "skipped part of a post", "codeep-voice-for-posts");
    case "hidden":  return _x("hidden text", "skipped part of a post", "codeep-voice-for-posts");
    case "figure":  return _x("figure", "skipped part of a post", "codeep-voice-for-posts");
    default:        return _x("other block", "skipped part of a post", "codeep-voice-for-posts");
  }
}

/** «2 блока кода, 1 таблица»: по одному счётчику на вид, в порядке появления. */
export function skippedSummary(skipped, i18n) {
  const counts = new Map();
  for (const s of skipped || []) counts.set(s.kind, (counts.get(s.kind) || 0) + 1);
  return [...counts].map(([kind, n]) => countLabel(kind, n, i18n)).join(", ");
}
