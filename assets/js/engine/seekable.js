// Перемотка записи в админке там, где сервер не отдаёт файл кусками.
//
// Без кусков браузер знает длину, но мотать не умеет: нажатие на полосу
// молча возвращает звук на место. Файл тогда берём целиком, из памяти он
// мотается всегда. На обычном хостинге куски есть, и лишнего не качается.
//
// На странице статьи у плеера своя такая же мера: там файл берётся только
// после попытки перемотать, чтобы не тратить трафик читателей.

export const canSeek = (audio) => {
  const s = audio.seekable;
  return s.length > 0 && s.end(s.length - 1) >= audio.duration - 1;
};

const watched = new WeakSet();

export function makeSeekable(audio) {
  if (!audio || watched.has(audio)) return;
  watched.add(audio);
  const check = async () => {
    const src = audio.currentSrc;
    if (src.startsWith("blob:") || canSeek(audio)) return;
    try {
      const res = await fetch(src);
      if (!res.ok) return;
      const blob = await res.blob();
      // Пока файл ехал, могли поставить другую запись
      if (audio.currentSrc !== src) return;
      const { currentTime, paused, playbackRate } = audio;
      audio.addEventListener("loadedmetadata", () => {
        audio.playbackRate = playbackRate;
        audio.currentTime = currentTime;
        if (!paused) audio.play();
      }, { once: true });
      audio.src = URL.createObjectURL(blob);
    } catch { /* чужой домен без разрешения читать файл: мотать не выйдет */ }
  };
  audio.addEventListener("loadedmetadata", check);
  // Длина уже известна, события больше не будет
  if (audio.readyState > 0) check();
}
