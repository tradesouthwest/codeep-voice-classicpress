<?php
/**
 * Плеер на странице статьи.
 *
 * Здесь не бывает ни модели, ни движка, ни WebGPU: посетитель получает
 * обычный mp3 из медиабиблиотеки. Плеер весит меньше пятнадцати килобайт
 * и подключается только там, где есть что играть.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Frontend {

    public static function init() {
        add_shortcode('codeep_voice', [__CLASS__, 'shortcode']);
        add_filter('the_content', [__CLASS__, 'auto_insert'], 20);
        add_filter('wp_script_attributes', [__CLASS__, 'as_module']);
        if (Codeep_Voice_Admin::needs_tag_filter()) {
            add_filter('script_loader_tag', [__CLASS__, 'module_tag'], 10, 2);
        }
    }

    /** Плеер — ES-модуль; подробности в Codeep_Voice_Admin::as_module(). */
    public static function as_module($attributes) {
        if (isset($attributes['id']) && $attributes['id'] === 'codeep-voice-player-js') {
            $attributes['type'] = 'module';
        }
        return $attributes;
    }

    /** То же для WordPress до 6.3, см. Codeep_Voice_Admin::needs_tag_filter(). */
    public static function module_tag($tag, $handle) {
        return $handle === 'codeep-voice-player' ? Codeep_Voice_Admin::tag_as_module($tag, $handle) : $tag;
    }

    private static function enqueue() {
        if (!wp_script_is('codeep-voice-player', 'enqueued')) {
            wp_enqueue_script('codeep-voice-player', CODEEP_VOICE_URL . 'assets/js/player/player.js', [], CODEEP_VOICE_VERSION, true);
        }
    }

    public static function shortcode($atts = []) {
        $post_id = isset($atts['id']) ? (int) $atts['id'] : get_the_ID();
        return self::markup($post_id);
    }

    public static function auto_insert($content) {
        $placement = Codeep_Voice_Settings::get(Codeep_Voice_Settings::PLACEMENT);

        if ($placement === 'manual' || !is_singular() || !in_the_loop() || !is_main_query()) {
            return $content;
        }
        // Шорткод уже стоит руками — второй плеер не нужен
        if (has_shortcode($content, 'codeep_voice')) {
            return $content;
        }

        $player = self::markup(get_the_ID());
        if (!$player) {
            return $content;
        }

        return $placement === 'after' ? $content . $player : $player . $content;
    }

    /**
     * Можно ли показать плеер этой статьи тому, кто сейчас смотрит страницу.
     *
     * Без этой проверки звук утекал двумя путями. the_content прогоняется
     * и через форму пароля, и плеер вставал над ней: запертая статья
     * отдавала себя голосом. А шорткод принимает любой номер, и автор
     * мог вставить [codeep_voice id=…] чужой закрытой статьи в свою
     * открытую.
     *
     * Закрытую статью видит тот, кто может её прочесть: редактор на своём
     * сайте, автор в предпросмотре черновика. Остальным — ничего, как
     * и с текстом самой статьи.
     */
    public static function can_show($post_id) {
        $post_id = (int) $post_id;
        if (!$post_id || !get_post($post_id) || post_password_required($post_id)) {
            return false;
        }
        return self::is_public($post_id) || current_user_can('read_post', $post_id);
    }

    /** Опубликована и открыта всем. Запасной путь — для WordPress без is_post_publicly_viewable(). */
    private static function is_public($post_id) {
        if (function_exists('is_post_publicly_viewable')) {
            return (bool) is_post_publicly_viewable($post_id);
        }
        $type = get_post_type($post_id);
        return get_post_status($post_id) === 'publish' && $type && is_post_type_viewable($type);
    }

    private static function markup($post_id) {
        if (!$post_id || !self::can_show($post_id)) {
            return '';
        }
        $audio = Codeep_Voice_Meta::audio($post_id);
        if (!$audio || empty($audio['url'])) {
            return '';
        }

        self::enqueue();

        return '<codeep-voice-player' . self::render_attributes(self::attributes($post_id, $audio)) . '></codeep-voice-player>';
    }

    /**
     * Атрибуты плеера статьи, уже пропущенные через фильтр.
     *
     * Публичный, чтобы дополнение могло спросить, работает ли фильтр
     * в этой версии плагина: method_exists() надёжнее номера версии.
     *
     * @param int   $post_id
     * @param array $audio   то, что вернул Codeep_Voice_Meta::audio()
     * @return array имя атрибута => значение
     */
    public static function attributes($post_id, array $audio) {
        // Подписи переводит PHP — значит плеер идёт за языком сайта
        $strings = wp_json_encode([
            'region'   => __('Audio version of this article', 'codeep-voice-for-posts'),
            'listen'   => __('Listen to this article', 'codeep-voice-for-posts'),
            'play'     => __('Play', 'codeep-voice-for-posts'),
            'pause'    => __('Pause', 'codeep-voice-for-posts'),
            'position' => __('Position', 'codeep-voice-for-posts'),
            'speed'    => __('Playback speed', 'codeep-voice-for-posts'),
            'download' => __('Download MP3', 'codeep-voice-for-posts'),
            /* translators: short for minutes, shown as «8 min 12 sec» */
            'min'      => __('min', 'codeep-voice-for-posts'),
            /* translators: short for seconds, shown as «8 min 12 sec» */
            'sec'      => __('sec', 'codeep-voice-for-posts'),
        ]);

        $attributes = [
            'src'      => $audio['url'],
            'label'    => __('Listen to this article', 'codeep-voice-for-posts'),
            'speed'    => Codeep_Voice_Settings::get(Codeep_Voice_Settings::SPEED),
            'strings'  => $strings,
            // Кнопка скачивания есть всегда и ничем не ограничена. Раньше её
            // включал фильтр со значением false по умолчанию, то есть код
            // возможности лежал в плагине выключенным. Руководство 5 каталога
            // запрещает ровно это, и запрещает справедливо: файл принадлежит
            // владельцу сайта, а не нам.
            'download' => $audio['url'],
        ];

        // Лицензия голоса требует сказать слушателю, что речь создал ИИ.
        // Остальным голосам атрибут не добавляется, и их тег прежний.
        if (Codeep_Voice_Settings::must_disclose($audio['voice'] ?? '')) {
            $attributes['note'] = __('AI-generated voice', 'codeep-voice-for-posts');
        }

        /**
         * Атрибуты тега <codeep-voice-player>.
         *
         * Без подписчиков тег ровно тот же, что был до фильтра. Подписчик
         * может добавить свои атрибуты (data-*, style, class) или поправить
         * наши. Экранирует их render_attributes(), подписчику об этом
         * думать не нужно. Договор — doc/hooks.md, §5.
         *
         * @param array $attributes имя => значение; true — атрибут без значения, false и null — убрать
         * @param int   $post_id    статья, чей это звук
         * @param array $audio      Codeep_Voice_Meta::audio(): id, url, seconds, bytes, voice, state
         */
        $filtered = apply_filters('codeep_voice_player_attributes', $attributes, (int) $post_id, $audio);

        // Подписчик вернул не массив — ошибка подписчика, а не повод
        // остаться без плеера
        return is_array($filtered) ? $filtered : $attributes;
    }

    /**
     * Массив атрибутов в строку тега. Каждое значение экранируется здесь,
     * адреса — как адреса. Имя проверяется: из фильтра может прийти что угодно.
     */
    public static function render_attributes(array $attributes) {
        $out = '';
        foreach ($attributes as $name => $value) {
            $name = strtolower((string) $name);
            if ($value === null || $value === false || !preg_match('/^[a-z][a-z0-9_.:-]*$/', $name)) {
                continue;
            }
            if ($value === true) {
                $out .= ' ' . $name;
                continue;
            }
            if (!is_scalar($value)) {
                continue;
            }
            $value = in_array($name, ['src', 'download'], true) ? esc_url((string) $value) : esc_attr((string) $value);
            $out  .= sprintf(' %s="%s"', $name, $value);
        }
        return $out;
    }
}
