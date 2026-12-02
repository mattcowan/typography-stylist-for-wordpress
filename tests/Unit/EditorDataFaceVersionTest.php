<?php
/**
 * The cached editor data (typostData) follows a face saved on a Font Library
 * family (#466).
 *
 * The face handler rotates typost_font_face_version and, on purpose, does not
 * delete the per-user editor data transient (FontLibraryEditorDataInvalidationTest:
 * no wildcard delete per face). The data carries the version it was built
 * with, and a read with another version builds it again, so has_italic and
 * the derived weights of an adopted font follow the new face.
 *
 * @package Typography_Stylist
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;

class EditorDataFaceVersionTest extends TestCase {

    protected function setUp(): void {
        parent::setUp();
        if (!class_exists('Typost', false)) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        }
    }

    public function test_data_built_with_the_current_version_is_used() {
        $this->assertTrue(\Typost_Assets::editor_data_is_current(array('fontFaceVersion' => 'v1', 'fonts' => array()), 'v1'));
    }

    public function test_data_from_another_face_version_is_built_again() {
        $this->assertFalse(\Typost_Assets::editor_data_is_current(array('fontFaceVersion' => 'v1'), 'v2'));
    }

    public function test_data_cached_before_this_check_is_built_again() {
        // A transient from before 2.4.0 has no version in it
        $this->assertFalse(\Typost_Assets::editor_data_is_current(array('fonts' => array()), '0'));
    }

    public function test_a_value_that_is_not_editor_data_is_built_again() {
        $this->assertFalse(\Typost_Assets::editor_data_is_current('corrupt', '0'));
        $this->assertFalse(\Typost_Assets::editor_data_is_current(null, '0'));
    }

    public function test_the_default_version_compares_as_text() {
        // get_option('typost_font_face_version', '0') on a site with no face save yet
        $this->assertTrue(\Typost_Assets::editor_data_is_current(array('fontFaceVersion' => '0'), '0'));
    }

    public function test_the_editor_reads_and_writes_the_version_and_does_not_localize_it() {
        $source = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-assets.php');
        $start = strpos($source, 'public function enqueue_block_editor_assets(');
        $end = strpos($source, 'public static function editor_data_is_current(');
        $this->assertNotFalse($start);
        $this->assertNotFalse($end);
        $body = substr($source, $start, $end - $start);

        $this->assertStringContainsString("get_option('typost_font_face_version', '0')", $body);
        $this->assertStringContainsString('self::editor_data_is_current($localized_data, $face_version)', $body);
        $this->assertStringContainsString("'fontFaceVersion' => \$face_version", $body);
        // Removed before wp_localize_script(): typostData does not carry it
        $unset = strpos($body, "unset(\$localized_data['fontFaceVersion'])");
        $localize = strpos($body, "wp_localize_script('typost-block-editor', 'typostData'");
        $this->assertNotFalse($unset);
        $this->assertNotFalse($localize);
        $this->assertLessThan($localize, $unset);
    }
}
