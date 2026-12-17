<?php
/**
 * Замок: одно действие над одной вещью в один момент.
 *
 * Строка в wp_options, вставленная через INSERT IGNORE. Тот же приём,
 * что у WP_Upgrader::create_lock(): исход решает уникальный ключ
 * option_name, и из двух одновременных вставок проходит ровно одна.
 * add_option() для этого не годится: он пишет INSERT ... ON DUPLICATE KEY
 * UPDATE и «удаётся» у обоих.
 *
 * Кеш опций обходится намеренно, во всех трёх запросах. Постоянный кеш
 * (Redis, Memcached) живёт отдельно от базы, и замок, прочитанный из него,
 * мог бы сказать «свободно», когда в базе занято, или «занято» навсегда
 * после падения держателя.
 *
 * Держатель, умерший не отпустив, не запирает вещь навсегда: замок
 * старше своего срока забирает следующий.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Lock {

    const PREFIX = '_codeep_voice_lock_';

    /**
     * @param string $name что запираем
     * @param int    $ttl  через сколько секунд замок считается брошенным
     * @param float  $wait сколько секунд ждать, если занято; 0 — не ждать
     * @return string|false метка держателя для release() или false
     */
    public static function claim($name, $ttl, $wait = 0) {
        $until = microtime(true) + $wait;
        while (true) {
            $token = self::take(self::PREFIX . $name, (int) $ttl);
            if ($token !== false || microtime(true) >= $until) {
                return $token;
            }
            usleep(100000);
        }
    }

    /**
     * Отпустить. Только свой: если замок сочли брошенным и забрали,
     * удалить его значило бы открыть дверь третьему.
     */
    public static function release($name, $token) {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- lock row, must bypass the options cache
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s", self::PREFIX . $name, (string) $token));
    }

    private static function take($option, $ttl) {
        global $wpdb;
        // Время впереди: по нему следующий узнаёт брошенный замок
        $token = time() . ':' . bin2hex(random_bytes(6));

        if (self::insert($option, $token)) {
            return $token;
        }

        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- lock row, must bypass the options cache
        $held = (string) $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $option));
        if ($held !== '' && (int) $held > time() - $ttl) {
            return false;
        }
        // Брошен или уже отпущен. Удаляем именно тот, что прочитали:
        // кто-то мог успеть забрать его раньше нас и поставить свежий
        if ($held !== '') {
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- lock row, must bypass the options cache
            $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s", $option, $held));
        }
        return self::insert($option, $token) ? $token : false;
    }

    private static function insert($option, $token) {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- atomic claim, add_option() is not atomic
        return (bool) $wpdb->query($wpdb->prepare("INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $option, $token));
    }
}
