<?php
/**
 * REST: привязка готового mp3 к статье.
 *
 * Сам файл кладёт в медиабиблиотеку штатный эндпоинт WordPress — свой
 * загрузчик писать незачем. Здесь только метаданные, которых у WordPress нет.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Rest {

    const NS = 'codeep-voice/v1';

    public static function init() {
        add_action('rest_api_init', [__CLASS__, 'routes']);
    }

    public static function routes() {
        register_rest_route(self::NS, '/attach', [
            'methods'             => 'POST',
            'callback'            => [__CLASS__, 'attach'],
            'permission_callback' => [__CLASS__, 'can_edit'],
            'args'                => [
                'post'       => ['required' => true, 'type' => 'integer'],
                'attachment' => ['required' => true, 'type' => 'integer'],
            ],
        ]);

        register_rest_route(self::NS, '/posts', [
            'methods'             => 'GET',
            'callback'            => [__CLASS__, 'posts'],
            'permission_callback' => [__CLASS__, 'can_edit_any'],
        ]);

        register_rest_route(self::NS, '/post/(?P<id>\d+)', [
            'methods'             => 'GET',
            'callback'            => [__CLASS__, 'post'],
            'permission_callback' => [__CLASS__, 'can_edit_any'],
        ]);
    }

    public static function can_edit_any() {
        return current_user_can('edit_posts');
    }

    /**
     * Права на привязку. Проверять статью мало: вложение приходит отдельным
     * числом, и без второй проверки автор мог бы передать чужой файл
     * из медиабиблиотеки и выставить его адрес в плеере на своей странице.
     */
    public static function can_edit($request) {
        $post       = (int) $request->get_param('post');
        $attachment = (int) $request->get_param('attachment');

        return $post && $attachment
            && current_user_can('edit_post', $post)
            && current_user_can('edit_post', $attachment);
    }

    public static function attach($request) {
        $post_id    = (int) $request->get_param('post');
        $attachment = (int) $request->get_param('attachment');

        if (!get_post($post_id)) {
            return new WP_Error('codeep_voice_no_post', __('Post not found.', 'codeep-voice-for-posts'), ['status' => 404]);
        }
        if (get_post_type($attachment) !== 'attachment') {
            return new WP_Error('codeep_voice_no_file', __('File not found in the media library.', 'codeep-voice-for-posts'), ['status' => 404]);
        }

        // Плеер получает этот адрес как src, поэтому тип проверяем здесь,
        // а не доверяем тому, что прислал браузер.
        if (strpos((string) get_post_mime_type($attachment), 'audio/') !== 0) {
            return new WP_Error('codeep_voice_not_audio', __('That file is not audio.', 'codeep-voice-for-posts'), ['status' => 400]);
        }

        // Старый файл не удаляем: он продолжает играть, пока не сделан новый.
        // Это прямое требование design.md — четвёртое состояние статьи.
        $saved = Codeep_Voice_Meta::save($post_id, [
            'attachment' => $attachment,
            'voice'      => $request->get_param('voice'),
            'model'      => $request->get_param('model'),
            'dtype'      => $request->get_param('dtype'),
            'hash'       => $request->get_param('hash'),
            'seconds'    => $request->get_param('seconds'),
            'bytes'      => $request->get_param('bytes'),
            'created'    => $request->get_param('created'),
            // Карта времени из движка, необязательная. Проверяет её save(),
            // а не этот обработчик: в save() приходят и не через REST.
            'timing'     => $request->get_param('timing'),
        ]);
        if (!$saved) {
            // Статью держит другая привязка дольше пяти секунд. У статьи
            // ничего не поменялось; браузер уберёт свой файл и скажет
            // попробовать ещё раз.
            return new WP_Error('codeep_voice_busy', __('This post is being saved in another tab. Try again in a moment.', 'codeep-voice-for-posts'), ['status' => 409]);
        }

        return rest_ensure_response([
            'saved'  => true,
            'audio'  => Codeep_Voice_Meta::audio($post_id),
            // Сказать браузеру, легла ли карта: сервер мог её отвергнуть
            // по форме или по размеру, и молча это не видно никому
            'timing' => Codeep_Voice_Meta::timing($post_id) !== null,
        ]);
    }

    /** Список статей для экрана озвучки — с состоянием каждой. */
    public static function posts($request) {
        // Черновики тоже: озвучить статью до публикации — разумное желание,
        // и запрещать его незачем. Плеер на странице всё равно появится
        // только тогда, когда появится сама страница.
        $query = new WP_Query([
            'post_type'      => ['post', 'page'],
            'post_status'    => ['publish', 'future', 'draft', 'pending', 'private'],
            'posts_per_page' => (int) ($request->get_param('per_page') ?: 50),
            'paged'          => (int) ($request->get_param('page') ?: 1),
            'orderby'        => 'date',
            'order'          => 'DESC',
        ]);

        $items = [];
        foreach ($query->posts as $post) {
            // Чужой черновик показывать нельзя, даже если он нашёлся запросом
            if (!current_user_can('edit_post', $post->ID)) {
                continue;
            }
            $items[] = [
                'id'     => $post->ID,
                'status' => $post->post_status,
                'title'  => self::plain_title($post),
                'words' => self::count_words($post->post_content),
                'state' => Codeep_Voice_Meta::state($post->ID),
                'audio' => Codeep_Voice_Meta::audio($post->ID),
                'edit'  => get_edit_post_link($post->ID, 'raw'),
            ];
        }

        return rest_ensure_response([
            'items' => $items,
            'total' => (int) $query->found_posts,
        ]);
    }

    /**
     * Заголовок обычным текстом.
     *
     * get_the_title() прогоняет заголовок через the_title, а там wptexturize
     * заменяет апостроф на &#8217; и кавычки на «умные» сущности. Для HTML
     * это правильно, но наружу уходит JSON, и получатель экранирует строку
     * сам — сущность экранировалась второй раз и выводилась как есть.
     *
     * Заголовок при этом попадает ещё в два места: в подпись вложения
     * и в имя mp3-файла. Там сущности не нужны тем более.
     */
    public static function plain_title($post) {
        return html_entity_decode(get_the_title($post), ENT_QUOTES, 'UTF-8');
    }

    /**
     * Слов в статье. str_word_count() не умеет кириллицу и посчитал бы
     * русский текст как одно слово на абзац.
     */
    public static function count_words($content) {
        $text = wp_strip_all_tags(strip_shortcodes((string) $content));
        // Двойные кавычки, чтобы апостроф внутри класса не оборвал строку
        return (int) preg_match_all("/[\p{L}\p{N}']+/u", $text);
    }

    /** Готовый HTML статьи — из него движок вынимает тело. */
    public static function post($request) {
        $post = get_post((int) $request['id']);
        if (!$post) {
            return new WP_Error('codeep_voice_no_post', __('Post not found.', 'codeep-voice-for-posts'), ['status' => 404]);
        }
        if (!current_user_can('edit_post', $post->ID)) {
            return new WP_Error('codeep_voice_forbidden', __('You cannot edit this post.', 'codeep-voice-for-posts'), ['status' => 403]);
        }

        // Фильтры темы применяем: озвучиваем то, что видит читатель.
        // Хук чужой и неспроста: это собственный фильтр WordPress, через него
        // статья и превращается в то, что стоит на странице. Префикс тут
        // означал бы свой хук, а нам нужен именно ядровый.
        //
        // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- core WordPress hook, applied on purpose
        $html = apply_filters('the_content', $post->post_content);

        return rest_ensure_response([
            'id'      => $post->ID,
            'status'  => $post->post_status,
            'title'   => self::plain_title($post),
            'html'    => $html,
            'state'   => Codeep_Voice_Meta::state($post->ID),
            'audio'   => Codeep_Voice_Meta::audio($post->ID),
        ]);
    }
}
