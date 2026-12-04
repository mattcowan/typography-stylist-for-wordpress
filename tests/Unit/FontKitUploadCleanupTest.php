<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;

/**
 * The font kit upload keeps only the files and the CSS that the plugin uses.
 *
 * - Every extracted file is listed for the extension check, also files and
 *   folders whose names start with a dot.
 * - Kit CSS with angle brackets is not stored and not printed: font CSS
 *   never needs them.
 * - A url() must stay inside the kit folder (relative) or the fonts folder
 *   (absolute) after its "." and ".." segments are resolved.
 *
 * The absolute-URL checks of validate_font_face_block() cache the upload and
 * site hosts in static variables on the first absolute URL they see. The base
 * TestCase stubs both as http://localhost, and no other test changes them, so
 * the host checks here see 'localhost'.
 */
class FontKitUploadCleanupTest extends TestCase {

    const KIT = '/wp-content/uploads/typography-stylist/fonts/kit-a';

    /** @var string[] Temporary folders to remove after each test */
    private $folders = array();

    protected function tearDown(): void {
        foreach ($this->folders as $folder) {
            $this->removeFolder($folder);
        }
        parent::tearDown();
    }

    private function kitUpload() {
        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-kit-upload.php';
            $loaded = true;
        }
        $reflection = new \ReflectionClass('Typost_Font_Kit_Upload');
        return $reflection->newInstanceWithoutConstructor();
    }

    private function invoke($method, ...$args) {
        $kit = $this->kitUpload();
        $reflection = new \ReflectionMethod('Typost_Font_Kit_Upload', $method);
        $reflection->setAccessible(true);
        return $reflection->invokeArgs($kit, $args);
    }

    private function sanitize($css) {
        return $this->invoke('sanitize_font_css', $css);
    }

    private function rule($src, $family = "'Kit Sans'") {
        return '@font-face { font-family: ' . $family . '; src: url(' . $src . "); }";
    }

    private function typost() {
        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }
        return \Typost::get_instance();
    }

    private function removeFolder($folder) {
        if (!is_dir($folder)) {
            return;
        }
        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($folder, \RecursiveDirectoryIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($items as $item) {
            $item->isDir() ? rmdir($item->getPathname()) : unlink($item->getPathname());
        }
        rmdir($folder);
    }

    // ── Extracted files ─────────────────────────────────────────────────────

    public function test_extracted_file_list_includes_names_that_start_with_a_dot() {
        $kit = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-kit-list-' . uniqid();
        $this->folders[] = $kit;
        mkdir($kit . '/css', 0777, true);
        mkdir($kit . '/.hidden', 0777, true);
        mkdir($kit . '/empty', 0777, true);
        foreach (array('font.woff2', 'css/style.css', '.htaccess', '.notes.php', '.hidden/readme.txt', 'css/.x.css') as $name) {
            file_put_contents($kit . '/' . $name, 'x');
        }

        $files = $this->invoke('list_extracted_files', $kit);
        $this->assertIsArray($files);

        $relative = array();
        foreach ($files as $file) {
            $relative[] = str_replace('\\', '/', substr($file, strlen($kit) + 1));
        }
        sort($relative);

        $this->assertSame(
            array('.hidden/readme.txt', '.htaccess', '.notes.php', 'css/.x.css', 'css/style.css', 'font.woff2'),
            $relative
        );
    }

    public function test_extracted_file_list_of_a_missing_folder_is_false() {
        $this->assertFalse($this->invoke('list_extracted_files', sys_get_temp_dir() . '/typost-no-such-kit-' . uniqid()));
    }

    // ── Angle brackets ──────────────────────────────────────────────────────

    public function test_rule_with_angle_brackets_is_not_stored() {
        $kept = $this->rule("'" . self::KIT . "/kit.woff2'");
        $css = $kept . "\n" . $this->rule("'" . self::KIT . "/b.woff2'", "'x</style><b>y</b>'");

        $this->assertSame($kept, $this->sanitize($css));
    }

    public function test_rule_with_a_closing_angle_bracket_in_a_comment_is_not_stored() {
        $css = '@font-face { /* a > b */ font-family: "Kit Sans"; src: url(' . self::KIT . '/kit.woff2); }';

        $this->assertSame('', $this->sanitize($css));
    }

    public function test_printed_css_drops_rules_with_angle_brackets() {
        $kept = "@font-face {\n  font-family: 'Kit Sans';\n  src: url('" . self::KIT . "/kit.woff2') format('woff2');\n}";
        $other = "@font-face {\n  font-family: 'x</style><b>y</b>';\n  src: url('" . self::KIT . "/b.woff2');\n}";

        $this->assertSame($kept . "\n\n", $this->typost()->sanitize_css_content($kept . "\n\n" . $other));
    }

    public function test_printed_css_drops_angle_brackets_outside_rules() {
        $kept = "@font-face { font-family: 'Kit Sans'; src: url('" . self::KIT . "/kit.woff2'); }";

        $this->assertSame($kept . "\n/style", $this->typost()->sanitize_css_content($kept . "\n</style>"));
    }

    public function test_printed_css_without_angle_brackets_is_unchanged() {
        // Passes on the base too.
        $css = "@font-face {\n  font-family: 'Kit Sans';\n  src: url('" . self::KIT . "/kit.woff2') format('woff2'), url('" . self::KIT . "/kit.eot?#iefix') format('embedded-opentype');\n  font-weight: 100 900;\n  font-style: normal;\n  font-display: swap;\n}\n\n";

        $this->assertSame($css, $this->typost()->sanitize_css_content($css));
    }

    // ── url() paths ─────────────────────────────────────────────────────────

    public function test_relative_url_that_leaves_the_fonts_folder_is_refused() {
        $css = $this->rule("'" . self::KIT . "/../../../../../wp-admin/admin-ajax.php?action=x'");

        $this->assertSame('', $this->sanitize($css));
    }

    public function test_relative_url_that_goes_to_another_kit_is_refused() {
        $css = $this->rule("'" . self::KIT . "/../kit-b/kit.woff2'");

        $this->assertSame('', $this->sanitize($css));
    }

    public function test_relative_url_with_encoded_dots_or_backslashes_is_refused() {
        $this->assertSame('', $this->sanitize($this->rule("'" . self::KIT . "/%2e%2e/%2E%2e/x.woff2'")));
        $this->assertSame('', $this->sanitize($this->rule("'" . self::KIT . "/..\\..\\x.woff2'")));
    }

    public function test_protocol_relative_url_is_refused() {
        $this->assertSame('', $this->sanitize($this->rule("'//fonts.example.com/wp-content/uploads/typography-stylist/fonts/kit-a/kit.woff2'")));
    }

    public function test_relative_url_inside_the_kit_folder_is_kept() {
        // Passes on the base too.
        $css = $this->rule("'" . self::KIT . "/css/../fonts/./kit.woff2?v=2#iefix'");

        $this->assertSame($css, $this->sanitize($css));
    }

    public function test_urls_from_the_rewrite_are_kept() {
        // A stylesheet in a subfolder that points to a sibling fonts folder,
        // as many kits do. Passes on the base too.
        $kit = $this->kitUpload();
        $css = "@font-face { font-family: 'Kit Sans'; src: url('../fonts/kit.woff2') format('woff2'), url(kit.woff); }";
        $rewritten = $kit->rewrite_css_urls($css, 'http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a/css');

        $this->assertSame(
            "@font-face { font-family: 'Kit Sans'; src: url('" . self::KIT . "/css/../fonts/kit.woff2') format('woff2'), url('" . self::KIT . "/css/kit.woff'); }",
            $this->sanitize($rewritten)
        );
    }

    public function test_data_uri_is_kept() {
        // Passes on the base too.
        $css = $this->rule('data:font/woff2;base64,d09GMgABAAAAA');

        $this->assertSame($css, $this->sanitize($css));
    }

    public function test_absolute_url_that_leaves_the_fonts_folder_is_refused() {
        $css = $this->rule("'http://localhost/wp-content/uploads/typography-stylist/fonts/../../../wp-admin/x.woff2'");

        $this->assertSame('', $this->sanitize($css));
    }

    public function test_absolute_url_inside_the_fonts_folder_is_kept() {
        // Passes on the base too.
        $css = $this->rule("'http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a/kit.woff2'");

        $this->assertSame($css, $this->sanitize($css));
    }

    public function test_absolute_url_on_another_host_is_refused() {
        // Passes on the base too.
        $css = $this->rule("'https://fonts.example.com/wp-content/uploads/typography-stylist/fonts/kit-a/kit.woff2'");

        $this->assertSame('', $this->sanitize($css));
    }

    // ── Quoted url() values with spaces (#549) ──────────────────────────────

    public function test_quoted_url_with_a_space_on_another_host_is_refused() {
        $this->assertSame('', $this->sanitize($this->rule("'https://fonts.example.com/a b.woff2'")));
        $this->assertSame('', $this->sanitize($this->rule('"https://fonts.example.com/a b.woff2"')));
    }

    public function test_quoted_kit_url_with_a_space_is_rewritten_and_kept() {
        $kit = $this->kitUpload();
        $css = "@font-face { font-family: 'Kit Sans'; src: url(\"My Font.woff2\") format('woff2'), url( 'fonts/My Font.woff' ); }";
        $rewritten = $kit->rewrite_css_urls($css, 'http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a');
        $expected = "@font-face { font-family: 'Kit Sans'; src: url('" . self::KIT . "/My Font.woff2') format('woff2'), url('" . self::KIT . "/fonts/My Font.woff'); }";

        $this->assertSame($expected, $rewritten);
        $this->assertSame($expected, $this->sanitize($rewritten));
    }

    public function test_rewritten_url_with_a_single_quote_stays_one_string() {
        $kit = $this->kitUpload();
        $css = "@font-face { font-family: 'Kit Sans'; src: url(\"Kit's Font.woff2\"); }";
        $rewritten = $kit->rewrite_css_urls($css, 'http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a');
        $expected = "@font-face { font-family: 'Kit Sans'; src: url('" . self::KIT . "/Kit%27s Font.woff2'); }";

        $this->assertSame($expected, $rewritten);
        $this->assertSame($expected, $this->sanitize($rewritten));
    }

    public function test_url_that_cannot_be_read_refuses_the_rule() {
        // An unclosed quote, and a quoted value with a backslash escape.
        $this->assertSame('', $this->sanitize($this->rule("'" . self::KIT . "/a b.woff2")));
        $this->assertSame('', $this->sanitize($this->rule('"https://fonts.example.com/a\\ b.woff2"')));
    }

    public function test_unquoted_and_mixed_quote_urls_are_read_as_before() {
        // Passes on the base too.
        $kit = $this->kitUpload();
        $css = "@font-face { font-family: 'Kit Sans'; src: url(kit.eot?#iefix) format('embedded-opentype'), url('kit.woff2\") format('woff2'); }";
        $rewritten = $kit->rewrite_css_urls($css, 'http://localhost/wp-content/uploads/typography-stylist/fonts/kit-a');
        $expected = "@font-face { font-family: 'Kit Sans'; src: url('" . self::KIT . "/kit.eot#iefix') format('embedded-opentype'), url('" . self::KIT . "/kit.woff2') format('woff2'); }";

        $this->assertSame($expected, $rewritten);
        $this->assertSame($expected, $this->sanitize($rewritten));
    }

    public function test_printed_quoted_url_with_a_space_becomes_a_path() {
        $css = "@font-face { font-family: 'Kit Sans'; src: url(\"https://fonts.example.com/a b.woff2\"); }";

        $this->assertSame(
            "@font-face { font-family: 'Kit Sans'; src: url('/a b.woff2'); }",
            $this->typost()->ensure_relative_font_urls($css)
        );
    }

    public function test_printed_path_with_a_single_quote_stays_one_string() {
        $css = "@font-face { font-family: 'Kit Sans'; src: url(\"https://fonts.example.com/Kit's Font.woff2\"); }";

        $this->assertSame(
            "@font-face { font-family: 'Kit Sans'; src: url('/Kit%27s Font.woff2'); }",
            $this->typost()->ensure_relative_font_urls($css)
        );
    }

    public function test_printed_css_drops_rules_with_a_url_that_cannot_be_read() {
        $kept = "@font-face { font-family: 'Kit Sans'; src: url('" . self::KIT . "/kit.woff2'); }";
        $other = "@font-face { font-family: 'Kit Sans'; src: url(\"https://fonts.example.com/a\\ b.woff2\"); }";

        $this->assertSame($kept . "\n\n", $this->typost()->sanitize_css_content($kept . "\n\n" . $other));
    }

    public function test_upload_and_print_read_url_values_with_the_same_pattern() {
        // Twin: the font kit class and Typost each keep a copy.
        $this->kitUpload();
        $this->typost();
        $upload = new \ReflectionClassConstant('Typost_Font_Kit_Upload', 'CSS_URL_PATTERN');
        $print = new \ReflectionClassConstant('Typost', 'FONT_CSS_URL_PATTERN');

        $this->assertSame($upload->getValue(), $print->getValue());
    }

    public function test_printed_css_refuses_a_quoted_url_with_a_space_and_another_scheme() {
        $css = "@font-face { font-family: 'Kit Sans'; src: url('ftp://fonts.example.com/a b.woff2'); }";

        $this->assertSame("@font-face { font-family: 'Kit Sans'; src: ; }", $this->typost()->sanitize_css_content($css));
    }
}
