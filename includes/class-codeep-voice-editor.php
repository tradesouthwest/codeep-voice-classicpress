<?php
/**
 * Панель в редакторе статьи.
 *
 * Вход, а не замена экрану «Voice». Смысл один: убрать шаг между установкой
 * плагина и первым созданным файлом. Главный риск проекта — не плохой отзыв,
 * а мёртвая установка: человек поставил и ничего не сделал, потому что
 * не заметил пункт в меню.
 *
 * Длинная работа и массовый прогон остаются на отдельном экране: редактор
 * для минут ожидания плохое место — автосохранение, случайный уход,
 * и вкладка нужна автору для работы.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Editor {

    public static function init() {
        add_action('enqueue_block_editor_assets', [__CLASS__, 'assets']);
    }

    public static function assets() {
        if (!current_user_can('edit_posts')) {
            return;
        }

        $screen = function_exists('get_current_screen') ? get_current_screen() : null;
        if ($screen && !in_array($screen->post_type, ['post', 'page'], true)) {
            return;
        }

        // Обычный скрипт, а не модуль: движок он подтянет динамическим import()
        // уже внутри. Так панель не тянет за собой сборку — ни webpack, ни JSX.
        wp_enqueue_script(
            'codeep-voice-editor',
            CODEEP_VOICE_URL . 'assets/js/editor/panel.js',
            ['wp-plugins', 'wp-element', 'wp-components', 'wp-data', 'wp-i18n'],
            CODEEP_VOICE_VERSION,
            true
        );

        wp_add_inline_script('codeep-voice-editor', 'window.WPV = ' . wp_json_encode(Codeep_Voice_Admin::js_data([
            'root'      => esc_url_raw(rest_url()),
            'nonce'     => wp_create_nonce('wp_rest'),
            'plugin'    => CODEEP_VOICE_URL,
            'screen'    => admin_url('admin.php?page=' . Codeep_Voice_Admin::SLUG),
            'settings'  => Codeep_Voice_Settings::all(),
            'voices'    => Codeep_Voice_Settings::voices(),
            'i18n'      => array_merge(Codeep_Voice_Admin::strings(), self::strings()),
        ], 'editor')) . ';', 'before');
    }

    /** Строки, которых нет на большом экране. */
    public static function strings() {
        return [
            'panelTitle'   => __('Voice', 'codeep-voice-for-posts'),
            'notSavedYet'  => __('Publish or save the post first, then voice it.', 'codeep-voice-for-posts'),
            'openScreen'   => __('Open the Voice screen', 'codeep-voice-for-posts'),
            'longerHere'   => __('This one is long. Voicing it on the Voice screen is safer, because the editor may reload under you.', 'codeep-voice-for-posts'),
            'listen'       => __('Listen', 'codeep-voice-for-posts'),
            'checkMachine' => __('checking your computer…', 'codeep-voice-for-posts'),
            'estimateButton' => __('How long will it take?', 'codeep-voice-for-posts'),
            /* translators: 1: current chunk, 2: total chunks */
            'chunkShort'   => __('chunk %1$s of %2$s', 'codeep-voice-for-posts'),
        ];
    }
}
