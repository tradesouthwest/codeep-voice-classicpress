// Извлечение тела статьи.
//
// Вход — готовый HTML поста, выход — блоки для озвучки.
// Таблица решений — doc/testing.md §2. Правило по умолчанию для всего
// незнакомого: **пропустить**. Тишина не раздражает; прочитанный вслух
// [su_button] раздражает сильно.

/** Куски страницы, которые телом статьи не являются никогда. */
const NOT_BODY = [
  "nav", "header", "footer", "aside", "form", "script", "style", "noscript",
  "iframe", "video", "audio", "button", "select", "textarea",
  ".comments", "#comments", ".comment-respond", ".sharedaddy", ".share",
  ".related", ".related-posts", ".yarpp-related", ".jp-relatedposts",
  ".newsletter", ".subscribe", ".subscription", ".wp-block-latest-posts",
  ".breadcrumb", ".breadcrumbs", ".post-navigation", ".nav-links",
  ".author-bio", ".entry-meta", ".sr-only", ".screen-reader-text",
  "[aria-hidden='true']", "[hidden]",
];

/** Читаем это и вот так. Всё, чего здесь нет, — пропускаем. */
const READ = {
  P: "p", H1: "h", H2: "h", H3: "h", H4: "h", H5: "h", H6: "h",
  LI: "li", BLOCKQUOTE: "p", DD: "p", DT: "p", FIGCAPTION: "caption",
};

/** Пропускаем — читать вслух бессмысленно или вредно. */
const SKIP = new Set(["PRE", "CODE", "SAMP", "KBD", "TABLE", "SVG", "CANVAS"]);

/**
 * Что из пропущенного попадает в отчёт и под каким видом.
 *
 * Отчёт нужен человеку, а не нам: озвучка молчит про код и таблицы
 * по правилу, и без отчёта нельзя понять, правило это или поломка.
 * Служебное (скрипты, стили) в отчёт не идёт: его в статье никто не писал.
 */
const KIND = {
  PRE: "code", CODE: "code", SAMP: "code", KBD: "code",
  TABLE: "table", SVG: "image", CANVAS: "image",
  IFRAME: "embed", VIDEO: "embed", AUDIO: "embed",
  FORM: "form", BUTTON: "form", SELECT: "form", TEXTAREA: "form",
};
const SILENT = new Set(["SCRIPT", "STYLE", "NOSCRIPT"]);
const HIDDEN = "[aria-hidden='true'], [hidden], .sr-only, .screen-reader-text";

const DEFAULTS = {
  captions: false,          // подписи к картинкам — по переключателю владельца
  alt: false,               // alt тоже
  tableNotice: "A table follows.",  // таблицу линейно не прочесть
};

/**
 * @param {string|Element} source HTML статьи или готовый узел
 * @param {object} [opts]
 * @param {Array} [opts.skipped] сюда складывается пропущенное: {kind, text}
 * @returns {Array<{type: string, text: string}>}
 */
export function extract(source, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const root = toElement(source);
  if (!root) return [];

  for (const sel of NOT_BODY) {
    for (const el of root.querySelectorAll(sel)) {
      if (!root.contains(el)) continue;   // уже убран вместе с родителем
      if (!SILENT.has(el.tagName)) {
        note(o, KIND[el.tagName] || (el.matches(HIDDEN) ? "hidden" : "other"), el);
      }
      el.remove();
    }
  }

  const blocks = [];
  walk(root, blocks, o);

  return blocks
    .map(b => ({ type: b.type, text: b.text.replace(/\s+/g, " ").trim() }))
    .filter(b => b.text.length > 0);
}

function toElement(source) {
  if (typeof source !== "string") return source || null;
  const doc = new DOMParser().parseFromString(`<div id="root">${source}</div>`, "text/html");
  return doc.getElementById("root");
}

function walk(node, blocks, o) {
  for (const child of Array.from(node.children || [])) {
    const tag = child.tagName;

    if (SKIP.has(tag)) {
      // Таблицу не читаем, но и молчать о ней нельзя: слушатель иначе
      // не поймёт, почему в тексте дыра
      if (tag === "TABLE" && o.tableNotice) blocks.push({ type: "p", text: o.tableNotice });
      note(o, KIND[tag], child);
      continue;
    }

    if (tag === "FIGURE") { figure(child, blocks, o); continue; }

    if (tag === "IMG") {
      if (o.alt && child.alt) blocks.push({ type: "caption", text: child.alt });
      else note(o, "image", child, child.alt || "");
      continue;
    }

    const as = READ[tag];
    if (as === "caption" && !o.captions) { note(o, "caption", child); continue; }

    if (as) {
      // Внутри блока могут быть вложенные списки — их берём отдельно
      const nested = child.querySelector("ul, ol, table, pre");
      if (nested) {
        const clone = child.cloneNode(true);
        for (const el of clone.querySelectorAll("ul, ol, table, pre")) el.remove();
        blocks.push({ type: as, text: clone.textContent });
        walk(child, blocks, o);
      } else {
        blocks.push({ type: as, text: child.textContent });
      }
      continue;
    }

    // Обёртки — идём внутрь
    walk(child, blocks, o);
  }

  // Текст, лежащий прямо в обёртке без абзаца, тоже читаем
  const own = ownText(node);
  if (own && !node.children.length) blocks.push({ type: "p", text: own });
}

/**
 * Блок <figure>: так WordPress оборачивает картинки, таблицы, встраивания
 * и выносные цитаты.
 *
 * Целиком внутрь не идём: у встраивания внутри лежит голый адрес ролика,
 * а выносная цитата повторяет фразу из текста. Но и пропускать целиком
 * нельзя: тогда подпись к картинке не читается даже при включённой
 * настройке, а таблица из редактора блоков проходит без «A table follows».
 */
function figure(el, blocks, o) {
  const kind = el.querySelector("table") ? "table"
    : el.querySelector("iframe, video, audio, object, embed") || /wp-block-embed/.test(el.className) ? "embed"
    : el.querySelector("img, picture, svg") ? "image"
    : el.querySelector("blockquote") ? "quote"
    : el.querySelector("pre, code") ? "code"
    : "figure";

  if (kind === "table" && o.tableNotice) blocks.push({ type: "p", text: o.tableNotice });

  const img = el.querySelector("img");
  if (kind === "image" && o.alt && img?.alt) blocks.push({ type: "caption", text: img.alt });

  const cap = el.querySelector("figcaption");
  const capText = cap ? cap.textContent.replace(/\s+/g, " ").trim() : "";
  if (capText && o.captions) blocks.push({ type: "caption", text: capText });

  const sample = kind === "image" ? (img?.alt || capText || "") : null;
  note(o, kind, el, sample);
  if (capText && !o.captions) note(o, "caption", cap);
}

/** Запомнить пропущенное для отчёта. Первые слова, а не всё целиком. */
function note(o, kind, el, text = null) {
  if (!o.skipped) return;
  const raw = text ?? textOf(el);
  const clean = raw.replace(/\s+/g, " ").trim();
  o.skipped.push({ kind, text: clean.length > 80 ? clean.slice(0, 77) + "…" : clean });
}

/** Текст узла с пробелами между соседними узлами: «Email Subscribe», а не «EmailSubscribe». */
function textOf(el) {
  const parts = [];
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.nodeValue);
  return parts.join(" ");
}

function ownText(node) {
  let out = "";
  for (const n of Array.from(node.childNodes || [])) {
    if (n.nodeType === 3) out += n.nodeValue;
  }
  return out.trim();
}

/** Весь конвейер до разбиения: извлечь и нормализовать. */
export function prepare(source, opts = {}) {
  return extract(source, opts);
}
