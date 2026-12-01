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

    public function test_the_rule_is_printed_on_the_frontend_and_in_the_editor_canvas() {
        $main = file_get_contents(TYPOST_PLUGIN_DIR . '/typography-stylist.php');
        $this->assertMatchesRegularExpression("/wp_add_inline_style\('typost-frontend', \\\$boldguard_css\)/", $main);
        $assets = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-assets.php');
        $this->assertMatchesRegularExpression("/\\\$boldguard_css = \\\$this->typost->get_boldguard_css\(true\);\s*if \('' !== \\\$boldguard_css\) \{\s*wp_add_inline_style\('typost-block-fonts', \\\$boldguard_css\);/", $assets);
    }

    public function test_is_boldguard_enabled_returns_a_real_boolean() {
        $method = new \ReflectionMethod(\Typost::class, 'is_boldguard_enabled');
        $source = implode('', array_slice(file(TYPOST_PLUGIN_DIR . '/typography-stylist.php'), $method->getStartLine() - 1, $method->getEndLine() - $method->getStartLine() + 1));
        $this->assertStringContainsString("(bool) get_option('typost_boldguard', true)", $source);
    }
}
