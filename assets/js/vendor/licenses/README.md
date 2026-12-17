# Лицензии вложенных библиотек

Плагин носит с собой чужой код. Здесь его лицензии.

| Библиотека | Версия | Лицензия | Что из неё |
|---|---|---|---|
| kokoro-js | 1.2.1 | [Apache-2.0](kokoro-js.txt) | vendor/kokoro.js |
| @huggingface/transformers | 3.8.1 | [Apache-2.0](huggingface-transformers.txt) | vendor/kokoro.js (внутри сборки) |
| onnxruntime-web | 1.22.0-dev.20250409-89f8206ba4 | [MIT](onnxruntime-web.txt) | wasm/*, vendor/ort.js и часть vendor/kokoro.js |
| phonemizer | 1.2.1 | [Apache-2.0](phonemizer.txt) | vendor/phonemizer.js и vendor/kokoro.js (внутри сборки) |
| espeak-ng | внутри phonemizer | [GPL-3.0-or-later](espeak-ng.txt) | vendor/phonemizer.js и vendor/kokoro.js (внутри сборки) |
| @breezystack/lamejs | 1.2.7 | [LGPL-3.0](breezystack-lamejs.txt) | vendor/lame.js |

**LGPL-3.0 у lamejs** — причина, по которой в шапке плагина стоит именно
«GPLv2 or later», а не «GPLv2». С «or later» совместимость есть, без неё нет.

**GPL-3.0 у espeak-ng** — то же рассуждение, но сильнее, и его легко
пропустить: espeak-ng не стоит ни в одном package.json. Он приходит внутри
пакета `phonemizer`, тот — зависимостью `kokoro-js`, и всё вместе собрано
в один файл `vendor/kokoro.js`. Сам `phonemizer` объявляет Apache-2.0
и текста espeak-ng с собой не несёт, поэтому копия лежит в `tools/licenses`.

Что от espeak-ng в сборке: он сам, собранный Emscripten, и его словари —
`FS_createPath("/usr/share", "espeak-ng-data")` с подкаталогами `lang`
и `voices`. Kokoro работает на фонемах, своего фонемизатора у неё нет,
и без espeak-ng плагин не произнёс бы ни слова. Проверка —
[doc/validation.md, замер Piper](../../../../doc/validation.md).

Соединённая работа с GPL-3.0 распространяется по GPLv3; «GPLv2 or later»
в шапке это разрешает. Вниз до GPLv2 плагин уже не опустить.

Файл собирается `tools/build-vendor.mjs`, руками не править.
