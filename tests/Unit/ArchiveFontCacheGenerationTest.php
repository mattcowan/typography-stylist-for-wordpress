<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

/**
 * Tests for the generation in the font detection cache keys (#486).
 *
 * An archive page caches its font answers under keys that hash the IDs of
 * the listed posts (`typost_has_styled_archive_…`,
 * `typost_used_fonts_archive_…`), so a post save cannot name the keys of
 * the archives that list the post. Without a persistent object cache the
 * transients are option rows, and a save deletes them with a wildcard. With
 * one, they are in the object cache, which cannot delete by prefix: the
 * keys then also hash the generation of the `typost_font_detection` cache
 * group (`wp_cache_get_last_changed()`), and a published or private save or
 * delete deletes that generation instead of flushing the whole object
 * cache.
 *
 * A singular page can also show other posts (a Query Loop, a synced
 * pattern), and its own keys (`typost_has_styled_<ID>`,
 * `typost_used_fonts_<ID>`) then hold their fonts. Under a persistent
 * object cache these keys carry the same generation after the ID, so the
 * save of a listed post also makes the page scan again (review of #486).
 * Without one they keep their old names.
 *
 * The object cache here is an in-memory map behind Brain Monkey stubs of
 * the wp_cache_*() functions, with core's `last_changed` logic and a
 * wp_cache_flush() that empties the map, so a flush is visible as lost
 * values.
 */
class ArchiveFontCacheGenerationTest extends TestCase {

    /** Cache group of the generation */
    const GROUP = 'typost_font_detection';

    /** ID of the singular page that lists post 1 in a Query Loop */
    const PAGE_ID = 10;

    /** @var array<string, array<string, mixed>> Object cache: group => key => value */
    private $cache;

    /** @var array Transients, keyed by name */
    private $transients;

    /** @var string[] Transient names read with get_transient() */
    private $reads;

    /** @var string[] SQL run through $wpdb->query() */
    private $queries;

    /** @var int wp_cache_flush() calls */
    private $flushes;

    /** @var bool What wp_using_ext_object_cache() reports */
    private $persistent;

    /** @var int Generations made by wp_cache_get_last_changed() */
    private $generations;

    /** @var int Posts whose content an archive scan read */
    private $scans;

    /** @var string Content of the post that the Query Loop page lists */
    private $listed;

    /** @var array Options, keyed by name */
    private $options;

    public static function setUpBeforeClass(): void {
        parent::setUpBeforeClass();
        if (!defined('HOUR_IN_SECONDS')) {
            define('HOUR_IN_SECONDS', 3600);
        }
    }

    protected function setUp(): void {
        parent::setUp();

        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }

        $this->cache = [];
        $this->transients = [];
        $this->reads = [];
        $this->queries = [];
        $this->flushes = 0;
        $this->persistent = false;
        $this->generations = 0;
        $this->scans = 0;

        Functions\when('wp_using_ext_object_cache')->alias(function () {
            return $this->persistent;
        });
        Functions\when('wp_cache_get')->alias(function ($key, $group = '') {
            return isset($this->cache[$group][$key]) ? $this->cache[$group][$key] : false;
        });
        Functions\when('wp_cache_set')->alias(function ($key, $value, $group = '') {
            $this->cache[$group][$key] = $value;
            return true;
        });
        Functions\when('wp_cache_delete')->alias(function ($key, $group = '') {
            unset($this->cache[$group][$key]);
            return true;
        });
        Functions\when('wp_cache_flush')->alias(function () {
            $this->flushes++;
            $this->cache = [];
            return true;
        });
        // Core (WordPress 4.7+): the stored generation, or a new one. Core
        // uses microtime(); a counter keeps the test deterministic.
        Functions\when('wp_cache_get_last_changed')->alias(function ($group) {
            $last_changed = isset($this->cache[$group]['last_changed']) ? $this->cache[$group]['last_changed'] : false;
            if (!$last_changed) {
                $this->generations++;
                $last_changed = 'generation-' . $this->generations;
                $this->cache[$group]['last_changed'] = $last_changed;
            }
            return $last_changed;
        });

        // Transients: in the object cache with a persistent one, else rows
        Functions\when('get_transient')->alias(function ($key) {
            $this->reads[] = $key;
            if ($this->persistent) {
                return isset($this->cache['transient'][$key]) ? $this->cache['transient'][$key] : false;
            }
            return array_key_exists($key, $this->transients) ? $this->transients[$key] : false;
        });
        Functions\when('set_transient')->alias(function ($key, $value) {
            if ($this->persistent) {
                $this->cache['transient'][$key] = $value;
            } else {
                $this->transients[$key] = $value;
            }
            return true;
        });
        Functions\when('delete_transient')->alias(function ($key) {
            unset($this->cache['transient'][$key], $this->transients[$key]);
            return true;
        });

        Functions\when('absint')->alias(function ($value) {
            return abs((int) $value);
        });
        Functions\when('wp_is_post_revision')->justReturn(false);
        Functions\when('get_post_type')->justReturn('post');
        Functions\when('is_post_type_viewable')->justReturn(true);
        Functions\when('get_post_status')->justReturn('publish');
        Functions\when('is_singular')->justReturn(false);
        // Options: only the content version (#506, RenderedContentFontCacheTest)
        $this->options = [];
        Functions\when('get_option')->alias(function ($name, $default = false) {
            return array_key_exists($name, $this->options) ? $this->options[$name] : $default;
        });
        Functions\when('update_option')->alias(function ($name, $value) {
            $this->options[$name] = $value;
            return true;
        });
        Functions\when('wp_generate_uuid4')->alias(function () {
            return uniqid('uuid-', true);
        });
        Functions\when('parse_blocks')->justReturn([]);
        Functions\when('do_blocks')->alias(function ($content) {
            $this->scans++;
            return $content;
        });
        Functions\when('wp_list_pluck')->alias(function ($list, $field) {
            $out = [];
            foreach ($list as $item) {
                $out[] = $item->$field;
            }
            return $out;
        });

        $queries = &$this->queries;
        $GLOBALS['wpdb'] = new class($queries) {
            public $options = 'wp_options';
            private $log;
            public function __construct(&$log) {
                $this->log = &$log;
            }
            public function esc_like($text) {
                return addcslashes($text, '_%\\');
            }
            public function prepare($query, ...$args) {
                return vsprintf(str_replace('%s', "'%s'", $query), $args);
            }
            public function query($sql) {
                $this->log[] = $sql;
                return 0;
            }
        };
    }

    protected function tearDown(): void {
        unset($GLOBALS['wpdb'], $GLOBALS['wp_query']);
        parent::tearDown();
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    private function plugin() {
        $reflection = new \ReflectionClass(\Typost::class);
        return $reflection->newInstanceWithoutConstructor();
    }

    private function invokePrivate($object, $method, ...$args) {
        $reflection = new \ReflectionMethod(get_class($object), $method);
        $reflection->setAccessible(true);
        return $reflection->invokeArgs($object, $args);
    }

    private function span($font_id) {
        return '<p><span class="typost-styled" data-font-id="' . $font_id . '">x</span></p>';
    }

    /** An archive page that lists posts 1 (font 48) and 2 (nothing styled). */
    private function archive() {
        $GLOBALS['wp_query'] = (object) ['posts' => [
            (object) ['ID' => 1, 'post_excerpt' => '', 'post_content' => $this->span(48)],
            (object) ['ID' => 2, 'post_excerpt' => '', 'post_content' => '<p>Plain</p>'],
        ]];
    }

    /** Change post 1 in the loop: what a save of post 1 stored. */
    private function changePostOne($content) {
        $GLOBALS['wp_query']->posts[0]->post_content = $content;
    }

    /** One archive view: both readers, as detect_frontend_fonts() calls them. */
    private function view() {
        // The readers live in the font detection service (#378)
        $detection = $this->invokePrivate($this->plugin(), 'font_detection');
        return [
            'styled' => $this->invokePrivate($detection, 'has_styled_content'),
            'fonts' => array_values($this->invokePrivate($detection, 'get_used_fonts_in_content')),
        ];
    }

    /**
     * On an archive cache miss, each post whose markup shows no styling is
     * rendered once for both readers, not once each (#515).
     */
    public function test_an_archive_cache_miss_renders_each_post_once() {
        $GLOBALS['wp_query'] = (object) ['posts' => [
            (object) ['ID' => 1, 'post_excerpt' => '', 'post_content' => '<p>One</p>'],
            (object) ['ID' => 2, 'post_excerpt' => '', 'post_content' => '<p>Two</p>'],
        ]];

        $this->assertSame(['styled' => false, 'fonts' => []], $this->view());
        $this->assertSame(2, $this->scans, 'Two posts, one render each');
    }

    /** The archive list transients that a view stored, by name. */
    private function archiveTransients() {
        return array_values(array_filter(array_keys($this->transients), function ($name) {
            return false !== strpos($name, '_archive_');
        }));
    }

    /** The archive page of archive(), with the main query's orderby. */
    private function archiveInOrder($orderby) {
        $this->archive();
        $GLOBALS['wp_query'] = new class($GLOBALS['wp_query']->posts, $orderby) {
            public $posts;
            private $orderby;
            public function __construct($posts, $orderby) {
                $this->posts = $posts;
                $this->orderby = $orderby;
            }
            public function get($var) {
                return 'orderby' === $var ? $this->orderby : '';
            }
        };
    }

    /** The answer of archive() with the cache, then the store emptied. */
    private function answerWithTheCache() {
        $this->archive();
        $answer = $this->view();
        $this->assertCount(2, $this->archiveTransients(), 'Control: a list page stores its two answers');
        $this->transients = [];
        $this->reads = [];
        return $answer;
    }

    /**
     * A search result stores no list answer (2.4.1): searches seldom show
     * the same list twice. The page still detects its fonts.
     */
    public function test_a_search_result_stores_no_list_answer() {
        $expected = $this->answerWithTheCache();
        Functions\when('is_search')->justReturn(true);
        $this->archive();

        $this->assertSame($expected, $this->view());
        $this->assertSame([], $this->archiveTransients());
        $this->assertSame([], $this->archiveReads());
    }

    /**
     * Without a list answer, the second reader in the same request (the
     * Adobe Fonts kits, after template_redirect) gets the first scan's
     * answer and does not scan the posts again.
     */
    public function test_a_list_without_a_stored_answer_is_scanned_once_per_request() {
        Functions\when('is_search')->justReturn(true);
        $this->archive();
        $detection = $this->invokePrivate($this->plugin(), 'font_detection');
        $first = $this->invokePrivate($detection, 'get_used_fonts_in_content');

        // A new scan would find font 77
        $this->changePostOne($this->span(77));

        $this->assertSame($first, $this->invokePrivate($detection, 'get_used_fonts_in_content'));
        $this->assertSame([], $this->archiveTransients());

        // Control: a new request (a new service) scans again
        $fresh = $this->invokePrivate($this->invokePrivate($this->plugin(), 'font_detection'), 'get_used_fonts_in_content');
        $this->assertNotSame($first, $fresh);
    }

    /**
     * A save in the same request empties that memo (the save paths call
     * forget_detection_renders()), so the next reader scans the saved
     * content of the same posts.
     */
    public function test_a_save_empties_the_list_memo() {
        Functions\when('is_search')->justReturn(true);
        $this->archive();
        $detection = $this->invokePrivate($this->plugin(), 'font_detection');
        $first = $this->invokePrivate($detection, 'get_used_fonts_in_content');

        $this->changePostOne($this->span(77));
        $detection->forget_detection_renders();

        $after_save = $this->invokePrivate($detection, 'get_used_fonts_in_content');
        $this->assertNotSame($first, $after_save);
        $this->assertSame($after_save, $this->invokePrivate($this->invokePrivate($this->plugin(), 'font_detection'), 'get_used_fonts_in_content'));
    }

    /**
     * An extension that adds font IDs (typost_content_font_ids, as Paragraph
     * Styles does) calls clear_font_detection_cache() when its data changes.
     * That also empties the list memo, so a scan later in the same request
     * gets the new IDs, though the content of the posts is the same.
     */
    public function test_a_detection_cache_clear_empties_the_list_memo() {
        Functions\when('is_search')->justReturn(true);
        $extension_ids = [];
        \Brain\Monkey\Filters\expectApplied('typost_content_font_ids')
            ->zeroOrMoreTimes()
            ->andReturnUsing(function ($ids) use (&$extension_ids) {
                return $extension_ids;
            });
        $this->archive();
        $plugin = $this->plugin();
        $detection = $this->invokePrivate($plugin, 'font_detection');
        $first = $this->invokePrivate($detection, 'get_used_fonts_in_content');
        $this->assertNotContains('id:91', $first);

        // The extension's data changes: the same content now names font 91
        $extension_ids = [91];
        $this->assertSame($first, $this->invokePrivate($detection, 'get_used_fonts_in_content'), 'Without a clear, the memo answers');

        $plugin->clear_font_detection_cache();

        $this->assertContains('id:91', $this->invokePrivate($detection, 'get_used_fonts_in_content'));
    }

    public function test_a_feed_stores_no_list_answer() {
        $expected = $this->answerWithTheCache();
        Functions\when('is_feed')->justReturn(true);
        $this->archive();

        $this->assertSame($expected, $this->view());
        $this->assertSame([], $this->archiveTransients());
        $this->assertSame([], $this->archiveReads());
    }

    /**
     * A list in random order stores no list answer: each view lists the
     * posts in another order. Each value is the query var as WP_Query
     * leaves it: it URL-decodes a string in place (so `?orderby=title+rand`
     * is stored as 'title rand'), and keeps array keys as given, decoding
     * them only to parse them. RAND(n) can stand anywhere in a field.
     */
    public function test_a_list_in_random_order_stores_no_list_answer() {
        $expected = $this->answerWithTheCache();
        foreach (['rand', 'RAND(5)', 'rand(5)', 'title rand', 'xRAND(3)', ['rand' => 'ASC'], ['%72and' => 'ASC'], ['title' => 'ASC', 'RAND(7)' => 'DESC']] as $orderby) {
            $this->transients = [];
            $this->reads = [];
            $this->archiveInOrder($orderby);

            $label = is_array($orderby) ? json_encode($orderby) : $orderby;
            $this->assertSame($expected, $this->view(), "orderby $label");
            $this->assertSame([], $this->archiveTransients(), "orderby $label stores nothing");
            $this->assertSame([], $this->archiveReads(), "orderby $label reads nothing");
        }
    }

    /**
     * WP_Query orders these by a fixed field: 'RAND' and 'RAND()' are not
     * fields it knows, 'date,rand' is one unknown field (it splits on
     * spaces only), and an array value is the direction, not a field. A
     * string still holding '+' or '%72and' was already decoded once by
     * WP_Query (from %2B or %2572and), so it is one unknown field. An
     * unknown field falls back to the post date.
     */
    public function test_a_list_in_a_fixed_order_keeps_its_cache() {
        foreach (['date', 'title', 'menu_order', 'brand_clause', 'RAND', 'RAND()', 'date,rand', 'title+rand', '%72and', '', null, ['title' => 'ASC', 'date' => 'DESC'], ['date' => 'rand']] as $orderby) {
            $this->transients = [];
            $this->archiveInOrder($orderby);
            $this->view();

            $label = is_array($orderby) ? json_encode($orderby) : $orderby;
            $this->assertCount(2, $this->archiveTransients(), "orderby $label stores its two answers");
        }
    }

    private function legacyKey($prefix) {
        return $prefix . md5(serialize([1, 2]));
    }

    private function archiveReads() {
        return array_values(array_filter($this->reads, function ($key) {
            return strpos($key, '_archive_') !== false;
        }));
    }

    /** Whether the generation is gone from the object cache. */
    private function generationDeleted() {
        return !isset($this->cache[self::GROUP]['last_changed']);
    }

    /**
     * A singular page whose content is a Query Loop that shows post 1.
     *
     * do_blocks() renders the loop as the current content of post 1
     * ($listed), as core/post-template renders the listed posts.
     *
     * @param string $listed Content of post 1.
     */
    private function queryLoopPage($listed) {
        $this->listed = $listed;
        Functions\when('is_singular')->justReturn(true);
        Functions\when('current_user_can')->justReturn(false);
        Functions\when('get_queried_object')->justReturn((object) [
            'ID' => self::PAGE_ID,
            'post_content' => '<!-- wp:query /-->',
        ]);
        Functions\when('do_blocks')->alias(function ($content) {
            $this->scans++;
            return str_replace('<!-- wp:query /-->', $this->listed, $content);
        });
    }

    /** Per-post cache reads of the page. */
    private function pageReads() {
        return array_values(array_filter($this->reads, function ($key) {
            return strpos($key, '_archive_') === false;
        }));
    }

    /** Save post $id with status $status, as save_post does. */
    private function save($id, $status) {
        Functions\when('get_post_status')->justReturn($status);
        $this->plugin()->on_post_save($id, (object) ['ID' => $id, 'post_type' => 'post'], true);
    }

    // ── Without a persistent object cache ───────────────────────────────────

    /**
     * The keys stay as they were: there `last_changed` lives for one request
     * only, so a generation in the key would miss on every view and leave
     * an orphan row each time.
     */
    public function test_without_a_persistent_object_cache_the_archive_keys_have_no_generation() {
        $this->archive();

        $this->view();

        $this->assertSame([
            $this->legacyKey('typost_has_styled_archive_'),
            $this->legacyKey('typost_used_fonts_archive_'),
        ], $this->archiveReads());
        // setUp() aliases wp_cache_get_last_changed(), so an expect()->never()
        // would not be enforced; the alias counts each generation it makes.
        $this->assertSame(0, $this->generations, 'No generation is read without a persistent object cache');
    }

    public function test_without_a_persistent_object_cache_a_save_deletes_the_rows_and_does_not_flush() {
        $this->archive();
        $this->view();
        $this->cache['other_plugin']['value'] = 'kept';

        $this->plugin()->on_post_save(1, (object) ['ID' => 1, 'post_type' => 'post'], true);

        $this->assertSame(0, $this->flushes);
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $archive = array_values(array_filter($this->queries, function ($sql) {
            return strpos($sql, 'archive') !== false;
        }));
        $this->assertCount(1, $archive, 'The wildcard row delete still runs');
        $this->assertSame(0, $this->generations, 'No generation is read without a persistent object cache');
    }

    // ── With a persistent object cache ──────────────────────────────────────

    public function test_with_a_persistent_object_cache_both_keys_carry_one_generation() {
        $this->persistent = true;
        $this->archive();

        $this->view();

        $reads = $this->archiveReads();
        $this->assertCount(2, $reads);
        // The generation is hashed after the prefix: the key keeps its
        // length, and clear_font_detection_cache()'s typost_has_styled_% and
        // typost_used_fonts_% row matches still find it.
        $this->assertStringStartsWith('typost_has_styled_archive_', $reads[0]);
        $this->assertStringStartsWith('typost_used_fonts_archive_', $reads[1]);
        $this->assertSame(strlen($this->legacyKey('typost_has_styled_archive_')), strlen($reads[0]));
        $this->assertNotSame($this->legacyKey('typost_has_styled_archive_'), $reads[0]);
        $this->assertNotSame($this->legacyKey('typost_used_fonts_archive_'), $reads[1]);
        $this->assertSame(1, $this->generations, 'Both readers share one generation');
    }

    /**
     * The acceptance path: an archive view caches; a published save makes
     * the next view scan again, with no flush, and the other cached values
     * of the site stay.
     */
    public function test_with_a_persistent_object_cache_a_save_makes_the_archive_scan_again_without_a_flush() {
        $this->persistent = true;
        $this->archive();
        $this->cache['other_plugin']['value'] = 'kept';

        $first = $this->view();
        $this->assertSame(['styled' => true, 'fonts' => ['id:48']], $first);

        // The next view hits the cache: no scan, the old answer
        $this->changePostOne($this->span(52));
        $scans = $this->scans;
        $this->assertSame($first, $this->view());
        $this->assertSame($scans, $this->scans, 'A cached archive does not scan');

        // Post 1 is saved with font 52
        $this->plugin()->on_post_save(1, (object) ['ID' => 1, 'post_type' => 'post'], true);

        $this->assertSame(0, $this->flushes, 'A post save does not flush the object cache');
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertTrue($this->generationDeleted());

        $this->assertSame(['styled' => true, 'fonts' => ['id:52']], $this->view());
        $this->assertGreaterThan($scans, $this->scans, 'The archive scans again');
    }

    public function test_with_a_persistent_object_cache_a_permanent_delete_makes_the_archive_scan_again_without_a_flush() {
        $this->persistent = true;
        $this->archive();
        $this->cache['other_plugin']['value'] = 'kept';
        $this->view();
        $this->changePostOne('<p>Plain</p>');

        $this->plugin()->on_post_delete(1);

        $this->assertSame(0, $this->flushes);
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertSame(['styled' => false, 'fonts' => []], $this->view());
    }

    /**
     * Archives list only published and private posts: a draft save keeps
     * the generation, so the archive keeps its cache.
     */
    public function test_with_a_persistent_object_cache_a_draft_save_keeps_the_archive_cache() {
        $this->persistent = true;
        $this->archive();
        $first = $this->view();
        Functions\when('get_post_status')->justReturn('draft');
        $this->changePostOne($this->span(52));

        $this->plugin()->on_post_save(1, (object) ['ID' => 1, 'post_type' => 'post'], true);

        $this->assertSame(0, $this->flushes);
        $this->assertFalse($this->generationDeleted());
        $this->assertSame($first, $this->view());
    }

    /**
     * An evicted generation (the object cache dropped it, or a flush by
     * someone else) only makes the next view miss and scan again.
     */
    public function test_an_evicted_generation_makes_the_next_view_scan_again() {
        $this->persistent = true;
        $this->archive();
        $this->view();
        $this->changePostOne($this->span(52));

        unset($this->cache[self::GROUP]);

        $this->assertSame(['styled' => true, 'fonts' => ['id:52']], $this->view());
    }

    // ── Per-post keys of a singular page ────────────────────────────────────

    /**
     * Without a persistent object cache the per-post keys keep their old
     * names, byte for byte, and read no generation. A page that shows
     * content from elsewhere (this Query Loop) reads its own key first and
     * stores its answer under the `_elsewhere_` key, named the same way
     * (#506, RenderedContentFontCacheTest).
     */
    public function test_without_a_persistent_object_cache_the_per_post_keys_are_the_old_names() {
        $this->queryLoopPage($this->span(48));

        $this->assertSame(['styled' => true, 'fonts' => ['id:48']], $this->view());

        $this->assertSame([
            'typost_has_styled_10',
            'typost_has_styled_elsewhere_10',
            'typost_used_fonts_10',
            'typost_used_fonts_elsewhere_10',
        ], $this->pageReads());
        $this->assertSame(['typost_has_styled_elsewhere_10', 'typost_used_fonts_elsewhere_10'], array_keys($this->transients));
        $this->assertSame(0, $this->generations, 'No generation is read without a persistent object cache');
    }

    /**
     * With a persistent object cache the per-post keys carry the generation
     * after the ID: the prefix stays first, so the `typost_has_styled_%` and
     * `typost_used_fonts_%` matches of clear_font_detection_cache() still
     * find them, and both share the generation of the archive keys.
     */
    public function test_with_a_persistent_object_cache_the_per_post_keys_carry_the_generation_after_the_id() {
        $this->persistent = true;
        $this->queryLoopPage($this->span(48));

        $this->view();

        // Each cache: the page's own key, then its key for content from
        // elsewhere, which holds the answer (#506)
        $reads = $this->pageReads();
        $this->assertCount(4, $reads);
        $this->assertStringStartsWith('typost_has_styled_10_', $reads[0]);
        $this->assertStringStartsWith('typost_has_styled_elsewhere_10_', $reads[1]);
        $this->assertStringStartsWith('typost_used_fonts_10_', $reads[2]);
        $this->assertStringStartsWith('typost_used_fonts_elsewhere_10_', $reads[3]);
        $this->assertSame(substr($reads[0], -9), substr($reads[3], -9), 'All per-post keys end in the same generation');
        $this->assertSame(1, $this->generations, 'All per-post keys share one generation');
        $this->assertSame([$reads[1], $reads[3]], array_keys($this->cache['transient']), 'The writes use the same keys as the reads');

        // A new generation gives new names
        unset($this->cache[self::GROUP]);
        $this->reads = [];
        $this->view();
        $this->assertNotSame($reads, $this->pageReads());
    }

    /**
     * The review case: a page with a Query Loop caches the fonts of the
     * post that the loop shows. A published save of that post (not of the
     * page) must make the page scan again, without a flush.
     */
    public function test_with_a_persistent_object_cache_a_save_of_a_listed_post_makes_the_page_scan_again() {
        $this->persistent = true;
        $this->cache['other_plugin']['value'] = 'kept';
        $this->queryLoopPage($this->span(48));

        $this->assertSame(['styled' => true, 'fonts' => ['id:48']], $this->view());

        // The next view hits the page's own cache: no scan, the old answer
        $this->listed = $this->span(52);
        $scans = $this->scans;
        $this->assertSame(['styled' => true, 'fonts' => ['id:48']], $this->view());
        $this->assertSame($scans, $this->scans, 'A cached page does not scan');

        // Post 1, which the loop lists, is saved with font 52
        $this->save(1, 'publish');

        $this->assertSame(0, $this->flushes, 'A post save does not flush the object cache');
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertSame(['styled' => true, 'fonts' => ['id:52']], $this->view());
        $this->assertGreaterThan($scans, $this->scans, 'The page scans again');
    }

    public function test_with_a_persistent_object_cache_a_draft_save_of_another_post_keeps_the_page_cache() {
        $this->persistent = true;
        $this->queryLoopPage($this->span(48));
        $this->view();
        $this->listed = $this->span(52);
        $scans = $this->scans;

        $this->save(1, 'draft');

        $this->assertFalse($this->generationDeleted(), 'A draft save keeps the generation');
        $this->assertSame(['styled' => true, 'fonts' => ['id:48']], $this->view());
        $this->assertSame($scans, $this->scans, 'The page does not scan again');
    }

    /**
     * A save of the page itself to a status that archives do not list
     * deletes its own two keys of the current generation, and keeps the
     * generation (#480).
     */
    public function test_with_a_persistent_object_cache_a_draft_save_of_the_page_deletes_its_own_keys() {
        $this->persistent = true;
        $this->queryLoopPage($this->span(48));
        $this->view();
        // The page's keys for content from elsewhere (#506)
        $this->assertCount(2, $this->cache['transient']);

        $this->save(self::PAGE_ID, 'draft');

        $this->assertSame([], $this->cache['transient'], 'Both versioned keys are deleted');
        $this->assertFalse($this->generationDeleted(), 'A draft save keeps the generation');
    }

    /**
     * Without a persistent object cache a save of the listed post deletes
     * the archive rows and no key of the page, and still needs no
     * generation: the page's answer carries the content version, which the
     * save changes, so the page scans again (#506; before, it kept the old
     * fonts for up to 12 hours).
     */
    public function test_without_a_persistent_object_cache_a_save_of_a_listed_post_makes_the_page_scan_again() {
        $this->queryLoopPage($this->span(48));
        $this->view();
        $keys = array_keys($this->transients);
        $this->listed = $this->span(52);

        $this->save(1, 'publish');

        $this->assertSame($keys, array_keys($this->transients), 'No key of the page is deleted');
        $this->assertSame(['styled' => true, 'fonts' => ['id:52']], $this->view());
        $this->assertSame(0, $this->flushes);
        $this->assertSame(0, $this->generations);
    }
}
