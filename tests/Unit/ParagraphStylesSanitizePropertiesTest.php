<?php
/**
 * Tests for Typost_Paragraph_Styles::sanitize_properties() (PS-3, PS-8).
 *
 * The sanitizer is private and sits behind both REST write handlers, so it
 * is exercised directly through reflection.
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

class ParagraphStylesSanitizePropertiesTest extends TestCase {

    private function sanitize(array $raw, $keep_empty = false) {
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
        // As _sanitize_text_fields(): an array or object is '', the rest is
        // cast to a string (true is '1')
        Functions\when('sanitize_text_field')->alias(function ($v) {
            return (is_array($v) || is_object($v)) ? '' : (string) $v;
        });
        Functions\when('sanitize_key')->returnArg();
        Functions\when('absint')->alias(function ($v) { return abs((int) $v); });

        $reflection = new \ReflectionClass(\Typost_Paragraph_Styles::class);
        $instance   = $reflection->newInstanceWithoutConstructor();
        $method     = $reflection->getMethod('sanitize_properties');
        $method->setAccessible(true);

        return $method->invoke($instance, $raw, $keep_empty);
    }

    public function test_fixed_size_style_drops_the_responsive_trio() {
        $clean = $this->sanitize([
            'fontSize'          => '16',
            'fontSizeMin'       => 16,
            'fontSizePreferred' => 32,
            'fontSizeMax'       => 64,
            'fontWeight'        => '400',
        ]);

        $this->assertSame('16', $clean['fontSize']);
        $this->assertArrayNotHasKey('fontSizeMin', $clean);
        $this->assertArrayNotHasKey('fontSizePreferred', $clean);
        $this->assertArrayNotHasKey('fontSizeMax', $clean);
    }

    public function test_style_without_a_size_drops_the_trio() {
        $clean = $this->sanitize([
            'fontSizeMin'       => 16,
            'fontSizePreferred' => 32,
            'fontSizeMax'       => 64,
        ]);

        $this->assertSame([], $clean);
    }

    public function test_responsive_and_fit_keep_the_trio() {
        foreach (['responsive', 'fit'] as $mode) {
            $clean = $this->sanitize([
                'fontSize'          => $mode,
                'fontSizeMin'       => '16',
                'fontSizePreferred' => '32',
                'fontSizeMax'       => '64',
                'fitMaxSize'        => '120',
            ]);

            $this->assertSame(16, $clean['fontSizeMin'], $mode);
            $this->assertSame(32, $clean['fontSizePreferred'], $mode);
            $this->assertSame(64, $clean['fontSizeMax'], $mode);
            $this->assertSame(120, $clean['fitMaxSize'], $mode);
        }
    }

    public function test_line_height_is_rounded_to_three_decimals() {
        // 0.1 + 0.2 is not 0.3 in PHP either; the literal 1.6000000000000001 is
        // bit-identical to 1.6 and would witness nothing.
        $this->assertNotSame(0.3, 0.1 + 0.2);
        $this->assertSame(0.3, $this->sanitize(['lineHeight' => 0.1 + 0.2])['lineHeight']);
        // Exact half-steps round away from zero, matching the JS roundLineHeight()
        $this->assertSame(1.001, $this->sanitize(['lineHeight' => '1.0005'])['lineHeight']);
        $this->assertSame(1.235, $this->sanitize(['lineHeight' => '1.23456'])['lineHeight']);
        $this->assertSame(1.5, $this->sanitize(['lineHeight' => '1.5'])['lineHeight']);
    }

    public function test_initial_hang_is_normalized_like_the_js_twins() {
        // Same cases as normalizeHang() in core utils.js and ps-utils.js
        $this->assertSame(0.12, $this->sanitize(['initialHang' => '0.12'])['initialHang']);
        $this->assertSame(0.124, $this->sanitize(['initialHang' => 0.1235])['initialHang']);
        $this->assertSame(1.0, $this->sanitize(['initialHang' => 5])['initialHang']);
        $this->assertSame(0.001, $this->sanitize(['initialHang' => 0.0005])['initialHang']);
        // Trailing whitespace is accepted on PHP 7.4 too, like PHP 8 and the JS twins
        $this->assertSame(0.15, $this->sanitize(['initialHang' => ' 0.15 '])['initialHang']);
    }

    public function test_no_hang_is_never_stored() {
        foreach (['', 0, '0', -0.2, 'abc', '0x1A', 0.0004, true, null, '1e999'] as $raw) {
            $this->assertArrayNotHasKey('initialHang', $this->sanitize(['initialHang' => $raw]), var_export($raw, true));
        }
    }

    public function test_case_is_whitelisted_and_default_is_never_stored() {
        $this->assertSame('uppercase', $this->sanitize(['textCase' => 'uppercase'])['textCase']);
        $this->assertArrayNotHasKey('textCase', $this->sanitize(['textCase' => '']));
        $this->assertArrayNotHasKey('textCase', $this->sanitize(['textCase' => 'uppercase; color: red']));
        $this->assertArrayNotHasKey('textCase', $this->sanitize(['textCase' => ['uppercase']]));
    }

    public function test_fake_small_caps_is_stored_only_when_off_for_small_caps() {
        $off = $this->sanitize(['textCase' => 'small-caps', 'fakeSmallCaps' => false]);
        $this->assertFalse($off['fakeSmallCaps']);
        $this->assertFalse($this->sanitize(['textCase' => 'all-small-caps', 'fakeSmallCaps' => 'false'])['fakeSmallCaps']);
        $this->assertArrayNotHasKey('fakeSmallCaps', $this->sanitize(['textCase' => 'small-caps', 'fakeSmallCaps' => true]));
        $this->assertArrayNotHasKey('fakeSmallCaps', $this->sanitize(['textCase' => 'uppercase', 'fakeSmallCaps' => false]));
        $this->assertArrayNotHasKey('fakeSmallCaps', $this->sanitize(['fakeSmallCaps' => false]));
    }

    /**
     * #387: a weight is stored as the CSS generators write it, so PHP,
     * buildStyleCssBlock() and resolveParagraphStyleFontWeight() read the
     * same value.
     */
    public function test_font_weight_is_stored_as_the_generators_write_it() {
        $kept = [
            '700'     => '700',
            '1'       => '1',
            '1000'    => '1000',
            '1e3'     => '1000',
            '450.7'   => '450',
            'normal'  => 'normal',
            'bold'    => 'bold',
            'lighter' => 'lighter',
            'bolder'  => 'bolder',
        ];
        foreach ($kept as $raw => $stored) {
            $this->assertSame($stored, $this->sanitize(['fontWeight' => (string) $raw])['fontWeight'], (string) $raw);
        }
        // A JSON number is stored as text, as before
        $this->assertSame('700', $this->sanitize(['fontWeight' => 700])['fontWeight']);
        // '' unsets an inherited weight (#200) and is kept, as before
        $this->assertSame('', $this->sanitize(['fontWeight' => ''])['fontWeight']);
        $this->assertSame('', $this->sanitize(['fontWeight' => ''], true)['fontWeight']);
    }

    public function test_a_weight_the_generators_read_differently_is_not_stored() {
        foreach (['0x1A', 'BOLD', 'Bold', 'heavy', '1001', '0', '0.5', '-400', 'bold; color: red'] as $raw) {
            $this->assertArrayNotHasKey('fontWeight', $this->sanitize(['fontWeight' => $raw]), var_export($raw, true));
        }
        // sanitize_text_field() makes a JSON true '1' (a weight both
        // generators write) and an array '' (an unset weight)
        $this->assertSame('1', $this->sanitize(['fontWeight' => true])['fontWeight']);
        $this->assertSame('', $this->sanitize(['fontWeight' => []])['fontWeight']);
    }

    public function test_fixed_font_size_is_stored_only_as_a_positive_decimal_number() {
        foreach (['16', '18.75', '.5', '1000000', 'inherit', 'responsive', 'fit', ''] as $raw) {
            $this->assertSame($raw, $this->sanitize(['fontSize' => $raw])['fontSize'], $raw);
        }
        foreach (['0x1A', '1e+25', '1e3', '1e-7', '0', '0.0', '-16', '+16', '16px', '1rem', 'abc', '1000001', '99999999999999999999', 'Infinity', 'NaN', 'INHERIT'] as $raw) {
            $this->assertArrayNotHasKey('fontSize', $this->sanitize(['fontSize' => $raw]), var_export($raw, true));
        }
        // sanitize_text_field() makes a JSON true '1' (1 px) and an array ''
        $this->assertSame('1', $this->sanitize(['fontSize' => true])['fontSize']);
        $this->assertSame('', $this->sanitize(['fontSize' => []])['fontSize']);
    }

    public function test_letter_spacing_is_held_to_a_range() {
        $cases = [
            [50, 50],
            [-25, -25],
            ['50px', 50],
            ['12.9', 12],
            ['-12.9', -12],
            ['abc', 0],
            [10000, 10000],
            [-10000, -10000],
            [10001, 10000],
            [-10001, -10000],
            ['1e20', 10000],
            [1e20, 10000],
            // intval() of this float wraps to a negative number
            [1e19, 10000],
            [-1e20, -10000],
        ];
        foreach ($cases as $case) {
            $this->assertSame($case[1], $this->sanitize(['letterSpacing' => $case[0]])['letterSpacing'], var_export($case[0], true));
        }
    }

    public function test_word_spacing_keeps_the_sign_of_a_huge_number() {
        // intval(1e19) wraps to a negative number, which the range used to
        // turn into -500 (#387)
        $this->assertSame(1000, $this->sanitize(['wordSpacing' => 1e19])['wordSpacing']);
        $this->assertSame(-500, $this->sanitize(['wordSpacing' => -1e19])['wordSpacing']);
        $this->assertSame(100, $this->sanitize(['wordSpacing' => '100'])['wordSpacing']);
        $this->assertSame(12, $this->sanitize(['wordSpacing' => '12.9'])['wordSpacing']);
    }
}
