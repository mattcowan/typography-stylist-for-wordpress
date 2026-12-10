<?php
/**
 * The write routes for uploaded fonts need manage_options, as the Custom
 * Fonts tab of the settings page does. Since 2.4.1 the font replacement
 * write routes need it too: replacements are made on the settings page.
 * The Adobe Fonts write routes keep upload_files, the manual font routes
 * keep edit_posts, and the read routes keep check_permissions().
 *
 * The routes are captured from register_rest_route(); no REST server runs.
 *
 * @package Typography_Stylist
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

class UploadedFontRoutesCapabilityTest extends TestCase {

    /** @var string[] Capabilities of the current user */
    private $caps = array();

    /** @var array "METHOD /route" => permission callback */
    private $callbacks = array();

    protected function setUp(): void {
        parent::setUp();
        require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-rest-controller.php';

        $this->caps      = array();
        $this->callbacks = array();
        $caps            = &$this->caps;
        $callbacks       = &$this->callbacks;

        Functions\when('current_user_can')->alias(function ($cap) use (&$caps) {
            return in_array($cap, $caps, true);
        });
        Functions\when('register_rest_route')->alias(function ($namespace, $route, $args) use (&$callbacks) {
            $callbacks[$args['methods'] . ' ' . $route] = $args['permission_callback'];
            return true;
        });

        // Only export() is called on the plugin instance while routes register.
        $typost = new class {
            public function export() {
                return new class {
                    public function register_rest_routes() {}
                };
            }
        };
        (new \Typost_Rest_Controller($typost))->register_rest_routes();
    }

    /** @return string[] The uploaded-font write routes */
    private function uploadedFontWrites() {
        return array(
            'POST /fonts',
            'DELETE /fonts/(?P<id>[a-zA-Z0-9_-]+)',
            'PATCH /fonts/(?P<id>[a-zA-Z0-9_-]+)/fallback',
            'PATCH /fonts/(?P<id>[a-zA-Z0-9_-]+)/load-on-all-pages',
            'POST /fonts/detect-weights/bulk',
        );
    }

    /** @return string[] The Adobe Fonts write routes */
    private function adobeFontWrites() {
        return array(
            'POST /adobe-fonts',
            'DELETE /adobe-fonts/(?P<id>[a-zA-Z0-9_-]+)',
            'PATCH /adobe-fonts/(?P<id>[a-zA-Z0-9_-]+)/fallback',
            'PATCH /adobe-fonts/(?P<id>[a-zA-Z0-9_-]+)/load-on-all-pages',
        );
    }

    private function allowed($key) {
        $this->assertArrayHasKey($key, $this->callbacks, "Route $key must be registered");
        return call_user_func($this->callbacks[$key]) === true;
    }

    public function test_an_author_cannot_write_uploaded_fonts() {
        // An Author and an Editor have upload_files, not manage_options
        $this->caps = array('edit_posts', 'upload_files');
        foreach ($this->uploadedFontWrites() as $key) {
            $this->assertFalse($this->allowed($key), "$key must refuse a user without manage_options");
        }
    }

    public function test_an_administrator_can_write_uploaded_fonts() {
        $this->caps = array('edit_posts', 'upload_files', 'manage_options');
        foreach ($this->uploadedFontWrites() as $key) {
            $this->assertTrue($this->allowed($key), "$key must allow manage_options");
        }
    }

    public function test_manage_options_alone_is_enough() {
        $this->caps = array('manage_options');
        foreach ($this->uploadedFontWrites() as $key) {
            $this->assertTrue($this->allowed($key), "$key needs manage_options only");
        }
    }

    public function test_adobe_fonts_writes_keep_upload_files() {
        $this->caps = array('edit_posts', 'upload_files');
        foreach ($this->adobeFontWrites() as $key) {
            $this->assertTrue($this->allowed($key), "$key must allow upload_files");
        }
        $this->caps = array('edit_posts');
        foreach ($this->adobeFontWrites() as $key) {
            $this->assertFalse($this->allowed($key), "$key must refuse a user without upload_files");
        }
    }

    public function test_reading_the_features_of_an_uploaded_font_needs_manage_options() {
        // #428: the route reads the font's files on the server.
        $key = 'GET /fonts/(?P<id>[a-zA-Z0-9_-]+)/features';
        $this->caps = array('edit_posts', 'upload_files');
        $this->assertFalse($this->allowed($key), "$key must refuse a user without manage_options");
        $this->caps = array('manage_options');
        $this->assertTrue($this->allowed($key), "$key must allow manage_options");
    }

    public function test_the_settings_of_every_font_keep_check_permissions() {
        // Feature visibility and font order apply to every font, uploaded or
        // not, and handle no font file: they keep check_permissions() (edit_posts)
        foreach (array('POST /font-feature-visibility/(?P<font_id>\d+)', 'POST /font-order') as $key) {
            $this->assertArrayHasKey($key, $this->callbacks, "Route $key must be registered");
            $callback = $this->callbacks[$key];
            $this->assertIsArray($callback, "$key must use the plugin's check_permissions()");
            $this->assertSame('check_permissions', $callback[1], "$key must use the plugin's check_permissions()");
        }
    }

    /** @return string[] The font replacement write routes */
    private function fontReplacementWrites() {
        return array(
            'POST /font-replacements',
            'PATCH /font-replacements/(?P<id>\d+)',
            'DELETE /font-replacements/(?P<id>\d+)',
        );
    }

    public function test_font_replacement_writes_need_manage_options() {
        // A replacement applies on every page of the site, and the settings
        // page is the only place that makes one (2.4.1)
        $this->caps = array('edit_posts', 'upload_files', 'edit_others_posts', 'publish_posts');
        foreach ($this->fontReplacementWrites() as $key) {
            $this->assertFalse($this->allowed($key), "$key must refuse a user without manage_options");
        }
        $this->caps = array('manage_options');
        foreach ($this->fontReplacementWrites() as $key) {
            $this->assertTrue($this->allowed($key), "$key must allow manage_options");
        }
    }

    public function test_font_replacement_reads_keep_check_permissions() {
        foreach (array('GET /font-replacements', 'GET /font-replacements/orphans') as $key) {
            $this->assertArrayHasKey($key, $this->callbacks, "Route $key must be registered");
            $callback = $this->callbacks[$key];
            $this->assertIsArray($callback, "$key must use the plugin's check_permissions()");
            $this->assertSame('check_permissions', $callback[1], "$key must use the plugin's check_permissions()");
        }
    }

    public function test_manual_font_writes_keep_edit_posts() {
        $this->caps = array('edit_posts');
        $this->assertTrue($this->allowed('POST /manual-fonts'));
        $this->assertTrue($this->allowed('DELETE /manual-fonts/(?P<id>[a-zA-Z0-9_-]+)'));
        $this->assertTrue($this->allowed('PATCH /manual-fonts/(?P<id>[a-zA-Z0-9_-]+)'));
    }
}
