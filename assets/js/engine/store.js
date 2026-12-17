// Хранилище незаконченных работ.
//
// Правило из doc/tz.md шаг 5: после каждого куска состояние сохраняется,
// закрытие вкладки не уничтожает работу. Двадцать минут счёта, потерянные
// из-за случайно закрытой вкладки, — это человек, который не вернётся.
//
// Куски лежат отдельными записями, а не одним куском: переписывать
// пятимегабайтную запись после каждого абзаца — верный способ
// подвесить браузер на длинной статье.

const DB = "codeep-voice";
const VERSION = 1;
const JOBS = "jobs";
const CHUNKS = "chunks";

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(CHUNKS)) db.createObjectStore(CHUNKS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const tx = async (stores, mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out;
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    out = fn(...stores.map(s => t.objectStore(s)));
  });
};

const wrap = (req) => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error);
});

const chunkKey = (id, i) => `${id}#${String(i).padStart(5, "0")}`;

/**
 * Открыть работу. Если хеш текста изменился — старые куски выбрасываются:
 * склеивать озвучку старого текста с новым нельзя, это слышно.
 * @returns {{resumeFrom: number, total: number, sampleRate: number|null}}
 */
export async function beginJob({ id, hash, voice, dtype, total }) {
  const existing = await tx([JOBS], "readonly", (jobs) => wrap(jobs.get(id)));
  const stale = !existing || existing.hash !== hash || existing.voice !== voice;

  if (stale) {
    await dropJob(id);
    await tx([JOBS], "readwrite", (jobs) =>
      jobs.put({ id, hash, voice, dtype, total, done: 0, sampleRate: null, updatedAt: Date.now() }));
    return { resumeFrom: 0, total, sampleRate: null };
  }

  // Число кусков обновляем всегда: оно могло измениться, если поменялся
  // размер окна. Не обновить — значит навсегда оставить доделанную работу
  // в списке незаконченных.
  if (existing.total !== total) {
    await tx([JOBS], "readwrite", (jobs) =>
      jobs.put({ ...existing, total, updatedAt: Date.now() }));
  }

  return {
    resumeFrom: Math.min(existing.done, total),
    total,
    sampleRate: existing.sampleRate,
  };
}

/** Кусок готов. Пишется сразу, до следующего вызова модели. */
export async function saveChunk(id, index, pcm, sampleRate) {
  await tx([CHUNKS, JOBS], "readwrite", (chunks, jobs) => {
    chunks.put(pcm, chunkKey(id, index));
    const req = jobs.get(id);
    req.onsuccess = () => {
      const job = req.result;
      if (!job) return;
      // done — это «сколько кусков подряд готово», а не «сколько всего».
      // Докачка начинается с первой дырки, иначе в файле будет пропуск.
      if (index === job.done) job.done = index + 1;
      job.sampleRate = sampleRate;
      job.updatedAt = Date.now();
      jobs.put(job);
    };
  });
}

/** Всё, что уже посчитано. */
export async function loadChunks(id, count) {
  return tx([CHUNKS], "readonly", (chunks) => {
    const out = new Array(count);
    for (let i = 0; i < count; i++) {
      const req = chunks.get(chunkKey(id, i));
      req.onsuccess = () => { out[i] = req.result || null; };
    }
    return out;
  });
}

export async function getJob(id) {
  return tx([JOBS], "readonly", (jobs) => wrap(jobs.get(id)));
}

/** Незаконченные работы — для экрана «продолжить с места». */
export async function unfinished() {
  const all = await tx([JOBS], "readonly", (jobs) => wrap(jobs.getAll()));
  return (all || []).filter(j => j.done < j.total).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function dropJob(id) {
  const job = await getJob(id);
  const total = job?.total || 0;
  await tx([CHUNKS, JOBS], "readwrite", (chunks, jobs) => {
    for (let i = 0; i < total; i++) chunks.delete(chunkKey(id, i));
    jobs.delete(id);
  });
}

/** Только для стендов и тестов. */
export async function wipe() {
  await tx([CHUNKS, JOBS], "readwrite", (chunks, jobs) => { chunks.clear(); jobs.clear(); });
}
