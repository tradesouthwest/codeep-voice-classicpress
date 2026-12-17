<?php
/**
 * Уборка файлов, которые озвучка оставила не привязанными.
 *
 * Файл и привязка к статье — два запроса, и браузер не может гарантировать,
 * что после первого дойдёт до второго. Удаление на стороне браузера при
 * ошибке привязки закрывает только один случай. Два других видит лишь сервер:
 *
 * — файл лёг, а ответ до браузера не дошёл (сеть, закрытая вкладка):
 *   браузер не знает id файла и удалить его не может;
 * — одну статью озвучивают в двух вкладках разом: каждая привязка убирает
 *   прежний файл, но прежним для обеих может оказаться один и тот же,
 *   и файл первой вкладки остаётся лежать.
 *
 * Поэтому файл помечается при загрузке, ещё до привязки: «наш, для статьи N».
 * Привязка снимает эту метку и удаляет ровно тот файл, который вытеснила
 * (Codeep_Voice_Meta::save). Раз в день уборка удаляет то, что так и осталось
 * помеченным и непривязанным, и наши файлы, на которые статья уже не смотрит.
 *
 * Трогаем только файлы с нашими метками. Чужое аудио в медиабиблиотеке,
 * даже прикреплённое к той же статье, не удаляется никогда.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Cleanup {

    /** Метка на файле до привязки: id статьи, для которой его загрузили. */
    const PENDING = '_codeep_voice_pending_for';

    /** Параметр запроса загрузки, по которому файл узнаётся как наш. */
    const PARAM = 'codeep_voice_post';

    const EVENT = 'codeep_voice_cleanup';

    /**
     * Сколько ждать привязки. Сутки с запасом: озвучка длинной статьи
     * на медленном компьютере идёт час, но файл грузится уже в самом конце,
     * и между загрузкой и привязкой проходят секунды.
     */
    const TTL = DAY_IN_SECONDS;

    /** За один проход, чтобы уборка не съела запрос целиком. */
    const BATCH = 100;

    /** Номер последнего проверенного файла: с него начнётся следующий проход. */
    const CURSOR = 'codeep_voice_cleanup_cursor';

    /** Аргумент продолжения: отличает его от ежедневного прохода в расписании. */
    const MORE = ['more'];

    /** Замок прохода. Сто файлов уходят за секунды, пятнадцать минут с запасом. */
    const LOCK_TTL = 900;

    public static function init() {
        add_action('rest_after_insert_attachment', [__CLASS__, 'mark'], 10, 3);
        add_action(self::EVENT, [__CLASS__, 'sweep']);
        add_action('init', [__CLASS__, 'schedule']);
    }

    /**
     * Обновление плагина не вызывает хук активации, поэтому расписание
     * ставится здесь, если его ещё нет. Проверка стоит одного запроса
     * к уже загруженной опции cron.
     */
    public static function schedule() {
        if (!wp_next_scheduled(self::EVENT)) {
            wp_schedule_event(time() + HOUR_IN_SECONDS, 'daily', self::EVENT);
        }
    }

    public static function unschedule() {
        // И ежедневный проход, и продолжение, если оно стоит в очереди
        wp_unschedule_hook(self::EVENT);
    }

    /** Файл только что лёг в медиабиблиотеку через REST. Наш ли он? */
    public static function mark($attachment, $request, $creating) {
        if (!$creating) {
            return;
        }
        $post = (int) $request->get_param(self::PARAM);
        if (!$post || !current_user_can('edit_post', $post)) {
            return;
        }
        if (strpos((string) get_post_mime_type($attachment->ID), 'audio/') !== 0) {
            return;
        }
        update_post_meta($attachment->ID, self::PENDING, $post);
    }

    /**
     * Один проход: не больше BATCH наших файлов, начиная с того,
     * на котором остановился прошлый.
     *
     * Метка «наш» остаётся на файле навсегда, и на сайте с тысячами
     * озвученных статей помеченных файлов тысячи. Проверять каждый раз
     * первую сотню значило бы до остальных не дойти никогда. Поэтому
     * номер последнего проверенного хранится между проходами, и если сотня
     * набралась целиком, продолжение ставится через пять минут, а не через
     * сутки. Дошли до конца — курсор в ноль, дальше снова раз в сутки.
     *
     * Два прохода разом не идут: второй видит замок и уходит. Вместе они
     * не сделали бы ничего, кроме двойной работы над той же сотней.
     */
    public static function sweep() {
        $lock = Codeep_Voice_Lock::claim('cleanup', self::LOCK_TTL);
        if (!$lock) {
            return;
        }
        try {
            $ids = self::batch((int) get_option(self::CURSOR, 0));
            foreach ($ids as $id) {
                self::check($id);
            }
            if (count($ids) < self::BATCH) {
                update_option(self::CURSOR, 0, false);
            } else {
                update_option(self::CURSOR, end($ids), false);
                if (!wp_next_scheduled(self::EVENT, self::MORE)) {
                    wp_schedule_single_event(time() + 5 * MINUTE_IN_SECONDS, self::EVENT, self::MORE);
                }
            }
        } finally {
            Codeep_Voice_Lock::release('cleanup', $lock);
        }
    }

    /**
     * Следующая сотня помеченных файлов старше суток, по возрастанию номера.
     *
     * Прямой запрос, а не get_posts: WP_Query не умеет «номер больше N»,
     * а курсор по номеру — единственный, который не сбивается, когда файлы
     * посреди списка удаляются. Смещение (offset) после каждого удаления
     * перескакивало бы через непроверенные.
     *
     * Свежие, моложе суток, не берутся вовсе, ни ожидающие, ни наши:
     * привязка идёт через секунды после загрузки, и такой файл может
     * быть ровно посередине неё.
     */
    private static function batch($after) {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- cursor query WP_Query cannot express, background job
        $ids = $wpdb->get_col($wpdb->prepare(
            "SELECT DISTINCT p.ID FROM {$wpdb->posts} p
             INNER JOIN {$wpdb->postmeta} m ON m.post_id = p.ID
             WHERE m.meta_key IN (%s, %s) AND p.post_type = 'attachment'
               AND p.ID > %d AND p.post_date_gmt < %s
             ORDER BY p.ID ASC LIMIT %d",
            self::PENDING,
            Codeep_Voice_Meta::OWNED,
            $after,
            gmdate('Y-m-d H:i:s', time() - self::TTL),
            self::BATCH
        ));
        return array_map('intval', (array) $ids);
    }

    /**
     * Удалить файл, если он брошен.
     *
     * Решение принимается под замком статьи, тем же, под которым идёт
     * привязка: уборка и привязка этой статьи не встречаются посередине.
     * Статью как раз привязывают — файл проверится в следующий раз.
     */
    private static function check($id) {
        $owner = (int) get_post_meta($id, Codeep_Voice_Meta::OWNED, true);

        // Привязанный файл удалённой статьи не трогаем: он мог уйти
        // в подкаст-ленту, и решать его судьбу не нам. Непривязанный
        // уходит и тогда: он не звучал нигде и никогда.
        if ($owner && !get_post($owner)) {
            return;
        }
        $post = $owner ?: (int) get_post_meta($id, self::PENDING, true);
        if (!$post) {
            return;
        }

        $lock = Codeep_Voice_Meta::lock($post);
        if (!$lock) {
            return;
        }
        try {
            wp_cache_delete($post, 'post_meta');
            wp_cache_delete($id, 'post_meta');
            $current = (int) get_post_meta($post, Codeep_Voice_Meta::ATTACHMENT, true);
            if ($current === $id) {
                return;
            }
            // Наш файл, на который статья уже не смотрит, или так и не
            // привязанный за сутки. Метки перечитаны под замком: до него
            // привязка могла успеть сделать файл нашим и указателем статьи.
            $owner = (int) get_post_meta($id, Codeep_Voice_Meta::OWNED, true);
            if ($owner === $post || (!$owner && get_post_meta($id, self::PENDING, true))) {
                wp_delete_attachment($id, true);
            }
        } finally {
            Codeep_Voice_Meta::unlock($post, $lock);
        }
    }
}
