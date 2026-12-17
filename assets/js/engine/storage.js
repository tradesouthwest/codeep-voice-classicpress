// Место в браузере для голоса.
//
// Модель кладёт в кеш сама библиотека (transformers.js, кеш
// «transformers-cache»), и делает это аккуратно: файл попадает туда только
// докачанным целиком, а нехватку места она переживает молча, с одним
// предупреждением в консоли. Модель при этом работает, но в следующий раз
// качается заново, и человек не понимает, почему опять триста мегабайт.
//
// Здесь три вещи, которых библиотека не делает: сказать об этом заранее,
// попросить браузер не вычищать кеш при нехватке места и убрать копии
// прежних версий модели, когда мы на новую перейдём.

const CACHE = "transformers-cache";

/** Семейство моделей, за чистоту которого отвечаем мы. Голоса Pro не трогаем. */
const OURS = /\/(onnx-community|vlad-grig)\/Kokoro-/;

/**
 * Хватит ли места, и сохранится ли голос вообще.
 *
 * problem:
 *   null       — всё в порядке, или голос уже лежит в кеше
 *   "noCache"  — страница не в безопасном контексте (админка по http),
 *                Cache API нет, и голос будет качаться при каждом открытии
 *   "low"      — места меньше, чем весит голос: приватное окно или полный диск
 *
 * @param {number|null} needBytes вес загрузки
 * @param {string} modelId
 */
export async function storageInfo(needBytes, modelId) {
  const out = { needBytes, free: null, quota: null, cached: false, problem: null };

  if (typeof caches === "undefined") {
    out.problem = "noCache";
    return out;
  }

  try { await adoptMoved(); } catch { /* не перенесли: скачается заново */ }
  try { out.cached = await isCached(modelId); } catch { /* нет так нет */ }
  if (out.cached) return out;

  try {
    const est = await navigator.storage?.estimate?.();
    if (est && est.quota) {
      out.quota = est.quota;
      out.free = Math.max(0, est.quota - (est.usage || 0));
    }
  } catch { /* браузер не говорит, сколько места, значит и пугать нечем */ }

  // Запас на десятую часть: кеш хранит ответ вместе с заголовками,
  // а рядом в том же хранилище лежат черновики озвучки.
  if (out.free != null && needBytes && out.free < needBytes * 1.1) out.problem = "low";
  return out;
}

/**
 * Попросить браузер не вычищать наше хранилище, когда кончается диск.
 * Chrome решает сам и молча, Firefox может спросить человека. Отказ ничего
 * не ломает: голос просто могут вычистить, и он скачается снова.
 */
export async function keep() {
  try { return !!(await navigator.storage?.persist?.()); } catch { return false; }
}

/** Свой кеш голосов Piper, см. piper.worker.js. */
const VOICE_CACHE = "codeep-voice-voices";

/** Кеш, куда kokoro-js сам кладёт файлы голосов Kokoro. */
const KOKORO_VOICES = "kokoro-voices";

/**
 * Модели переехали в наш репозиторий на Hugging Face. Файлы те же, это
 * точная копия, но браузер хранит файл под адресом, и без переноса каждый,
 * кто уже скачал голос, качал бы его заново: Kokoro до 325 МБ, голос Piper
 * около 60. Переносим записи под новый адрес и убираем старые. Работа
 * одноразовая: после неё старых записей просто нет.
 */
const MOVED = [
  [CACHE, "/onnx-community/Kokoro-82M-v1.0-ONNX/", "/vlad-grig/Kokoro-82M-v1.0-ONNX/"],
  // Голоса Kokoro (voices/*.bin) библиотека держит в своём кеше
  [KOKORO_VOICES, "/onnx-community/Kokoro-82M-v1.0-ONNX/", "/vlad-grig/Kokoro-82M-v1.0-ONNX/"],
  // Только ветка main: голоса с закреплённой ревизией (PIPER_PINNED в PHP)
  // качаются из rhasspy/piper-voices намеренно. Без «resolve/main» их запись
  // каждый раз уезжала бы на чужой адрес, и голос качался бы заново.
  [VOICE_CACHE, "/rhasspy/piper-voices/resolve/main/", "/vlad-grig/piper-voices/resolve/main/"],
];

/** @returns {Promise<number>} сколько записей перенесено */
export async function adoptMoved() {
  if (typeof caches === "undefined") return 0;
  let moved = 0;
  for (const [name, from, to] of MOVED) {
    const cache = await caches.open(name);
    for (const req of await cache.keys()) {
      if (!req.url.includes(from)) continue;
      const url = req.url.replace(from, to);
      if (!(await cache.match(url))) {
        const res = await cache.match(req);
        if (res) await cache.put(url, res);
      }
      await cache.delete(req);
      moved++;
    }
  }
  return moved;
}

/**
 * Лежит ли в кеше главный файл модели.
 *
 * У Kokoro modelId — имя репозитория, файлы кладёт библиотека. У Piper
 * modelId — полный адрес файла весов, и лежит он в нашем кеше.
 */
async function isCached(modelId) {
  if (/^https?:/.test(modelId)) {
    return !!(await (await caches.open(VOICE_CACHE)).match(modelId));
  }
  const keys = await (await caches.open(CACHE)).keys();
  return keys.some(r => r.url.includes(`/${modelId}/`) && r.url.endsWith(".onnx"));
}

/**
 * Убрать копии наших моделей, которые больше не нужны.
 *
 * Модель в кеше живёт под своим адресом. Когда плагин перейдёт на новую
 * версию, адрес сменится, и старые триста мегабайт останутся лежать
 * навсегда: библиотека сама их не удалит. Удаляем только своё семейство
 * и только то, чего нет в списке нужных.
 *
 * @param {string[]} keepIds модели, которые нужны сейчас
 * @returns {Promise<number>} сколько записей удалено
 */
export async function dropOldModels(keepIds) {
  if (typeof caches === "undefined") return 0;
  const cache = await caches.open(CACHE);
  let dropped = 0;
  for (const req of await cache.keys()) {
    if (!OURS.test(req.url)) continue;
    if (keepIds.some(id => req.url.includes(`/${id}/`))) continue;
    if (await cache.delete(req)) dropped++;
  }
  return dropped;
}

/**
 * Ошибка загрузки похожа на сетевую: нет связи, Hugging Face недоступен
 * или отдал ошибку. Таким ошибкам нужен человеческий текст, а не
 * «Failed to fetch».
 */
export function isDownloadError(err) {
  const m = String(err?.message || err || "");
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|load failed|network error|could not locate file|huggingface\.co|\(\s*5\d\d\s*\)|err_/i.test(m);
}
