<?php
/**
 * Plugin Name:       Codeep Voice: Text to Speech MP3 for Posts
 * Plugin URI:        https://sdsoftware.io/codeep-voice-for-posts/
 * Description:       Text to speech for posts with a human-sounding voice, saved as a real MP3. Runs in your browser: no API key, no per-character fees.
 * Version:           0.6.3
 * Author:            SD Software LLC
 * Author URI:        https://sdsoftware.io
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires CP:       2.0
 * License:           GPL-2.0-or-later
 * Text Domain:       codeep-voice-for-posts
 * Domain Path:       /languages
 *
 * Голос считается в браузере владельца сайта, в админке, один раз на статью.
 * Посетитель не качает ничего — ему отдаётся готовый mp3.
 */

if (!defined('ABSPATH')) {
    exit;
}

define('CODEEP_VOICE_VERSION', '0.6.3');
define('CODEEP_VOICE_FILE', __FILE__);
define('CODEEP_VOICE_DIR', plugin_dir_path(__FILE__));
define('CODEEP_VOICE_URL', plugin_dir_url(__FILE__));

require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-lock.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-meta.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-cleanup.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-rest.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-settings.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-admin.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-frontend.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-editor.php';
require_once CODEEP_VOICE_DIR . 'includes/class-codeep-voice-review.php';

/*
 * Переводы делает сообщество через translate.wordpress.org, и доставляет их
 * сам WordPress. Немецкий едет с плагином: немецкий голос выбран на немецком
 * сайте сразу, и экраны должны быть на том же языке в день выпуска, а не
 * когда перевод одобрят. Языковой пакет каталога, если он есть, важнее:
 * load_plugin_textdomain() берёт сначала его. Сборка — tools/build-languages.mjs.
 */
add_action('init', function () {
    // phpcs:ignore PluginCheck.CodeAnalysis.DiscouragedFunctions.load_plugin_textdomainFound -- немецкий едет с плагином, см. выше
    load_plugin_textdomain('codeep-voice-for-posts', false, dirname(plugin_basename(CODEEP_VOICE_FILE)) . '/languages');
}, 0);

register_activation_hook(__FILE__, ['Codeep_Voice_Settings', 'on_activate']);

// Расписание уборки уходит вместе с плагином: иначе WordPress раз в сутки
// звал бы хук, у которого нет обработчика.
register_deactivation_hook(__FILE__, ['Codeep_Voice_Cleanup', 'unschedule']);

add_action('plugins_loaded', function () {
    Codeep_Voice_Meta::init();
    Codeep_Voice_Cleanup::init();
    Codeep_Voice_Rest::init();
    Codeep_Voice_Admin::init();
    Codeep_Voice_Settings::init();
    Codeep_Voice_Frontend::init();
    Codeep_Voice_Editor::init();
    Codeep_Voice_Review::init();
});
