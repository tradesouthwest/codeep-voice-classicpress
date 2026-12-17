<?php
/**
 * Метаданные озвучки.
 *
 * Главное здесь — подпись исходного текста. Без неё нельзя понять, что
 * статью правили после озвучки, а это четвёртое состояние из design.md:
 * то самое, которое обычно забывают. Статью правят постоянно, и если
 * аудио молча расходится с текстом, доверие теряется один раз и навсегда.
 */

if (!defined('ABSPATH')) {
    exit;
}

class Codeep_Voice_Meta {

    const ATTACHMENT = '_codeep_voice_attachment';
    const VOICE      = '_codeep_voice_voice';
    const MODEL      = '_codeep_voice_model';
    const DTYPE      = '_codeep_voice_dtype';
    const HASH       = '_codeep_voice_hash';        // подпись нормализованного текста, считает движок
    const SOURCE     = '_codeep_voice_source';      // подпись post_content, считает PHP
    const SECONDS    = '_codeep_voice_seconds';
    const BYTES      = '_codeep_voice_bytes';
    const CREATED    = '_codeep_voice_created';

    /** Метка на самом вложении: этот файл сделали мы, для этой статьи. */
    const OWNED      = '_codeep_voice_generated_for';

    /**
     * Карта времени: где в mp3 звучит каждый кусок текста.
     *
     * Её считает движок (assets/js/engine/timing.js) и присылает вместе
     * с привязкой. В keys() её нет намеренно: через /wp/v2/posts мета
     * записывается мимо проверки clean_timing(), а читать карту есть
     * кому и без REST, через timing(). Договор — doc/hooks.md, §6.
     */
    const TIMING     = '_codeep_voice_timing';

    /**
     * Предел карты в байтах JSON. Час речи — около двухсот килобайт,
     * так что предел с запасом; дальше он защищает базу, а не статью.
     */
    const TIMING_MAX_BYTES = 524288;

    /** Сколько секунд привязка держит статью. Сама она идёт миллисекунды. */
    const LOCK_TTL = 30;

    /** Сколько ждать, если статью сейчас привязывает соседняя вкладка. */
    const LOCK_WAIT = 5;

    public static function init() {
        foreach (self::keys() as $key => $type) {
            register_post_meta('', $key, [
                'type'          => $type,
                'single'        => true,
                'show_in_rest'  => true,
                'auth_callback' => function () {
                    return current_user_can('edit_posts');
                },
            ]);
        }
    }

    private static function keys() {
        return [
            self::ATTACHMENT => 'integer',
            self::VOICE      => 'string',
            self::MODEL      => 'string',
            self::DTYPE      => 'string',
            self::HASH       => 'string',
            self::SOURCE     => 'string',
            self::SECONDS    => 'integer',
            self::BYTES      => 'integer',
            self::CREATED    => 'string',
        ];
    }

    /**
     * Подпись содержимого поста. Пробелы не считаются правкой: перенос
     * строки в редакторе — не повод пересчитывать двадцать минут работы.
     */
    public static function source_signature($post) {
        $content = is_object($post) ? $post->post_content : (string) $post;
        $normalized = preg_replace('/\s+/u', ' ', wp_strip_all_tags($content));
        return md5(trim((string) $normalized));
    }

    /** Состояние статьи: none | ready | stale. */
    public static function state($post_id) {
        $attachment = (int) get_post_meta($post_id, self::ATTACHMENT, true);
        if (!$attachment || !get_post($attachment)) {
            return 'none';
        }
        $stored = (string) get_post_meta($post_id, self::SOURCE, true);
        $now    = self::source_signature(get_post($post_id));

        // Файл не удаляем и продолжаем отдавать — просто помечаем устаревшим
        return ($stored && $stored !== $now) ? 'stale' : 'ready';
    }

    /**
     * Замок статьи: под ним идёт привязка, и под ним же уборка решает,
     * брошен ли файл этой статьи. Так они не встречаются посередине.
     *
     * @return string|false
     */
    public static function lock($post_id, $wait = 0) {
        return Codeep_Voice_Lock::claim('post_' . (int) $post_id, self::LOCK_TTL, $wait);
    }

    public static function unlock($post_id, $token) {
        Codeep_Voice_Lock::release('post_' . (int) $post_id, $token);
    }

    /**
     * Переставляет указатель статьи на новый файл: compare-and-set.
     *
     * Запись идёт с условием «если там всё ещё тот, кого я прочитал»:
     * prev_value у update_post_meta становится частью WHERE. Не сошлось —
     * указатель сменили между чтением и записью, перечитываем и пробуем
     * снова. Так каждая привязка точно знает, кого вытеснила, и удаляет
     * только его. Под замком статьи промах почти невозможен; это вторая
     * линия на случай, если замок сочли брошенным и забрали.
     *
     * @return int|false вытесненный файл (0 — его не было) или false
     */
    private static function swap($post_id, $new) {
        for ($try = 0; $try < 3; $try++) {
            // Свежее чтение: в кеше этого запроса может лежать уже неправда
            wp_cache_delete($post_id, 'post_meta');
            if (!metadata_exists('post', $post_id, self::ATTACHMENT)) {
                if (add_post_meta($post_id, self::ATTACHMENT, $new, true)) {
                    return 0;
                }
                continue;
            }
            $old = get_post_meta($post_id, self::ATTACHMENT, true);
            if ((int) $old === $new) {
                return 0;
            }
            if (update_post_meta($post_id, self::ATTACHMENT, $new, $old)) {
                return (int) $old;
            }
        }
        return false;
    }

    public static function audio($post_id) {
        $attachment = (int) get_post_meta($post_id, self::ATTACHMENT, true);
        if (!$attachment || !get_post($attachment)) {
            return null;
        }
        return [
            'id'      => $attachment,
            'url'     => wp_get_attachment_url($attachment),
            'seconds' => (int) get_post_meta($post_id, self::SECONDS, true),
            'bytes'   => (int) get_post_meta($post_id, self::BYTES, true),
            'voice'   => (string) get_post_meta($post_id, self::VOICE, true),
            'state'   => self::state($post_id),
        ];
    }

    /**
     * Привязать готовый файл к статье.
     *
     * @return bool false: статью дольше LOCK_WAIT секунд держит другая
     *              привязка или указатель не удалось переставить. Тогда
     *              у статьи ничего не поменялось, а новый файл помечен
     *              нашим и непривязанным, и его уберёт браузер или уборка.
     */
    public static function save($post_id, array $data) {
        $new = (int) $data['attachment'];

        // Одна привязка статьи за раз. Две вкладки, озвучившие одну статью,
        // иначе могли удалить файлы друг друга: каждая считала прежним
        // то, что успела прочитать, а прочитать обе могли одно и то же.
        $lock = self::lock($post_id, self::LOCK_WAIT);
        if (!$lock) {
            return false;
        }
        try {
            // Метка «наш» раньше указателя: оборвись запрос между ними,
            // файл останется нашим и непривязанным, и уборка его найдёт.
            update_post_meta($new, self::OWNED, $post_id);
            delete_post_meta($new, Codeep_Voice_Cleanup::PENDING);   // привязан, уборке он больше не кандидат

            $old = self::swap($post_id, $new);
            if ($old === false) {
                return false;
            }

            // Старый файл больше не нужен: он заменён, а не дополнен.
            // По tz.md шаг 6 перезапись не должна оставлять мусор — иначе
            // после десятка переозвучек медиабиблиотека забита дублями.
            // Удаляется ровно вытесненный и только свой: чужое вложение
            // владелец мог подставить в мету руками, и стереть его было бы
            // самоуправством. Прочие наши файлы статьи, если они остались
            // от старых версий, найдёт ежедневная уборка.
            if ($old && $old !== $new && (int) get_post_meta($old, self::OWNED, true) === (int) $post_id) {
                wp_delete_attachment($old, true);
            }

            update_post_meta($post_id, self::VOICE, sanitize_text_field($data['voice'] ?? ''));
            update_post_meta($post_id, self::MODEL, sanitize_text_field($data['model'] ?? ''));
            update_post_meta($post_id, self::DTYPE, sanitize_text_field($data['dtype'] ?? ''));
            update_post_meta($post_id, self::HASH, sanitize_text_field($data['hash'] ?? ''));
            update_post_meta($post_id, self::SECONDS, (int) ($data['seconds'] ?? 0));
            update_post_meta($post_id, self::BYTES, (int) ($data['bytes'] ?? 0));
            update_post_meta($post_id, self::CREATED, sanitize_text_field($data['created'] ?? ''));
            update_post_meta($post_id, self::SOURCE, self::source_signature(get_post($post_id)));

            // Карта относится к одному файлу. Новый файл без карты — значит
            // прежняя карта врёт, и её надо стереть, а не оставить.
            $timing = self::clean_timing($data['timing'] ?? null);
            if ($timing) {
                // wp_slash: update_post_meta снимает обратные косые, а в JSON
                // они значимы — кавычка внутри текста статьи иначе сломала бы карту
                update_post_meta($post_id, self::TIMING, wp_slash(wp_json_encode($timing, JSON_UNESCAPED_UNICODE)));
            } else {
                delete_post_meta($post_id, self::TIMING);
            }
            // Подписчику карта целиком ни к чему, а прочитать её проще через timing()
            unset($data['timing']);
        } finally {
            self::unlock($post_id, $lock);
        }

        /**
         * Готовый mp3 привязан к статье.
         *
         * Событие стоит здесь, в самом конце, а не в REST-обработчике:
         * привязка пойдёт и из массового прогона, и из автоозвучки при
         * публикации, а через REST они не ходят. Один источник события
         * вместо трёх — и подписчик не обязан знать, кто его позвал.
         *
         * Метаданные уже записаны, когда событие срабатывает: подписчик
         * имеет право читать state() и audio() и получит правду, а не
         * предыдущее состояние.
         *
         * @param int   $post_id    Статья.
         * @param int   $attachment Вложение с готовым mp3.
         * @param array $data       Что пришло от движка: voice, model, dtype, hash, seconds, bytes, created.
         */
        do_action('codeep_voice_audio_saved', $post_id, $new, $data);
        return true;
    }

    /**
     * Карта времени статьи или null.
     *
     * null у статей, озвученных версией 0.4.2 или раньше, у статей без
     * звука и у статей, чей файл переозвучили без карты. Читающий обязан
     * это пережить: без карты просто нечего показывать.
     *
     * @return array|null {v, duration, blocks: string[], chunks: [{b, s, e, t, p?}]}
     */
    public static function timing($post_id) {
        $raw = get_post_meta($post_id, self::TIMING, true);
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $timing = json_decode($raw, true);
        return is_array($timing) && (int) ($timing['v'] ?? 0) === 1 ? $timing : null;
    }

    /**
     * Проверка карты, пришедшей из браузера.
     *
     * Карте не верим ни на слово: её прислал браузер, и уйдёт она потом
     * на страницу каждому читателю. Любое нарушение формы отвергает её
     * целиком. Половина карты хуже, чем никакой: подсветка, которая
     * врёт с середины статьи, вредит больше, чем её отсутствие.
     *
     * Текст не очищается от «тегов»: это не HTML, а то, что видит читатель,
     * и «a < b» в нём законно. В HTML он не попадает никогда, только
     * в JSON и в сравнение строк.
     *
     * @param mixed $raw массив или строка JSON
     * @return array|null
     */
    public static function clean_timing($raw) {
        if (is_string($raw)) {
            $raw = json_decode($raw, true);
        }
        if (!is_array($raw) || (int) ($raw['v'] ?? 0) !== 1
            || !isset($raw['blocks'], $raw['chunks']) || !is_array($raw['blocks']) || !is_array($raw['chunks'])
            || !is_numeric($raw['duration'] ?? null)) {
            return null;
        }
        $duration = round((float) $raw['duration'], 3);
        if ($duration <= 0 || $duration > 86400
            || !$raw['chunks'] || count($raw['chunks']) > 20000 || count($raw['blocks']) > 10000) {
            return null;
        }

        $blocks = [];
        foreach (array_values($raw['blocks']) as $text) {
            if (!is_string($text)) {
                return null;
            }
            // Блок длиннее предела не обрезается, а пустеет. Обрезанный блок
            // хуже пустого: куски из его хвоста не найдут себе места,
            // и последнее найденное предложение горело бы минутами.
            // Пустой блок читающий просто пропускает.
            $clean    = self::plain($text, 20000);
            $blocks[] = $clean === null ? '' : $clean;
        }

        $chunks = [];
        $last   = 0.0;
        foreach (array_values($raw['chunks']) as $c) {
            if (!is_array($c) || !isset($c['b'], $c['s'], $c['e'])
                || !is_numeric($c['b']) || !is_numeric($c['s']) || !is_numeric($c['e'])) {
                return null;
            }
            $b = (int) $c['b'];
            $s = round((float) $c['s'], 3);
            $e = round((float) $c['e'], 3);
            // Куски идут подряд и не выходят за файл
            if ($b < 0 || $b >= count($blocks) || $s < $last || $e < $s || $e > $duration + 1) {
                return null;
            }
            // Кусок движка — около 220 знаков. Две тысячи — это уже не кусок,
            // а сломанная карта
            $spoken = self::plain($c['t'] ?? '', 2000);
            if ($spoken === null) {
                return null;
            }
            $item = ['b' => $b, 's' => $s, 'e' => $e, 't' => $spoken];

            if (!empty($c['p']) && is_array($c['p'])) {
                $pauses = [];
                foreach (array_slice(array_values($c['p']), 0, 32) as $p) {
                    if (!is_array($p) || !isset($p[0], $p[1]) || !is_numeric($p[0]) || !is_numeric($p[1])) {
                        continue;
                    }
                    $from = round((float) $p[0], 3);
                    $to   = round((float) $p[1], 3);
                    if ($from >= $s && $to >= $from && $to <= $e) {
                        $pauses[] = [$from, $to];
                    }
                }
                if ($pauses) {
                    $item['p'] = $pauses;
                }
            }
            $chunks[] = $item;
            $last     = $s;
        }

        // Предел считается по тому же JSON, что ляжет в базу: UTF-8 как есть.
        // С \uXXXX кириллица весила бы втрое больше, и русская статья на час
        // упёрлась бы в предел, а английская нет.
        $timing = ['v' => 1, 'duration' => $duration, 'blocks' => $blocks, 'chunks' => $chunks];
        $json   = wp_json_encode($timing, JSON_UNESCAPED_UNICODE);
        if (!is_string($json) || strlen($json) > self::TIMING_MAX_BYTES) {
            return null;
        }
        return $timing;
    }

    /**
     * Строка текста: только валидный UTF-8, без управляющих знаков.
     * Длиннее предела — null, а не обрезок: что делать с такой строкой,
     * решает вызывающий.
     */
    private static function plain($text, $max) {
        $text = is_scalar($text) ? (string) $text : '';
        if ($text === '' || !preg_match('//u', $text)) {
            return '';
        }
        $text   = trim((string) preg_replace(['/[\x00-\x1F\x7F]+/u', '/\s+/u'], ' ', $text));
        $length = function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : strlen($text);
        return $length > $max ? null : $text;
    }
}
