<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;

/**
 * The @font-face rules of an uploaded font kit keep only the known
 * descriptors (#370).
 *
 * sanitize_font_css() first checks each rule as before (font-family and src
 * present, url() hosts and paths), then removes every declaration whose
 * property is not in Typost_Font_Kit_Upload::FONT_FACE_DESCRIPTORS. A rule
 * that loses nothing is stored byte for byte.
 *
 * The absolute-URL checks of validate_font_face_block() cache the upload and
 * site hosts in static variables on the first absolute URL they see. The base
 * TestCase stubs both as http://localhost, and no other test changes them, so
 * the host tests here see 'localhost'.
 */
class FontKitDescriptorAllowListTest extends TestCase {

    const FONT_URL = "url('/wp-content/uploads/typography-stylist/fonts/kit-a/kit.woff2') format('woff2')";

    private function kitUpload() {
        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-kit-upload.php';
            $loaded = true;
        }
        $reflection = new \ReflectionClass('Typost_Font_Kit_Upload');
        return $reflection->newInstanceWithoutConstructor();
    }

    private function sanitize($css) {
        $kit = $this->kitUpload();
        $method = new \ReflectionMethod('Typost_Font_Kit_Upload', 'sanitize_font_css');
        $method->setAccessible(true);
        return $method->invoke($kit, $css);
    }

    // ── Unknown declarations ────────────────────────────────────────────────

    public function test_unknown_declarations_are_removed_and_the_rule_is_kept() {
        $css = "@font-face {\n"
            . "  font-family: 'Kit Sans';\n"
            . "  behavior: url('/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc');\n"
            . '  src: ' . self::FONT_URL . ";\n"
            . "  foo: bar;\n"
            . "  font-weight: 400;\n"
            . '}';

        $this->assertSame(
            "@font-face {\n"
            . "  font-family: 'Kit Sans';\n"
            . '  src: ' . self::FONT_URL . ";\n"
            . "  font-weight: 400;\n"
            . '}',
            $this->sanitize($css)
        );
    }

    public function test_issue_example_through_the_url_rewrite() {
        // The case from the issue: the relative url() of a declaration that
        // is not a descriptor is rewritten to the uploads path, then removed.
        $css = "@font-face { font-family: 'Kit Sans'; src: url(kit.woff2) format('woff2'); behavior: url(/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc); foo: bar; }";
        $kit = $this->kitUpload();
        $rewritten = $kit->rewrite_css_urls($css, 'http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a');

        $this->assertSame(
            "@font-face { font-family: 'Kit Sans'; src: " . self::FONT_URL . '; }',
            $this->sanitize($rewritten)
        );
    }

    public function test_every_known_descriptor_is_kept_byte_for_byte() {
        $css = "@font-face {\n"
            . "  font-family: \"Kit Variable\";\n"
            . '  src: ' . self::FONT_URL . ";\n"
            . "  font-style: oblique 0deg 10deg;\n"
            . "  font-weight: 100 900;\n"
            . "  font-stretch: 75% 125%;\n"
            . "  font-width: 75% 125%;\n"
            . "  font-display: swap;\n"
            . "  unicode-range: U+0000-00FF, U+0131;\n"
            . "  font-feature-settings: \"liga\" 1, \"ss01\" 1;\n"
            . "  font-variation-settings: \"wght\" 400;\n"
            . "  ascent-override: 90%;\n"
            . "  descent-override: 20%;\n"
            . "  line-gap-override: 0%;\n"
            . "  size-adjust: 105%;\n"
            . '}';

        $this->assertSame($css, $this->sanitize($css));
    }

    public function test_descriptor_list_is_the_one_in_the_issue() {
        $this->kitUpload();
        $this->assertSame(
            array(
                'font-family', 'src', 'font-style', 'font-weight', 'font-stretch', 'font-width',
                'font-display', 'unicode-range', 'font-feature-settings', 'font-variation-settings',
                'ascent-override', 'descent-override', 'line-gap-override', 'size-adjust',
            ),
            \Typost_Font_Kit_Upload::FONT_FACE_DESCRIPTORS
        );
    }

    public function test_variable_weight_range_is_kept() {
        // Pins the variable font weight range; passes on the base too.
        $css = "@font-face {\n  font-family: 'Kit Variable';\n  src: " . self::FONT_URL . ";\n  font-weight: 100 900;\n}";

        $this->assertSame($css, $this->sanitize($css));
    }

    public function test_property_names_match_case_insensitively() {
        $css = '@font-face { FONT-FAMILY: "Kit Sans"; Src: ' . self::FONT_URL . '; Font-Weight: 700; Behavior: url(/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc); }';

        $this->assertSame(
            '@font-face { FONT-FAMILY: "Kit Sans"; Src: ' . self::FONT_URL . '; Font-Weight: 700; }',
            $this->sanitize($css)
        );
    }

    public function test_escaped_property_name_is_removed() {
        // A browser reads beh\61vior as behavior. The name is not a plain
        // descriptor name, so the declaration goes.
        $css = '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . '; beh\\61vior: url(/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc); }';

        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . '; }',
            $this->sanitize($css)
        );
    }

    // ── How the rule is split into declarations ─────────────────────────────

    public function test_unquoted_data_uri_with_semicolon_stays_whole() {
        $src = 'src: url(data:font/woff2;base64,d09GMgABAAAAA) format("woff2")';
        $css = '@font-face { font-family: "Kit Sans"; ' . $src . '; foo: bar; }';

        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; ' . $src . '; }',
            $this->sanitize($css)
        );
    }

    public function test_quoted_data_uri_format_and_tech_stay_whole() {
        $src = "src: url(\"data:font/woff2;base64,d09GMgABAAAAA\") format(\"woff2\") tech(variations), " . self::FONT_URL;
        $css = '@font-face { font-family: "Kit Sans"; ' . $src . '; foo: bar; }';

        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; ' . $src . '; }',
            $this->sanitize($css)
        );
    }

    public function test_comment_opener_inside_an_unquoted_url_is_part_of_the_url() {
        // In an unquoted url() a browser reads "/*" as URL characters, not as
        // the start of a comment, so "behavior" is its own declaration.
        $src = 'src: url(/wp-content/uploads/typography-stylist/fonts/kit-a/kit/*x.woff2)';
        $css = '@font-face { font-family: "Kit Sans"; ' . $src . '; behavior: url(/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc); font-weight: 400; /* note */ }';

        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; ' . $src . '; font-weight: 400; /* note */ }',
            $this->sanitize($css)
        );
    }

    public function test_semicolon_inside_parentheses_stays_whole() {
        $src = 'src: local(Kit;Sans), ' . self::FONT_URL;
        $css = '@font-face { font-family: "Kit Sans"; ' . $src . '; foo: bar; }';

        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; ' . $src . '; }',
            $this->sanitize($css)
        );
    }

    public function test_quoted_family_name_with_semicolon_stays_whole() {
        $css = '@font-face { font-family: "Kit; Sans"; src: ' . self::FONT_URL . '; foo: bar; }';

        $this->assertSame(
            '@font-face { font-family: "Kit; Sans"; src: ' . self::FONT_URL . '; }',
            $this->sanitize($css)
        );
    }

    public function test_comments_inside_the_rule() {
        // A comment before a kept declaration stays with it; a comment that
        // holds a semicolon or a colon does not split or name a declaration.
        $css = "@font-face {\n"
            . "  /* Regular; the body face */\n"
            . "  font-family: 'Kit Sans';\n"
            . "  /* foo: bar; */ behavior: url(/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc);\n"
            . '  src: ' . self::FONT_URL . ";\n"
            . "  foo/* x */: bar;\n"
            . "  font-weight: /* a; b */ 400;\n"
            . '}';

        $this->assertSame(
            "@font-face {\n"
            . "  /* Regular; the body face */\n"
            . "  font-family: 'Kit Sans';\n"
            . '  src: ' . self::FONT_URL . ";\n"
            . "  font-weight: /* a; b */ 400;\n"
            . '}',
            $this->sanitize($css)
        );
    }

    public function test_unterminated_comment_is_kept_as_a_comment() {
        // An unterminated comment runs to the end of the rule for the browser
        // and for the split, so the text after it is not read as a
        // declaration, and the comment itself is kept.
        $css = '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . '; foo: bar; /* note; behavior: x }';

        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . '; /* note; behavior: x }',
            $this->sanitize($css)
        );
    }

    public function test_last_declaration_without_semicolon() {
        $kept = '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . ' }';
        $this->assertSame($kept, $this->sanitize($kept));

        $css = '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . '; foo: bar }';
        $this->assertSame(
            '@font-face { font-family: "Kit Sans"; src: ' . self::FONT_URL . '; }',
            $this->sanitize($css)
        );
    }

    public function test_newline_ends_an_unclosed_string() {
        // In CSS a newline ends an unclosed string, so the browser sees
        // "behavior" as its own declaration. The split must agree.
        $css = "@font-face {\n  font-family: \"Kit Sans\n  ; behavior: url(/wp-content/uploads/typography-stylist/fonts/kit-a/x.htc);\n  src: " . self::FONT_URL . ";\n}";

        $this->assertSame(
            "@font-face {\n  font-family: \"Kit Sans\n  ;\n  src: " . self::FONT_URL . ";\n}",
            $this->sanitize($css)
        );
    }

    public function test_rule_without_a_real_family_or_src_is_removed() {
        // The old check found "src:" inside "x-src:". With only the known
        // descriptors left, the rule has no src and is not stored.
        $no_src = "@font-face { font-family: 'Kit Sans'; x-src: url(kit.woff2); }";
        $this->assertSame('', $this->sanitize($no_src));

        $no_family = "@font-face { -x-font-family: 'Kit Sans'; src: " . self::FONT_URL . '; }';
        $this->assertSame('', $this->sanitize($no_family));
    }

    public function test_only_the_rule_with_an_unknown_declaration_changes() {
        $first = "@font-face {\n  font-family: 'Kit Sans';\n  src: " . self::FONT_URL . ";\n  font-weight: 400;\n}";
        $second = "@font-face {\n  font-family: 'Kit Sans';\n  src: " . self::FONT_URL . ";\n  color: red;\n  font-weight: 700;\n}";
        $css = "/* kit */\n" . $first . "\n" . $second . "\n.specimen { color: red; }\n";

        $this->assertSame(
            $first . "\n\n" . "@font-face {\n  font-family: 'Kit Sans';\n  src: " . self::FONT_URL . ";\n  font-weight: 700;\n}",
            $this->sanitize($css)
        );
    }

    // ── url() host and path checks (pins; pass on the base too) ─────────────

    public function test_external_host_rejects_the_rule() {
        $css = "@font-face { font-family: 'Kit Sans'; src: url('https://fonts.example.com/wp-content/uploads/typography-stylist/fonts/kit-a/kit.woff2'); }";

        $this->assertSame('', $this->sanitize($css));
    }

    public function test_local_host_outside_the_fonts_folder_rejects_the_rule() {
        $css = "@font-face { font-family: 'Kit Sans'; src: url('http://localhost/wp-content/plugins/kit.woff2'); }";

        $this->assertSame('', $this->sanitize($css));
    }

    public function test_local_host_inside_the_fonts_folder_is_kept() {
        $css = "@font-face { font-family: 'Kit Sans'; src: url('http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a/kit.woff2'); }";

        $this->assertSame($css, $this->sanitize($css));
    }

    public function test_external_url_in_an_unknown_declaration_still_rejects_the_rule() {
        // The url() checks run on the rule as uploaded, before declarations
        // are removed, so a rule that failed them before still fails.
        $css = "@font-face { font-family: 'Kit Sans'; src: " . self::FONT_URL . "; behavior: url('https://evil.example.com/x.htc'); }";

        $this->assertSame('', $this->sanitize($css));
    }

    // ── The Font Library bridge writes only names from the same list ────────

    public function test_bridge_rule_uses_only_known_descriptors() {
        require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-sources.php';
        require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-library-bridge.php';
        $this->kitUpload();

        $bridge = new \Typost_Font_Library_Bridge(new \Typost_Font_Sources());
        $rule = $bridge->build_font_face_rule(array(
            'fontFamily'   => 'Fraunces',
            'fontStyle'    => 'italic',
            'fontWeight'   => '100 900',
            'fontDisplay'  => 'swap',
            'fontStretch'  => 'semi-condensed',
            'unicodeRange' => 'U+0000-00FF',
            'src'          => 'http://example.test/fonts/fraunces.woff2',
        ));

        preg_match_all('/(?:\{|;)([a-z-]+):/', $rule, $names);
        $this->assertSame(
            array('font-family', 'font-style', 'font-weight', 'font-display', 'font-stretch', 'unicode-range', 'src'),
            $names[1]
        );
        $this->assertSame(array(), array_diff($names[1], \Typost_Font_Kit_Upload::FONT_FACE_DESCRIPTORS));
    }
}
