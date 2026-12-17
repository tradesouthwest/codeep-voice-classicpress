// Карта времени: где в готовом mp3 звучит каждый кусок текста.
//
// Движок знает это точно и даром. Каждый кусок он считает сам, и длина
// его PCM и есть его длительность: начало куска в файле — сумма длин
// всех кусков до него. Ни второй модели, ни распознавания речи для этого
// не нужно.
//
// Карта — общая возможность движка, а не функция чего-то одного. Она едет
// вместе с mp3 в /attach и лежит в мете статьи; кто ею воспользуется,
// бесплатному плагину неважно. Договор описан в doc/hooks.md, §6.
//
// Хранилищу черновиков (store.js) она не нужна: всё, из чего она
// считается, там уже лежит — куски PCM и сам текст. Докачка после
// закрытой вкладки собирает ту же карту, что непрерывный прогон.

export const TIMING_VERSION = 1;

/** Миллисекунды точности хватает с запасом, а JSON выходит вдвое короче. */
const round = (x) => Math.round(x * 1000) / 1000;

/** Тишина, приклеенная к хвосту куска. Формула ровно та же, что в воркерах. */
export function pauseSamples(pauseMs, sampleRate) {
  return Math.round(sampleRate * (pauseMs || 0) / 1000);
}

/**
 * Паузы внутри речи: места, где голос молчит.
 *
 * Модель сама делает паузу на точке и на запятой. Кусок длиной в 220
 * знаков часто вмещает два предложения, и без этих пауз граница между
 * ними внутри куска угадывалась бы только по доле знаков. С ними её
 * можно поставить туда, где голос действительно замолчал.
 *
 * Порог относительный: громкость голоса у Kokoro и Piper разная,
 * и абсолютное число подошло бы одному из двух.
 *
 * Паузы у двух движков разные и по длине. Замер 11.10.2026 на настоящих
 * mp3: Kokoro молчит на запятой 350–450 мс, на точке до 900; Piper (Amy)
 * на точке всего 50–80 мс, почти как между словами. Отсюда минимум
 * в 50 мс: длиннее — и Piper остался бы без единой паузы. Какая из
 * найденных пауз — конец предложения, решает уже читающий карту.
 *
 * @param {Float32Array} pcm
 * @param {number} sampleRate
 * @param {object} [o]
 * @param {number} [o.length] сколько отсчётов смотреть с начала
 * @param {number} [o.windowMs] окно усреднения
 * @param {number} [o.minMs] пауза короче этого — не пауза, а стык слогов
 * @param {number} [o.max] больше пауз на кусок не отдаём
 * @returns {Array<[number, number]>} секунды от начала pcm
 */
export function pausesIn(pcm, sampleRate, { length, windowMs = 10, minMs = 50, max = 12 } = {}) {
  const len = Math.min(length ?? pcm?.length ?? 0, pcm?.length ?? 0);
  const win = Math.max(1, Math.round(sampleRate * windowMs / 1000));
  const n = Math.floor(len / win);
  if (n < 3) return [];

  const rms = new Float32Array(n);
  for (let w = 0; w < n; w++) {
    let sum = 0;
    const off = w * win;
    for (let i = 0; i < win; i++) { const v = pcm[off + i]; sum += v * v; }
    rms[w] = Math.sqrt(sum / win);
  }

  // Громкость речи — по девяностому процентилю, а не по максимуму:
  // один щелчок не должен сделать тишиной всё остальное
  const sorted = Float32Array.from(rms).sort();
  const loud = sorted[Math.floor((n - 1) * 0.9)];
  if (!(loud > 1e-3)) return [];
  const quiet = loud * 0.08;

  let first = -1, last = -1;
  for (let w = 0; w < n; w++) {
    if (rms[w] >= quiet) { if (first < 0) first = w; last = w; }
  }
  if (first < 0) return [];

  // Тишина до первого звука и после последнего — не паузы внутри речи
  const minWin = Math.ceil(minMs / windowMs);
  const out = [];
  let run = -1;
  for (let w = first; w <= last + 1; w++) {
    const silent = w <= last && rms[w] < quiet;
    if (silent) { if (run < 0) run = w; continue; }
    if (run >= 0 && w - run >= minWin) out.push([run * win / sampleRate, w * win / sampleRate]);
    run = -1;
  }

  if (out.length <= max) return out;
  // Длинные паузы важнее коротких: это границы фраз, а не вдох
  return out.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, max)
    .sort((a, b) => a[0] - b[0]);
}

/**
 * Собрать карту времени.
 *
 * @param {object} o
 * @param {Array<{text: string}>} o.blocks блоки, как их отдал extract(): текст, который видит читатель
 * @param {Array<{text: string, pauseMs: number, block: number}>} o.chunks куски из chunkBlocks()
 * @param {Array<number>} [o.sources] номер исходного блока для каждого нормализованного:
 *        normalizeBlocks() выбрасывает блоки, от которых ничего не осталось, и номера сдвигаются
 * @param {Array<Float32Array|null>} o.pieces PCM каждого куска вместе с хвостом тишины
 * @param {number} o.sampleRate
 * @param {boolean} [o.pauses] искать ли паузы внутри кусков
 * @returns {{v: number, duration: number, blocks: string[], chunks: Array<{b: number, s: number, e: number, t: string, p?: Array<[number, number]>}>}}
 */
export function buildTiming({ blocks, chunks, sources = null, pieces, sampleRate, pauses = true }) {
  const out = { v: TIMING_VERSION, duration: 0, blocks: [], chunks: [] };
  const used = new Set();
  let offset = 0;   // в отсчётах: секунды накапливали бы ошибку округления

  chunks.forEach((chunk, i) => {
    const pcm = pieces[i] || null;
    // Пропавший кусок не сдвигает остальные: concat() в движке его
    // тоже пропускает, и карта обязана совпасть с тем, что в файле
    const len = pcm ? pcm.length : 0;
    const voiced = Math.max(0, len - pauseSamples(chunk.pauseMs, sampleRate));
    const b = sources ? sources[chunk.block] : chunk.block;
    const start = offset / sampleRate;

    const entry = { b, s: round(start), e: round((offset + voiced) / sampleRate), t: chunk.text };
    if (pauses && pcm && voiced) {
      const found = pausesIn(pcm, sampleRate, { length: voiced });
      if (found.length) entry.p = found.map(([a, z]) => [round(start + a), round(start + z)]);
    }
    out.chunks.push(entry);
    used.add(b);
    offset += len;
  });

  out.duration = round(offset / sampleRate);
  // Текст только тех блоков, что прозвучали: остальные пустой строкой,
  // чтобы номера блоков в кусках не сдвинулись
  out.blocks = blocks.map((block, i) =>
    used.has(i) ? String(block?.text ?? "").replace(/\s+/g, " ").trim() : "");
  return out;
}

/**
 * Какой кусок звучит в момент `seconds`. -1 до первого куска.
 * Двоичный поиск: на длинной статье кусков сотни, а спрашивают часто.
 */
export function chunkAt(timing, seconds) {
  const list = timing?.chunks || [];
  let lo = 0, hi = list.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].s <= seconds) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}
