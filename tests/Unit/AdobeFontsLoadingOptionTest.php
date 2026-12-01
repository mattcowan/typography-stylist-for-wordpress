<?php
/**
 * The "Adobe Fonts loading" option (#488).
 *
 * Two choices: "Wait for the font" ('wait', the default: every kit
 * stylesheet blocks the first paint, as before) and "Show text first"
 * ('swap'). It is not a checkbox, so Typost_Admin_Options has a choice
 * type for it, and every save path (REST, the no-JavaScript form, import)
 * accepts only the two values.
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\ExportTestCase;

class AdobeFontsLoadingOptionTest extends ExportTestCase {

    const NAME = 'typost_adobe_fonts_loading';

    protected function setUp(): void {
        parent::setUp();
        $this->registerSection($this->module());
    }

    private function file(array $options) {
        return json_encode(array(
            'format'   => 'typost-export',
            'version'  => 1,
            'plugin'   => '2.4.0',
            'exported' => '2026-12-01',
            'fonts'    => new \stdClass(),
            'sections' => array('options' => $options),
        ));
    }

    private function import($text, array $choices) {
        return (new \Typost_Export($this->site))->import(\Typost_Export::parse_file($text), $choices);
    }

    public function test_the_option_is_a_choice_with_two_values_and_waits_by_default() {
        $definitions = \Typost_Admin_Options::definitions($this->site);
        $this->assertArrayHasKey(self::NAME, $definitions);
        $definition = $definitions[self::NAME];
        $this->assertSame('choice', $definition['type']);
        $this->assertSame('wait', $definition['default']);
        $this->assertSame(array('wait', 'swap'), array_keys($definition['choices']));
        $this->assertSame('Adobe Fonts loading', $definition['label']);
    }

    public function test_the_option_follows_the_font_library_option() {
        // Shared list (#466 adds its own entry elsewhere): this entry sits
        // directly after the Font Library entry.
        $names = array_keys(\Typost_Admin_Options::definitions($this->site));
        $at = array_search('typost_auto_register_wp_fonts', $names, true);
        $this->assertSame(self::NAME, $names[$at + 1]);
        // Without the Font Library the option is still there.
        $this->site->library_available = false;
        $this->assertArrayHasKey(self::NAME, \Typost_Admin_Options::definitions($this->site));
    }

    public function test_only_the_two_values_are_stored() {
        $this->assertSame('wait', \Typost_Admin_Options::sanitize(self::NAME, 'wait'));
        $this->assertSame('swap', \Typost_Admin_Options::sanitize(self::NAME, 'swap'));
        foreach (array('block', 'auto', '', null, true, false, 1, '1', array('swap'), new \stdClass()) as $other) {
            $this->assertSame('wait', \Typost_Admin_Options::sanitize(self::NAME, $other), var_export($other, true));
        }
    }

    public function test_the_current_value_uses_the_default_and_drops_unknown_values() {
        $definition = \Typost_Admin_Options::definitions($this->site)[self::NAME];
        $this->assertSame('wait', \Typost_Admin_Options::current(self::NAME, $definition));
        $this->options[self::NAME] = 'swap';
        $this->assertSame('swap', \Typost_Admin_Options::current(self::NAME, $definition));
        $this->options[self::NAME] = 'fast';
        $this->assertSame('wait', \Typost_Admin_Options::current(self::NAME, $definition));
    }

    public function test_the_import_preview_shows_the_choice_labels() {
        $definition = \Typost_Admin_Options::definitions($this->site)[self::NAME];
        $this->assertSame('Wait for the font', \Typost_Admin_Options::display('wait', $definition));
        $this->assertSame('Show text first', \Typost_Admin_Options::display('swap', $definition));
    }

    public function test_the_option_is_exported_with_its_value() {
        $this->options[self::NAME] = 'swap';
        $result = $this->exportWith($this->module(), array('sections' => array('options')));
        $file = json_decode($this->fileText($result['file']), true);
        $this->assertSame('swap', $file['sections']['options'][self::NAME]);
    }

    public function test_import_stores_a_known_value() {
        $result = $this->import($this->file(array(self::NAME => 'swap')), array('sections' => array('options' => array(self::NAME => 'apply'))));
        $this->assertIsArray($result);
        $this->assertSame('swap', $this->options[self::NAME]);
    }

    public function test_import_turns_an_unknown_value_into_the_default() {
        $this->options[self::NAME] = 'swap';
        $result = $this->import($this->file(array(self::NAME => '<script>')), array('sections' => array('options' => array(self::NAME => 'apply'))));
        $this->assertIsArray($result);
        $this->assertSame('wait', $this->options[self::NAME]);
    }

    /**
     * Every save path writes the option through the shared sanitizer, and
     * uninstall removes it.
     */
    public function test_the_option_is_wired_through_every_save_path() {
        $main = file_get_contents(TYPOST_PLUGIN_DIR . '/typography-stylist.php');
        $rest = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-rest-controller.php');
        $page = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/admin-page.php');
        $js = file_get_contents(TYPOST_PLUGIN_DIR . '/assets/js/admin-page.js');
        $uninstall = file_get_contents(TYPOST_PLUGIN_DIR . '/uninstall.php');

        // REST: only when the client sent the value.
        $this->assertMatchesRegularExpression(
            "/null !== \\\$request->get_param\('adobe_fonts_loading'\)\)\s*\{\s*update_option\('typost_adobe_fonts_loading', Typost_Admin_Options::sanitize\('typost_adobe_fonts_loading', \\\$request->get_param\('adobe_fonts_loading'\)\)\);/",
            $rest
        );
        // No-JavaScript form: only when the form sent a choice.
        $this->assertMatchesRegularExpression(
            "/if \(isset\(\\\$_POST\['typost_adobe_fonts_loading'\]\)\)\s*\{\s*update_option\('typost_adobe_fonts_loading', Typost_Admin_Options::sanitize\('typost_adobe_fonts_loading', wp_unslash\(\\\$_POST\['typost_adobe_fonts_loading'\]\)\)\);/",
            $main
        );
        // The settings page: two radio buttons with the stored value checked,
        // and the AJAX payload sends the checked one (null when absent).
        $this->assertSame(2, preg_match_all('/type="radio"\s+name="typost_adobe_fonts_loading"/', $page));
        $this->assertStringContainsString("adobe_fonts_loading: \$form.find('input[name=\"typost_adobe_fonts_loading\"]:checked').val() || null,", $js);
        // Uninstall, directly after the font order (shared list).
        $this->assertStringContainsString("delete_option('typost_font_order');\ndelete_option('typost_adobe_fonts_loading');", str_replace("\r\n", "\n", $uninstall));
    }
}
