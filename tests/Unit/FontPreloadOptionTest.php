<?php
/**
 * The "Preload font files" option (#433).
 *
 * A checkbox on the Options tab, on by default, stored as '1' or '0' like
 * the other checkboxes. Off: no font preload and no Adobe Fonts preconnect
 * (FontPreloadTest). It is exported with the Options section, and every
 * save path (REST, the no-JavaScript form, import) writes it through
 * Typost_Admin_Options::sanitize().
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\ExportTestCase;

class FontPreloadOptionTest extends ExportTestCase {

    const NAME = 'typost_preload_fonts';

    protected function setUp(): void {
        parent::setUp();
        require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-preload.php';
        $this->registerSection($this->module());
    }

    public function test_the_option_is_a_checkbox_that_is_on_by_default() {
        $definitions = \Typost_Admin_Options::definitions($this->site);
        $this->assertArrayHasKey(self::NAME, $definitions);
        $this->assertSame('bool', $definitions[self::NAME]['type']);
        $this->assertTrue($definitions[self::NAME]['default']);
        $this->assertSame('Preload the font files that a page uses first', $definitions[self::NAME]['label']);
        // Directly after Adobe Fonts loading (the export preview lists them in this order)
        $names = array_keys($definitions);
        $this->assertSame(array_search(\Typost_Admin_Options::ADOBE_FONTS_LOADING, $names, true) + 1, array_search(self::NAME, $names, true));
        $this->assertSame(self::NAME, \Typost_Font_Preload::OPTION);
    }

    public function test_the_stored_value_is_1_or_0() {
        $this->assertSame('1', \Typost_Admin_Options::sanitize(self::NAME, true));
        $this->assertSame('0', \Typost_Admin_Options::sanitize(self::NAME, false));
        $this->assertSame('0', \Typost_Admin_Options::sanitize(self::NAME, 'false'));
        $definition = \Typost_Admin_Options::definitions($this->site)[self::NAME];
        // Never saved: on
        $this->assertSame('1', \Typost_Admin_Options::current(self::NAME, $definition));
        $this->options[self::NAME] = '0';
        $this->assertSame('0', \Typost_Admin_Options::current(self::NAME, $definition));
    }

    public function test_the_option_is_exported_with_its_value() {
        $this->options[self::NAME] = '0';
        $result = $this->exportWith($this->module(), array('sections' => array('options')));
        $file = json_decode($this->fileText($result['file']), true);
        $this->assertSame('0', $file['sections']['options'][self::NAME]);
    }

    /**
     * Every save path writes the option through the shared sanitizer and
     * clears the caches, the tab shows it on when never saved, and
     * uninstall removes it.
     */
    public function test_the_option_is_wired_through_every_save_path() {
        $main = file_get_contents(TYPOST_PLUGIN_DIR . '/typography-stylist.php');
        $rest = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-rest-controller.php');
        $page = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/admin-page.php');
        $js = file_get_contents(TYPOST_PLUGIN_DIR . '/assets/js/admin-page.js');
        $uninstall = file_get_contents(TYPOST_PLUGIN_DIR . '/uninstall.php');

        // REST: only when the client sent the value
        $this->assertMatchesRegularExpression(
            "/null !== \\\$request->get_param\('preload_fonts'\)\)\s*\{\s*update_option\('typost_preload_fonts', Typost_Admin_Options::sanitize\('typost_preload_fonts', \\\$request->get_param\('preload_fonts'\)\)\);/",
            $rest
        );
        // No-JavaScript form: in the list of checkboxes that the loop writes
        $this->assertStringContainsString("'typost_preload_fonts', // #433", $main);
        // The tab: a checkbox, on when never saved, with its description
        $this->assertStringContainsString('name="typost_preload_fonts"', $page);
        $this->assertStringContainsString("checked(get_option('typost_preload_fonts', true))", $page);
        $this->assertStringContainsString('aria-describedby="typost_preload_fonts_description"', $page);
        $this->assertStringContainsString('id="typost_preload_fonts_description"', $page);
        // The AJAX payload: null when the checkbox is not in the page
        $this->assertStringContainsString("preload_fonts: \$preloadFonts.length ? \$preloadFonts.is(':checked') : null,", $js);
        $this->assertStringContainsString("var \$preloadFonts = \$('#typost_preload_fonts');", $js);
        // Uninstall, after the Adobe Fonts loading option
        $this->assertStringContainsString("delete_option('typost_adobe_fonts_loading');\ndelete_option('typost_preload_fonts');", str_replace("\r\n", "\n", $uninstall));
    }
}
