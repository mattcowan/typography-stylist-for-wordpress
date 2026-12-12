<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

/**
 * Tests that the font detection render adds no CSS to the page (#531).
 *
 * render_content_for_detection() renders the post content a second time.
 * Core's block style variation, elements, layout, duotone and block-level
 * preset callbacks add
 * page CSS for each block they render, with a new instance number each
 * time, so they are taken off the hooks for that render and put back after
 * it, at the same place. Rules that a block's own render callback adds to
 * the style engine's `block-supports` store are removed after the render.
 *
 * The hooks here are a small copy of core's WP_Hook bookkeeping (a callback
 * added again goes to the end of its priority, has_filter() returns the
 * first priority), so the tests can see the order of the callbacks. The
 * same behavior was checked against WordPress 7.1.5 with the real hooks.
 */
class DetectionRenderPageCssTest extends TestCase {

    /** @var callable|null Runs inside the render (do_blocks / the_content) */
    private $duringRender;

    /** @var bool What typost_use_full_content_filter returns */
    private $fullContent;

    public static function setUpBeforeClass(): void {
        parent::setUpBeforeClass();
        if (!class_exists('WP_Hook', false)) {
            class_alias(DetectionRenderFakeHook::class, 'WP_Hook');
        }
        if (!class_exists('WP_Style_Engine', false)) {
            class_alias(DetectionRenderFakeStyleEngine::class, 'WP_Style_Engine');
        }
    }

    protected function setUp(): void {
        parent::setUp();
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $GLOBALS['wp_filter'] = [];
        DetectionRenderFakeStyleEngine::$stores = [];
        $this->duringRender = null;
        $this->fullContent = false;

        $add = function ($hook, $callback, $priority = 10, $args = 1) {
            if (!isset($GLOBALS['wp_filter'][$hook])) {
                $GLOBALS['wp_filter'][$hook] = new \WP_Hook();
            }
            $GLOBALS['wp_filter'][$hook]->add(self::idx($callback), $callback, $priority, $args);
            return true;
        };
        $remove = function ($hook, $callback, $priority = 10) {
            if (!isset($GLOBALS['wp_filter'][$hook])) {
                return false;
            }
            return $GLOBALS['wp_filter'][$hook]->remove(self::idx($callback), $priority);
        };
        Functions\when('add_filter')->alias($add);
        Functions\when('add_action')->alias($add);
        Functions\when('remove_filter')->alias($remove);
        Functions\when('remove_action')->alias($remove);
        Functions\when('has_filter')->alias(function ($hook, $callback) {
            if (!isset($GLOBALS['wp_filter'][$hook])) {
                return false;
            }
            return $GLOBALS['wp_filter'][$hook]->has(self::idx($callback));
        });
        Functions\when('apply_filters')->alias(function ($hook, $value) {
            if ('typost_use_full_content_filter' === $hook) {
                return $this->fullContent;
            }
            if ('the_content' === $hook) {
                return $this->render($value);
            }
            return $value;
        });
        Functions\when('do_blocks')->alias(function ($content) {
            return $this->render($content);
        });
    }

    protected function tearDown(): void {
        unset($GLOBALS['wp_filter']);
        DetectionRenderFakeStyleEngine::$stores = [];
        parent::tearDown();
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    /** Core's _wp_filter_build_unique_id() for the callback forms used here. */
    public static function idx($callback) {
        if (is_string($callback)) {
            return $callback;
        }
        if (is_object($callback)) {
            return spl_object_hash($callback);
        }
        return (is_object($callback[0]) ? spl_object_hash($callback[0]) : $callback[0]) . '::' . $callback[1];
    }

    private function render($content) {
        if ($this->duringRender) {
            ($this->duringRender)();
        }
        return $content . '<p style="--font-12">x</p>';
    }

    /** The font detection service of a new Typost instance: the render lives there (#378). */
    private function detection() {
        $plugin = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();
        $accessor = new \ReflectionMethod(\Typost::class, 'font_detection');
        $accessor->setAccessible(true);
        return $accessor->invoke($plugin);
    }

    private function detect($content = '<!-- wp:paragraph --><p>x</p><!-- /wp:paragraph -->') {
        $method = new \ReflectionMethod(\Typost_Font_Detection::class, 'render_content_for_detection');
        $method->setAccessible(true);
        return $method->invoke($this->detection(), $content);
    }

    /** Every callback of a hook as "priority idx args", in run order. */
    private function hookState($hook) {
        $out = [];
        foreach ($GLOBALS['wp_filter'][$hook]->callbacks ?? [] as $priority => $bucket) {
            foreach ($bucket as $idx => $entry) {
                $out[] = $priority . ' ' . $idx . ' ' . $entry['accepted_args'];
            }
        }
        return $out;
    }

    /** Core's callbacks with other callbacks around them, as WordPress adds them. */
    private function coreHooks() {
        add_filter('pre_render_block', 'other_pre_before', 10, 2);
        add_filter('pre_render_block', '_wp_add_block_level_preset_styles', 10, 2);
        add_filter('pre_render_block', 'other_pre_after', 10, 2);
        add_filter('render_block_data', 'other_data_before', 10, 1);
        add_filter('render_block_data', 'wp_render_elements_support_styles', 10, 1);
        add_filter('render_block_data', 'wp_add_parent_layout_to_parsed_block', 10, 3);
        add_filter('render_block_data', 'wp_render_block_style_variation_support_styles', 10, 2);
        add_filter('render_block_data', 'other_data_after', 10, 1);
        add_filter('render_block', 'other_block_before', 10, 2);
        add_filter('render_block', 'wp_render_layout_support_flag', 10, 2);
        add_filter('render_block', ['WP_Duotone', 'render_duotone_support'], 10, 3);
        add_filter('render_block', 'other_block_after', 10, 2);
        add_filter('render_block', ['WP_Duotone', 'render_duotone_support'], 20, 3);
    }

    // ── Tests ───────────────────────────────────────────────────────────────

    public function provideFullContent() {
        return [
            'do_blocks()' => [false],
            'the_content (typost_use_full_content_filter)' => [true],
        ];
    }

    /**
     * @dataProvider provideFullContent
     */
    public function test_core_page_css_callbacks_are_off_during_the_render_and_back_in_place_after($fullContent) {
        $this->fullContent = $fullContent;
        $this->coreHooks();
        $before = [$this->hookState('pre_render_block'), $this->hookState('render_block_data'), $this->hookState('render_block')];

        $during = null;
        $this->duringRender = function () use (&$during) {
            $during = [
                'variation' => has_filter('render_block_data', 'wp_render_block_style_variation_support_styles'),
                'elements' => has_filter('render_block_data', 'wp_render_elements_support_styles'),
                'layout' => has_filter('render_block', 'wp_render_layout_support_flag'),
                'duotone' => has_filter('render_block', ['WP_Duotone', 'render_duotone_support']),
                'presets' => has_filter('pre_render_block', '_wp_add_block_level_preset_styles'),
                'other pre' => has_filter('pre_render_block', 'other_pre_after'),
                'parent layout' => has_filter('render_block_data', 'wp_add_parent_layout_to_parsed_block'),
                'other' => has_filter('render_block', 'other_block_after'),
            ];
        };

        $this->assertStringContainsString('--font-12', $this->detect());

        $this->assertSame([
            'variation' => false,
            'elements' => false,
            'layout' => false,
            'duotone' => false,
            'presets' => false,
            'other pre' => 10,
            'parent layout' => 10,
            'other' => 10,
        ], $during);
        $this->assertSame($before, [$this->hookState('pre_render_block'), $this->hookState('render_block_data'), $this->hookState('render_block')]);
    }

    public function test_the_callbacks_are_back_in_place_when_the_render_throws() {
        $this->coreHooks();
        $before = [$this->hookState('pre_render_block'), $this->hookState('render_block_data'), $this->hookState('render_block')];
        $this->duringRender = function () {
            throw new \RuntimeException('render failed');
        };

        try {
            $this->detect();
            $this->fail('The exception must reach the caller');
        } catch (\RuntimeException $e) {
            $this->assertSame('render failed', $e->getMessage());
        }

        $this->assertSame($before, [$this->hookState('pre_render_block'), $this->hookState('render_block_data'), $this->hookState('render_block')]);
    }

    /** A callback that a theme took off is not added back. */
    public function test_a_callback_that_is_not_on_the_hook_stays_off() {
        $this->coreHooks();
        remove_filter('render_block_data', 'wp_render_block_style_variation_support_styles', 10);
        $before = $this->hookState('render_block_data');

        $this->detect();

        $this->assertFalse(has_filter('render_block_data', 'wp_render_block_style_variation_support_styles'));
        $this->assertSame($before, $this->hookState('render_block_data'));
    }

    /** A callback added during the render stays, after the callbacks that were there. */
    public function test_a_callback_added_during_the_render_stays_after_the_others() {
        $this->coreHooks();
        $before = $this->hookState('render_block_data');
        $this->duringRender = function () {
            add_filter('render_block_data', 'added_during_render', 10, 1);
        };

        $this->detect();

        $this->assertSame(array_merge($before, ['10 added_during_render 1']), $this->hookState('render_block_data'));
    }

    public function test_store_rules_the_render_adds_are_removed_and_older_rules_stay() {
        $store = \WP_Style_Engine::get_store('block-supports');
        $store->add_rule('.wp-block-gallery.wp-block-gallery-1');
        $this->duringRender = function () {
            $store = \WP_Style_Engine::get_store('block-supports');
            $store->add_rule('.wp-block-gallery.wp-block-gallery-1');
            $store->add_rule('.wp-block-gallery.wp-block-gallery-2');
            $store->add_rule('.wp-elements-2 a');
        };

        $this->detect();

        $this->assertSame(['.wp-block-gallery.wp-block-gallery-1'], array_keys($store->get_all_rules()));
    }

    /** A memo hit renders nothing, so it changes no hook. */
    public function test_a_second_detection_of_the_same_content_changes_nothing() {
        $this->coreHooks();
        $plugin = $this->detection();
        $method = new \ReflectionMethod(\Typost_Font_Detection::class, 'render_content_for_detection');
        $method->setAccessible(true);
        $method->invoke($plugin, '<p>a</p>');
        $before = $this->hookState('render_block');

        $renders = 0;
        $this->duringRender = function () use (&$renders) {
            $renders++;
        };
        $method->invoke($plugin, '<p>a</p>');

        $this->assertSame(0, $renders);
        $this->assertSame($before, $this->hookState('render_block'));
    }
}

/**
 * The parts of core's WP_Hook that the detection render reads and changes.
 */
final class DetectionRenderFakeHook {

    /** @var array<int, array<string, array>> Priority => idx => entry, as in WP_Hook */
    public $callbacks = [];

    public function add($idx, $callback, $priority, $args) {
        $existed = isset($this->callbacks[$priority]);
        $this->callbacks[$priority][$idx] = ['function' => $callback, 'accepted_args' => $args];
        if (!$existed) {
            ksort($this->callbacks, SORT_NUMERIC);
        }
    }

    public function remove($idx, $priority) {
        if (!isset($this->callbacks[$priority][$idx])) {
            return false;
        }
        unset($this->callbacks[$priority][$idx]);
        if (!$this->callbacks[$priority]) {
            unset($this->callbacks[$priority]);
        }
        return true;
    }

    public function has($idx) {
        foreach ($this->callbacks as $priority => $bucket) {
            if (isset($bucket[$idx])) {
                return $priority;
            }
        }
        return false;
    }
}

/**
 * WP_Style_Engine::get_store() and the store methods the detection render uses.
 */
final class DetectionRenderFakeStyleEngine {

    /** @var array<string, DetectionRenderFakeStore> */
    public static $stores = [];

    public static function get_store($name) {
        if (!isset(self::$stores[$name])) {
            self::$stores[$name] = new DetectionRenderFakeStore();
        }
        return self::$stores[$name];
    }
}

final class DetectionRenderFakeStore {

    /** @var array<string, bool> */
    private $rules = [];

    public function get_all_rules() {
        return $this->rules;
    }

    public function add_rule($selector) {
        $this->rules[$selector] = true;
    }

    public function remove_rule($selector) {
        unset($this->rules[$selector]);
    }
}
