<?php
/**
 * Экран озвучки в админке.
 *
 * Весь счёт идёт здесь, в браузере владельца сайта. На нашем сервере
 * не считается ничего — как только появится серверный вызов на единицу
 * текста, мы станем тем, кого подрезаем.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Admin {

    const SLUG = 'codeep-voice';

    public static function init() {
        add_action('admin_menu', [__CLASS__, 'menu']);
        add_action('admin_enqueue_scripts', [__CLASS__, 'assets']);
        add_filter('wp_script_attributes', [__CLASS__, 'as_module']);
        if (self::needs_tag_filter()) {
            add_filter('script_loader_tag', [__CLASS__, 'module_tag'], 10, 2);
        }
    }

    /**
     * Фильтр `wp_script_attributes` появился в WordPress 6.3.
     *
     * На 6.0–6.2 и на ClassicPress 2 (он собран из 6.2) его нет, скрипт
     * уходит классическим, и экран встаёт на «Loading…» с ошибкой синтаксиса
     * на первом `import`. Там правим уже готовый тег.
     */
    public static function needs_tag_filter() {
        return version_compare(get_bloginfo('version'), '6.3', '<');
    }

    /** Запасной путь для WordPress до 6.3: см. needs_tag_filter(). */
    public static function module_tag($tag, $handle) {
        return in_array($handle, self::module_scripts(), true) ? self::tag_as_module($tag, $handle) : $tag;
    }

    /**
     * Ставит type="module" одному тегу `<script id="…-js">` внутри $tag.
     *
     * В $tag до 6.3 лежат и строки перевода, и встроенные скрипты рядом,
     * поэтому трогаем только тег с нужным id, а не первый попавшийся.
     * Прежний type (text/javascript у тем без html5) убираем: двух type
     * у тега быть не может.
     */
    public static function tag_as_module($tag, $handle) {
        $id = preg_quote($handle . '-js', '/');
        return (string) preg_replace_callback(
            '/<script\b[^>]*\bid=([\'"])' . $id . '\1[^>]*>/',
            function ($m) {
                $open = preg_replace('/\s+type=([\'"])[^\'"]*\1/', '', $m[0]);
                return preg_replace('/^<script\b/', '<script type="module"', $open);
            },
            $tag,
            1
        );
    }

    public static function menu() {
        // Пункт верхнего уровня виден всем плагинам сразу, поэтому он
        // назван брендом, а не словом «Voice»: общее слово в этом списке
        // занимать нехорошо.
        add_menu_page(
            __('Codeep Voice', 'codeep-voice-for-posts'),
            __('Codeep Voice', 'codeep-voice-for-posts'),
            'edit_posts',
            self::SLUG,
            [__CLASS__, 'render'],
            'dashicons-controls-volumeon',
            58
        );
    }

    /**
     * Чьи скрипты подключаются как ES-модули.
     *
     * Список, а не одно имя, затем что дополнение приносит свой модуль и без
     * этого фильтра он сломался бы молча: WordPress поставил бы ему
     * классический `<script src>`, браузер споткнулся бы на первом `import`,
     * и в консоли оказалась бы ошибка синтаксиса вместо понятной причины.
     *
     * Имена здесь — ярлыки (handle) из wp_enqueue_script, без хвоста `-js`.
     */
    public static function module_scripts() {
        /**
         * Ярлыки скриптов, которые нужно подключить модулями.
         *
         * @param string[] $handles Ярлыки из wp_enqueue_script.
         */
        return (array) apply_filters('codeep_voice_module_scripts', ['codeep-voice-admin']);
    }

    /**
     * Модули нельзя подключить обычным способом: WordPress ставит классический
     * <script src>, а движок — ES-модули с импортами.
     *
     * Правим набор атрибутов, а не готовый тег: через `script_loader_tag`
     * тег пришлось бы собирать заново и вместе с ним потерять всё, что
     * WordPress уже положил рядом, — встроенные скрипты и строки перевода.
     */
    public static function as_module($attributes) {
        if (!isset($attributes['id'])) {
            return $attributes;
        }
        // Сравниваем с перечисленными поимённо, а не по префиксу:
        // codeep-voice-data идёт классическим скриптом и модулем быть
        // не должен, хотя префикс у него тот же.
        foreach (self::module_scripts() as $handle) {
            if ($attributes['id'] === $handle . '-js') {
                $attributes['type'] = 'module';
                break;
            }
        }
        return $attributes;
    }

    public static function assets($hook) {
        if ($hook !== 'toplevel_page_' . self::SLUG) {
            return;
        }

        wp_enqueue_style('codeep-voice-admin', CODEEP_VOICE_URL . 'assets/css/admin.css', [], CODEEP_VOICE_VERSION);

        wp_enqueue_script('codeep-voice-admin', CODEEP_VOICE_URL . 'assets/js/admin/screen.js', ['wp-i18n'], CODEEP_VOICE_VERSION, true);
        wp_set_script_translations('codeep-voice-admin', 'codeep-voice-for-posts');
        self::skipped_translations();

        // Данные отдаём отдельным классическим скриптом: в модуль
        // wp_localize_script не попадёт
        wp_register_script('codeep-voice-data', false, [], CODEEP_VOICE_VERSION, false);
        wp_enqueue_script('codeep-voice-data');
        wp_add_inline_script('codeep-voice-data', 'window.WPV = ' . wp_json_encode(self::js_data([
            'root'      => esc_url_raw(rest_url()),
            'nonce'     => wp_create_nonce('wp_rest'),
            'plugin'    => CODEEP_VOICE_URL,
            'canUpload' => current_user_can('upload_files'),
            // Переводит PHP, а не JS: тогда экран идёт за языком сайта
            // из «Настройки → Общие», и перевод один на весь плагин.
            'i18n'      => self::strings(),
            'settings'  => Codeep_Voice_Settings::all(),
            'voices'    => Codeep_Voice_Settings::voices(),
            'settingsUrl' => admin_url('admin.php?page=' . Codeep_Voice_Settings::PAGE),
            // Ссылку в настройки показываем только тому, кого туда пустят
            'canSettings' => current_user_can('manage_options'),
            'fastVoice'   => self::fast_voice(),
        ], 'admin')) . ';', 'before');
    }

    /**
     * Голос, который стоит посоветовать машине без видеокарты, либо null.
     *
     * Kokoro на процессоре считает длинную статью больше часа, Kristin
     * делает то же за минуты. Советуем только тому, у кого выбран Kokoro:
     * он английский, как и Kristin. Немецким голосам она не замена.
     */
    private static function fast_voice() {
        $id   = 'en_US-kristin-medium';
        $fast = Codeep_Voice_Settings::engine_for($id);
        if (!$fast || Codeep_Voice_Settings::engine_for(Codeep_Voice_Settings::voice()) !== null) {
            return null;
        }
        if (!isset(Codeep_Voice_Settings::voices()[$id])) {
            return null;
        }
        return ['name' => 'Kristin', 'bytes' => (int) $fast['bytes']];
    }

    /**
     * Всё, что уезжает в JS как window.WPV.
     *
     * Через этот фильтр дополнение меняет движок, не трогая ни одного файла
     * бесплатного плагина. Из PHP, а не из JS, сознательно: оба экрана
     * собирают движок в начале своего модуля, а модули исполняются в порядке
     * подключения. Фильтр на стороне JS пришлось бы успеть поставить раньше
     * нашего модуля, и это ломалось бы от перестановки скриптов. Данные
     * в inline-скрипте приходят до любого модуля всегда.
     *
     * `engine` пустой не случайно: это и есть место для настроек движка —
     * `modelId`, `libUrl`, `workerUrl`, `dictionary`, `wasmBase`. Пустой
     * массив означает «всё по умолчанию», и ровно так работает бесплатная
     * версия.
     *
     * @param array  $data    Payload до фильтра.
     * @param string $context 'admin' — экран озвучки, 'editor' — панель в редакторе.
     */
    public static function js_data(array $data, $context) {
        $data['engine'] = self::engine_options();
        // Модули движка подключает JS, а не WordPress, и версию в адрес
        // дописывает сам: без неё после обновления они придут из кеша
        $data['ver'] = CODEEP_VOICE_VERSION;

        /**
         * Данные, уезжающие в JS.
         *
         * @param array  $data    Карта данных для window.WPV.
         * @param string $context 'admin' или 'editor'.
         */
        return apply_filters('codeep_voice_js_data', $data, $context);
    }

    /**
     * Чем считать выбранный голос.
     *
     * Пустой массив означает Kokoro со всеми умолчаниями — так работало
     * всё до появления Piper, и так работает любой голос, которого нет
     * в карте движков.
     *
     * Адреса файлов собираются здесь, в PHP, а не в JS: плагин может
     * лежать в папке с любым именем, и единственный, кто знает её наверняка,
     * это сам WordPress.
     */
    private static function engine_options() {
        $voice = Codeep_Voice_Settings::voice();
        $piper = Codeep_Voice_Settings::engine_for($voice);

        if (($piper['engine'] ?? '') === 'supertonic') {
            return [
                'modelId'       => $piper['model'],
                'libUrl'        => self::versioned('assets/js/vendor/ort.js'),
                'workerUrl'     => self::versioned('assets/js/engine/supertonic.worker.js'),
                'downloadBytes' => (int) $piper['bytes'],
                // Модель одна на все языки и голоса, поэтому и язык,
                // и голос называем мы: в адресе их нет
                'lang'          => $piper['lang'],
                'voiceStyle'    => $piper['style'],
            ];
        }

        if (!$piper || ($piper['engine'] ?? '') !== 'piper') {
            return [];
        }

        return [
            // Полный адрес файла весов, а не имя репозитория: настройки
            // голоса лежат рядом под тем же именем с .json на конце,
            // так разложен rhasspy/piper-voices и наша копия его.
            'modelId'       => $piper['model'],
            'libUrl'        => self::versioned('assets/js/vendor/ort.js'),
            'phonemizerUrl' => self::versioned('assets/js/vendor/phonemizer.js'),
            'workerUrl'     => self::versioned('assets/js/engine/piper.worker.js'),
            'downloadBytes' => (int) $piper['bytes'],
            // Видеокарту Piper не использует вовсе, и экран не должен
            // обещать ускорения, которого не будет.
            'usesGpu'       => false,
        ];
    }

    /** Адрес файла плагина с версией, как это делает wp_enqueue_script(). */
    private static function versioned($path) {
        return CODEEP_VOICE_URL . $path . '?ver=' . rawurlencode(CODEEP_VOICE_VERSION);
    }

    /** Всё, что показывает экран озвучки. */
    public static function strings() {
        return [
            'machine'        => __('Your computer', 'codeep-voice-for-posts'),
            'devGpu'         => __('Graphics', 'codeep-voice-for-posts'),
            'devCores'       => __('Cores', 'codeep-voice-for-posts'),
            'devMemory'      => __('Memory', 'codeep-voice-for-posts'),
            'devDownload'    => __('Downloads', 'codeep-voice-for-posts'),
            'devYes'         => __('acceleration available', 'codeep-voice-for-posts'),
            'devNo'          => __('no acceleration', 'codeep-voice-for-posts'),
            'unitGb'         => __('GB', 'codeep-voice-for-posts'),
            'reading'        => __('reading…', 'codeep-voice-for-posts'),
            'gpuYes'         => __('Graphics acceleration is available.', 'codeep-voice-for-posts'),
            'gpuNo'          => __('No graphics acceleration. It will still work, just slower.', 'codeep-voice-for-posts'),
            'gpuUnused'      => __('This voice runs on the processor. Graphics acceleration is not needed and would not make it faster.', 'codeep-voice-for-posts'),
            'devUnused'      => __('not needed for this voice', 'codeep-voice-for-posts'),
            'fellBack'       => __('Graphics acceleration did not start on this computer, so the slower path is being used. Everything still works, it just takes longer.', 'codeep-voice-for-posts'),
            'voice'          => __('Voice', 'codeep-voice-for-posts'),
            /* translators: %s: download size, for example 311 MB */
            'voiceNote'      => __('Downloaded once, %s. After that the plugin works offline.', 'codeep-voice-for-posts'),
            'prepare'        => __('Prepare the voice', 'codeep-voice-for-posts'),
            'prepared'       => __('Voice ready', 'codeep-voice-for-posts'),
            'downloading'    => __('downloading…', 'codeep-voice-for-posts'),
            /* translators: 1: megabytes loaded, 2: total megabytes */
            'downloadedOf'   => __('%1$s of %2$s MB', 'codeep-voice-for-posts'),
            'measuring'      => __('measuring your computer, the first run can take up to a minute…', 'codeep-voice-for-posts'),
            'done'           => __('done', 'codeep-voice-for-posts'),
            /* translators: %s: error message */
            'failed'         => __('did not work: %s', 'codeep-voice-for-posts'),
            'posts'          => __('Posts', 'codeep-voice-for-posts'),
            'colPost'        => __('Post', 'codeep-voice-for-posts'),
            'colWords'       => __('Words', 'codeep-voice-for-posts'),
            'colState'       => __('State', 'codeep-voice-for-posts'),
            'noPosts'        => __('No posts yet.', 'codeep-voice-for-posts'),
            'statusDraft'    => __('Draft', 'codeep-voice-for-posts'),
            'statusPending'  => __('Pending', 'codeep-voice-for-posts'),
            'statusPrivate'  => __('Private', 'codeep-voice-for-posts'),
            'statusFuture'   => __('Scheduled', 'codeep-voice-for-posts'),
            'draftNote'      => __('Not published yet. The player appears once the post does.', 'codeep-voice-for-posts'),
            'loading'        => __('loading…', 'codeep-voice-for-posts'),
            'stateNone'      => __('No audio', 'codeep-voice-for-posts'),
            'stateReady'     => __('Ready', 'codeep-voice-for-posts'),
            'stateStale'     => __('Out of date', 'codeep-voice-for-posts'),
            'stateRun'       => __('Working', 'codeep-voice-for-posts'),
            'staleHint'      => __('The post changed after it was voiced', 'codeep-voice-for-posts'),
            /* translators: %s: voice name, for example «George — British, male» */
            'otherVoiceHint' => __('Voiced with a different voice: %s', 'codeep-voice-for-posts'),
            'voiceIt'        => __('Voice it', 'codeep-voice-for-posts'),
            'voiceAgain'     => __('Voice it again', 'codeep-voice-for-posts'),
            'loadingPost'    => __('Loading the post…', 'codeep-voice-for-posts'),
            /* translators: 1: number of chunks, 2: time estimate */
            'estimate'       => __('%1$s chunks · about %2$s', 'codeep-voice-for-posts'),
            'estimateSoon'   => __('The estimate appears once the voice is ready, measured on this computer', 'codeep-voice-for-posts'),
            /* translators: %s: time estimate */
            'warnLong'       => __('This will take %s. You can switch tabs but do not close this one. You only do it once, and the file stays for good.', 'codeep-voice-for-posts'),
            /* translators: 1: time on this computer, 2: time on a machine with graphics acceleration */
            'warnHeavy'      => __('This will take %1$s on this computer, because it has no graphics acceleration. On a machine that has it the same post takes about %2$s.', 'codeep-voice-for-posts'),
            'warnHeavyWhat'  => __('Open this admin screen on that machine if you have one. Otherwise start with a short post, so you see the result without waiting an hour.', 'codeep-voice-for-posts'),
            /* translators: %s: time estimate */
            'warnHeavyGpu'   => __('This will take %s. It runs once and the file stays for good, but plan for the wait and do not close this tab.', 'codeep-voice-for-posts'),
            'starting'       => __('starting…', 'codeep-voice-for-posts'),
            'prepareAndVoice' => __('Prepare the voice and start', 'codeep-voice-for-posts'),
            'prepareOptional' => __('Optional: voicing a post will do this on its own.', 'codeep-voice-for-posts'),
            'preparingFirst' => __('preparing the voice first…', 'codeep-voice-for-posts'),
            /* translators: %s: download size, for example 311 MB */
            'firstTime'      => __('First time only: the voice downloads once (%s), then this computer is measured for about a minute. Progress shows here.', 'codeep-voice-for-posts'),
            /* translators: 1: name of a faster voice, for example Kristin, 2: its download size, for example 61 MB */
            'fastVoiceHint'  => __('No graphics acceleration here, so this voice is slow: a long post can take over an hour. %1$s is made for computers like this: many times faster, a %2$s download, a plainer voice.', 'codeep-voice-for-posts'),
            'chooseVoice'    => __('Choose a voice', 'codeep-voice-for-posts'),
            'stopping'       => __('stopping, finishing the current chunk…', 'codeep-voice-for-posts'),
            'stopped'        => __('stopped, what is done is saved, press again to continue', 'codeep-voice-for-posts'),
            'continue'       => __('Continue', 'codeep-voice-for-posts'),
            'prepareAndContinue' => __('Prepare the voice and continue', 'codeep-voice-for-posts'),
            /* translators: 1: chunks already voiced, 2: total chunks */
            'partial'        => __('%1$s of %2$s chunks were done before. Voicing continues from there.', 'codeep-voice-for-posts'),
            /* translators: 1: current chunk, 2: total chunks, 3: time left */
            'chunkOf'        => __('chunk %1$s of %2$s · about %3$s left', 'codeep-voice-for-posts'),
            /* translators: %s: percentage */
            'encoding'       => __('encoding MP3… %s%%', 'codeep-voice-for-posts'),
            'stop'           => __('Stop', 'codeep-voice-for-posts'),
            /* translators: %s: file name */
            /* translators: 1: file name, 2: how long it actually took */
            'inLibrary'      => __('In the media library: %1$s · took %2$s', 'codeep-voice-for-posts'),
            /* translators: %s: duration and size, for example «8 sec, 56 KB» */
            'alreadyThere'    => __('A file already exists: %s.', 'codeep-voice-for-posts'),
            'alreadyThereBare' => __('A file already exists.', 'codeep-voice-for-posts'),
            'unitBytes'       => __('bytes', 'codeep-voice-for-posts'),
            'unitKb'          => __('KB', 'codeep-voice-for-posts'),
            'unitMb'          => __('MB', 'codeep-voice-for-posts'),
            'noSettings'     => __('The plugin did not pass its settings. Reload the page.', 'codeep-voice-for-posts'),
            'unitUnknown'    => __('unknown', 'codeep-voice-for-posts'),
            'unitSeconds'    => __('seconds', 'codeep-voice-for-posts'),
            /* translators: short for minutes, shown as «2 min 50 sec» */
            'unitMin'        => __('min', 'codeep-voice-for-posts'),
            /* translators: short for seconds, shown as «2 min 50 sec» */
            'unitSec'        => __('sec', 'codeep-voice-for-posts'),
            'unitMinutes'    => __('minutes', 'codeep-voice-for-posts'),
            'unitHours'      => __('hours', 'codeep-voice-for-posts'),

            // Загрузка голоса и место под него
            'downloadFailed' => __('Could not download the voice from Hugging Face. Check your connection and press the button again. Nothing is lost.', 'codeep-voice-for-posts'),
            'storageNoCache' => __('This browser cannot keep the voice for this site, because the admin is not on HTTPS. Voicing still works, but the voice will download again each time you open this screen.', 'codeep-voice-for-posts'),
            /* translators: 1: free space in the browser, 2: download size, for example 311 MB */
            'storageLow'     => __('This browser has room for about %1$s, and the voice needs %2$s. Voicing still works, but the voice will download again next time. A private window or a nearly full disk usually causes this.', 'codeep-voice-for-posts'),
            'noResume'       => __('This browser does not let the plugin save progress, so closing this tab would start the post over. Leave it open until it finishes.', 'codeep-voice-for-posts'),

            // Что не читается вслух
            /* translators: %s: list such as «2 code blocks, 1 table» */
            'skipped'        => __('Not read aloud: %s', 'codeep-voice-for-posts'),
            'skippedWhy'     => __('Code, tables and images are skipped on purpose. If something here should have been read, please tell us on the support forum.', 'codeep-voice-for-posts'),
            'skippedForum'   => __('Support forum', 'codeep-voice-for-posts'),
            'captionsOff'    => __('Image captions can be read too: turn them on in Settings.', 'codeep-voice-for-posts'),
        ];
    }

    /**
     * Переводы skipped.js на страницу.
     *
     * Языковой пакет WordPress.org кладёт JSON на каждый JS-файл
     * с переводимыми строками, а wp_set_script_translations() подхватывает
     * его только для зарегистрированного скрипта. skipped.js не такой:
     * его импортирует screen.js как модуль. Поэтому он регистрируется,
     * но не подключается, его JSON достаёт штатная load_script_textdomain(),
     * а в wp.i18n он попадает тем же кодом, каким это делает ядро
     * в WP_Scripts::print_translations().
     */
    private static function skipped_translations() {
        wp_register_script('codeep-voice-skipped', CODEEP_VOICE_URL . 'assets/js/admin/skipped.js', [], CODEEP_VOICE_VERSION, true);
        // Путь — к переводам, которые едут с плагином. Если там нужного языка
        // нет, функция сама идёт за языковым пакетом каталога
        $json = load_script_textdomain('codeep-voice-skipped', 'codeep-voice-for-posts', CODEEP_VOICE_DIR . 'languages');
        if (!$json) {
            return;
        }
        wp_add_inline_script('codeep-voice-admin', sprintf(
            '( function( domain, translations ) { var localeData = translations.locale_data[ domain ] || translations.locale_data.messages; localeData[""].domain = domain; wp.i18n.setLocaleData( localeData, domain ); } )( "%s", %s );',
            'codeep-voice-for-posts',
            $json
        ), 'before');
    }

    /**
     * Голос из настроек пропал, и озвучка идёт голосом по умолчанию.
     * Молча подменять нельзя: человек выбирал голос и услышит другой.
     */
    private static function missing_voice_notice() {
        $missing = Codeep_Voice_Settings::missing_voice();
        if ($missing === '') {
            return;
        }
        $voices = Codeep_Voice_Settings::voices();
        $instead = $voices[Codeep_Voice_Settings::voice()] ?? Codeep_Voice_Settings::voice();
        $replaced = isset(Codeep_Voice_Settings::REPLACED[$missing])
            && Codeep_Voice_Settings::voice() === Codeep_Voice_Settings::REPLACED[$missing];
        ?>
        <div class="notice notice-warning"><p>
            <?php
            echo esc_html(sprintf(
                $replaced
                /* translators: 1: id of the voice that was removed, 2: name of the voice used instead */
                ? __('The voice chosen in Settings, %1$s, has been removed because its recordings have no documented license. %2$s is used instead, and audio you already made keeps playing.', 'codeep-voice-for-posts')
                /* translators: 1: voice id that is no longer available, 2: name of the voice used instead */
                : __('The voice chosen in Settings, %1$s, is not available right now, so %2$s is used instead. This usually means the add-on that provided it is switched off.', 'codeep-voice-for-posts'),
                $missing,
                $instead
            ));
            ?>
            <a href="<?php echo esc_url(admin_url('admin.php?page=' . Codeep_Voice_Settings::PAGE)); ?>"><?php esc_html_e('Choose a voice', 'codeep-voice-for-posts'); ?></a>
        </p></div>
        <?php
    }

    public static function render() {
        if (!current_user_can('edit_posts')) {
            wp_die(esc_html__('You do not have permission to do that.', 'codeep-voice-for-posts'));
        }
        ?>
        <div class="wrap codeep-voice">
            <h1><?php esc_html_e('Codeep Voice for Posts', 'codeep-voice-for-posts'); ?></h1>
            <p class="codeep-voice-lead">
                <?php esc_html_e('The voice is generated here, on your own computer, once per post. Visitors just get a plain MP3 and download nothing.', 'codeep-voice-for-posts'); ?>
            </p>

            <?php self::missing_voice_notice(); ?>
            <?php if (Codeep_Voice_Settings::must_disclose(Codeep_Voice_Settings::voice())) : ?>
                <p class="codeep-voice-note"><?php Codeep_Voice_Settings::supertonic_terms(); ?></p>
            <?php endif; ?>
            <?php Codeep_Voice_Review::render(); ?>

            <noscript>
                <div class="notice notice-error"><p>
                    <?php esc_html_e('This screen needs JavaScript.', 'codeep-voice-for-posts'); ?>
                </p></div>
            </noscript>

            <div id="codeep-voice-app">
                <p class="codeep-voice-loading"><?php esc_html_e('Loading…', 'codeep-voice-for-posts'); ?></p>
            </div>
        </div>
        <?php
    }
}
