=== Codeep Voice: Text to Speech (TTS) & Read Aloud MP3 for Posts ===
Contributors: sdsoftware, vladimirgrigoryan
Tags: text-to-speech, read-aloud, speech-synthesis, ai-voice, narration
Requires at least: 6.0
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 0.6.3
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Free text to speech (TTS): read posts aloud as a real MP3. English and German voices run in your browser. No API key, no per-character fees.

== Description ==

Codeep Voice is free text to speech (TTS) for WordPress. It reads your English
or German posts aloud and saves the narration as a real MP3 in your Media
Library. A small "Listen to this article" player appears on the post, where
readers can play the audio or download it. The voice runs locally in your
browser, inside wp-admin, so there is no text-to-speech account, no API key
and no per-character fee.

Choose a post, prepare a voice, and create its audio from the WordPress admin.
Your post text stays in your browser during speech generation. Voice files are
downloaded once, on first use: about 311 MB for the default English voice,
about 60 MB for Kristin, the quickest voice on a computer without a graphics
card, and about 380 MB for the German voices. For a first try, pick Kristin and
a short post. Audio generation is recommended on a desktop or laptop; visitors
can listen on mobile too.

= Try it without installing WordPress =

[Open the Codeep Voice demo in WordPress Playground](https://playground.wordpress.net/?plugin=codeep-voice-for-posts&url=%2Fwp-admin%2Fadmin.php%3Fpage%3Dcodeep-voice)

The demo opens a separate WordPress site in your browser. Choose **Hello world!**,
press **Voice it**, then **Prepare the voice and start**. The default voice
requires a download of about 311 MB the first time. A desktop or laptop is
recommended. The demo does not change your own website.

https://www.youtube.com/watch?v=T-ZS2gqvnvY

The speech is produced by a model that runs on your computer, inside the admin
screen. The plugin has no server of its own. There is no account to create, no
API key to paste and nothing that counts your usage, and your post text is not
uploaded anywhere.

= Hear it before you install =

Two recordings of the same sentence, one made by this plugin and one by the
speech voice built into your browser, are on the plugin page:
https://sdsoftware.io/codeep-voice-for-posts/

= What you get =

* A real **MP3 file** in your media library, attached to the post
* **Nine English voices**: Heart, Bella, Nicole and Sarah; Michael and Adam, American; Emma and George, British; and Kristin, American, fast on a computer with no graphics card
* **Two German voices**, female and male (Supertonic 3). Dates, prices, times, ordinals, units and abbreviations such as z. B. and bzw. are read as words
* A **player** on the post, under 16 KB, which takes its colours from your theme
* A **download button** in that player, so a reader can keep the file
* Your readers download the MP3 and nothing else: no model, no engine, no waiting

Because the file is a plain MP3 in your media library, you can do anything you
would do with any other upload: download it, put it in a podcast feed, serve it
from a CDN, or hand it to someone.

= How it works =

The voice model is downloaded once and then lives in your browser. When you press the button, your own computer generates the audio, the plugin saves it as an MP3 attachment, and your visitors simply get that file.

Visitors download **nothing** but the MP3 itself. No model, no engine, no WebGPU on their side.

= Honest about speed =

The voice is generated on your own computer, so the speed is your computer's speed, and it depends on how long the post is.

On a machine with graphics acceleration it is quick. Without acceleration it still works, it just takes considerably longer on a long article.

The plugin measures your computer and shows an estimate for that specific post **before** you start, so you know what you are in for. Either way you only do it once per post, and the file stays for good.

You can also find out before installing anything. This page downloads the same
voice and times one sentence on your own machine:
https://sdsoftware.io/check/

= What this plugin does not claim =

It does not make your site compliant with any accessibility standard. WCAG does not require that article text be read aloud, so an audio version is a convenience for your readers rather than a compliance measure. A good convenience, but a convenience.

== Installation ==

1. In WordPress, go to **Plugins → Add New** and search for **Codeep Voice**. Install and activate it.
2. Open **Codeep Voice** in the admin menu on a desktop or laptop.
3. Press **Prepare the voice**. The voice files download on first use and are cached in your browser.
4. Choose a post written in the language of the voice and press **Voice it**.
5. When the audio is ready, play the MP3 in your Media Library or visit the post to hear its player.

The MP3 lands in your Media Library and the player appears on the post automatically.

== Frequently Asked Questions ==

= Is it free? Do I need an API key? =

It is free, and there is no API key, account or per-character fee. The voices are open models (Kokoro-82M and Piper for English, Supertonic 3 for German) that run in your own browser, so there is no speech service to pay. Your computer does the work, once per post.

= How is this different from a read aloud button? =

Many read aloud buttons ask each visitor's browser to speak the page with its built-in voice, which sounds different on every device. Codeep Voice records the post once with a neural voice and saves an MP3, so every reader hears the same voice, can seek and change the speed, and can download the file. Both are compared on https://sdsoftware.io/codeep-voice-for-posts/

= Does the speech run locally? =

Yes. The audio is generated on your own computer, in the admin screen, and your post text is never uploaded. The voice files download once and stay in your browser; after that the only connection voicing needs is to your own site, to save the MP3.

= Can I use the MP3 in a podcast? =

The plugin does not make a podcast feed itself. Each MP3 is an ordinary Media Library file with its own address, so a podcast plugin or feed can use it like any other episode file.

= Where are the audio files hosted? =

On your own site. Each recording is an ordinary MP3 in your WordPress Media
Library, and readers play or download it from the post. Nothing is stored on
a speech service, and no account or quota is involved.

= Do my visitors download the voice model? =

No. They download the MP3 and a player under 16 KB. The model only ever runs in your admin screen, on your computer.

= Does my post text get sent anywhere? =

No. The text is turned into audio inside your browser. There is no server of ours involved at any point.

= What does it need to run? =

A reasonably current browser in your admin. Graphics acceleration makes it much faster but is not required. Without it the plugin still works, just slower.

= Can I close the tab while it is working? =

You can stop and come back. Progress is saved after every chunk, so reopening the screen continues from where it left off rather than starting over. Do not close the tab mid-run if you can help it, because leaving it open is faster.

= I changed the voice in settings but my posts sound the same =

Changing the setting does not rewrite audio that already exists. The posts list shows which voice each post was made with; press **Voice it again** on the ones you want switched.

= I edited a post. What happens to the audio? =

The post is marked **Out of date** in the list. The old file keeps playing and is not deleted until you make a new one, so your readers never hit a dead player.

= Can I change how the player looks? =

Yes, with CSS, and nothing in the plugin needs editing. The player uses a shadow root so your theme cannot break it and it cannot break your theme. Style it from outside with custom properties:

`
.entry-content {
  --codeep-voice-accent: #7c3aed;
  --codeep-voice-line: #e9d5ff;
  --codeep-voice-background: #faf5ff;
  --codeep-voice-box-radius: 10px;
  --codeep-voice-padding: .9em 1em;
}
`

Or with `::part()` for full control:

`
codeep-voice-player::part(title)  { font-weight: 700; }
codeep-voice-player::part(button) { background: #7c3aed; color: #fff; }
`

Available parts: `box`, `play`, `rate`, `button`, `title`, `seek`, `time`, `download`. Font and text colour are inherited from your theme automatically.

= Where does the player show up? =

Before the post by default. You can move it after the post, or turn automatic placement off entirely and put the `[codeep_voice]` shortcode exactly where you want it.

= Some parts of my post are not read. Why? =

Code, tables, images, embedded videos and form fields are skipped on purpose: read aloud they make no sense. A table gets a short "A table follows" instead. The voicing screen lists everything that will be skipped, under the estimate, before you start. Image captions can be turned on in Settings.

= Which languages are supported? =

English and German. Nine of the voices read English and two read German. On a new site set to German, a German voice is already selected. The plugin interface itself follows your site language.

= Why does the player say "AI-generated voice"? =

The German voices are Supertonic 3, and their license asks you to tell listeners that the audio is machine generated. The player does that for you, on posts recorded with those voices only.

= Does it work on a phone? =

The player does, for your readers. Generating audio on a phone is not recommended. Do that on a desktop.

== External services ==

This plugin downloads a text-to-speech model the first time you use it. Nothing is sent out: the transfer is one-way, into your browser.

* **Hugging Face** (`huggingface.co`) hosts the Kokoro-82M model files, licensed Apache-2.0. Downloaded once, when you press **Prepare the voice**, and then cached in your browser. Your post text is never uploaded. Terms: https://huggingface.co/terms-of-service Privacy: https://huggingface.co/privacy
* **Hugging Face** (`huggingface.co`) also hosts the Piper voice files, about 60 MB, used by the voice named "fast on any computer". The same one-way download applies: it happens once, when you press **Prepare the voice** with that voice selected, and the file is then cached in your browser. Kristin was trained on LibriVox recordings in the public domain. Terms: https://huggingface.co/terms-of-service Privacy: https://huggingface.co/privacy
* **Hugging Face** (`huggingface.co`) also hosts Supertonic 3 by Supertone, about 380 MB, used by the German voices. The same one-way download applies. Your post text is never uploaded. The model is licensed OpenRAIL-M, which has rules on use that apply to you, including no medical advice, no impersonating people, and telling listeners that the audio is machine generated: https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE Terms: https://huggingface.co/terms-of-service Privacy: https://huggingface.co/privacy

No account, API key or registration is required for any of this, and no data about you or your visitors is sent anywhere.

== Third-party libraries ==

The plugin carries the code it needs instead of pulling it from a CDN. That is
what makes it work offline, and it means shipping other people's work. Licences
are included in `assets/js/vendor/licenses/`.

* **kokoro-js** 1.2.1, Apache-2.0: the voice model runner
* **@huggingface/transformers** 3.8.1, Apache-2.0: inside the same bundle
* **onnxruntime-web** 1.22, MIT: the WebAssembly runtime in `assets/wasm/`,
  `assets/js/vendor/ort.js` and part of the same bundle
* **phonemizer** 1.2.1, Apache-2.0: turns text into the sounds a voice reads,
  in `assets/js/vendor/phonemizer.js` and inside the same bundle
* **espeak-ng**, GPL-3.0-or-later: the pronunciation rules phonemizer is built
  on. It ships inside phonemizer rather than as a package of its own
* **@breezystack/lamejs** 1.2.7, LGPL-3.0: MP3 encoding

Two of those licences are the reason this plugin is **GPLv2 or later** rather
than GPLv2 only: espeak-ng under GPL-3.0 and lamejs under LGPL-3.0. Both are
compatible through the "or later" clause, and neither would be without it.

espeak-ng is easy to miss, so it is named here on purpose: it appears in no
package.json. It arrives inside `phonemizer`, which arrives inside `kokoro-js`,
and all three end up compiled into one file.

The voice model itself (Kokoro-82M, Apache-2.0) is not bundled. It is
downloaded from Hugging Face on first use, as described above.

== Screenshots ==

1. The audio player on a published post, with playback speed and an MP3 download button.
2. Prepare a voice, check the download size, and choose a post to voice.
3. Audio generation in progress, with chunks completed and estimated time remaining.
4. The generated MP3 in the WordPress Media Library, attached to its post.
5. Plugin settings for the voice, player placement, and other options.

== Changelog ==

= 0.6.3 =
* On WordPress 6.0 to 6.2 the voicing screen stayed on "Loading…" and the
  player did not appear on posts. Both now work on these versions too.

= 0.6.2 =
* The first run is easier to follow. The download of the voice and any error
  now show next to the button you pressed, and the size of the download is
  named before you start.
* On a computer without graphics acceleration the voicing screen suggests
  Kristin, a faster voice with a smaller download.
* The Voice panel in the editor shows the download as it goes and has a Stop
  button. What is already voiced is kept, and pressing again continues.
* In Firefox the download no longer waits for an answer to the storage question.

= 0.6.1 =
* After an update the browser could keep running the previous version of the
  plugin's code from its cache, and on such a site the German voices did not
  load. Every file now carries the plugin version in its address.
* The voicing screen shows the exact length of an audio file. It used to round
  it up to five seconds.
* The German voices say the word "Set" more clearly.

= 0.6.0 =
* Two German voices, female and male, on the Supertonic 3 model. The download is
  about 380 MB, once for both. On a new site set to German the female voice is
  already selected. The player tells listeners that the voice is AI-generated.
* The plugin's screens are available in German, formal and informal.
* Text is prepared in the language of the voice. Before, years, prices and units
  were turned into English words whatever the voice, and foreign words inside a
  phrase were read with their language code.
* The "fast on any computer" voices now follow the punctuation: they pause at
  commas and raise the tone at questions.
* A post with umlauts or Cyrillic letters in its title is saved under a readable
  file name.
* Seeking works even where the server does not send files in parts, in the player
  and in the admin. The seek bar is wider when the title leaves it little room.
* The time estimate on the voicing screen follows the site language.
* Pressing both preparation buttons no longer downloads the voice twice, and the
  download bar no longer jumps back and forth.
* The voice Amy was replaced by Kristin, because Amy's recordings have no
  documented license. Audio you already made keeps playing. If Amy was selected,
  Kristin is used and the plugin's screen says so.
* The readme no longer says that the Piper voice files are licensed MIT. That is
  the license of the Piper software; each voice has its own.

= 0.5.3 =
* The list of what will not be read aloud now uses the right word forms in
  every language a translation exists for, so a translation can say
  "2 tables" and "5 tables" the way its language does.

= 0.5.2 =
* The voice files of the main voices now also download from the plugin's
  own copy on Hugging Face, like the model itself. A voice you have already
  downloaded is reused.

= 0.5.1 =
* The voice models now download from the plugin's own copy on Hugging Face,
  so a change in another repository cannot stop voicing. A voice you have
  already downloaded is reused, not downloaded again.

= 0.5.0 =
* The player is no longer shown on password-protected or private posts,
  including when it is added to another post with the shortcode.
* The Voice button in the editor now reads the post as it was last saved,
  so a change made just before voicing is never left out.
* While voicing, the plugin now records when each sentence starts and ends
  in the audio, so the text on the page can follow the voice. If a security
  plugin or the server rejects this extra data, the audio is still saved.
* The daily cleanup of leftover audio files now works through the whole
  media library, 100 files at a time, and continues where it stopped. Only
  one cleanup runs at a time, and files younger than a day are left alone.
* When the same post is voiced in two tabs at once, the audio saved last is
  kept, and only the file it replaced is removed.
* For developers: a new `codeep_voice_player_attributes` filter, and two
  editor events, `codeep-voice:voice-now` and `codeep-voice:voice-status`.

= 0.4.2 =
* Stop now works when the voice runs on the processor instead of the
  graphics card, and always for the Amy voice. Before, the screen said
  "stopping" but voicing went on to the end of the post.
* Leftover audio files are cleaned up in two more cases: when the upload
  worked but the browser never got the answer, and when two tabs voice the
  same post at the same time. Each uploaded file is marked for its post
  before it is attached, and a daily cleanup removes marked files that were
  never attached. Only files the plugin made are ever removed.

= 0.4.1 =
* After you stop a post halfway, the button says Continue, and a post
  left unfinished shows how much is already done.
* The settings screen says "Settings saved." after you save.

= 0.4.0 =
* The voicing screen now lists what will not be read aloud (code, tables,
  images, captions, embeds), under the estimate, before you start.
* Post titles on the voicing screen open the post in the editor in a new
  tab, and the screen scrolls to the voicing panel after you pick a post.
* Image captions are read when that setting is on. Before, captions in
  WordPress image blocks were skipped even with the setting on, and tables
  from the block editor did not get their "A table follows".
* If the upload works but attaching the file to the post fails, the
  uploaded file is removed instead of being left in the media library.
* If the voice chosen in Settings is no longer available, for example
  because the add-on that provided it is switched off, the default voice is
  used and the screen says so, instead of failing with "Voice not found".
* The Amy voice is now kept in the browser like the main voice, so it works
  offline after the first download.
* Clear messages when the voice cannot be downloaded, when the browser has
  no room to keep it, and when it cannot save progress.
* The screen no longer waits forever if the voice engine fails to start.
* The Stop button no longer shows before voicing has started.

= 0.3.2 =
* After three of your posts have audio, the plugin's own screen asks once
  for a review on WordPress.org. One click on either button and it never
  asks again. It never appears on any other admin page.

= 0.3.1 =
* The name in the plugin directory now says what the plugin does:
  Codeep Voice: Text to Speech MP3 for Posts. No code changed.

= 0.3.0 =
* A second voice engine, Piper. The new voice "Amy, American, fast on any
  computer" needs no graphics acceleration and is many times faster than the
  existing voices on a plain processor. Pick it in Settings; everything else
  works exactly as before.
* Smaller download: the plugin now carries one ONNX runtime instead of two.

= 0.2.0 =
* Extension points for add-ons: the voice list, the data passed to the admin
  screen and the moment an MP3 is attached to a post can now be filtered or
  hooked by other plugins. Nothing changes for anyone who does not use them.

= 0.1.0 =
* First release.

== Upgrade Notice ==

= 0.6.3 =
Fixes the voicing screen and the player on WordPress 6.0 to 6.2.

= 0.6.2 =
The first run shows the voice download and its size, and the editor panel has a
Stop button.

= 0.6.1 =
Fixes the German voices not loading after an update on sites where the browser
kept the plugin's previous code.

= 0.6.0 =
Adds two German voices. If you use Amy, new recordings use Kristin instead, and
audio you already made keeps playing.

= 0.5.3 =
Nothing to do. Your audio files and settings are untouched.

= 0.5.2 =
Nothing to do. Your audio files and settings are untouched.

= 0.5.1 =
Nothing to do. A voice you already downloaded is reused, and your audio files and settings are untouched.

= 0.5.0 =
The player no longer appears on password-protected or private posts. Your
existing audio files and settings are untouched.

= 0.4.2 =
Nothing to do. Your existing audio files and settings are untouched.

= 0.4.1 =
Nothing to do. Your existing audio files and settings are untouched.

= 0.4.0 =
Nothing to do. Your existing audio files and settings are untouched.

= 0.3.2 =
Nothing to do. Your existing audio files and settings are untouched.

= 0.3.1 =
Nothing to do. Only the name and the short description changed.

= 0.3.0 =
Nothing to do. Your existing audio files and settings are untouched.

= 0.2.0 =
Nothing to do. This release only adds hooks for other plugins to use.

= 0.1.0 =
First release.
