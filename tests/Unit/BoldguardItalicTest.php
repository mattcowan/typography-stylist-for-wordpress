<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

/**
 * Boldguard italic data (#466): which fonts have an italic face.
 *
 * The weight controls know a font's weights from available_weights; the
 * Font Style controls warn when italic is chosen in a font known to have no
 * italic face. The plugin knows the faces of uploaded kits (each parsed
 * face stores its style) and of WordPress Font Library fonts (fontStyle);
 * Adobe Fonts and manual fonts have no face data, so they are unknown
 * (null) and get no per-font warning. The editors receive the answer as
 * `has_italic` on each font entry of typostData, the way they receive
 * available_weights.
 */
class BoldguardItalicTest extends TestCase {

    protected function setUp(): void {
        parent::setUp();
        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }
    }

    private function sources() {
        return new \Typost_Font_Sources();
    }

    /**
     * @dataProvider face_lists
     */
    public function test_derive_has_italic_from_faces($faces, $expected) {
        $this->assertSame($expected, $this->sources()->derive_has_italic_from_faces($faces));
    }

    public function face_lists() {
        return array(
            'no faces: unknown'                         => array(array(), null),
            'upright faces only'                        => array(array(array('weight' => '400', 'style' => 'normal'), array('weight' => '700', 'style' => 'normal')), false),
            'an italic face (kit key)'                  => array(array(array('weight' => '400', 'style' => 'normal'), array('weight' => '400', 'style' => 'italic')), true),
            'an italic face (Font Library key)'         => array(array(array('fontWeight' => '400', 'fontStyle' => 'normal'), array('fontWeight' => '400', 'fontStyle' => 'Italic')), true),
            'an oblique face with an angle'             => array(array(array('style' => 'oblique 10deg')), true),
            'a face with no style is upright (CSS default)' => array(array(array('weight' => '400')), false),
            // A kit record can name an italic file as a second src of an
            // upright face. The browser loads the first src that works, so
            // the page never shows that file: the font has no italic face.
            'an italic file as a later src of an upright face' => array(array(array('weight' => '900', 'style' => 'normal', 'src' => "url('Black.otf') format('opentype'), url('BlackItalic.otf') format('opentype')")), false),
            'entries that are not faces are skipped'    => array(array('x', null, array('style' => 'normal')), false),
            'only entries that are not faces: unknown'  => array(array('x', 5), null),
        );
    }

    private function plugin($bridge = null) {
        $reflection = new \ReflectionClass(\Typost::class);
        $plugin = $reflection->newInstanceWithoutConstructor();
        if ($bridge) {
            $property = $reflection->getProperty('font_library_bridge');
            $property->setAccessible(true);
            $property->setValue($plugin, $bridge);
        }
        return $plugin;
    }

    public function test_an_uploaded_kit_reads_its_faces() {
        $kit = array('font_id' => 25, 'font_faces' => array(array('weight' => '400', 'style' => 'normal')));
        $this->assertFalse($this->plugin()->get_font_has_italic($kit));
        $kit['font_faces'][] = array('weight' => '400', 'style' => 'italic');
        $this->assertTrue($this->plugin()->get_font_has_italic($kit));
    }

    /**
     * PR #538 review: an uploaded kit registered in the Font Library can get
     * an italic face there, which the kit's own faces do not list. Those
     * Library faces count only when WordPress prints the kit's family
     * (activated in global styles, entry_faces_printed_by_wordpress()):
     * otherwise the plugin prints the kit's own faces, and the Library's
     * italic face never reaches the page (round 2).
     */
    public function test_a_registered_kit_reads_its_library_faces_only_when_wordpress_prints_them() {
        $bridge = new class {
            public function is_available() { return true; }
            // A live registration for every slug but 'gone'
            public function entry_has_live_registration(array $entry) { return !empty($entry['wp_slug']) && 'gone' !== $entry['wp_slug']; }
            // WordPress prints only the activated families
            public function entry_faces_printed_by_wordpress(array $entry) { return in_array($entry['wp_slug'], array('kit-italic', 'kit-upright'), true); }
            public function get_library_font_face_styles($slug) {
                return in_array($slug, array('kit-italic', 'kit-not-activated'), true) ? array(array('style' => 'normal'), array('style' => 'italic')) : array(array('style' => 'normal'));
            }
        };
        $plugin = $this->plugin($bridge);
        $upright = array(array('weight' => '400', 'style' => 'normal'));
        // Registered, activated, italic in the Library: true
        $this->assertTrue($plugin->get_font_has_italic(array('font_id' => 25, 'wp_slug' => 'kit-italic', 'font_faces' => $upright)));
        // Registered and activated, upright in both: false
        $this->assertFalse($plugin->get_font_has_italic(array('font_id' => 26, 'wp_slug' => 'kit-upright', 'font_faces' => $upright)));
        // Registered, not activated, italic in the Library: the kit's own answer
        $this->assertFalse($plugin->get_font_has_italic(array('font_id' => 28, 'wp_slug' => 'kit-not-activated', 'font_faces' => $upright)));
        // Round 3: WordPress prints the family, so the page gets only the
        // Library faces; the kit's own italic face is not on the page
        $italic_kit = array(array('weight' => '400', 'style' => 'normal'), array('weight' => '400', 'style' => 'italic'));
        $this->assertFalse($plugin->get_font_has_italic(array('font_id' => 29, 'wp_slug' => 'kit-upright', 'font_faces' => $italic_kit)));
        // Not printed by WordPress: the kit's own italic face counts
        $this->assertTrue($plugin->get_font_has_italic(array('font_id' => 30, 'wp_slug' => 'kit-not-activated', 'font_faces' => $italic_kit)));
        // No live registration: the kit's faces only
        $this->assertFalse($plugin->get_font_has_italic(array('font_id' => 27, 'wp_slug' => 'gone', 'font_faces' => $upright)));
    }

    public function test_an_adopted_library_font_reads_its_library_faces() {
        $bridge = new class {
            public function is_available() { return true; }
            public function get_library_font_face_styles($slug) {
                return 'with-italic' === $slug
                    ? array(array('style' => 'normal'), array('style' => 'italic'))
                    : ('upright' === $slug ? array(array('style' => 'normal')) : array());
            }
        };
        $plugin = $this->plugin($bridge);
        $this->assertTrue($plugin->get_font_has_italic(array('id' => 'wpl-with-italic', 'wp_slug' => 'with-italic', 'font_id' => 50)));
        $this->assertFalse($plugin->get_font_has_italic(array('id' => 'wpl-upright', 'wp_slug' => 'upright', 'font_id' => 51)));
        $this->assertNull($plugin->get_font_has_italic(array('id' => 'wpl-none', 'wp_slug' => 'none', 'font_id' => 52)));
    }

    /**
     * PR #538 review: when theme.json declares upright faces for a Library
     * slug and the Library holds an italic wp_font_face for it, the italic
     * face must count. Both sources are read.
     */
    public function test_library_faces_are_read_from_theme_json_and_the_face_posts_together() {
        if (!class_exists('WP_Theme_JSON_Resolver', false)) {
            eval('class WP_Theme_JSON_Resolver { public static $settings = array(); public static function get_merged_data() { return new WP_Theme_JSON_S466(); } }
                class WP_Theme_JSON_S466 { public function get_settings() { return WP_Theme_JSON_Resolver::$settings; } }');
        }
        if (!property_exists('WP_Theme_JSON_Resolver', 'settings')) {
            $this->markTestSkipped('Another WP_Theme_JSON_Resolver is loaded.');
        }
        Functions\when('sanitize_title')->alias(function ($value) {
            return strtolower(trim((string) $value));
        });
        Functions\when('post_type_exists')->justReturn(true);
        $face_posts = array(
            (object) array('ID' => 11, 'post_content' => json_encode(array('fontWeight' => '400', 'fontStyle' => 'normal'))),
            (object) array('ID' => 12, 'post_content' => json_encode(array('fontWeight' => '400', 'fontStyle' => 'italic'))),
        );
        Functions\when('get_posts')->alias(function ($args) use ($face_posts) {
            if ('wp_font_family' === $args['post_type']) {
                return array((object) array('ID' => 10, 'post_name' => 'inter'));
            }
            return 'wp_font_face' === $args['post_type'] ? $face_posts : array();
        });
        \WP_Theme_JSON_Resolver::$settings = array('typography' => array('fontFamilies' => array('theme' => array(
            array('slug' => 'inter', 'name' => 'Inter', 'fontFace' => array(array('fontWeight' => '400', 'fontStyle' => 'normal'))),
        ))));
        try {
            $sources = new \Typost_Font_Sources();
            $bridge = new \Typost_Font_Library_Bridge($sources);
            $this->assertTrue($sources->derive_has_italic_from_faces($bridge->get_library_font_face_styles('inter')));

            // All upright in both sources: still false
            $face_posts[1]->post_content = json_encode(array('fontWeight' => '700', 'fontStyle' => 'normal'));
            $this->assertFalse($sources->derive_has_italic_from_faces($bridge->get_library_font_face_styles('inter')));
        } finally {
            \WP_Theme_JSON_Resolver::$settings = array();
        }
    }

    public function test_adobe_and_manual_fonts_are_unknown() {
        $plugin = $this->plugin();
        $this->assertNull($plugin->get_font_has_italic(array('id' => 'adobe-abc-bookmania', 'font_family' => 'bookmania', 'kit_id' => 'adobe-abc', 'font_id' => 12)));
        $this->assertNull($plugin->get_font_has_italic(array('id' => 'manual-x', 'font_family' => 'Georgia', 'font_id' => 40)));
        $this->assertNull($plugin->get_font_has_italic('not an entry'));
    }

    public function test_the_editor_data_carries_has_italic_on_fonts_and_adopted_fonts() {
        $assets = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-assets.php');
        $this->assertStringContainsString("'fonts' => \$this->with_italic_flags(\$this->typost->get_custom_fonts())", $assets);
        $this->assertStringContainsString("'adoptedWpFonts' => \$this->with_italic_flags(\$this->typost->get_adopted_wp_fonts_by_slug())", $assets);
    }
}
