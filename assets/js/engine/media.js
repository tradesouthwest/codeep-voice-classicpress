// Загрузка mp3 в медиабиблиотеку WordPress.
//
// По doc/tz.md шаг 6: обычное вложение через REST, привязка к посту через
// post meta. Хеш исходного текста нужен для инвалидации — статью правят,
// плагин показывает «аудио устарело», но старый файл не удаляет, пока
// не сделан новый.

const REST = "/wp-json";

const CYRILLIC = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };

/**
 * Content-Disposition с именем файла.
 *
 * Имя может быть нелатинским, а в заголовке HTTP только ASCII. Поэтому
 * два поля: filename для старых клиентов и filename* по RFC 5987.
 *
 * WordPress читает только первое. Кириллица в нём была рядом подчёркиваний,
 * и файл с русским заголовком ложился в библиотеку как unnamed-file.mp3.
 */
export function contentDisposition(name) {
  const latin = name.replace(/[а-яё]/gi, (c) => CYRILLIC[c.toLowerCase()] ?? "_");
  const ascii = latin.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  const encoded = encodeURIComponent(name);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * @param {Blob} blob
 * @param {object} o
 * @param {string} o.filename
 * @param {string} o.nonce X-WP-Nonce из wp_localize_script
 * @param {number} [o.postId] к какому посту прикрепить
 * @param {string} [o.title] подпись вложения
 * @param {string} [o.root] корень REST, если сайт живёт не в корне домена
 * @param {Function} [o.fetch] для тестов
 */
export async function uploadMedia(blob, o) {
  const doFetch = o.fetch || globalThis.fetch;
  // Номер статьи уходит уже с самим файлом: сервер помечает файл как наш
  // до привязки. Если ответ до нас не дойдёт, id файла мы не узнаем,
  // и убрать его сможет только сервер, по этой метке.
  const url = `${o.root || REST}/wp/v2/media`;
  const res = await doFetch(o.postId ? withQuery(url, `codeep_voice_post=${o.postId}`) : url, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "X-WP-Nonce": o.nonce,
      "Content-Type": blob.type || "audio/mpeg",
      "Content-Disposition": contentDisposition(o.filename),
    },
    body: blob,
  });

  if (!res.ok) throw new Error(await restError(res, "could not upload the file"));
  const media = await res.json();

  // Привязка к посту и подпись — отдельным запросом: при создании вложения
  // WordPress игнорирует часть полей
  if (o.postId || o.title) {
    const patch = await doFetch(`${o.root || REST}/wp/v2/media/${media.id}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-WP-Nonce": o.nonce, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(o.postId ? { post: o.postId } : {}),
        ...(o.title ? { title: o.title } : {}),
      }),
    });
    if (patch.ok) return patch.json();
  }
  return media;
}

/**
 * Предел карты времени, байты JSON. Тот же, что у сервера
 * (Codeep_Voice_Meta::TIMING_MAX_BYTES): больше он всё равно отвергнет,
 * а везти лишние полмегабайта ради отказа незачем.
 */
export const TIMING_MAX_BYTES = 524288;

/** Карта, если она есть и влезает в предел; иначе null. */
export function fitTiming(timing) {
  if (!timing || typeof timing !== "object") return null;
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(timing)).length;
    return bytes <= TIMING_MAX_BYTES ? timing : null;
  } catch {
    return null;
  }
}

/**
 * Записать в post meta, каким голосом и из какого текста сделан файл.
 * Без хеша нельзя понять, что статью правили, — а это четвёртое состояние
 * из design.md, то самое, которое обычно забывают.
 */
export async function attachAudio(o) {
  const doFetch = o.fetch || globalThis.fetch;
  const res = await doFetch(`${o.root || REST}/codeep-voice/v1/attach`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-WP-Nonce": o.nonce, "Content-Type": "application/json" },
    body: JSON.stringify({
      post: o.postId,
      attachment: o.attachmentId,
      voice: o.voice,
      model: o.model,
      dtype: o.dtype,
      hash: o.hash,
      seconds: Math.round(o.seconds || 0),
      bytes: o.bytes || 0,
      created: new Date().toISOString(),
      // Карта времени (timing.js) едет только если она есть: старый сервер
      // лишнего поля не ждёт, а новый без него стирает прежнюю карту,
      // потому что к новому файлу она уже не относится
      ...(fitTiming(o.timing) ? { timing: o.timing } : {}),
    }),
  });
  if (!res.ok) throw new Error(await restError(res, "could not attach the audio to the post"));
  return res.json();
}

/**
 * Весь шаг 6 одним вызовом.
 *
 * Файл и привязка — два запроса, и между ними может оборваться что угодно.
 * Если файл лёг, а привязка нет, файл убираем: иначе каждая повторная
 * попытка оставляла бы в медиабиблиотеке ещё одну копию, ни к чему
 * не привязанную. Черновик при этом цел, повтор начнётся с кодирования.
 *
 * Карта времени — добавка, и озвучку она не ломает никогда. В ней весь
 * текст статьи, а с ним иногда «<script>» и «UNION SELECT» из примеров
 * кода. Брандмауэр сайта (ModSecurity, Wordfence) или предел размера
 * запроса отвечает на такое 403 или 413, и раньше это значило, что статью
 * нельзя озвучить вовсе: каждый повтор падал так же. Поэтому привязка
 * с картой, не прошедшая по любой причине, повторяется один раз без неё.
 * Звук важнее подсветки.
 */
export async function publishAudio(blob, o) {
  const media = await uploadMedia(blob, o);
  const timing = fitTiming(o.timing);
  const attach = (map) => attachAudio({ ...o, timing: map, attachmentId: media.id, bytes: blob.size });
  let meta;
  try {
    try {
      meta = await attach(timing);
    } catch (err) {
      if (!timing) throw err;
      meta = await attach(null);
    }
  } catch (err) {
    await deleteMedia(media.id, o).catch(() => {});
    throw err;
  }
  return { attachmentId: media.id, url: media.source_url, meta };
}

/** Удалить вложение насовсем, минуя корзину: копия никому не нужна. */
export async function deleteMedia(id, o) {
  const doFetch = o.fetch || globalThis.fetch;
  const res = await doFetch(withQuery(`${o.root || REST}/wp/v2/media/${id}`, "force=true"), {
    method: "DELETE",
    credentials: "same-origin",
    headers: { "X-WP-Nonce": o.nonce },
  });
  if (!res.ok) throw new Error(await restError(res, "could not remove the file"));
}

/**
 * Параметр к адресу REST. При «простых» постоянных ссылках корень REST —
 * `?rest_route=`, и второй вопросительный знак уехал бы внутрь имени
 * маршрута: запрос ушёл бы в никуда.
 */
function withQuery(url, query) {
  return `${url}${url.includes("?") ? "&" : "?"}${query}`;
}

async function restError(res, fallback) {
  try {
    const body = await res.json();
    // WordPress кладёт человеческое объяснение в message — показываем его,
    // а не «500». Человек должен понять, что делать.
    if (body?.message) return body.message;
  } catch {}
  return `${fallback} (${res.status})`;
}
