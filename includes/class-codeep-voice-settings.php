<?php
/**
 * Настройки.
 *
 * По doc/design.md §9 их должно быть немного: больше семи никто не читает.
 * Всё остальное — разумные умолчания, а не экран на три прокрутки.
 *
 * Здесь только то, за чем стоит работающая функция. Настройка, которая
 * ничего не меняет, хуже её отсутствия: человек её трогает и не понимает,
 * почему ничего не произошло.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Settings {

    const GROUP = 'codeep_voice_settings';
    const PAGE  = 'codeep-voice-settings';

    const VOICE     = 'codeep_voice_voice';
    const SPEED     = 'codeep_voice_speed';
    const PLACEMENT = 'codeep_voice_placement';
    const CAPTIONS  = 'codeep_voice_captions';

    public static function init() {
        add_action('admin_menu', [__CLASS__, 'menu'], 20);
        add_action('admin_init', [__CLASS__, 'register']);
    }

    /**
     * Восемь голосов, а не триста: остальные отдаём как есть.
     *
     * Список проходит через фильтр `codeep_voice_voices`, и это единственное
     * место, где он собирается. Потому и единственное: через него же идёт
     * проверка сохраняемого значения в clean_voice() и список, уезжающий
     * в JS. Добавленный фильтром голос переживает сохранение настроек
     * сам, без второй правки — иначе он молча возвращался бы к af_heart.
     *
     * Фильтр ничего не выключает и ничего не прячет: без него список ровно
     * тот же. Публичный контракт описан в doc/hooks.md и не меняется
     * без смены версии.
     */
    public static function voices() {
        $voices = [
            'af_heart'   => __('Heart, American, warm (default)', 'codeep-voice-for-posts'),
            'af_bella'   => __('Bella, American, bright', 'codeep-voice-for-posts'),
            'af_nicole'  => __('Nicole, American, soft', 'codeep-voice-for-posts'),
            'af_sarah'   => __('Sarah, American, even', 'codeep-voice-for-posts'),
            'am_michael' => __('Michael, American, male', 'codeep-voice-for-posts'),
            'am_adam'    => __('Adam, American, male, deeper', 'codeep-voice-for-posts'),
            'bf_emma'    => __('Emma, British, female', 'codeep-voice-for-posts'),
            'bm_george'  => __('George, British, male', 'codeep-voice-for-posts'),

            // Голос Piper. Он не из Kokoro и считается другим движком —
            // см. engines() ниже. Один, а не сто семьдесят семь: каждый голос
            // Piper это отдельные 63 МБ, они ничего не делят между собой.
            // Библиотека целиком — в дополнении.
            'en_US-kristin-medium' => __('Kristin, American, fast on any computer', 'codeep-voice-for-posts'),

            // Supertonic 3. Модель одна на все языки и голоса, каждый следующий
            // голос добавляет к загрузке 0,3 МБ, а новый язык — ничего.
            self::GERMAN       => __('German, female (Supertonic 3)', 'codeep-voice-for-posts'),
            'supertonic-de-M1' => __('German, male (Supertonic 3)', 'codeep-voice-for-posts'),
        ];

        /**
         * Голоса, доступные для выбора.
         *
         * @param array $voices Карта «идентификатор голоса => название для человека».
         */
        return apply_filters('codeep_voice_voices', $voices);
    }

    /**
     * Какой голос каким движком считается.
     *
     * Движков два, и разница не косметическая. Kokoro держит восемь голосов
     * в одном файле и умеет видеокарту. Piper — файл на голос, видеокарту
     * не умеет вовсе (у WebGPU в onnxruntime-web нет ядра GatherND для
     * int64), зато на процессоре считает в сорок раз быстрее. Числа —
     * doc/validation.md, замер Piper.
     *
     * Поэтому выбор голоса это и выбор движка, и человеку об этом знать
     * незачем: он выбирает голос.
     *
     * Веса Piper качаются с Hugging Face напрямую, как и Kokoro. Права
     * на записи у каждого голоса свои, они названы в readme.txt в разделе
     * External services. Общей лицензии у голосов Piper нет: MIT стоит
     * на самом Piper, а не на голосах.
     *
     * Kristin: записи LibriVox, общественное достояние, обучена с нуля.
     * Проверено 25.11.2026 по docs/COMMERCIAL_USE.md в OHF-Voice/piper1-gpl.
     * Голос Amy, который стоял здесь до 0.6.0, в этот список не входит:
     * у его записей лицензии нет вовсе.
     *
     * Ревизия закреплена: под main веса голосов меняются без предупреждения.
     */
    const PIPER_PINNED = 'https://huggingface.co/rhasspy/piper-voices/resolve/e5349433ed883a32f893a434dc43a6c66b95ef7c/';

    /**
     * Supertonic 3 от Supertone, ревизия закреплена.
     *
     * Берём у авторов напрямую, а не из своей копии, и это не забывчивость:
     * веса под OpenRAIL-M, и раздавать свою копию значило бы взять на себя
     * обязанность передавать с ней условия использования как договор.
     * Владелец сайта качает их у авторов сам, а экран говорит ему об условиях.
     */
    const SUPERTONIC_PINNED = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/';

    /** Условия, под которыми работают голоса Supertonic. */
    const SUPERTONIC_LICENSE = 'https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE';

    /** Немецкий голос, женский. */
    const GERMAN = 'supertonic-de-F1';

    /**
     * Голос, который выбран сразу на новом сайте на этом языке.
     *
     * Ключ — язык без страны: для чтения вслух de_DE, de_DE_formal, de_AT
     * и de_CH это один язык.
     */
    const BY_LANGUAGE = [
        'de' => self::GERMAN,
    ];

    /**
     * Голоса, которых больше нет, и кто их заменил.
     *
     * Пропавший голос обычно меняется на умолчание, но для Amy это было бы
     * ухудшением: её выбирали ради скорости без видеокарты, а умолчание
     * медленнее и весит впятеро больше. Замена того же языка и того же
     * движка. Язык важен и на немецком сайте: человек выбирал английский.
     */
    const REPLACED = [
        'en_US-amy-medium' => 'en_US-kristin-medium',
    ];

    public static function engines() {
        $engines = [
            'en_US-kristin-medium' => [
                'engine' => 'piper',
                'model'  => self::PIPER_PINNED . 'en/en_US/kristin/medium/en_US-kristin-medium.onnx',
                // Размер назван до нажатия кнопки, поэтому он здесь, а не
                // выясняется запросом: у Piper его неоткуда вывести, файл
                // один и квантизации нет.
                'bytes'  => 63531379,
            ],
            self::GERMAN       => self::supertonic('de', 'F1', 292046),
            'supertonic-de-M1' => self::supertonic('de', 'M1', 291748),
        ];

        /**
         * Чем считать голос, добавленный фильтром codeep_voice_voices.
         *
         * Голос без записи здесь считается Kokoro — так ведёт себя всё,
         * что было до Piper, и ломать это молча нельзя.
         *
         * @param array $engines Карта «идентификатор голоса => настройки движка».
         */
        return apply_filters('codeep_voice_engines', $engines);
    }

    /** Запись движка для голоса Supertonic. */
    private static function supertonic($lang, $style, $style_bytes) {
        return [
            'engine' => 'supertonic',
            // Самый тяжёлый файл: по нему видно, лежит ли голос в кеше браузера
            'model'  => self::SUPERTONIC_PINNED . 'onnx/vector_estimator.onnx',
            'style'  => $style,
            'lang'   => $lang,
            // Четыре модели, настройки, таблица символов и стиль голоса
            'bytes'  => 256534781 + 101424195 + 36416150 + 3700147 + 277676 + 8253 + $style_bytes,
        ];
    }

    /**
     * Голос, о котором слушателю надо сказать, что его создал ИИ.
     *
     * Так требует лицензия OpenRAIL-M, приложение A, пункт (e). Смотрим
     * на имя, а не на список: запись остаётся на сайте и после того,
     * как голос из списка уберут.
     */
    public static function must_disclose($voice) {
        return strpos((string) $voice, 'supertonic-') === 0;
    }

    /** Настройки движка для выбранного голоса, либо null для Kokoro. */
    public static function engine_for($voice) {
        $engines = self::engines();
        return $engines[$voice] ?? null;
    }

    public static function speeds() {
        return ['0.75', '1', '1.25', '1.5', '2'];
    }

    public static function placements() {
        return [
            'before' => __('Before the post', 'codeep-voice-for-posts'),
            'after'  => __('After the post', 'codeep-voice-for-posts'),
            'manual' => __('Only where I put the [codeep_voice] shortcode', 'codeep-voice-for-posts'),
        ];
    }

    public static function defaults() {
        return [
            self::VOICE     => 'af_heart',
            self::SPEED     => '1',
            self::PLACEMENT => 'before',
            self::CAPTIONS  => '0',
        ];
    }

    public static function get($key) {
        $defaults = self::defaults();
        return get_option($key, $defaults[$key] ?? '');
    }

    public static function all() {
        $out = [];
        foreach (array_keys(self::defaults()) as $key) {
            $out[str_replace('codeep_voice_', '', $key)] = $key === self::VOICE ? self::voice() : self::get($key);
        }
        return $out;
    }

    /**
     * Голос, которым будут озвучивать на самом деле.
     *
     * Сохранённый голос может пропасть из списка: его добавило дополнение,
     * а дополнение выключили или у него кончился ключ. clean_voice()
     * срабатывает только при сохранении формы, и без этой проверки движок
     * получал бы голос, которого не знает, а человек видел бы
     * «Voice not found» на первой же статье.
     *
     * get() по-прежнему отдаёт сохранённое как есть: по нему дополнение
     * замечает пропажу и само чинит настройку, объясняя это вслух.
     */
    public static function voice() {
        return self::clean_voice(self::get(self::VOICE));
    }

    /** Сохранённый голос, если его нет в списке. Пусто, если всё в порядке. */
    public static function missing_voice() {
        $saved = (string) self::get(self::VOICE);
        return ($saved !== '' && !array_key_exists($saved, self::voices())) ? $saved : '';
    }

    public static function menu() {
        add_submenu_page(
            Codeep_Voice_Admin::SLUG,
            __('Voice Settings', 'codeep-voice-for-posts'),
            __('Settings', 'codeep-voice-for-posts'),
            'manage_options',
            self::PAGE,
            [__CLASS__, 'render']
        );
    }

    public static function register() {
        register_setting(self::GROUP, self::VOICE, [
            'type' => 'string', 'default' => 'af_heart',
            'sanitize_callback' => [__CLASS__, 'clean_voice'],
        ]);
        register_setting(self::GROUP, self::SPEED, [
            'type' => 'string', 'default' => '1',
            'sanitize_callback' => [__CLASS__, 'clean_speed'],
        ]);
        register_setting(self::GROUP, self::PLACEMENT, [
            'type' => 'string', 'default' => 'before',
            'sanitize_callback' => [__CLASS__, 'clean_placement'],
        ]);
        register_setting(self::GROUP, self::CAPTIONS, [
            'type' => 'string', 'default' => '0',
            'sanitize_callback' => [__CLASS__, 'clean_bool'],
        ]);
    }

    /**
     * Выбрать голос на языке нового сайта.
     *
     * При активации, а не умолчанием в defaults(): умолчание подействовало бы
     * и на сайты, где плагин уже стоит, и после обновления их следующая
     * запись вышла бы другим голосом. Активация при обновлении не зовётся.
     *
     * Сохранённый выбор не трогаем, и сайт, где уже что-то озвучено, тоже.
     */
    public static function on_activate() {
        $voice = self::BY_LANGUAGE[strtok(get_locale(), '_')] ?? null;
        if (!$voice || get_option(self::VOICE, null) !== null) {
            return;
        }
        $voiced = get_posts([
            'post_type'      => 'any',
            'post_status'    => 'any',
            'meta_key'       => Codeep_Voice_Meta::ATTACHMENT, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
            'posts_per_page' => 1,
            'fields'         => 'ids',
        ]);
        if (!$voiced) {
            add_option(self::VOICE, $voice);
        }
    }

    // Чужое значение в настройке — это не «ошибка пользователя»,
    // а просто повод вернуться к умолчанию
    public static function clean_voice($v) {
        $voices = self::voices();
        if (array_key_exists($v, $voices)) {
            return $v;
        }
        $instead = self::REPLACED[$v] ?? '';
        return array_key_exists($instead, $voices) ? $instead : 'af_heart';
    }
    public static function clean_speed($v) {
        return in_array((string) $v, self::speeds(), true) ? (string) $v : '1';
    }
    public static function clean_placement($v) {
        return array_key_exists($v, self::placements()) ? $v : 'before';
    }
    public static function clean_bool($v) {
        return $v ? '1' : '0';
    }

    /** Условия голосов Supertonic: в настройках и на экране озвучки, до загрузки. */
    public static function supertonic_terms() {
        echo wp_kses(
            sprintf(
                /* translators: %s: link to the license text */
                __('The German voices are Supertonic 3 by Supertone. By using them you agree to their <a href="%s" target="_blank" rel="noopener">OpenRAIL-M license</a>: among other rules, no medical advice, no impersonating people, and listeners must be told that the audio is machine generated. The player says so for you.', 'codeep-voice-for-posts'),
                esc_url(self::SUPERTONIC_LICENSE)
            ),
            ['a' => ['href' => [], 'target' => [], 'rel' => []]]
        );
    }

    public static function render() {
        if (!current_user_can('manage_options')) {
            wp_die(esc_html__('You do not have permission to do that.', 'codeep-voice-for-posts'));
        }
        ?>
        <div class="wrap codeep-voice">
            <h1><?php esc_html_e('Voice Settings', 'codeep-voice-for-posts'); ?></h1>
            <?php
            // «Settings saved.» WordPress выводит сам только под меню «Настройки».
            // Наша страница в своём меню, и без этого вызова после сохранения
            // экран просто перезагружается молча.
            settings_errors();
            ?>

            <form method="post" action="options.php" class="codeep-voice-settings">
                <?php settings_fields(self::GROUP); ?>

                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><label for="codeep-voice-voice"><?php esc_html_e('Voice', 'codeep-voice-for-posts'); ?></label></th>
                        <td>
                            <select name="<?php echo esc_attr(self::VOICE); ?>" id="codeep-voice-voice">
                                <?php foreach (self::voices() as $id => $label) : ?>
                                    <option value="<?php echo esc_attr($id); ?>"
                                        <?php selected(self::voice(), $id); ?>>
                                        <?php echo esc_html($label); ?>
                                    </option>
                                <?php endforeach; ?>
                            </select>
                            <p class="description">
                                <?php esc_html_e('Changing this does not touch posts you already voiced. Voice them again to switch.', 'codeep-voice-for-posts'); ?>
                            </p>
                            <p class="description"><?php self::supertonic_terms(); ?></p>
                        </td>
                    </tr>

                    <tr>
                        <th scope="row"><label for="codeep-voice-speed"><?php esc_html_e('Default speed', 'codeep-voice-for-posts'); ?></label></th>
                        <td>
                            <select name="<?php echo esc_attr(self::SPEED); ?>" id="codeep-voice-speed">
                                <?php foreach (self::speeds() as $speed) : ?>
                                    <option value="<?php echo esc_attr($speed); ?>"
                                        <?php selected(self::get(self::SPEED), $speed); ?>>
                                        <?php echo esc_html($speed . '×'); ?>
                                    </option>
                                <?php endforeach; ?>
                            </select>
                            <p class="description">
                                <?php esc_html_e('Readers can still change it in the player.', 'codeep-voice-for-posts'); ?>
                            </p>
                        </td>
                    </tr>

                    <tr>
                        <th scope="row"><?php esc_html_e('Player position', 'codeep-voice-for-posts'); ?></th>
                        <td>
                            <fieldset>
                                <legend class="screen-reader-text"><?php esc_html_e('Player position', 'codeep-voice-for-posts'); ?></legend>
                                <?php foreach (self::placements() as $id => $label) : ?>
                                    <label style="display:block;margin-bottom:6px">
                                        <input type="radio" name="<?php echo esc_attr(self::PLACEMENT); ?>"
                                               value="<?php echo esc_attr($id); ?>"
                                               <?php checked(self::get(self::PLACEMENT), $id); ?>>
                                        <?php echo esc_html($label); ?>
                                    </label>
                                <?php endforeach; ?>
                            </fieldset>
                        </td>
                    </tr>

                    <tr>
                        <th scope="row"><?php esc_html_e('Image captions', 'codeep-voice-for-posts'); ?></th>
                        <td>
                            <label>
                                <input type="checkbox" name="<?php echo esc_attr(self::CAPTIONS); ?>"
                                       value="1" <?php checked(self::get(self::CAPTIONS), '1'); ?>>
                                <?php esc_html_e('Read image captions out loud', 'codeep-voice-for-posts'); ?>
                            </label>
                            <p class="description">
                                <?php esc_html_e('Off by default: captions often repeat what the text already says.', 'codeep-voice-for-posts'); ?>
                            </p>
                        </td>
                    </tr>
                </table>

                <?php submit_button(); ?>
            </form>

            <p class="description" style="max-width:46em">
                <?php esc_html_e('That is every setting there is. Everything else has a sensible default, and a plugin with forty switches is a plugin nobody configures.', 'codeep-voice-for-posts'); ?>
            </p>
        </div>
        <?php
    }
}
