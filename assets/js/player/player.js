// Плеер на странице статьи.
//
// По doc/design.md §7–8. Два требования, которые определяют всё устройство:
//
// 1. Не спорить с темой. Отсюда Shadow DOM: чужой CSS не долетит внутрь,
//    а наш не долетит наружу. «Плеер сломал вёрстку темы» — из списка того,
//    что ломается на самом деле (doc/testing.md §1).
// 2. Быть доступным. Ирония была бы злая: плагин «для удобства чтения»
//    с недоступным плеером.

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

const CSS = `
:host {
  display: block;
  /* Шрифт и цвет берём у темы, акцент — из настроек владельца */
  font: inherit;
  color: inherit;
  /* Настраивается снаружи, не трогая плагин. Значения наследуются
     через границу Shadow DOM, поэтому достаточно объявить их у темы. */
  --accent: var(--codeep-voice-accent, currentColor);
  --line:   var(--codeep-voice-line, color-mix(in srgb, currentColor 18%, transparent));
  --muted:  var(--codeep-voice-muted, color-mix(in srgb, currentColor 62%, transparent));
  --radius: var(--codeep-voice-radius, 4px);
  margin: var(--codeep-voice-margin, 1.2em 0);
  container-type: inline-size;
}
.box {
  display: flex; flex-wrap: wrap; align-items: center; gap: .2em .7em;
  padding: var(--codeep-voice-padding, .6em .2em);
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  border-radius: var(--codeep-voice-box-radius, 0);
  background: var(--codeep-voice-background, transparent);
}
button {
  font: inherit; color: inherit; background: none; border: 0;
  cursor: pointer; padding: .35em; border-radius: var(--radius);
  display: inline-flex; align-items: center; justify-content: center;
}
button:hover { color: var(--accent); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
svg { width: 1.15em; height: 1.15em; fill: currentColor; display: block; }
.title { font-size: .95em; white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.time { font-size: .85em; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rate { font-size: .8em; min-width: 3.2em; }

/* Кнопка с заголовком — одно целое: заголовок не уходит от неё вниз */
.head { display: flex; align-items: center; gap: .7em; min-width: 0; max-width: 100%; }

/* Полоса со временем и кнопками. Рядом с заголовком ей нужно места на
   девять em самой полосы, иначе она уходит на вторую строку целиком:
   немецкий заголовок оставлял ей 44 точки, туда не попасть мышью. */
.bar { flex: 1 1 18em; min-width: 0; display: flex; align-items: center; gap: .7em; }

/* Настоящий range, а не div с обработчиками: иначе не работает клавиатура
   и экранный диктор не понимает, что это. */
input[type=range] {
  flex: 1; min-width: 3em; height: 1.8em; margin: 0;
  -webkit-appearance: none; appearance: none; background: none; cursor: pointer;
}
input[type=range]::-webkit-slider-runnable-track {
  height: 3px; border-radius: 2px;
  background: linear-gradient(to right, var(--accent) var(--played, 0%), var(--line) var(--played, 0%));
}
input[type=range]::-moz-range-track { height: 3px; border-radius: 2px; background: var(--line); }
input[type=range]::-moz-range-progress { height: 3px; border-radius: 2px; background: var(--accent); }
input[type=range]::-webkit-slider-thumb {
  -webkit-appearance: none; appearance: none;
  width: .75em; height: .75em; border-radius: 50%; background: var(--accent);
  margin-top: calc(-.375em + 1.5px);
}
input[type=range]::-moz-range-thumb {
  width: .75em; height: .75em; border: 0; border-radius: 50%; background: var(--accent);
}
input[type=range]:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }

a.dl { color: inherit; display: inline-flex; padding: .35em; border-radius: var(--radius); }
a.dl:hover { color: var(--accent); }
a.dl:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Пометка «голос создан ИИ»: отдельной строкой, чтобы не пропадала
   вместе с заголовком на узкой колонке */
.note { font-size: .8em; color: var(--muted); padding: .3em .2em 0; }

/* На узкой колонке заголовок уходит, время остаётся */
@container (max-width: 380px) { .title { display: none; } .bar { flex-basis: 0; } }

/* Палец — не курсор.
   Замер 21.09.2026 на экране 390 точек: кнопка пуска выходила 34×34,
   а минимум для касания — 44×44. На мыши это незаметно, на телефоне
   превращается в промахи. Увеличиваем только там, где указатель грубый:
   на десктопе лишний воздух ни к чему. */
@media (pointer: coarse) {
  button, a.dl {
    min-width: 44px;
    min-height: 44px;
  }
  input[type=range] { height: 44px; }
  input[type=range]::-webkit-slider-thumb { margin-top: calc(-.375em + 1.5px); }
}

@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;

const ICON = {
  play: "M8 5v14l11-7z",
  pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z",
  down: "M12 3v10.2l3.6-3.6 1.4 1.4-6 6-6-6 1.4-1.4L11 13.2V3h1zM5 19h14v2H5z",
};

const mmss = (s) => {
  if (!isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

/** Человеческая длительность для заголовка: «8 мин 12 сек». */
export function spokenLength(seconds, labels = { min: "min", sec: "sec" }) {
  if (!isFinite(seconds) || seconds <= 0) return "";
  const m = Math.floor(seconds / 60), s = Math.round(seconds % 60);
  if (!m) return `${s} ${labels.sec}`;
  return s ? `${m} ${labels.min} ${s} ${labels.sec}` : `${m} ${labels.min}`;
}

export class VoicePlayer extends HTMLElement {
  static observedAttributes = ["src", "label", "download", "strings", "speed"];

  /**
   * Подписи приходят атрибутом строкой JSON: их переводит PHP, значит
   * плеер идёт за языком сайта. Английский остаётся запасным.
   */
  get strings() {
    if (this._strings) return this._strings;
    let custom = {};
    try { custom = JSON.parse(this.getAttribute("strings") || "{}"); } catch {}
    this._strings = {
      region: "Audio version of this article",
      listen: "Listen to this article",
      play: "Play", pause: "Pause",
      position: "Position", speed: "Playback speed",
      download: "Download MP3",
      min: "min", sec: "sec",
      ...custom,
    };
    return this._strings;
  }

  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;

    // role="region" с осмысленным именем: диктор объявит «Аудиоверсия статьи»,
    // а не «группа»
    const S = this.strings;
    const box = document.createElement("div");
    box.className = "box";
    box.setAttribute("part", "box");
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", this.getAttribute("label") || S.region);

    box.innerHTML = `
      <div class="head">
        <button part="button play" id="play" aria-label="${S.play}"><svg viewBox="0 0 24 24"><path d="${ICON.play}"/></svg></button>
        <span part="title" class="title" id="title">${this.getAttribute("label") || S.listen}</span>
      </div>
      <div class="bar">
        <input part="seek" type="range" id="seek" min="0" max="1000" value="0" step="1"
               aria-label="${S.position}" aria-valuetext="0:00">
        <span part="time" class="time" id="time">0:00</span>
        <button part="button rate" class="rate" id="rate" aria-label="${S.speed}">1×</button>
      </div>
    `;

    const audio = document.createElement("audio");
    audio.preload = "metadata";
    audio.src = this.getAttribute("src") || "";

    root.append(style, box, audio);
    const note = this.getAttribute("note");
    if (note) {
      const line = document.createElement("div");
      line.className = "note";
      line.setAttribute("part", "note");
      line.textContent = note;
      box.after(line);
    }
    this._audio = audio;
    this._box = box;
    this.#wire();
  }

  attributeChangedCallback(name, _old, value) {
    if (!this.shadowRoot) return;
    if (name === "src" && this._audio) this._audio.src = value || "";
    if (name === "download") this.#renderDownload();
  }

  get #el() {
    const q = (id) => this.shadowRoot.getElementById(id);
    return { play: q("play"), seek: q("seek"), time: q("time"), rate: q("rate"), title: q("title") };
  }

  #wire() {
    const a = this._audio;
    const { play, seek, time, rate } = this.#el;
    // Скорость по умолчанию — из настроек владельца. Читатель её всё равно
    // может переключить, кнопка начинает круг с этого места.
    const startSpeed = parseFloat(this.getAttribute("speed"));
    let rateIndex = Math.max(0, SPEEDS.indexOf(SPEEDS.includes(startSpeed) ? startSpeed : 1));
    let scrubbing = false;
    if (SPEEDS[rateIndex] !== 1) {
      a.playbackRate = SPEEDS[rateIndex];
      rate.textContent = SPEEDS[rateIndex] + "×";
    }

    const icon = (d) => play.querySelector("path").setAttribute("d", d);

    play.addEventListener("click", () => a.paused ? a.play() : a.pause());
    a.addEventListener("play", () => { icon(ICON.pause); play.setAttribute("aria-label", this.strings.pause); });
    a.addEventListener("pause", () => { icon(ICON.play); play.setAttribute("aria-label", this.strings.play); });

    a.addEventListener("loadedmetadata", () => {
      const len = spokenLength(a.duration, { min: this.strings.min, sec: this.strings.sec });
      if (len) this.#el.title.textContent =
        `${this.getAttribute("label") || this.strings.listen} · ${len}`;
      time.textContent = mmss(a.duration);
    });

    a.addEventListener("timeupdate", () => {
      if (scrubbing || this._seekTo != null || !a.duration) return;
      const f = a.currentTime / a.duration;
      seek.value = String(Math.round(f * 1000));
      seek.style.setProperty("--played", (f * 100).toFixed(1) + "%");
      seek.setAttribute("aria-valuetext", mmss(a.currentTime));
      time.textContent = mmss(a.duration - a.currentTime);
    });

    // Пока тянут ползунок, не дёргаем его же из timeupdate
    seek.addEventListener("pointerdown", () => { scrubbing = true; });
    seek.addEventListener("pointerup", () => { scrubbing = false; });
    seek.addEventListener("input", () => {
      if (!a.duration) return;
      const f = Number(seek.value) / 1000;
      this.#seekTo(f * a.duration);
      seek.style.setProperty("--played", (f * 100).toFixed(1) + "%");
      seek.setAttribute("aria-valuetext", mmss(a.currentTime));
    });

    rate.addEventListener("click", () => {
      rateIndex = (rateIndex + 1) % SPEEDS.length;
      a.playbackRate = SPEEDS[rateIndex];
      const label = String(SPEEDS[rateIndex]) + "×";
      rate.textContent = label;
      rate.setAttribute("aria-label", `${this.strings.speed} ${label}`);
    });

    // Клавиатура работает, только когда фокус внутри плеера: перехватывать
    // пробел на всей странице — верный способ сломать чужую форму
    this._box.addEventListener("keydown", (e) => {
      if (e.target === seek && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
      const jump = (d) => this.#seekTo(Math.max(0, Math.min(a.duration || 0, a.currentTime + d)));
      if (e.key === "ArrowRight") { jump(15); e.preventDefault(); }
      else if (e.key === "ArrowLeft") { jump(-15); e.preventDefault(); }
      else if (e.key === "k" || e.key === "K") { a.paused ? a.play() : a.pause(); e.preventDefault(); }
    });

    this.#renderDownload();
  }

  /**
   * Перемотка.
   *
   * Не каждый сервер отдаёт файл кусками, и тогда браузер мотать не умеет:
   * звук молча остаётся на месте. Берём файл целиком, из памяти он мотается
   * всегда. Пока он едет, ждём последнее место, куда нажали.
   */
  async #seekTo(t) {
    const a = this._audio;
    const s = a.seekable;
    if (a.src.startsWith("blob:") || (s.length && s.end(s.length - 1) >= t - 1)) { a.currentTime = t; return; }
    const waiting = this._seekTo != null;
    this._seekTo = t;
    if (waiting) return;
    try {
      const res = await fetch(a.currentSrc || a.src);
      if (!res.ok) throw new Error(String(res.status));
      const whole = URL.createObjectURL(await res.blob());
      const { playbackRate, paused } = a;
      a.addEventListener("loadedmetadata", () => {
        a.playbackRate = playbackRate;
        a.currentTime = this._seekTo;
        this._seekTo = null;
        if (!paused) a.play();
      }, { once: true });
      a.src = whole;
    } catch {
      // Чужой домен без разрешения читать файл: остаёмся как были
      a.currentTime = this._seekTo;
      this._seekTo = null;
    }
  }

  /** Иконка скачивания. Нет адреса — нет и иконки: серая кнопка вызывает
   *  вопросы, отсутствие — нет. */
  #renderDownload() {
    const existing = this.shadowRoot.querySelector("a.dl");
    const url = this.getAttribute("download");
    if (!url) { existing?.remove(); return; }
    if (existing) { existing.href = url; return; }

    const a = document.createElement("a");
    a.className = "dl";
    a.setAttribute("part", "button download");
    a.href = url;
    a.setAttribute("download", "");
    a.setAttribute("aria-label", this.strings.download);
    a.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICON.down}"/></svg>`;
    this._box.querySelector(".bar").append(a);
  }

  play() { return this._audio?.play(); }
  pause() { return this._audio?.pause(); }
  get audio() { return this._audio; }
}

if (!customElements.get("codeep-voice-player")) customElements.define("codeep-voice-player", VoicePlayer);
