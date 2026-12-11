<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

/**
 * Tests for the cache generations that replace the object cache flush of
 * font and style saves (#505).
 *
 * A font or options save, the cache-clear button, a Font Library family
 * save or delete, a paragraph style save, a feature visibility save and a
 * font order save drop the plugin's caches by key prefix: the font
 * detection keys (`typost_has_styled_*`, `typost_used_fonts_*`), the
 * per-page font CSS keys (`typost_font_css_*`) and the per-user editor data
 * keys (`typost_editor_data_*`). Without a persistent object cache these
 * are option rows, and a wildcard row delete reaches them. With one
 * (Redis, Memcached) they live in the object cache, which cannot delete by
 * prefix: the clears flushed the whole object cache. Now each key family
 * carries the generation of its own cache group (core's `last_changed`
 * pattern, as #486 did for the font detection keys), and a clear deletes
 * the generation instead of flushing.
 *
 * The object cache here is an in-memory map behind Brain Monkey stubs of
 * the wp_cache_*() functions, with core's `last_changed` logic and a
 * wp_cache_flush() that empties the map and counts, so a flush is visible.
 */
class FontSaveCacheGenerationTest extends TestCase {

    /** Generation group of the font detection keys (#486) */
    const DETECTION = 'typost_font_detection';

    /** Generation group of the per-page font CSS keys */
    const FONT_CSS = 'typost_font_css';

    /** Generation group of the per-user editor data keys */
    const EDITOR_DATA = 'typost_editor_data';

    /** @var array<string, array<string, mixed>> Object cache: group => key => value */
    private $cache;

    /** @var array Transient rows, keyed by name */
    private $transients;

    /** @var string[] SQL run through $wpdb->query() */
    private $queries;

    /** @var int wp_cache_flush() calls */
    private $flushes;

    /** @var bool What wp_using_ext_object_cache() reports */
    private $persistent;

    /** @var int Generations made by wp_cache_get_last_changed() */
    private $generations;

    /** @var array Options, keyed by name */
    private $options;

    /** @var object|null Typost singleton replaced for a test */
    private $savedTypost = null;

    /** @var bool Whether the test replaced the singleton */
    private $replacedTypost = false;

    public static function setUpBeforeClass(): void {
        parent::setUpBeforeClass();
        if (!defined('HOUR_IN_SECONDS')) {
            define('HOUR_IN_SECONDS', 3600);
        }
        if (!defined('DAY_IN_SECONDS')) {
            define('DAY_IN_SECONDS', 86400);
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
        $this->queries = [];
        $this->flushes = 0;
        $this->persistent = false;
        $this->generations = 0;
        $this->options = [];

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

        Functions\when('get_option')->alias(function ($name, $default = false) {
            return array_key_exists($name, $this->options) ? $this->options[$name] : $default;
        });
        Functions\when('update_option')->alias(function ($name, $value) {
            $this->options[$name] = $value;
            return true;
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
        if ($this->replacedTypost) {
            $property = (new \ReflectionClass(\Typost::class))->getProperty('instance');
            $property->setAccessible(true);
            $property->setValue(null, $this->savedTypost);
        }
        unset($GLOBALS['wpdb']);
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

    /** The font CSS key of one page: font family 'A Font', font ID 41. */
    private function fontCssKey($plugin) {
        // The key lives in the font detection service (#378)
        return $this->invokePrivate($this->invokePrivate($plugin, 'font_detection'), 'get_font_css_cache_key', ['A Font'], [41], [41 => false]);
    }

    /**
     * The font CSS key name before #505, byte for byte, with the plugin
     * version that #549 adds at the end of the hashed input.
     */
    private function legacyFontCssKey() {
        return 'typost_font_css_' . md5(serialize(['A Font']) . serialize([41]) . serialize([41 => false]) . serialize([]) . '|' . TYPOST_VERSION);
    }

    /** Whether the generation of $group is gone from the object cache. */
    private function generationDeleted($group) {
        return !isset($this->cache[$group]['last_changed']);
    }

    /** SQL of the wildcard row deletes that name $prefix. */
    private function rowDeletes($prefix) {
        $like = addcslashes('_transient_' . $prefix, '_%\\');
        return array_values(array_filter($this->queries, function ($sql) use ($like) {
            return strpos($sql, 'DELETE') === 0 && strpos($sql, $like) !== false;
        }));
    }

    /** Make $plugin the instance that Typost::get_instance() returns. */
    private function useAsSingleton($plugin) {
        $property = (new \ReflectionClass(\Typost::class))->getProperty('instance');
        $property->setAccessible(true);
        $this->savedTypost = $property->getValue();
        $this->replacedTypost = true;
        $property->setValue(null, $plugin);
    }

    // ── Without a persistent object cache: nothing changes ──────────────────

    public function test_without_a_persistent_object_cache_the_font_css_key_is_the_old_name() {
        $this->assertSame($this->legacyFontCssKey(), $this->fontCssKey($this->plugin()));
        $this->assertSame(0, $this->generations, 'No generation is read without a persistent object cache');
    }

    public function test_the_font_css_key_hashes_the_plugin_version() {
        // Without the version, the same page gets the key of the code before
        // the update (#549).
        $without_version = 'typost_font_css_' . md5(serialize(['A Font']) . serialize([41]) . serialize([41 => false]) . serialize([]));

        $this->assertNotSame($without_version, $this->fontCssKey($this->plugin()));
        $this->assertSame($this->legacyFontCssKey(), $this->fontCssKey($this->plugin()));
    }

    public function test_clear_caches_deletes_the_static_font_css_keys_of_this_version() {
        $names = array('typost_admin_font_css_', 'typost_editor_font_css_', 'typost_block_font_css_');
        foreach ($names as $name) {
            set_transient($name . TYPOST_VERSION, '@font-face{old}');
        }

        $this->plugin()->clear_caches();

        foreach ($names as $name) {
            $this->assertFalse(get_transient($name . TYPOST_VERSION), $name . TYPOST_VERSION);
        }
        // The per-page keys keep their prefix, so the row delete finds them.
        $this->assertStringStartsWith('typost_font_css_', $this->fontCssKey($this->plugin()));
        $this->assertCount(1, $this->rowDeletes('typost_font_css_'));
    }

    public function test_the_static_font_css_keys_hold_the_plugin_version() {
        // The admin preview, the editor canvas and the editor popover read
        // and write their CSS under a key that ends with TYPOST_VERSION, and
        // clear_caches() deletes that same key (#549).
        $this->options['typost_custom_fonts'] = [[
            'id' => 'kit-a-sans',
            'name' => 'Kit Sans',
            'font_id' => 41,
            'css_content' => "@font-face{font-family:'Kit Sans';src:url('/wp-content/uploads/typography-stylist/fonts/kit-a/a.woff2')}",
            'font_faces' => [['family' => 'Kit Sans', 'weight' => '400', 'style' => 'normal']],
        ]];
        Functions\when('wp_add_inline_style')->justReturn(true);
        Functions\when('wp_register_style')->justReturn(true);
        Functions\when('wp_enqueue_style')->justReturn(true);
        Functions\when('post_type_exists')->justReturn(false);

        $plugin = $this->plugin();
        $plugin->get_admin_font_css();
        $plugin->enqueue_custom_fonts_for_blocks();
        $plugin->enqueue_custom_fonts_for_editor();

        $written = array_values(array_filter(array_keys($this->transients), function ($name) {
            return false !== strpos($name, '_font_css_');
        }));
        sort($written);
        $this->assertSame(
            ['typost_admin_font_css_' . TYPOST_VERSION, 'typost_block_font_css_' . TYPOST_VERSION, 'typost_editor_font_css_' . TYPOST_VERSION],
            $written
        );

        $plugin->clear_caches();
        $this->assertSame([], $this->transients, 'clear_caches() deletes every key the three paths wrote');
    }

    public function test_without_a_persistent_object_cache_the_editor_data_key_is_the_old_name() {
        $this->assertSame('typost_editor_data_7', $this->plugin()->get_editor_data_cache_key(7));
        $this->assertSame(0, $this->generations, 'No generation is read without a persistent object cache');
    }

    public function test_without_a_persistent_object_cache_the_detection_clear_deletes_the_rows_and_does_not_flush() {
        $this->plugin()->clear_font_detection_cache();

        $this->assertCount(1, $this->rowDeletes('typost_font_css_'));
        $this->assertCount(1, $this->rowDeletes('typost_has_styled_'));
        $this->assertCount(1, $this->rowDeletes('typost_used_fonts_'));
        $this->assertSame(0, $this->flushes);
        $this->assertSame(0, $this->generations);
    }

    public function test_without_a_persistent_object_cache_the_editor_data_clear_deletes_the_rows_and_does_not_flush() {
        $this->plugin()->invalidate_editor_data_cache();

        $this->assertCount(1, $this->rowDeletes('typost_editor_data_'));
        $this->assertSame(0, $this->flushes);
        $this->assertSame(0, $this->generations);
    }

    public function test_without_a_persistent_object_cache_a_user_clear_deletes_the_old_key_name() {
        $this->transients['typost_editor_data_7'] = ['presets' => 'old'];
        $this->transients['typost_editor_data_8'] = ['presets' => 'old'];

        $this->plugin()->invalidate_editor_data_cache(7);

        $this->assertSame(['typost_editor_data_8'], array_keys($this->transients));
    }

    // ── With a persistent object cache: no flush ────────────────────────────

    /**
     * The font save path (options, fonts, the cache-clear button, a Font
     * Library family delete that the bridge handles, import): clear_caches()
     * runs the detection clear and the editor data clear.
     */
    public function test_with_a_persistent_object_cache_a_font_save_does_not_flush() {
        $this->persistent = true;
        $this->cache['other_plugin']['value'] = 'kept';
        $plugin = $this->plugin();
        $plugin->get_editor_data_cache_key(7);
        $this->fontCssKey($plugin);

        $plugin->clear_caches();

        $this->assertSame(0, $this->flushes, 'A font save does not flush the object cache');
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertTrue($this->generationDeleted(self::FONT_CSS));
        $this->assertTrue($this->generationDeleted(self::EDITOR_DATA));
        $this->assertTrue($this->generationDeleted(self::DETECTION));
    }

    public function test_with_a_persistent_object_cache_the_detection_clear_deletes_both_generations_without_a_flush() {
        $this->persistent = true;
        $this->cache['other_plugin']['value'] = 'kept';
        $this->cache[self::DETECTION]['last_changed'] = 'old';
        $this->cache[self::FONT_CSS]['last_changed'] = 'old';
        $this->cache[self::EDITOR_DATA]['last_changed'] = 'old';

        $this->plugin()->clear_font_detection_cache();

        $this->assertSame(0, $this->flushes);
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertTrue($this->generationDeleted(self::DETECTION));
        $this->assertTrue($this->generationDeleted(self::FONT_CSS));
        $this->assertFalse($this->generationDeleted(self::EDITOR_DATA), 'The editor data keeps its generation');
        // The row deletes still run: rows written before the object cache
        // was added stay reachable to nothing else.
        $this->assertCount(1, $this->rowDeletes('typost_font_css_'));
    }

    /**
     * The feature visibility, font order and Font Library family save path.
     */
    public function test_with_a_persistent_object_cache_the_editor_data_clear_deletes_its_generation_without_a_flush() {
        $this->persistent = true;
        $this->cache['other_plugin']['value'] = 'kept';
        $this->cache[self::EDITOR_DATA]['last_changed'] = 'old';
        $this->cache[self::FONT_CSS]['last_changed'] = 'old';

        $this->plugin()->invalidate_editor_data_cache();

        $this->assertSame(0, $this->flushes, 'A feature visibility save does not flush the object cache');
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertTrue($this->generationDeleted(self::EDITOR_DATA));
        $this->assertFalse($this->generationDeleted(self::FONT_CSS), 'The font CSS keeps its generation');
        $this->assertCount(1, $this->rowDeletes('typost_editor_data_'));
    }

    /**
     * A paragraph style save, through the module (#452 made these saves
     * frequent: a style can be saved from the editor).
     */
    public function test_with_a_persistent_object_cache_a_paragraph_style_save_does_not_flush() {
        $this->persistent = true;
        $this->cache['other_plugin']['value'] = 'kept';
        Functions\when('plugin_dir_path')->justReturn(TYPOST_PLUGIN_DIR . '/paragraph-styles/');
        Functions\when('plugin_dir_url')->justReturn('http://localhost/paragraph-styles/');
        require_once TYPOST_PLUGIN_DIR . '/paragraph-styles/paragraph-styles.php';
        $plugin = $this->plugin();
        $this->useAsSingleton($plugin);
        $old_key = $this->fontCssKey($plugin);

        $module = (new \ReflectionClass(\Typost_Paragraph_Styles::class))->newInstanceWithoutConstructor();
        $this->invokePrivate($module, 'save_styles', [['id' => 1, 'name' => 'Lead']]);

        $this->assertSame(0, $this->flushes, 'A paragraph style save does not flush the object cache');
        $this->assertSame('kept', $this->cache['other_plugin']['value']);
        $this->assertNotSame($old_key, $this->fontCssKey($plugin), 'The page font CSS is built again');
    }

    // ── Font CSS keys ───────────────────────────────────────────────────────

    public function test_with_a_persistent_object_cache_the_font_css_key_carries_the_generation_after_the_prefix() {
        $this->persistent = true;
        $plugin = $this->plugin();

        $key = $this->fontCssKey($plugin);

        // The generation is hashed after the prefix: the key keeps its
        // length, and the typost_font_css_% row deletes still find it.
        $this->assertStringStartsWith('typost_font_css_', $key);
        $this->assertSame(strlen($this->legacyFontCssKey()), strlen($key));
        $this->assertNotSame($this->legacyFontCssKey(), $key);
        $this->assertSame($key, $this->fontCssKey($plugin), 'One generation, one key');
        $this->assertSame(1, $this->generations);
    }

    /**
     * The acceptance path for the next page load: the page CSS cached
     * before a font save is not read after it.
     */
    public function test_with_a_persistent_object_cache_a_font_save_makes_the_page_font_css_unreachable() {
        $this->persistent = true;
        $plugin = $this->plugin();
        $before = $this->fontCssKey($plugin);
        set_transient($before, '@font-face{old}');

        $plugin->clear_caches();

        $after = $this->fontCssKey($plugin);
        $this->assertNotSame($before, $after);
        $this->assertFalse(get_transient($after), 'The next page load builds the font CSS again');
    }

    /**
     * A post save (#486) deletes only the detection generation: the font
     * CSS of a set of fonts does not depend on post content, so it stays.
     */
    public function test_with_a_persistent_object_cache_a_post_save_keeps_the_font_css_key() {
        $this->persistent = true;
        $plugin = $this->plugin();
        $before = $this->fontCssKey($plugin);

        wp_cache_delete('last_changed', self::DETECTION);

        $this->assertSame($before, $this->fontCssKey($plugin));
    }

    // ── Editor data keys ────────────────────────────────────────────────────

    public function test_with_a_persistent_object_cache_the_editor_data_key_carries_the_generation_after_the_user() {
        $this->persistent = true;
        $plugin = $this->plugin();

        $key = $plugin->get_editor_data_cache_key(7);

        $this->assertMatchesRegularExpression('/^typost_editor_data_7_[0-9a-f]{8}$/', $key);
        $this->assertSame($key, $plugin->get_editor_data_cache_key(7));
        $this->assertNotSame($key, $plugin->get_editor_data_cache_key(8));

        $plugin->invalidate_editor_data_cache();

        $this->assertNotSame($key, $plugin->get_editor_data_cache_key(7), 'A clear for all users gives a new key');
    }

    public function test_with_a_persistent_object_cache_a_user_clear_deletes_that_users_key_and_keeps_the_generation() {
        $this->persistent = true;
        $plugin = $this->plugin();
        $seven = $plugin->get_editor_data_cache_key(7);
        $eight = $plugin->get_editor_data_cache_key(8);
        set_transient($seven, ['presets' => 'old']);
        set_transient($eight, ['presets' => 'old']);

        $plugin->invalidate_editor_data_cache(7);

        $this->assertFalse(get_transient($seven));
        $this->assertSame(['presets' => 'old'], get_transient($eight));
        $this->assertFalse($this->generationDeleted(self::EDITOR_DATA));
        $this->assertSame(0, $this->flushes);
    }

    /**
     * The acceptance path for the next editor load: Typost_Assets reads the
     * editor data under the generation key, so a save that clears the
     * editor data gives the next editor load the new data, with no flush.
     */
    public function test_with_a_persistent_object_cache_the_next_editor_load_uses_the_new_data() {
        $this->persistent = true;
        $plugin = $this->plugin();
        $localized = [];
        Functions\when('get_current_user_id')->justReturn(7);
        Functions\when('wp_enqueue_style')->justReturn(true);
        Functions\when('wp_register_script')->justReturn(true);
        Functions\when('wp_enqueue_script')->justReturn(true);
        Functions\when('wp_set_script_translations')->justReturn(true);
        Functions\when('wp_create_nonce')->justReturn('nonce');
        Functions\when('rest_url')->returnArg();
        Functions\when('admin_url')->returnArg();
        Functions\when('wp_localize_script')->alias(function ($handle, $name, $data) use (&$localized) {
            $localized[] = $data;
            return true;
        });

        // The editor reads its data from this plugin double; the key comes
        // from the real plugin.
        $site = new class($plugin) {
            public $presets = ['old'];
            private $plugin;
            public function __construct($plugin) {
                $this->plugin = $plugin;
            }
            public function get_editor_data_cache_key($user_id) {
                return $this->plugin->get_editor_data_cache_key($user_id);
            }
            public function get_presets() {
                return $this->presets;
            }
            public function get_new_font_size_unit() {
                return 'rem';
            }
            public function font_sources() {
                return new class {
                    public function get_font_replacements() {
                        return [];
                    }
                };
            }
            public function __call($name, $args) {
                return [];
            }
        };
        $assets = new \Typost_Assets($site);

        $assets->enqueue_block_editor_assets();
        $site->presets = ['new'];
        $assets->enqueue_block_editor_assets();
        $this->assertSame(['old'], $localized[1]['presets'], 'Before the save, the editor data comes from the cache');
        $this->assertArrayHasKey($plugin->get_editor_data_cache_key(7), $this->cache['transient']);

        $plugin->invalidate_editor_data_cache();
        $assets->enqueue_block_editor_assets();

        $this->assertSame(['new'], $localized[2]['presets'], 'The next editor load uses the new data');
        $this->assertSame(0, $this->flushes);
    }
}
