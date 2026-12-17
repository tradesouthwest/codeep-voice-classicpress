// Заплатки для браузеров, которым чего-то не хватает.
//
// Подключаются в воркере **до** библиотеки: она ими пользуется на этапе
// загрузки, и опоздать нельзя.

/**
 * Асинхронный перебор потока: `for await (const chunk of stream)`.
 *
 * Chrome и Firefox это умеют, Safari — нет. А kokoro-js именно так
 * распаковывает словарь произношения:
 *
 *   for await (const e of blob.stream().pipeThrough(new DecompressionStream("gzip")))
 *
 * Без заплатки Safari падает с «undefined is not a function», и озвучка
 * не запускается вовсе. Найдено 21.09.2026 на живом Safari.
 */
export function installStreamAsyncIterator() {
  if (typeof ReadableStream === "undefined") return false;
  if (ReadableStream.prototype[Symbol.asyncIterator]) return false;

  ReadableStream.prototype[Symbol.asyncIterator] = function () {
    const reader = this.getReader();
    return {
      next() {
        return reader.read();
      },
      async return(value) {
        reader.releaseLock();
        return { done: true, value };
      },
      [Symbol.asyncIterator]() {
        return this;
      },
    };
  };
  return true;
}

/** Ставит всё, чего не хватает. Возвращает список поставленного. */
export function installAll() {
  const installed = [];
  if (installStreamAsyncIterator()) installed.push("ReadableStream async iterator");
  return installed;
}
