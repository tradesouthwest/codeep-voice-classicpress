<?php
/**
 * Просьба об отзыве.
 *
 * Довольный человек отзыв сам не пишет, недовольный пишет. Без просьбы
 * первые оценки в каталоге приходят от тех, у кого не заработало.
 *
 * Правила из marketing.md §7: просить только после успеха, только на своём
 * экране, один раз и с отказом навсегда. Поэтому здесь нет admin_notices:
 * уведомление на чужих страницах админки навязчиво, и каталог за это
 * справедливо ругает.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Review {

    /** Сколько статей с озвучкой нужно, чтобы просьба была уместна. */
    const AFTER = 3;

    /** Ответ человека: 'review' или 'never'. Пусто, если ещё не спрашивали. */
    const ANSWER = 'codeep_voice_review';

    const ACTION = 'codeep_voice_review';

    const URL = 'https://wordpress.org/support/plugin/codeep-voice-for-posts/reviews/#new-post';

    public static function init() {
        add_action('admin_post_' . self::ACTION, [__CLASS__, 'answer']);
    }

    /**
     * Пора ли спрашивать.
     *
     * Ответ хранится у пользователя, а не у сайта: на сайте с тремя
     * авторами отказ одного ничего не говорит о двух других.
     *
     * Считаем статьи с файлом, а не нажатия кнопки: счётчик пришлось бы
     * вести с первой версии, а мета есть у всех, кто уже озвучивал.
     */
    public static function due() {
        if (get_user_meta(get_current_user_id(), self::ANSWER, true)) {
            return false;
        }

        $voiced = get_posts([
            'post_type'      => 'any',
            'post_status'    => 'any',
            'posts_per_page' => self::AFTER,
            'fields'         => 'ids',
            'no_found_rows'  => true,
            // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query -- три строки, только на экране плагина и только пока человек не ответил
            'meta_query'     => [['key' => Codeep_Voice_Meta::ATTACHMENT, 'compare' => 'EXISTS']],
        ]);

        return count($voiced) >= self::AFTER;
    }

    /** Уведомление над экраном озвучки. */
    public static function render() {
        if (!self::due()) {
            return;
        }

        $link = function ($choice) {
            return wp_nonce_url(
                add_query_arg(['action' => self::ACTION, 'choice' => $choice], admin_url('admin-post.php')),
                self::ACTION
            );
        };
        ?>
        <div class="notice notice-info codeep-voice-review">
            <p><?php esc_html_e('Several of your posts now have audio. If the plugin has been useful, a short review on WordPress.org helps other site owners find it.', 'codeep-voice-for-posts'); ?></p>
            <p>
                <a class="button button-primary" href="<?php echo esc_url($link('review')); ?>" target="_blank" rel="noopener"><?php esc_html_e('Leave a review', 'codeep-voice-for-posts'); ?></a>
                <a class="button" href="<?php echo esc_url($link('never')); ?>"><?php esc_html_e('Do not ask again', 'codeep-voice-for-posts'); ?></a>
            </p>
        </div>
        <?php
    }

    /**
     * Ответ записывается до перехода, а не после: на wordpress.org мы
     * уже ничего не узнаем, и человек, ушедший писать отзыв, не должен
     * увидеть ту же просьбу, вернувшись.
     */
    public static function answer() {
        check_admin_referer(self::ACTION);
        if (!current_user_can('edit_posts')) {
            wp_die(esc_html__('You do not have permission to do that.', 'codeep-voice-for-posts'));
        }

        $choice = isset($_GET['choice']) ? sanitize_key(wp_unslash($_GET['choice'])) : '';
        $choice = $choice === 'review' ? 'review' : 'never';
        update_user_meta(get_current_user_id(), self::ANSWER, $choice);

        if ($choice === 'review') {
            add_filter('allowed_redirect_hosts', function ($hosts) {
                $hosts[] = 'wordpress.org';
                return $hosts;
            });
            wp_safe_redirect(self::URL);
            exit;
        }

        wp_safe_redirect(admin_url('admin.php?page=' . Codeep_Voice_Admin::SLUG));
        exit;
    }
}
