// Определение железа и выбор квантизации.
//
// Правило выбора не настраивается и не угадывается — оно вытекает из замеров,
// см. doc/validation.md, замеры 1 и 1б:
//
//   WebGPU  → fp32 (310,5 МБ).  fp16 легче вдвое и той же скорости, но на
//             WebGPU у него сломан звук: RMS на 8,5 дБ ниже. q4f16 — так же.
//   WASM    → q8  (88,1 МБ).   Звук в норме, подтверждено на слух.
//
// И главное, чего нельзя делать никогда: q8 на WebGPU. int8-операции
// не исполняются на GPU и уходят в процессор — получается двадцать минут
// вместо трёх на статью в 2 000 слов.

export const DTYPE_BY_DEVICE = Object.freeze({
  webgpu: "fp32",
  wasm: "q8",
});

// Вес файлов модели, байты. Нужен, чтобы назвать размер загрузки
// до нажатия кнопки, а не после.
export const MODEL_BYTES = Object.freeze({
  fp32: 325_632_000,   // 310,5 МБ
  q8: 92_378_000,      // 88,1 МБ
});

const MB = 1048576;

/**
 * Читает всё, что известно о машине, не скачивая ни байта.
 * Одного наличия WebGPU достаточно для грубой вилки — замер дал разницу
 * в семь раз, и это главный фактор.
 */
export async function detect() {
  const gpu = await probeGPU();

  const device = gpu.available ? "webgpu" : "wasm";
  const dtype = DTYPE_BY_DEVICE[device];

  return {
    device,
    dtype,
    downloadBytes: MODEL_BYTES[dtype],
    gpu,
    cores: navigator.hardwareConcurrency || null,
    // deviceMemory есть не везде — в Safari и Firefox его нет вовсе
    memoryGB: navigator.deviceMemory || null,
    platform: navigator.platform || null,
  };
}

async function probeGPU() {
  if (!navigator.gpu) {
    return { available: false, reason: "this browser has no WebGPU" };
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return { available: false, reason: "the graphics card returned no adapter" };
    }
    // adapter.info появился не сразу; где его нет — просто не показываем модель
    const info = adapter.info || {};
    return {
      available: true,
      vendor: info.vendor || null,
      architecture: info.architecture || null,
      description: info.description || null,
    };
  } catch (e) {
    return { available: false, reason: String(e?.message || e) };
  }
}

/**
 * Подписи по умолчанию — английские. Экран передаёт переведённые,
 * чтобы описание машины шло за языком сайта, как и всё остальное.
 */
export const DEVICE_LABELS = Object.freeze({
  gpu: "Graphics", cores: "Cores", memory: "Memory", download: "Downloads",
  accelerated: "acceleration available", notAccelerated: "no acceleration",
  gb: "GB", mb: "MB",
});

/**
 * Человеческое описание машины для экрана проверки.
 * Числа честные, без округления в свою пользу.
 */
export function describe(caps, labels = DEVICE_LABELS) {
  const L = { ...DEVICE_LABELS, ...labels };
  const lines = [];

  if (caps.gpu.available) {
    const name = [caps.gpu.vendor, caps.gpu.architecture].filter(Boolean).join(" ");
    lines.push({ k: L.gpu, v: name ? `${name} · ${L.accelerated}` : L.accelerated });
  } else {
    lines.push({ k: L.gpu, v: L.notAccelerated });
  }

  if (caps.cores) lines.push({ k: L.cores, v: String(caps.cores) });
  if (caps.memoryGB) lines.push({ k: L.memory, v: `${caps.memoryGB} ${L.gb}` });

  lines.push({ k: L.download, v: `${Math.round(caps.downloadBytes / MB)} ${L.mb}` });

  return lines;
}
