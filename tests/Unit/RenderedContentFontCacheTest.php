<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

/**
 * Tests for the per-post font caches of posts that render content from
 * elsewhere (#506).
 *
 * The content scan renders the post content (render_content_for_detection(),
 * do_blocks()), so the per-post cache also holds the fonts of content that
 * the post shows but does not hold: the posts of a Query Loop or a Latest
 * Posts block, and a template part or a registered pattern (and the synced
 * patterns in them). A save of that content does not name the post, so the
 * cache stayed stale for up to 12 hours.
 *
 * A post whose scan read content from elsewhere stores its answer with the
 * content version (the typost_content_version option). A published or
 * private save or delete of a content post or a synced pattern, a save that
 * trashes a post, and a save or delete of a template part change the
 * version. On read, an answer with another version is a miss. A post that
 * read nothing from elsewhere stores its answer as before and keeps it.
 *
 * Here do_blocks() is mocked, so the render reads nothing: each test makes
 * the "render" return what the page would show, and calls the render_block
 * filter and the loop_start action that the real render fires.
 */
class RenderedContentFontCacheTest extends TestCase {

    /** @var array Simulated transients, keyed by transient name */
    private $transients;

    /** @var array Simulated options */
    private $options;

    /** @var array Options written: [name, value, autoload] */
    private $optionWrites;

    /** @var string[] Transient names written with set_transient() */
    private $writes;

    /** @var int do_blocks() calls */
    private $renders;

    /** @var string What the next render returns, appended to the content */
    private $shown;

    /** @var string[] Block names the render "renders" (render_block filter) */
    private $renderedBlocks;

    /** @var object[] Queries whose loop the render "starts" (loop_start) */
    private $loops;

    /** @var array<string, callable[]> Callbacks added with add_filter()/add_action() */
    private $hooks;

    /** @var string|false What get_post_status() reports */
    private $status;

    /** @var int UUIDs handed out */
    private $uuids;

    /** @var string What wp_cache_get_last_changed() reports */
    private $generation;

    /** @var string[] SQL run through $wpdb->query() */
    private $queries;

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

        $this->transients = [];
        $this->options = [];
        $this->optionWrites = [];
        $this->writes = [];
        $this->renders = 0;
        $this->shown = '';
        $this->renderedBlocks = [];
        $this->loops = [];
        $this->hooks = [];
        $this->status = 'publish';
        $this->uuids = 0;
        $this->generation = 'gen-1';
        $this->queries = [];

        Functions\when('get_transient')->alias(function ($key) {
            return array_key_exists($key, $this->transients) ? $this->transients[$key] : false;
        });
        Functions\when('set_transient')->alias(function ($key, $value) {
            $this->writes[] = $key;
            $this->transients[$key] = $value;
            return true;
        });
        Functions\when('delete_transient')->alias(function ($key) {
            unset($this->transients[$key]);
            return true;
        });
        Functions\when('get_option')->alias(function ($name, $default = false) {
            return array_key_exists($name, $this->options) ? $this->options[$name] : $default;
        });
        Functions\when('update_option')->alias(function ($name, $value, $autoload = null) {
            $this->optionWrites[] = [$name, $value, $autoload];
            $this->options[$name] = $value;
            return true;
        });
        Functions\when('wp_generate_uuid4')->alias(function () {
            return 'uuid-' . (++$this->uuids);
        });
        Functions\when('wp_cache_delete')->alias(function ($key, $group = '') {
            if ('last_changed' === $key && 'typost_font_detection' === $group) {
                $this->generation = 'gen-' . (1 + (int) substr($this->generation, 4));
            }
            return true;
        });
        Functions\when('wp_cache_get_last_changed')->alias(function () {
            return $this->generation;
        });
        Functions\when('wp_cache_flush')->justReturn(true);
        Functions\when('absint')->alias(function ($value) {
            return abs((int) $value);
        });
        Functions\when('wp_is_post_revision')->justReturn(false);
        Functions\when('get_post_status')->alias(function () {
            return $this->status;
        });
        Functions\when('is_post_type_viewable')->alias(function ($type) {
            return in_array($type, ['post', 'page'], true);
        });
        Functions\when('parse_blocks')->justReturn([]);
        Functions\when('add_filter')->alias(function ($hook, $callback) {
            $this->hooks[$hook][] = $callback;
            return true;
        });
        Functions\when('add_action')->alias(function ($hook, $callback) {
            $this->hooks[$hook][] = $callback;
            return true;
        });
        $remove = function ($hook, $callback) {
            foreach ($this->hooks[$hook] ?? [] as $i => $added) {
                if ($added === $callback) {
                    unset($this->hooks[$hook][$i]);
                }
            }
            return true;
        };
        Functions\when('remove_filter')->alias($remove);
        Functions\when('remove_action')->alias($remove);
        Functions\when('apply_filters')->returnArg(2);
        Functions\when('do_blocks')->alias(function ($content) {
            $this->renders++;
            $html = $content . $this->shown;
            foreach ($this->renderedBlocks as $name) {
                foreach ($this->hooks['render_block'] ?? [] as $callback) {
                    $html = $callback($html, ['blockName' => $name, 'attrs' => []]);
                }
            }
            foreach ($this->loops as $query) {
                foreach ($this->hooks['loop_start'] ?? [] as $callback) {
                    $callback($query);
                }
            }
            return $html;
        });

        $queries = &$this->queries;
        $GLOBALS['wpdb'] = new class($queries) {
            public $options = 'wp_options';
            public $posts = 'wp_posts';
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
            public function get_results($sql) {
                $this->log[] = $sql;
                return [];
            }
        };
    }

    protected function tearDown(): void {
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

    /** The font detection service of a Typost instance: the readers and the render live there (#378). */
    private function detection($plugin) {
        return $this->invokePrivate($plugin, 'font_detection');
    }

    /** A singular view of a post with the given content. */
    private function view($content, $id = 7) {
        Functions\when('is_singular')->justReturn(true);
        Functions\when('get_queried_object')->justReturn((object) [
            'ID' => $id,
            'post_content' => $content,
            'post_excerpt' => '',
        ]);
    }

    /** The fonts that the singular branch reports (what a classic theme loads). */
    private function fonts($plugin) {
        $fonts = array_values($this->invokePrivate($this->detection($plugin), 'get_used_fonts_in_content'));
        sort($fonts);
        return $fonts;
    }

    private function save($id, $type, $status) {
        $this->status = $status;
        $this->plugin()->on_post_save($id, (object) ['ID' => $id, 'post_type' => $type, 'post_status' => $status], true);
    }

    private function delete($id, $type, $status) {
        $this->status = $status;
        Functions\when('get_post_type')->justReturn($type);
        $this->plugin()->on_post_delete($id);
    }

    private function span($font_id) {
        return '<p><span class="typost-styled" data-font-id="' . $font_id . '" style="font-family: var(--font-' . $font_id . ')">x</span></p>';
    }

    private function queryLoop() {
        return '<!-- wp:query {"queryId":1,"query":{"perPage":1}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-content /--><!-- /wp:post-template --></div><!-- /wp:query -->';
    }

    private function contentVersionWrites() {
        return array_values(array_filter($this->optionWrites, function ($write) {
            return 'typost_content_version' === $write[0];
        }));
    }

    // ── Acceptance criteria ─────────────────────────────────────────────────

    /**
     * Criterion 1: a page has a Query Loop that shows post A. A gets font 37
     * and is saved. The next load of the page finds font 37.
     */
    public function test_a_query_loop_page_finds_the_font_of_a_listed_post_after_its_save() {
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query', 'core/post-template', 'core/post-content'];
        $plugin = $this->plugin();

        $this->assertSame([], $this->fonts($plugin));
        $this->assertFalse($this->invokePrivate($this->detection($plugin), 'has_styled_content'));

        // Post A (ID 21) is saved with font 37
        $this->shown = $this->span(37);
        $this->save(21, 'post', 'publish');

        $plugin = $this->plugin();
        $this->assertSame(['id:37'], $this->fonts($plugin));
        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
    }

    /**
     * Criterion 2: a post has a template-part block that holds a synced
     * pattern. The pattern gets font 40 and is saved. The next load of the
     * post finds font 40. The post does not name the pattern, so #487's
     * search does not find it.
     */
    public function test_a_post_with_a_template_part_finds_the_font_of_a_synced_pattern_in_it() {
        $this->view('<!-- wp:template-part {"slug":"promo","theme":"t"} /-->', 30);
        $this->renderedBlocks = ['core/template-part', 'core/block'];
        $plugin = $this->plugin();
        $this->assertSame([], $this->fonts($plugin));

        $this->shown = $this->span(40);
        $this->save(31, 'wp_block', 'publish');

        $this->assertSame(['id:40'], $this->fonts($this->plugin()));
    }

    public function test_a_post_with_a_registered_pattern_finds_the_font_of_a_synced_pattern_in_it() {
        $this->view('<!-- wp:pattern {"slug":"theme/promo"} /-->', 30);
        $this->renderedBlocks = ['core/pattern', 'core/block'];
        $this->assertSame([], $this->fonts($this->plugin()));

        $this->shown = $this->span(40);
        $this->save(31, 'wp_block', 'publish');

        $this->assertSame(['id:40'], $this->fonts($this->plugin()));
    }

    /**
     * A template part is an internal type and clears no cache (#483), but
     * its own content renders in the posts that hold it.
     */
    public function test_a_template_part_save_makes_a_post_that_shows_it_scan_again() {
        $this->view('<!-- wp:template-part {"slug":"promo","theme":"t"} /-->', 30);
        $this->renderedBlocks = ['core/template-part'];
        $this->assertSame([], $this->fonts($this->plugin()));

        $this->shown = $this->span(37);
        $this->save(32, 'wp_template_part', 'publish');

        $this->assertSame(['id:37'], $this->fonts($this->plugin()));
        // Still no wildcard delete for a template part
        $this->assertSame([], $this->queries);
    }

    public function test_a_template_part_delete_makes_a_post_that_shows_it_scan_again() {
        $this->view('<!-- wp:template-part {"slug":"promo","theme":"t"} /-->', 30);
        $this->renderedBlocks = ['core/template-part'];
        $this->assertSame([], $this->fonts($this->plugin()));

        // The theme's own file renders now
        $this->shown = $this->span(37);
        $this->delete(32, 'wp_template_part', 'publish');

        $this->assertSame(['id:37'], $this->fonts($this->plugin()));
        $this->assertSame([], $this->queries);
    }

    /**
     * Criterion 3: a post that renders nothing from elsewhere keeps its
     * cache when other content is saved. (A loop page that did not show the
     * saved post scans once more: the accepted cost.)
     */
    public function test_a_post_that_renders_nothing_from_elsewhere_keeps_its_cache() {
        $this->view($this->span(26), 40);
        $plugin = $this->plugin();
        $this->assertSame(['id:26'], $this->fonts($plugin));
        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $this->assertSame(['id:26'], array_values($this->transients['typost_used_fonts_40']), 'A plain post stores its answer as before');
        $this->assertSame('yes', $this->transients['typost_has_styled_40']);
        $renders = $this->renders;

        $this->save(21, 'post', 'publish');
        $this->save(31, 'wp_block', 'publish');
        $this->save(32, 'wp_template_part', 'publish');

        $plugin = $this->plugin();
        $this->assertSame(['id:26'], $this->fonts($plugin));
        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $this->assertSame($renders, $this->renders, 'No new scan');
    }

    public function test_a_loop_page_keeps_its_cache_while_nothing_changes() {
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query'];
        $this->shown = $this->span(37);
        $this->assertSame(['id:37'], $this->fonts($this->plugin()));
        $this->assertTrue($this->invokePrivate($this->detection($this->plugin()), 'has_styled_content'));
        $renders = $this->renders;

        // A draft save of another post changes no list
        $this->save(21, 'post', 'draft');

        $this->assertSame(['id:37'], $this->fonts($this->plugin()));
        $this->assertTrue($this->invokePrivate($this->detection($this->plugin()), 'has_styled_content'));
        $this->assertSame($renders, $this->renders);
    }

    // ── What counts as content from elsewhere ───────────────────────────────

    public function renderedFromElsewhereProvider() {
        return [
            'query' => ['core/query'],
            'post template' => ['core/post-template'],
            'latest posts' => ['core/latest-posts'],
            'template part' => ['core/template-part'],
            'registered pattern' => ['core/pattern'],
        ];
    }

    /**
     * The render, not the saved markup, decides: a synced pattern can hold a
     * Query Loop, and the post then names only the pattern.
     *
     * @dataProvider renderedFromElsewhereProvider
     */
    public function test_a_block_rendered_inside_a_synced_pattern_counts($block) {
        $this->view('<!-- wp:block {"ref":5} /-->', 50);
        $this->renderedBlocks = ['core/block', $block];
        $this->fonts($this->plugin());

        $this->shown = $this->span(37);
        $this->save(21, 'post', 'publish');

        $this->assertSame(['id:37'], $this->fonts($this->plugin()), $block);
    }

    public function test_a_loop_of_another_query_counts_and_the_main_query_does_not() {
        $other = new class {
            public function is_main_query() {
                return false;
            }
        };
        $main = new class {
            public function is_main_query() {
                return true;
            }
        };

        // A third-party block that runs its own loop
        $this->view('<!-- wp:acme/related /-->', 60);
        $this->loops = [$other];
        $this->fonts($this->plugin());
        $this->assertArrayHasKey('content_version', $this->transients['typost_used_fonts_elsewhere_60']);
        $this->assertArrayNotHasKey('typost_used_fonts_60', $this->transients);

        $this->view('<!-- wp:acme/related /-->', 61);
        $this->loops = [$main];
        $this->fonts($this->plugin());
        $this->assertSame([], $this->transients['typost_used_fonts_61']);
        $this->assertArrayNotHasKey('typost_used_fonts_elsewhere_61', $this->transients);
    }

    /**
     * A version before 2.4.0 (after a downgrade, or another copy of the
     * plugin on the same database) reads the post's own key as a list of
     * font strings or 'yes'/'no'; an array in that list stops the page on
     * PHP 8. So an answer for content from elsewhere never goes there, and
     * an old answer there is deleted.
     */
    public function test_an_answer_for_content_from_elsewhere_has_a_key_of_its_own() {
        $this->view($this->queryLoop(), 20);
        $this->transients['typost_used_fonts_20'] = ['id:48'];
        $this->transients['typost_has_styled_20'] = 'no';
        $this->renderedBlocks = ['core/query'];
        $this->shown = $this->span(37);

        $plugin = $this->plugin();
        $this->fonts($plugin);
        $this->invokePrivate($this->detection($plugin), 'has_styled_content');

        $this->assertArrayNotHasKey('typost_used_fonts_20', $this->transients);
        $this->assertArrayNotHasKey('typost_has_styled_20', $this->transients);
        $this->assertSame(['id:37'], array_values($this->transients['typost_used_fonts_elsewhere_20']['value']));
        $this->assertSame('yes', $this->transients['typost_has_styled_elsewhere_20']['value']);
    }

    public function test_the_render_hooks_are_removed_after_the_scan() {
        $this->view($this->queryLoop(), 20);
        $this->fonts($this->plugin());
        $this->invokePrivate($this->detection($this->plugin()), 'has_styled_content');

        $this->assertSame([], array_values($this->hooks['render_block'] ?? []));
        $this->assertSame([], array_values($this->hooks['loop_start'] ?? []));
    }

    /** A render that throws still removes both callbacks (review of #506). */
    public function test_the_render_hooks_are_removed_when_the_render_throws() {
        Functions\when('do_blocks')->alias(function () {
            throw new \RuntimeException('render failed');
        });
        try {
            $this->invokePrivate($this->detection($this->plugin()), 'render_content_for_detection', '<p>x</p>');
            $this->fail('The exception must reach the caller');
        } catch (\RuntimeException $e) {
            $this->assertSame('render failed', $e->getMessage());
        }

        $this->assertSame([], array_values($this->hooks['render_block'] ?? []));
        $this->assertSame([], array_values($this->hooks['loop_start'] ?? []));
    }

    // ── Which saves change the content version ──────────────────────────────

    public function test_which_saves_and_deletes_change_the_content_version() {
        $cases = [
            ['save', 21, 'post', 'publish', 1],
            ['save', 21, 'page', 'private', 1],
            ['save', 31, 'wp_block', 'publish', 1],
            ['save', 32, 'wp_template_part', 'publish', 1],
            // The save itself sees only the new status: leaving publish is
            // on_post_status_transition() (next test)
            ['save', 21, 'post', 'trash', 0],
            ['delete', 21, 'post', 'publish', 1],
            ['delete', 32, 'wp_template_part', 'publish', 1],
            ['save', 21, 'post', 'draft', 0],
            ['save', 21, 'post', 'pending', 0],
            ['save', 21, 'post', 'future', 0],
            ['save', 21, 'post', 'auto-draft', 0],
            ['save', 32, 'wp_template_part', 'auto-draft', 0],
            // "Empty Trash": the trash save already changed it
            ['delete', 21, 'post', 'trash', 0],
            // Internal types that do not render in post content
            ['save', 70, 'nav_menu_item', 'publish', 0],
            ['save', 71, 'wp_font_face', 'publish', 0],
            ['save', 72, 'wp_template', 'publish', 0],
        ];
        foreach ($cases as $case) {
            list($action, $id, $type, $status, $expected) = $case;
            $this->optionWrites = [];
            $this->$action($id, $type, $status);
            $label = "$action $type $status";
            $this->assertCount($expected, $this->contentVersionWrites(), $label);
            if ($expected) {
                $this->assertFalse($this->contentVersionWrites()[0][2], "$label: not autoloaded");
            }
        }
    }

    /**
     * A post or synced pattern that leaves publish or private leaves the
     * lists that showed it: unpublish, pending, schedule, trash. A change
     * between two other statuses changes nothing (review of #506).
     */
    public function test_leaving_publish_or_private_changes_the_content_version() {
        $cases = [
            ['publish', 'draft', 'post', 1],
            ['publish', 'pending', 'page', 1],
            ['publish', 'future', 'post', 1],
            ['private', 'draft', 'post', 1],
            ['publish', 'trash', 'post', 1],
            ['publish', 'draft', 'wp_block', 1],
            ['draft', 'trash', 'post', 0],
            ['draft', 'pending', 'post', 0],
            ['publish', 'publish', 'post', 0],
            ['private', 'publish', 'post', 0],
            ['draft', 'publish', 'post', 0],
            ['publish', 'draft', 'nav_menu_item', 0],
            ['publish', 'draft', 'wp_template', 0],
        ];
        foreach ($cases as $case) {
            list($old, $new, $type, $expected) = $case;
            $this->optionWrites = [];
            $this->plugin()->on_post_status_transition($new, $old, (object) ['ID' => 21, 'post_type' => $type]);
            $this->assertCount($expected, $this->contentVersionWrites(), "$type $old -> $new");
        }
        $this->plugin()->on_post_status_transition('draft', 'publish', null);
        $this->assertCount(0, $this->contentVersionWrites(), 'No post object');
    }

    /**
     * End to end: a Query Loop page scans again after a post it showed is
     * unpublished, so a post that takes its place brings its fonts.
     */
    public function test_a_query_loop_page_scans_again_after_a_listed_post_is_unpublished() {
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query'];
        $this->assertSame([], $this->fonts($this->plugin()));

        $this->status = 'draft';
        $this->plugin()->on_post_status_transition('draft', 'publish', (object) ['ID' => 21, 'post_type' => 'post']);
        $this->save(21, 'post', 'draft');

        $this->shown = $this->span(37);
        $this->assertSame(['id:37'], $this->fonts($this->plugin()));
    }

    public function test_a_revision_changes_nothing() {
        Functions\when('wp_is_post_revision')->justReturn(32);
        $this->save(99, 'wp_template_part', 'inherit');
        $this->save(99, 'post', 'inherit');
        $this->delete(99, 'wp_template_part', 'inherit');
        $this->assertSame([], $this->optionWrites);
    }

    // ── Answers cached before 2.4.0 ─────────────────────────────────────────

    public function looksDynamicProvider() {
        return [
            'query' => [$this->queryLoopMarkup()],
            'latest posts' => ['<!-- wp:latest-posts {"displayPostContent":true} /-->'],
            'template part' => ['<!-- wp:template-part {"slug":"promo"} /-->'],
            'registered pattern' => ['<!-- wp:pattern {"slug":"theme/promo"} /-->'],
        ];
    }

    private function queryLoopMarkup() {
        return '<!-- wp:query {"queryId":1} --><div class="wp-block-query"></div><!-- /wp:query -->';
    }

    /**
     * @dataProvider looksDynamicProvider
     */
    public function test_an_old_answer_of_a_post_that_shows_content_from_elsewhere_is_a_miss_once($content) {
        $this->view($content, 80);
        $this->transients['typost_used_fonts_80'] = ['id:48'];
        $this->transients['typost_has_styled_80'] = 'no';
        $this->shown = $this->span(37);

        $plugin = $this->plugin();
        $this->assertSame(['id:37'], $this->fonts($plugin));
        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $renders = $this->renders;

        // The new answer carries the version, so the next view reads it
        $plugin = $this->plugin();
        $this->assertSame(['id:37'], $this->fonts($plugin));
        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $this->assertSame($renders, $this->renders);
    }

    public function test_an_old_answer_of_a_plain_post_stays_valid() {
        $this->view($this->span(26) . '<!-- wp:query-title /--><!-- wp:block {"ref":5} /-->', 81);
        $this->transients['typost_used_fonts_81'] = ['id:48'];
        $this->transients['typost_has_styled_81'] = 'no';

        $plugin = $this->plugin();
        $this->assertSame(['id:48'], $this->fonts($plugin));
        $this->assertFalse($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $this->assertSame(0, $this->renders);
    }

    public function test_a_version_from_before_the_option_existed_still_matches() {
        // No option yet: the answer stores '' and reads '' back
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query'];
        $this->fonts($this->plugin());
        $this->assertSame('', $this->transients['typost_used_fonts_elsewhere_20']['content_version']);
        $renders = $this->renders;
        $this->fonts($this->plugin());
        $this->assertSame($renders, $this->renders);
    }

    /**
     * The version is read before the render, so a save during the scan
     * leaves an answer that the next view does not trust.
     */
    public function test_a_save_during_the_scan_leaves_an_answer_that_misses() {
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query'];
        Functions\when('do_blocks')->alias(function ($content) {
            $this->renders++;
            foreach ($this->hooks['render_block'] ?? [] as $callback) {
                $callback($content, ['blockName' => 'core/query', 'attrs' => []]);
            }
            if (1 === $this->renders) {
                $this->save(21, 'post', 'publish');
            }
            return $content . $this->shown;
        });
        $this->fonts($this->plugin());
        $this->fonts($this->plugin());
        $this->assertSame(2, $this->renders);
    }

    // ── With a persistent object cache ──────────────────────────────────────

    /**
     * The per-post keys carry the #486 generation, which a published save
     * deletes. A template part save does not delete it; the content version
     * makes the post miss there too, and a plain post keeps its answer.
     */
    public function test_with_a_persistent_object_cache_the_version_and_the_generation_agree() {
        Functions\when('wp_using_ext_object_cache')->justReturn(true);

        $this->view('<!-- wp:template-part {"slug":"promo","theme":"t"} /-->', 30);
        $this->renderedBlocks = ['core/template-part'];
        $this->assertSame([], $this->fonts($this->plugin()));
        $this->view($this->span(26), 40);
        $this->renderedBlocks = [];
        $this->assertSame(['id:26'], $this->fonts($this->plugin()));
        $renders = $this->renders;

        $this->save(32, 'wp_template_part', 'publish');
        $this->assertSame('gen-1', $this->generation, 'A template part save keeps the generation');

        $this->view($this->span(26), 40);
        $this->assertSame(['id:26'], $this->fonts($this->plugin()));
        $this->assertSame($renders, $this->renders, 'The plain post keeps its answer');

        $this->view('<!-- wp:template-part {"slug":"promo","theme":"t"} /-->', 30);
        $this->renderedBlocks = ['core/template-part'];
        $this->shown = $this->span(37);
        $this->assertSame(['id:37'], $this->fonts($this->plugin()));

        // A published post save deletes the generation and changes the version
        $this->save(21, 'post', 'publish');
        $this->assertSame('gen-2', $this->generation);
        $this->shown = $this->span(40);
        $this->assertSame(['id:40'], $this->fonts($this->plugin()));
    }

    // ── #515: one detection render per request ──────────────────────────────

    /**
     * On a cache miss, has_styled_content() and get_used_fonts_in_content()
     * read one render of the post's content, not one each (#515).
     */
    public function test_a_singular_cache_miss_renders_the_content_once() {
        $this->view('<p>Plain</p>', 50);
        $this->shown = $this->span(37);
        $plugin = $this->plugin();

        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $this->assertSame(['id:37'], $this->fonts($plugin));
        $this->assertSame(1, $this->renders, 'Both readers share one render');
    }

    /**
     * The shared render keeps the #506 report: both answers of a Query Loop
     * page go under the key for content from elsewhere.
     */
    public function test_the_shared_render_keeps_the_report_of_content_from_elsewhere() {
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query'];
        $this->shown = $this->span(37);
        $plugin = $this->plugin();

        $this->assertTrue($this->invokePrivate($this->detection($plugin), 'has_styled_content'));
        $this->assertSame(['id:37'], $this->fonts($plugin));
        $this->assertSame(1, $this->renders);
        $this->assertArrayHasKey('typost_has_styled_elsewhere_20', $this->transients);
        $this->assertArrayHasKey('typost_used_fonts_elsewhere_20', $this->transients);
    }

    /**
     * A save in the same request empties the memo, so a later scan renders
     * the saved content of the posts the page shows.
     */
    public function test_a_save_in_the_same_request_renders_again() {
        $this->view($this->queryLoop(), 20);
        $this->renderedBlocks = ['core/query'];
        $plugin = $this->plugin();
        $this->assertSame([], array_values($this->invokePrivate($this->detection($plugin), 'get_used_fonts_in_content')));
        $this->assertSame(1, $this->renders);

        $this->shown = $this->span(37);
        $this->status = 'publish';
        $plugin->on_post_save(21, (object) ['ID' => 21, 'post_type' => 'post', 'post_status' => 'publish'], true);

        $this->assertSame(['id:37'], $this->fonts($plugin));
        $this->assertSame(2, $this->renders);
    }

    /**
     * The full-content-filter choice is part of the memo key: when a filter
     * turns it on in the middle of a request, the same content renders again
     * through the_content, and each choice then reuses its own render.
     */
    public function test_a_change_of_the_full_content_filter_choice_renders_again() {
        $full = false;
        $viaTheContent = 0;
        Functions\when('apply_filters')->alias(function ($hook, $value) use (&$full, &$viaTheContent) {
            if ('typost_use_full_content_filter' === $hook) {
                return $full;
            }
            if ('the_content' === $hook) {
                $this->renders++;
                $viaTheContent++;
                return $value . $this->shown;
            }
            return $value;
        });
        $this->shown = $this->span(37);
        $plugin = $this->plugin();
        $content = '<p>Plain</p>';

        $this->invokePrivate($this->detection($plugin), 'render_content_for_detection', $content);
        $this->assertSame(1, $this->renders);
        $this->assertSame(0, $viaTheContent);

        $full = true;
        $this->assertStringContainsString('--font-37', $this->invokePrivate($this->detection($plugin), 'render_content_for_detection', $content));
        $this->assertSame(2, $this->renders, 'The other choice renders again');
        $this->assertSame(1, $viaTheContent);

        $full = false;
        $this->invokePrivate($this->detection($plugin), 'render_content_for_detection', $content);
        $full = true;
        $this->invokePrivate($this->detection($plugin), 'render_content_for_detection', $content);
        $this->assertSame(2, $this->renders, 'Each choice keeps its own render');
    }
}
