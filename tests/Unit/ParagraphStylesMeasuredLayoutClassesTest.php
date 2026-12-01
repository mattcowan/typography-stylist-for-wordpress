<?php
/**
 * Tests for Typost_Paragraph_Styles::measured_layout_classes() (#488).
 *
 * A style with a First Letter Hang marks its text as measured with its
 * font, so core's "Show text first" keeps that font's Adobe Fonts kit
 * blocking the first paint.
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

class ParagraphStylesMeasuredLayoutClassesTest extends TestCase {

    private $styles = array(
        array('id' => 2, 'name' => 'Swash initial', 'properties' => array('fontId' => 1, 'initialHang' => 0.12)),
        array('id' => 5, 'name' => 'Body', 'properties' => array('fontId' => 40)),
        array('id' => 6, 'name' => 'Child of swash', 'basedOn' => 2, 'properties' => array('fontId' => 41)),
        array('id' => 9, 'legacyId' => 'ps_1709312345_123', 'name' => 'Migrated', 'properties' => array('initialHang' => '0.2')),
        array('id' => 10, 'name' => 'Hang too small', 'properties' => array('initialHang' => 0.0001)),
    );

    private function module() {
        static $loaded = false;
        if (!defined('HOUR_IN_SECONDS')) {
            define('HOUR_IN_SECONDS', 3600);
        }
        if (!$loaded) {
            Functions\when('plugin_dir_path')->justReturn(TYPOST_PLUGIN_DIR . '/paragraph-styles/');
            Functions\when('plugin_dir_url')->justReturn('http://localhost/paragraph-styles/');
            require_once TYPOST_PLUGIN_DIR . '/paragraph-styles/paragraph-styles.php';
            $loaded = true;
        }
        Functions\when('get_transient')->justReturn(false);
        Functions\when('set_transient')->justReturn(true);
        Functions\when('get_option')->justReturn($this->styles);
        return (new \ReflectionClass(\Typost_Paragraph_Styles::class))->newInstanceWithoutConstructor();
    }

    public function test_a_style_with_a_hang_adds_its_class() {
        $classes = $this->module()->measured_layout_classes(array('typost-fit'), '<p class="typost-styled typost-ps-2">Once</p><p class="typost-ps-5">Body</p>');
        $this->assertSame(array('typost-fit', 'typost-ps-2'), $classes);
    }

    public function test_a_hang_inherited_from_the_parent_style_counts() {
        $this->assertSame(array('typost-ps-6'), $this->module()->measured_layout_classes(array(), '<h2 class="typost-ps-6">Title</h2>'));
    }

    public function test_a_legacy_style_adds_both_class_forms() {
        $classes = $this->module()->measured_layout_classes(array(), '<p class="typost-ps-ps_1709312345_123">Old</p>');
        $this->assertSame(array('typost-ps-9', 'typost-ps-ps_1709312345_123'), $classes);
    }

    public function test_styles_without_a_hang_and_content_without_styles_add_nothing() {
        $module = $this->module();
        $this->assertSame(array(), $module->measured_layout_classes(array(), '<p class="typost-ps-5 typost-ps-10">Body</p>'));
        $this->assertSame(array('typost-fit'), $module->measured_layout_classes(array('typost-fit'), '<p>No style</p>'));
        $this->assertSame(array(), $module->measured_layout_classes('not an array', '<p>No style</p>'));
    }
}
