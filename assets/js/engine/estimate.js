// Смета времени.
//
// Считается по фактической скорости этой машины, а не по среднему по больнице.
// Человек, который увидел «около 12 минут» и согласился, не уходит.
// Человек, который ждал непонятно чего, уходит навсегда — см. doc/tz.md §5.

/**
 * Доля кодирования в mp3 от времени синтеза.
 *
 * Замер: 35 секунд звука кодируются за 2,1 секунды при синтезе в 16 секунд,
 * то есть кодирование добавляет к работе около пятой части. Не учитывать
 * его — значит обещать человеку меньше, чем он прождёт, а допуск ±30%
 * из tz.md §8 держать на удаче.
 *
 * Уточняется по факту после первого же прогона.
 */
export const ENCODE_SHARE = 0.22;

/**
 * Пороги разговора о времени. Их два, а не один.
 *
 * Пять минут — ещё «подождите, это разово». Двадцать — уже нет: там надо
 * не уговаривать потерпеть, а честно советовать другую машину.
 */
export const WARN_SECONDS = 5 * 60;
export const HEAVY_SECONDS = 20 * 60;

/**
 * Во сколько раз машина с видеокартой быстрее.
 *
 * Замер 21.09.2026: 4,40× реального времени против 0,17×. Число нужно,
 * чтобы сказать человеку без видеокарты не абстрактное «будет быстрее»,
 * а конкретное «там это заняло бы столько-то».
 */
export const GPU_SPEEDUP = 26;

/** ok — молчим · long — предупреждаем · heavy — советуем другую машину. */
export function level(seconds) {
  if (seconds == null) return "unknown";
  if (seconds > HEAVY_SECONDS) return "heavy";
  if (seconds > WARN_SECONDS) return "long";
  return "ok";
}

/** Сколько заняло бы на машине с видеокартой. */
export function withGpuSeconds(seconds) {
  return seconds == null ? null : seconds / GPU_SPEEDUP;
}

/**
 * Зонд из двух предложений разной длины.
 *
 * Одного мало: у каждого вызова модели есть постоянная цена, не зависящая
 * от длины текста. Померив одну короткую фразу, мы приписываем эту цену
 * символам и занижаем скорость. Первый сквозной прогон так и вышел —
 * смета обещала 138 с, факт 94 с, промах 47% при допуске ±30%.
 *
 * По двум точкам цена вызова и цена символа разделяются.
 */
/**
 * Короткие зонды для машин без видеокарты.
 *
 * Замер 21.09.2026: на WASM 38 символов считаются 16 секунд. Обычные зонды
 * на 265 символов заняли бы там минуты — то есть человек ушёл бы ещё до того,
 * как увидел смету, ровно на том шаге, который придуман его удержать.
 */
export const PROBES_SLOW = Object.freeze([
  "The steel matters.",
  "Harder steel holds an edge longer, but it chips.",
]);

export const PROBES = Object.freeze([
  "The steel underneath the blade matters more than the brand on it.",
  "Harder steel holds an edge far longer, but it is brittle, and a hard blade " +
  "will chip if you twist it in a squash or drop it on a tile floor, which is " +
  "the trade every cook makes without noticing.",
]);

/**
 * Раскладывает замеры на постоянную и переменную часть: t = perCall + perChar·chars.
 * @param {Array<{chars: number, ms: number}>} samples минимум две точки разной длины
 */
export function calibrate(samples) {
  const usable = samples.filter(s => s.chars > 0 && s.ms > 0);

  if (usable.length < 2) {
    // Одна точка — разделить не на что, вся цена уходит в символы.
    const s = usable[0];
    return s ? { perCallMs: 0, perCharMs: s.ms / s.chars } : null;
  }

  const lo = usable.reduce((a, b) => (a.chars < b.chars ? a : b));
  const hi = usable.reduce((a, b) => (a.chars > b.chars ? a : b));
  if (hi.chars === lo.chars) return { perCallMs: 0, perCharMs: lo.ms / lo.chars };

  const perCharMs = (hi.ms - lo.ms) / (hi.chars - lo.chars);
  const perCallMs = Math.max(0, lo.ms - perCharMs * lo.chars);

  // Отрицательный наклон означает шум в замере — падаем на среднее
  if (perCharMs <= 0) {
    const chars = usable.reduce((n, s) => n + s.chars, 0);
    const ms = usable.reduce((n, s) => n + s.ms, 0);
    return { perCallMs: 0, perCharMs: ms / chars };
  }
  return { perCallMs, perCharMs };
}

/**
 * Сколько займёт статья на этой машине, секунды.
 * Считаем по кускам: у каждого своя постоянная цена вызова.
 */
export function estimateSeconds(totalChars, calibration, chunkCount = 1, encodeShare = ENCODE_SHARE) {
  if (!calibration || !calibration.perCharMs) return null;
  const synthMs = calibration.perCallMs * chunkCount + calibration.perCharMs * totalChars;
  return synthMs / 1000 * (1 + encodeShare);
}

/** Пересчитать долю кодирования по факту. */
export function measureEncodeShare(synthMs, encodeMs) {
  if (!synthMs || !encodeMs) return null;
  const share = encodeMs / synthMs;
  // Дичь отбрасываем: вне этих границ замер почти наверняка испорчен
  return share > 0.02 && share < 2 ? share : null;
}

/** Скорость в символах в секунду — только чтобы показать человеку число. */
export function charsPerSecond(calibration, totalChars, chunkCount) {
  const s = estimateSeconds(totalChars, calibration, chunkCount);
  return s ? totalChars / s : null;
}

/**
 * Человеческая формулировка. Округляем **вверх** и никогда не обещаем
 * точность, которой нет: «примерно» остаётся, пока не померена эта машина.
 */
export const TIME_UNITS = Object.freeze({
  unknown: "unknown", seconds: "seconds", min: "min", sec: "sec",
  minutes: "minutes", hours: "hours",
});

export function humanTime(seconds, units = TIME_UNITS) {
  const u = { ...TIME_UNITS, ...units };
  if (seconds == null) return u.unknown;
  if (seconds < 60) return `${Math.ceil(seconds / 5) * 5} ${u.seconds}`;

  const minutes = seconds / 60;
  if (minutes < 10) {
    const m = Math.floor(minutes);
    const s = Math.round((minutes - m) * 60 / 10) * 10;
    if (s === 60) return `${m + 1} ${u.min}`;
    return s === 0 ? `${m} ${u.min}` : `${m} ${u.min} ${s} ${u.sec}`;
  }
  if (minutes < 90) return `${Math.ceil(minutes)} ${u.minutes}`;
  return `${(minutes / 60).toFixed(1)} ${u.hours}`;
}

/**
 * Измеренное время: длина готового файла, сколько заняла запись.
 *
 * Округление вверх до пяти секунд годится для обещания, но не для факта:
 * файл в 22 секунды экран называл двадцатипятисекундным.
 */
export function exactTime(seconds, units = TIME_UNITS) {
  const u = { ...TIME_UNITS, ...units };
  if (seconds == null) return u.unknown;
  const total = Math.max(1, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (!m) return `${s} ${u.sec}`;
  return s ? `${m} ${u.min} ${s} ${u.sec}` : `${m} ${u.min}`;
}

/** Нужно ли предупреждать до нажатия кнопки. */
export function needsWarning(seconds) {
  return seconds != null && seconds > WARN_SECONDS;
}
