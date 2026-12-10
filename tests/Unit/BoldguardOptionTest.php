<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

/**
 * Tests for the `typost_boldguard` option (Boldguard, #466).
 *
 * When the option is on, the plugin stops the browser from drawing a fake
 * bold or italic for the text it styles, and the weight controls warn about
 * a weight the font has no face for. It is on for a new install and for a
 * site that never saved it. The editor receives it as the boolean
 * typostData.boldguard, never as a stringified '0'.
 */
class BoldguardOptionTest extends TestCase {

    /** @var array Simulated wp_options storage */
    private $options;

    protected function setUp(): void {
        parent::setUp();

        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }

        $this->options = [];
        $options = &$this->options;

        Functions\when('get_option')->alias(function ($key, $default = false) use (&$options) {
            return array_key_exists($key, $options) ? $options[$key] : $default;
        });
    }

    private function enabled() {
        $reflection = new \ReflectionClass(\Typost::class);
        return $reflection->newInstanceWithoutConstructor()->is_boldguard_enabled();
    }

    public function test_on_when_the_option_was_never_saved() {
        $this->assertTrue($this->enabled());
    }

    public function test_on_when_the_option_is_on() {
        $this->options['typost_boldguard'] = '1';
        $this->assertTrue($this->enabled());
    }

    public function test_off_when_the_option_is_off() {
        // Stored as '0' by every save path: must not read as on
        $this->options['typost_boldguard'] = '0';
        $this->assertFalse($this->enabled());
    }

    public function test_the_definition_is_a_checkbox_that_is_on_by_default() {
        $definitions = \Typost_Admin_Options::definitions();
        $this->assertArrayHasKey('typost_boldguard', $definitions);
        $this->assertSame('bool', $definitions['typost_boldguard']['type']);
        $this->assertTrue($definitions['typost_boldguard']['default']);
        // Placed directly after the #248 option (the export preview lists them in this order)
        $keys = array_keys($definitions);
        $this->assertSame(array_search('typost_new_font_sizes_px', $keys, true) + 1, array_search('typost_boldguard', $keys, true));
    }

    /**
     * Both save paths write the option, the editor data carries it as a
     * boolean, the tab shows it on when never saved, and uninstall removes it.
     */
    public function test_option_is_wired_through_the_save_paths() {
        $main = file_get_contents(TYPOST_PLUGIN_DIR . '/typography-stylist.php');
        $rest = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-rest-controller.php');

        // REST save: only when the client sent the value
        $this->assertMatchesRegularExpression(
            "/null !== \\\$request->get_param\('boldguard'\)\)\s*\{\s*update_option\('typost_boldguard'/",
            $rest
        );
        // No-JS POST fallback: listed with the checkboxes that the loop
        // writes through the shared sanitizer
        $this->assertStringContainsString("'typost_boldguard', // #466", $main);

        $assets = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-assets.php');
        $this->assertStringContainsString("'boldguard' => \$this->typost->is_boldguard_enabled()", $assets);

        $admin_js = file_get_contents(TYPOST_PLUGIN_DIR . '/assets/js/admin-page.js');
        $this->assertStringContainsString('boldguard: $boldguard.length ? $boldguard.is(\':checked\') : null', $admin_js);

        $uninstall = file_get_contents(TYPOST_PLUGIN_DIR . '/uninstall.php');
        $this->assertStringContainsString("delete_option('typost_boldguard');", $uninstall);

        $template = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/admin-page.php');
        $this->assertStringContainsString('name="typost_boldguard"', $template);
        $this->assertStringContainsString("checked(get_option('typost_boldguard', true))", $template);
        $this->assertStringContainsString('aria-describedby="typost_boldguard_description"', $template);
    }

    private function css($with_block_wrapper) {
        $reflection = new \ReflectionClass(\Typost::class);
        return $reflection->newInstanceWithoutConstructor()->get_boldguard_css($with_block_wrapper);
    }

    public function test_the_printed_rule_covers_inline_spans_and_in_the_editor_the_block() {
        $this->options['typost_boldguard'] = '1';
        // Frontend: the block wrapper gets the declarations at render time
        $this->assertSame('.typost-styled{font-synthesis-weight:none;font-synthesis-style:none}', $this->css(false));
        // Editor canvas: no render_block there, so the rule covers the block too
        $this->assertSame('.wp-block-typost,.typost-styled{font-synthesis-weight:none;font-synthesis-style:none}', $this->css(true));
        // The longhands only: the shorthand would reset font-synthesis-small-caps (Case)
        $this->assertStringNotContainsString('font-synthesis:', $this->css(true));
    }

    public function test_no_rule_when_boldguard_is_off() {
        $this->options['typost_boldguard'] = '0';
        $this->assertSame('', $this->css(false));
        $this->assertSame('', $this->css(true));
    }

    /**
     * The span rule must not depend on the font loading guard (PR #538
     * review): a template span with only letter spacing names no font, so
     * on a page whose content has no styling enqueue_frontend_assets()
     * returns before it enqueues the font CSS, and the span still needs the
     * rule. This runs that early return: an archive page with nothing
     * detected.
     */
    private function enqueueOnAnUnstyledArchivePage() {
        $calls = array();
        foreach (array('wp_register_style', 'wp_enqueue_style', 'wp_add_inline_style') as $function) {
            Functions\when($function)->alias(function () use (&$calls, $function) {
                $calls[] = array_merge(array($function), func_get_args());
                return true;
            });
        }
        Functions\when('is_singular')->justReturn(false);
        Functions\when('apply_filters')->returnArg(2);
        $reflection = new \ReflectionClass(\Typost::class);
        $plugin = $reflection->newInstanceWithoutConstructor();
        $property = $reflection->getProperty('forced_font_ids');
        $property->setAccessible(true);
        $property->setValue($plugin, array());
        // The detection state lives in the font detection service (#378)
        $accessor = $reflection->getMethod('font_detection');
        $accessor->setAccessible(true);
        $detection = $accessor->invoke($plugin);
        foreach (array('fonts_detected' => true, 'has_styled_content' => false, 'detected_fonts' => array()) as $name => $value) {
            $property = new \ReflectionProperty(\Typost_Font_Detection::class, $name);
            $property->setAccessible(true);
            $property->setValue($detection, $value);
        }
        $plugin->enqueue_frontend_assets();
        return $calls;
    }

    public function test_the_span_rule_is_printed_on_a_page_the_font_guard_skips() {
        $this->options['typost_boldguard'] = '1';
        $calls = $this->enqueueOnAnUnstyledArchivePage();
        $inline = array_values(array_filter($calls, function ($call) {
            return 'wp_add_inline_style' === $call[0];
        }));
        $this->assertCount(1, $inline);
        $this->assertSame('.typost-styled{font-synthesis-weight:none;font-synthesis-style:none}', $inline[0][2]);
        $this->assertSame('typost-boldguard', $inline[0][1]);
        // The guard still returned: no font CSS
        $this->assertNotContains(array('wp_enqueue_style', 'typost-frontend'), array_map(function ($call) {
            return array_slice($call, 0, 2);
        }, $calls));
    }

    public function test_no_span_rule_and_no_handle_when_boldguard_is_off() {
        $this->options['typost_boldguard'] = '0';
        $this->assertSame(array(), $this->enqueueOnAnUnstyledArchivePage());
    }

    public function test_the_rule_is_printed_on_the_frontend_and_in_the_editor_canvas() {
        // The frontend enqueue lives in the font detection service (#378)
        $detection = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-font-detection.php');
        $this->assertMatchesRegularExpression("/wp_add_inline_style\('typost-boldguard', \\\$boldguard_css\)/", $detection);
        $assets = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-assets.php');
        $this->assertMatchesRegularExpression("/\\\$boldguard_css = \\\$this->typost->get_boldguard_css\(true\);\s*if \('' !== \\\$boldguard_css\) \{\s*wp_add_inline_style\('typost-block-fonts', \\\$boldguard_css\);/", $assets);
    }

    public function test_is_boldguard_enabled_returns_a_real_boolean() {
        $method = new \ReflectionMethod(\Typost::class, 'is_boldguard_enabled');
        $source = implode('', array_slice(file(TYPOST_PLUGIN_DIR . '/typography-stylist.php'), $method->getStartLine() - 1, $method->getEndLine() - $method->getStartLine() + 1));
        $this->assertStringContainsString("(bool) get_option('typost_boldguard', true)", $source);
    }
}
