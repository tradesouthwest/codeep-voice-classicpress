// Разбиение текста на куски под окно модели.
//
// Главное правило: внутри предложения не режем никогда. Голос спотыкается
// на середине фразы, и это слышно немедленно — см. doc/testing.md, §3.
//
// Вход — блоки, которые отдал шаг извлечения: [{type, text}],
// где type: "p" — абзац, "h" — заголовок.
// Выход — куски с паузой после каждого, в миллисекундах.

export const PAUSE = Object.freeze({
  chunk: 150,      // шов внутри абзаца — его не должно быть слышно
  paragraph: 400,  // между абзацами
  heading: 600,    // после заголовка: дальше новая мысль
  listItem: 200,   // между пунктами списка
});

export const TARGET_CHARS = 220;

/**
 * @param {Array<{type: string, text: string}>} blocks
 * @param {number} targetChars
 * @returns {Array<{text: string, pauseMs: number, block: number}>}
 */
export function chunkBlocks(blocks, targetChars = TARGET_CHARS) {
  const out = [];

  blocks.forEach((block, blockIndex) => {
    const text = normalizeSpace(block.text);
    if (!text) return;

    const pieces = splitBlock(text, targetChars);
    const tail = pauseAfter(block.type);

    pieces.forEach((piece, i) => {
      out.push({
        text: piece,
        // Пауза внутри блока короткая, после последнего куска — по типу блока
        pauseMs: i === pieces.length - 1 ? tail : PAUSE.chunk,
        block: blockIndex,
      });
    });
  });

  // После последнего куска пауза не нужна — это хвост тишины в файле
  if (out.length) out[out.length - 1].pauseMs = 0;
  return out;
}

function pauseAfter(type) {
  if (type === "h") return PAUSE.heading;
  if (type === "li") return PAUSE.listItem;
  return PAUSE.paragraph;
}

const normalizeSpace = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

/** Один блок → куски не длиннее targetChars, по границам предложений. */
function splitBlock(text, targetChars) {
  const out = [];
  let buf = "";

  for (const sentence of sentences(text)) {
    // Предложение само длиннее окна — режем его, но в последнюю очередь
    const parts = sentence.length > targetChars
      ? splitLongSentence(sentence, targetChars)
      : [sentence];

    for (const part of parts) {
      if (buf && buf.length + part.length + 1 > targetChars) {
        out.push(buf);
        buf = part;
      } else {
        buf = buf ? buf + " " + part : part;
      }
    }
  }

  if (buf) out.push(buf);
  return out;
}

/**
 * Границы предложений. Сокращения вроде "e.g." и инициалов не считаются
 * концом — иначе кусок оборвётся на "Dr." и голос споткнётся.
 */
const ABBR = /(?:^|\s)(?:[A-Z]|Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|Fig|No|Inc|Ltd|Co|[А-ЯЁ]|тел|проф|акад|им|ул|стр|рис)\.$/i;

function sentences(text) {
  const out = [];
  let buf = "";

  // Разрезаем по знаку конца с последующим пробелом, потом склеиваем ложные
  const parts = text.split(/(?<=[.!?…])\s+/);
  for (const part of parts) {
    buf = buf ? buf + " " + part : part;
    if (!ABBR.test(buf)) {
      out.push(buf.trim());
      buf = "";
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter(Boolean);
}

/** Длинное предложение: сначала по запятым и союзам, в крайнем случае по словам. */
function splitLongSentence(sentence, targetChars) {
  const byClause = sentence.split(/(?<=,|;|:)\s+|\s+(?=—|–)\s*/).filter(Boolean);

  const out = [];
  let buf = "";
  for (const clause of byClause) {
    if (clause.length > targetChars) {
      if (buf) { out.push(buf); buf = ""; }
      out.push(...splitByWords(clause, targetChars));
      continue;
    }
    if (buf && buf.length + clause.length + 1 > targetChars) {
      out.push(buf);
      buf = clause;
    } else {
      buf = buf ? buf + " " + clause : clause;
    }
  }
  if (buf) out.push(buf);
  return out;
}

function splitByWords(text, targetChars) {
  const out = [];
  let buf = "";
  for (const word of text.split(/\s+/)) {
    if (buf && buf.length + word.length + 1 > targetChars) {
      out.push(buf);
      buf = word;
    } else {
      buf = buf ? buf + " " + word : word;
    }
  }
  if (buf) out.push(buf);
  return out;
}

/** Сколько секунд звука получится — грубо, для сметы до синтеза. */
export function totalChars(chunks) {
  return chunks.reduce((n, c) => n + c.text.length, 0);
}
