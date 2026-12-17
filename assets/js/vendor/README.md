# Сторонние библиотеки

Собраны из npm скриптом `tools/build-vendor.mjs`. Руками не править —
пересоберётся.

| файл | откуда | лицензия |
|---|---|---|
| `kokoro.js` | [kokoro-js](https://www.npmjs.com/package/kokoro-js) 1.2.1 | Apache-2.0 |
| `phonemizer.js` | [phonemizer](https://www.npmjs.com/package/phonemizer) 1.2.1 | Apache-2.0, внутри espeak-ng под GPL-3.0 |
| `ort.js` | [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web) | MIT |
| `lame.js` | [@breezystack/lamejs](https://www.npmjs.com/package/@breezystack/lamejs) 1.2.7 | LGPL-3.0 |

Лежат в плагине, а не грузятся с CDN: правила WordPress.org этого требуют,
и без этого не работает обещание «works offline».
