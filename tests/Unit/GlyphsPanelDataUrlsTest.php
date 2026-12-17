<?php
/**
 * #603: the Glyphs Panel loads opentype.js, wawoff2, its parse worker and
 * metadata.js through a script tag, new Worker() or importScripts(), so
 * WordPress adds no version to their URLs. get_glyphs_panel_data() adds
 * ?ver=TYPOST_GP_VERSION to each, so a browser does not keep a cached old
 * file after an update.
 *
 * @package Typography_Stylist
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

class GlyphsPanelDataUrlsTest extends TestCase {

    protected function setUp(): void {
        parent::setUp();
        Functions\when('get_option')->alias(function ($key, $default = false) {
            return $default;
        });
        // Same contract as core: returns the URL with the argument added.
        Functions\when('add_query_arg')->alias(function ($key, $value, $url) {
            return $url . (strpos($url, '?') === false ? '?' : '&') . $key . '=' . $value;
        });
    }

    private function panel_data() {
        if (!class_exists('Typost_Glyphs_Panel')) {
            if (!defined('HOUR_IN_SECONDS')) {
                define('HOUR_IN_SECONDS', 3600);
            }
            Functions\when('plugin_dir_path')->alias(function ($file) {
                return dirname($file) . '/';
            });
            Functions\when('plugin_dir_url')->justReturn('http://localhost/module/');
            require_once TYPOST_PLUGIN_DIR . '/glyphs-panel/glyphs-panel.php';
        }
        $panel  = (new \ReflectionClass('Typost_Glyphs_Panel'))->newInstanceWithoutConstructor();
        $method = new \ReflectionMethod($panel, 'get_glyphs_panel_data');
        $method->setAccessible(true);
        return $method->invoke($panel);
    }

    /**
     * Every script URL in the data, by key path ("vendorUrls.opentype").
     *
     * @param array  $data   Data or a nested part of it.
     * @param string $prefix Key path so far.
     * @return string[] Key path => URL.
     */
    private function script_urls(array $data, $prefix = '') {
        $urls = array();
        foreach ($data as $key => $value) {
            $path = $prefix === '' ? (string) $key : $prefix . '.' . $key;
            if (is_array($value)) {
                $urls += $this->script_urls($value, $path);
            } elseif (is_string($value) && preg_match('/\.js(\?|$)/', $value)) {
                $urls[$path] = $value;
            }
        }
        return $urls;
    }

    public function test_the_four_files_that_wordpress_does_not_enqueue_carry_the_module_version() {
        $data   = $this->panel_data();
        $suffix = '?ver=' . TYPOST_GP_VERSION;

        $this->assertSame(TYPOST_GP_PLUGIN_URL . 'assets/js/vendor/opentype.min.js' . $suffix, $data['vendorUrls']['opentype']);
        $this->assertSame(TYPOST_GP_PLUGIN_URL . 'assets/js/vendor/wawoff2/decompress_binding.js' . $suffix, $data['vendorUrls']['wawoff2']);
        $this->assertSame(TYPOST_GP_PLUGIN_URL . 'assets/js/lib/parse-worker.js' . $suffix, $data['workerUrl']);
        $this->assertSame(TYPOST_GP_PLUGIN_URL . 'assets/js/lib/metadata.js' . $suffix, $data['metadataUrl']);
    }

    public function test_no_script_url_in_the_data_is_left_without_a_version() {
        $urls = $this->script_urls($this->panel_data());

        $this->assertCount(4, $urls, 'A new script URL in the data needs ?ver= too; then update this count');
        foreach ($urls as $path => $url) {
            $this->assertStringEndsWith('ver=' . TYPOST_GP_VERSION, $url, "$path has no version");
        }
    }
}
