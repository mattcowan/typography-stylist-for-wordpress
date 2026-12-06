<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;
use Brain\Monkey\Filters;

/**
 * Preload the font files that a page uses (#433).
 *
 * For each plugin font that a page uses, the page preloads the file of one
 * face: the face that the browser picks for text of weight 400 and style
 * normal, because the font detection knows which fonts a page uses but not
 * their weights. The file is the src entry that the browser loads (the
 * first one in a format every browser supports), with the URL of the page's
 * own @font-face rule byte for byte. A page preloads at most 3 files
 * (`typost_font_preload_limit`). A page that loads an Adobe Fonts kit gets a
 * preconnect to the kit's host. The option `typost_preload_fonts` (on by
 * default) turns both off.
 */
class FontPreloadTest extends TestCase {

    /** @var array Simulated wp_options storage */
    private $options;

    /** @var array Simulated transients */
    private $transients;

    /** @var bool Simulated is_admin() */
    private $is_admin;

    /** @var bool Simulated is_feed() */
    private $is_feed;

    /** @var array CSS passed to wp_add_inline_style(), by handle */
    private $inline;

    /** @var array Handles passed to wp_enqueue_style() */
    private $enqueued;

    public static function setUpBeforeClass(): void {
        parent::setUpBeforeClass();
        if (!defined('DAY_IN_SECONDS')) {
            define('DAY_IN_SECONDS', 86400);
        }
        if (!defined('HOUR_IN_SECONDS')) {
            define('HOUR_IN_SECONDS', 3600);
        }
        // The double FontFacePrintingTest installs: no font is printed by
        // WordPress unless a test adds it
        if (!class_exists('WP_Font_Face_Resolver')) {
            eval('class WP_Font_Face_Resolver {
                public static $fonts = array();
                public static function get_fonts_from_theme_json() {
                    return self::$fonts;
                }
            }');
        }
    }

    protected function setUp(): void {
        parent::setUp();

        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }

        \WP_Font_Face_Resolver::$fonts = [];
        // Boldguard off: its rule is not what these tests look at
        $this->options = ['typost_boldguard' => '0'];
        $this->transients = [];
        $this->is_admin = false;
        $this->is_feed = false;
        $this->inline = [];
        $this->enqueued = [];

        $options = &$this->options;
        $transients = &$this->transients;
        $is_admin = &$this->is_admin;
        $is_feed = &$this->is_feed;
        $inline = &$this->inline;
        $enqueued = &$this->enqueued;

        Functions\when('get_option')->alias(function ($key, $default = false) use (&$options) {
            return array_key_exists($key, $options) ? $options[$key] : $default;
        });
        Functions\when('get_transient')->alias(function ($key) use (&$transients) {
            return array_key_exists($key, $transients) ? $transients[$key] : false;
        });
        Functions\when('set_transient')->alias(function ($key, $value) use (&$transients) {
            $transients[$key] = $value;
            return true;
        });
        Functions\when('is_admin')->alias(function () use (&$is_admin) {
            return $is_admin;
        });
        Functions\when('is_feed')->alias(function () use (&$is_feed) {
            return $is_feed;
        });
        Functions\when('is_embed')->justReturn(false);
        Functions\when('wp_is_block_theme')->justReturn(false);
        Functions\when('did_action')->justReturn(0);
        Functions\when('doing_filter')->justReturn(false);
        Functions\when('wp_doing_ajax')->justReturn(false);
        Functions\when('is_singular')->justReturn(true);
        Functions\when('get_queried_object')->justReturn((object) ['ID' => 42, 'post_content' => '<p>Plain</p>']);
        Functions\when('parse_blocks')->justReturn([]);
        Functions\when('do_blocks')->returnArg();
        Functions\when('wp_kses')->returnArg();
        Functions\when('esc_url')->returnArg();
        Functions\when('post_type_exists')->justReturn(true);
        Functions\when('get_posts')->justReturn([]);
        Functions\when('wp_list_pluck')->alias(function ($list, $field) {
            $out = [];
            foreach ($list as $item) {
                $out[] = is_object($item) ? $item->$field : $item[$field];
            }
            return $out;
        });
        Functions\when('sanitize_title')->alias(function ($title) {
            return trim(preg_replace('/[^a-z0-9-]+/', '-', strtolower((string) $title)), '-');
        });
        Functions\when('wp_enqueue_style')->alias(function ($handle) use (&$enqueued) {
            $enqueued[] = $handle;
        });
        Functions\when('wp_register_style')->justReturn(true);
        Functions\when('wp_add_inline_style')->alias(function ($handle, $css) use (&$inline) {
            $inline[$handle] = $css;
            return true;
        });
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    private function freshInstance() {
        $reflection = new \ReflectionClass(\Typost::class);
        return $reflection->newInstanceWithoutConstructor();
    }

    private function invokePrivate($object, $method, array $args = []) {
        $reflection = new \ReflectionMethod(\Typost::class, $method);
        $reflection->setAccessible(true);
        return $reflection->invokeArgs($object, $args);
    }

    private function preloadService($plugin) {
        return $this->invokePrivate($plugin, 'font_preload');
    }

    /**
     * An uploaded kit. Each face is [weight, style, src]; the stored CSS is
     * built from the faces, as an upload stores it.
     */
    private function kit($font_id, $family, array $faces, $all_pages = false) {
        $css = '';
        $parsed = [];
        foreach ($faces as $face) {
            $css .= "@font-face {\n  font-family: \"$family\";\n  src: {$face[2]};\n  font-weight: {$face[0]};\n  font-style: {$face[1]};\n}\n";
            $parsed[] = ['family' => $family, 'weight' => $face[0], 'style' => $face[1], 'src' => $face[2]];
        }
        return [
            'id' => 'kit-' . $font_id,
            'name' => $family,
            'font_id' => $font_id,
            'css_content' => $css,
            'font_faces' => $parsed,
            'fallbacks' => 'serif',
            'load_on_all_pages' => $all_pages,
        ];
    }

    private function woff2($path) {
        return "url('$path') format('woff2')";
    }

    /**
     * Uploaded fonts 3 (one upright face and an italic face), 5, 7, 9 (one
     * face each, 9 loads on all pages), 11 (static faces for two weights)
     * and an Adobe font 20.
     */
    private function seedFonts() {
        $this->options['typost_custom_fonts'] = [
            $this->kit(3, 'Three', [
                ['400', 'italic', $this->woff2('/fonts/three-italic.woff2')],
                ['400', 'normal', "url('/fonts/three-regular.woff2?v=2') format('woff2'), url('/fonts/three-regular.woff') format('woff')"],
            ]),
            $this->kit(5, 'Five', [['400', 'normal', $this->woff2('/fonts/five.woff2')]]),
            $this->kit(7, 'Seven', [['400', 'normal', $this->woff2('/fonts/seven.woff2')]]),
            $this->kit(9, 'Nine', [['400', 'normal', $this->woff2('/fonts/nine.woff2')]], true),
            $this->kit(11, 'Eleven', [
                ['400', 'normal', $this->woff2('/fonts/eleven-regular.woff2')],
                ['700', 'normal', $this->woff2('/fonts/eleven-bold.woff2')],
            ]),
        ];
        $this->options['typost_adobe_fonts'] = [
            ['id' => 'adobe-20', 'name' => 'Twenty', 'font_id' => 20, 'kit_id' => 'twk', 'font_family' => 'twenty-pro', 'css_url' => 'https://use.typekit.net/twk.css'],
        ];
    }

    /** The content scan of post 42 found these references (cached). */
    private function content(array $used_fonts) {
        $this->transients['typost_has_styled_42'] = empty($used_fonts) ? 'no' : 'yes';
        $this->transients['typost_used_fonts_42'] = $used_fonts;
    }

    /** Run the frontend enqueue; return [preloads, preconnects]. */
    private function frontend() {
        $plugin = $this->freshInstance();
        $plugin->enqueue_frontend_assets();
        $service = $this->preloadService($plugin);
        return [$service->filter_preload_resources([]), $service->filter_resource_hints([], 'preconnect'), $service];
    }

    private function hrefs(array $resources) {
        return array_map(function ($resource) {
            return $resource['href'];
        }, $resources);
    }

    private function select($css, array $families, $limit = 3) {
        return \Typost_Font_Preload::select_files($css, $families, $limit);
    }

    private function face($weight, $style, $src, $family = 'Fam', $extra = '') {
        return "@font-face{font-family:'$family';src:$src;font-weight:$weight;font-style:$style;$extra}";
    }

    // ── Which file: one for every weight, or none ───────────────────────────
    // The detection does not know which weights a page uses, so a font gets
    // a preload only when the file does not depend on the weight.

    public function test_a_font_with_one_upright_face_preloads_its_file() {
        // One static face
        $this->assertSame(['/r.woff2'], $this->hrefs($this->select($this->face('400', 'normal', $this->woff2('/r.woff2')), ['Fam'])));
        // One static face of another weight: the browser uses it for every weight
        $this->assertSame(['/b.woff2'], $this->hrefs($this->select($this->face('700', 'normal', $this->woff2('/b.woff2')), ['Fam'])));
        // One variable face (one file for every weight)
        $this->assertSame(['/v.woff2'], $this->hrefs($this->select($this->face('100 900', 'normal', $this->woff2('/v.woff2')), ['Fam'])));
        // No weight and no style: one upright face
        $this->assertSame(['/plain.woff2'], $this->hrefs($this->select("@font-face{font-family:Fam;src:url('/plain.woff2') format('woff2')}", ['Fam'])));
    }

    public function test_italic_faces_do_not_count_when_the_font_has_an_upright_face() {
        $css = $this->face('400', 'normal', $this->woff2('/r.woff2'))
            . $this->face('400', 'italic', $this->woff2('/i.woff2'))
            . $this->face('700', 'italic', $this->woff2('/bi.woff2'))
            . $this->face('400', 'oblique 10deg', $this->woff2('/o.woff2'));
        $this->assertSame(['/r.woff2'], $this->hrefs($this->select($css, ['Fam'])));
        // A variable upright face and a variable italic face (EB Garamond on the test site)
        $css = $this->face('400 800', 'italic', $this->woff2('/vi.woff2'))
            . $this->face('400 800', 'normal', $this->woff2('/v.woff2'));
        $this->assertSame(['/v.woff2'], $this->hrefs($this->select($css, ['Fam'])));
    }

    public function test_separate_files_for_different_weights_preload_nothing() {
        // Static faces: the file depends on the weight the text uses
        $css = $this->face('400', 'normal', $this->woff2('/r.woff2'))
            . $this->face('700', 'normal', $this->woff2('/b.woff2'));
        $this->assertSame([], $this->select($css, ['Fam']));
        // 'normal' and 'bold' keywords: the same
        $css = $this->face('normal', 'normal', $this->woff2('/r.woff2'))
            . $this->face('bold', 'normal', $this->woff2('/b.woff2'));
        $this->assertSame([], $this->select($css, ['Fam']));
        // A variable face and a static face whose weights overlap: Chromium
        // loaded the variable file for 400 text and Firefox the static one
        // (Atkinson Hyperlegible Next on the test site)
        $css = $this->face('200 800', 'normal', $this->woff2('/variable.woff2'))
            . $this->face('400', 'normal', $this->woff2('/regular.woff2'));
        $this->assertSame([], $this->select($css, ['Fam']));
        // Two variable faces that split the weights
        $css = $this->face('100 400', 'normal', $this->woff2('/light.woff2'))
            . $this->face('500 900', 'normal', $this->woff2('/heavy.woff2'));
        $this->assertSame([], $this->select($css, ['Fam']));
        // It does not use up the limit
        $css .= $this->face('400', 'normal', $this->woff2('/other.woff2'), 'Other');
        $this->assertSame(['/other.woff2'], $this->hrefs($this->select($css, ['Fam', 'Other'], 1)));
    }

    public function test_upright_faces_that_load_one_file_preload_it() {
        // Two rules with the same src: one file
        $css = $this->face('400', 'normal', $this->woff2('/same.woff2'))
            . $this->face('700', 'normal', $this->woff2('/same.woff2'));
        $this->assertSame(['/same.woff2'], $this->hrefs($this->select($css, ['Fam'])));
        // Different src values whose loaded entry is the same file
        $css = $this->face('400', 'normal', "local('Fam'), url('/same.woff2') format('woff2')")
            . $this->face('700', 'normal', "url('/same.woff2') format('woff2'), url('/same.woff') format('woff')");
        $this->assertSame(['/same.woff2'], $this->hrefs($this->select($css, ['Fam'])));
        // One upright face whose file is not certain: no preload
        $css = $this->face('400', 'normal', $this->woff2('/r.woff2'))
            . $this->face('700', 'normal', "url('/b.eot') format('embedded-opentype')");
        $this->assertSame([], $this->select($css, ['Fam']));
    }

    public function test_a_font_with_no_upright_face_counts_all_its_faces() {
        // Italic only, one file
        $this->assertSame(['/i.woff2'], $this->hrefs($this->select($this->face('400', 'italic', $this->woff2('/i.woff2')), ['Fam'])));
        // Italic and oblique faces in different files: no preload
        $css = $this->face('400', 'italic', $this->woff2('/i.woff2'))
            . $this->face('400', 'oblique 10deg', $this->woff2('/o.woff2'));
        $this->assertSame([], $this->select($css, ['Fam']));
        // Italic faces of two weights: no preload
        $css = $this->face('400', 'italic', $this->woff2('/i.woff2'))
            . $this->face('700', 'italic', $this->woff2('/bi.woff2'));
        $this->assertSame([], $this->select($css, ['Fam']));
    }

    // ── Which file ──────────────────────────────────────────────────────────

    public function test_the_file_is_the_src_entry_the_browser_loads() {
        $pick = function ($src) {
            $file = \Typost_Font_Preload::pick_file($src);
            return null === $file ? null : [$file['href'], $file['type']];
        };
        // WOFF2 first: the browser loads it
        $this->assertSame(['/a.woff2', 'font/woff2'], $pick("url('/a.woff2') format('woff2'), url('/a.woff') format('woff')"));
        // EOT and SVG are formats no current browser loads: skipped
        $this->assertSame(['/a.woff2', 'font/woff2'], $pick("url('/a.eot?#iefix') format('embedded-opentype'), url(\"/a.woff2\") format(\"woff2\"), url(/a.svg#a) format('svg')"));
        // local() is skipped (most readers do not have the font installed)
        $this->assertSame(['/a.woff', 'font/woff'], $pick("local('A'), local(A-Regular), url('/a.woff') format('woff')"));
        // The browser loads the first supported entry, so a later WOFF2 is not preloaded (it would load twice)
        $this->assertSame(['/a.woff', 'font/woff'], $pick("url('/a.woff') format('woff'), url('/a.woff2') format('woff2')"));
        $this->assertSame(['/a.ttf', 'font/ttf'], $pick("url('/a.ttf') format('truetype')"));
        $this->assertSame(['/a.ttf', 'font/ttf'], $pick("url('/a.ttf') format('truetype-variations')"));
        $this->assertSame(['/a.otf', 'font/otf'], $pick("url('/a.otf') format('opentype')"));
        $this->assertSame(['/a.woff2', 'font/woff2'], $pick("url('/a.woff2') format('woff2-variations')"));
        $this->assertSame(['/a.woff2', 'font/woff2'], $pick("url('/a.woff2') format(woff2)"));
        // No format(): the type comes from the file extension
        $this->assertSame(['/a.woff2?v=1', 'font/woff2'], $pick("url('/a.woff2?v=1')"));
        $this->assertSame(['/a.TTF', 'font/ttf'], $pick("url('/a.TTF')"));
        // The URL keeps its query string and its encoding, byte for byte
        $this->assertSame(['/f/FK%20Trials/a.woff2?v=2&x=1', 'font/woff2'], $pick("url('/f/FK%20Trials/a.woff2?v=2&x=1') format('woff2')"));
        $this->assertSame(['https://cdn.example.com/a.woff2', 'font/woff2'], $pick("url(https://cdn.example.com/a.woff2) format('woff2')"));
    }

    public function test_no_file_when_the_browser_choice_is_unknown_or_not_a_file() {
        // A data: URI is in the CSS already
        $this->assertNull(\Typost_Font_Preload::pick_file("url(data:font/woff2;base64,AAAA) format('woff2'), url('/a.woff') format('woff')"));
        // No format() and an extension that names no font format
        $this->assertNull(\Typost_Font_Preload::pick_file("url('/font.php?id=3'), url('/a.woff2') format('woff2')"));
        // tech() can make the browser skip the entry
        $this->assertNull(\Typost_Font_Preload::pick_file("url('/a.woff2') format('woff2') tech(color-COLRv1), url('/b.woff2') format('woff2')"));
        // A URL that esc_url() would change would load a second time
        $this->assertNull(\Typost_Font_Preload::pick_file("url('/my font.woff2') format('woff2')"));
        $this->assertNull(\Typost_Font_Preload::pick_file("url('/a{1}.woff2') format('woff2')"));
        // Nothing usable
        $this->assertNull(\Typost_Font_Preload::pick_file("url('/a.eot') format('embedded-opentype')"));
        $this->assertNull(\Typost_Font_Preload::pick_file(''));
        $this->assertNull(\Typost_Font_Preload::pick_file("local('A')"));
    }

    public function test_a_preload_has_the_attributes_a_font_preload_needs() {
        $files = $this->select($this->face('400', 'normal', $this->woff2('/r.woff2')), ['Fam']);
        $this->assertSame([[
            'href' => '/r.woff2',
            'as' => 'font',
            'type' => 'font/woff2',
            'crossorigin' => 'anonymous',
        ]], $files);
    }

    // ── Which fonts, and how many ───────────────────────────────────────────

    public function test_families_match_without_quotes_or_letter_case_and_unknown_ones_are_skipped() {
        $css = "@font-face{font-family:\"My Font\";src:url('/m.woff2') format('woff2')}"
            . "@font-face{font-family:Other;src:url('/o.woff2') format('woff2')}";
        $this->assertSame(['/m.woff2', '/o.woff2'], $this->hrefs($this->select($css, ['serif', 'my font', "'OTHER'", 'Arial'])));
    }

    public function test_the_limit_counts_files_in_the_order_of_the_fonts() {
        $css = '';
        foreach (['A', 'B', 'C', 'D'] as $family) {
            $css .= $this->face('400', 'normal', $this->woff2("/$family.woff2"), $family);
        }
        $this->assertSame(['/D.woff2', '/B.woff2', '/A.woff2'], $this->hrefs($this->select($css, ['D', 'B', 'A', 'C'])));
        $this->assertSame(['/D.woff2'], $this->hrefs($this->select($css, ['D', 'B', 'A', 'C'], 1)));
        $this->assertSame([], $this->select($css, ['D', 'B', 'A', 'C'], 0));
        $this->assertCount(4, $this->select($css, ['D', 'B', 'A', 'C'], 10));
        // A family named twice, or two families with the same file, count once
        $css .= $this->face('400', 'normal', $this->woff2('/A.woff2'), 'E');
        $this->assertSame(['/A.woff2', '/B.woff2', '/C.woff2'], $this->hrefs($this->select($css, ['A', 'A', 'E', 'B', 'C'])));
    }

    public function test_a_font_with_no_usable_file_does_not_use_up_the_limit() {
        $css = $this->face('400', 'normal', "url('/a.eot') format('embedded-opentype')", 'A')
            . $this->face('400', 'normal', $this->woff2('/b.woff2'), 'B');
        $this->assertSame(['/b.woff2'], $this->hrefs($this->select($css, ['A', 'B'], 1)));
    }

    public function test_the_limit_value_is_sanitized() {
        $this->assertSame(3, \Typost_Font_Preload::sanitize_limit(3));
        $this->assertSame(2, \Typost_Font_Preload::sanitize_limit('2'));
        $this->assertSame(2, \Typost_Font_Preload::sanitize_limit(2.7));
        $this->assertSame(0, \Typost_Font_Preload::sanitize_limit(0));
        $this->assertSame(0, \Typost_Font_Preload::sanitize_limit('0'));
        // Negative: no preload
        $this->assertSame(0, \Typost_Font_Preload::sanitize_limit(-1));
        $this->assertSame(0, \Typost_Font_Preload::sanitize_limit('-5'));
        // Not a number: the default
        foreach (['', 'three', null, true, false, [], [2], new \stdClass(), '2 files', NAN, INF] as $value) {
            $this->assertSame(3, \Typost_Font_Preload::sanitize_limit($value), var_export($value, true));
        }
    }

    public function test_empty_or_broken_css_selects_nothing() {
        $this->assertSame([], $this->select('', ['Fam']));
        $this->assertSame([], $this->select('@font-face{src:url(/a.woff2)}', ['Fam']));
        $this->assertSame([], $this->select($this->face('400', 'normal', $this->woff2('/r.woff2')), []));
        $this->assertSame([], $this->select('@font-face{font-family:Fam;', ['Fam']));
    }

    // ── The page (Typost) ───────────────────────────────────────────────────

    public function test_a_page_that_uses_an_uploaded_font_preloads_its_file() {
        $this->seedFonts();
        $this->content(['id:3']);

        list($preloads, $preconnects) = $this->frontend();

        // The 400 normal face of font 3, with the URL of the printed @font-face rule
        $this->assertSame([[
            'href' => '/fonts/three-regular.woff2?v=2',
            'as' => 'font',
            'type' => 'font/woff2',
            'crossorigin' => 'anonymous',
        ]], $preloads);
        $this->assertStringContainsString("url('/fonts/three-regular.woff2?v=2')", $this->inline['typost-frontend']);
        // No Adobe kit on this page
        $this->assertSame([], $preconnects);
    }

    public function test_a_page_that_uses_no_plugin_font_has_no_preload_and_no_preconnect() {
        $this->seedFonts();
        // No font loads on all pages: the page loads no font at all
        $this->options['typost_custom_fonts'][3]['load_on_all_pages'] = false;
        $this->content([]);

        list($preloads, $preconnects) = $this->frontend();

        $this->assertSame([], $this->enqueued);
        $this->assertSame([], $preloads);
        $this->assertSame([], $preconnects);

        // Font 9 loads on all pages: its @font-face is printed, but the
        // page uses no font, so nothing is preloaded
        $this->options['typost_custom_fonts'][3]['load_on_all_pages'] = true;
        list($preloads, $preconnects) = $this->frontend();
        $this->assertStringContainsString('"Nine"', $this->inline['typost-frontend']);
        $this->assertSame([], $preloads);
        $this->assertSame([], $preconnects);
    }

    public function test_a_font_that_loads_on_all_pages_but_that_the_page_does_not_use_is_not_preloaded() {
        $this->seedFonts();
        $this->content(['id:5']);

        list($preloads) = $this->frontend();

        // Font 9's @font-face is printed, but nothing on the page uses it
        $this->assertStringContainsString('"Nine"', $this->inline['typost-frontend']);
        $this->assertSame(['/fonts/five.woff2'], $this->hrefs($preloads));
    }

    public function test_a_font_with_static_files_for_two_weights_is_not_preloaded() {
        $this->seedFonts();
        $this->content(['id:11', 'id:5']);

        list($preloads) = $this->frontend();

        $this->assertStringContainsString('"Eleven"', $this->inline['typost-frontend']);
        $this->assertSame(['/fonts/five.woff2'], $this->hrefs($preloads));
    }

    /** Every uploaded font loads on all pages, and no adopted Library font exists. */
    private function everyFontOnAllPages() {
        foreach ($this->options['typost_custom_fonts'] as $i => $font) {
            $this->options['typost_custom_fonts'][$i]['load_on_all_pages'] = true;
        }
    }

    public function test_when_every_font_loads_on_all_pages_a_page_preloads_the_fonts_its_content_names() {
        $this->seedFonts();
        $this->everyFontOnAllPages();
        $this->content(['id:5', '"Seven", serif']);

        list($preloads) = $this->frontend();

        $this->assertSame(['/fonts/five.woff2', '/fonts/seven.woff2'], $this->hrefs($preloads));

        // Control: with one conditional font the content was already read
        $this->options['typost_custom_fonts'][0]['load_on_all_pages'] = false;
        list($preloads) = $this->frontend();
        $this->assertSame(['/fonts/five.woff2', '/fonts/seven.woff2'], $this->hrefs($preloads));
    }

    public function test_when_every_font_loads_on_all_pages_the_font_css_and_its_cache_key_do_not_change() {
        $this->seedFonts();
        $this->everyFontOnAllPages();
        $this->content(['id:5']);

        $this->options['typost_preload_fonts'] = '0';
        $this->frontend();
        $css_off = $this->inline['typost-frontend'];
        $keys_off = array_keys($this->transients);

        $this->transients = [];
        $this->content(['id:5']);
        $this->options['typost_preload_fonts'] = '1';
        list($preloads) = $this->frontend();

        $this->assertSame(['/fonts/five.woff2'], $this->hrefs($preloads));
        $this->assertSame($css_off, $this->inline['typost-frontend']);
        $this->assertSame($keys_off, array_keys($this->transients));
    }

    public function test_when_every_font_loads_on_all_pages_a_list_page_preloads_its_content_fonts() {
        global $wp_query;
        $saved_query = isset($wp_query) ? $wp_query : null;
        $this->seedFonts();
        $this->everyFontOnAllPages();
        Functions\when('is_singular')->justReturn(false);
        $wp_query = (object) ['posts' => [(object) ['ID' => 42], (object) ['ID' => 43]]];
        $this->transients['typost_has_styled_archive_' . md5(serialize([42, 43]))] = 'yes';
        $this->transients['typost_used_fonts_archive_' . md5(serialize([42, 43]))] = ['id:5', '"Seven"'];
        Filters\expectApplied('typost_force_enqueue_font_ids')->andReturn([3]);

        try {
            $plugin = $this->freshInstance();
            $plugin->detect_frontend_fonts();
            $plugin->enqueue_frontend_assets();
        } finally {
            $wp_query = $saved_query;
        }

        $this->assertSame(['/fonts/five.woff2', '/fonts/seven.woff2'], $this->hrefs($this->preloadService($plugin)->filter_preload_resources([])));
    }

    public function test_a_family_name_reference_is_preloaded_after_the_content_ids_and_a_forced_font_is_not() {
        $this->seedFonts();
        $this->content(['id:7', '"Five", serif']);
        // Theme CSS can use a forced font on some pages only
        Filters\expectApplied('typost_force_enqueue_font_ids')->andReturn([3]);

        list($preloads) = $this->frontend();

        $this->assertStringContainsString('"Three"', $this->inline['typost-frontend']);
        $this->assertSame(['/fonts/seven.woff2', '/fonts/five.woff2'], $this->hrefs($preloads));
    }

    public function test_a_forced_font_that_the_content_also_names_is_preloaded() {
        $this->seedFonts();
        $this->content(['id:3']);
        Filters\expectApplied('typost_force_enqueue_font_ids')->andReturn([3, 5]);

        list($preloads) = $this->frontend();

        $this->assertSame(['/fonts/three-regular.woff2?v=2'], $this->hrefs($preloads));
    }

    public function test_on_a_list_page_the_detected_content_fonts_are_preloaded_and_the_forced_ones_are_not() {
        global $wp_query;
        $saved_query = isset($wp_query) ? $wp_query : null;
        $this->seedFonts();
        Functions\when('is_singular')->justReturn(false);
        // The cached scan of the list of posts 42 and 43 found font 5
        $wp_query = (object) ['posts' => [(object) ['ID' => 42], (object) ['ID' => 43]]];
        $this->transients['typost_has_styled_archive_' . md5(serialize([42, 43]))] = 'yes';
        $this->transients['typost_used_fonts_archive_' . md5(serialize([42, 43]))] = ['id:5'];
        Filters\expectApplied('typost_force_enqueue_font_ids')->andReturn([7]);

        try {
            $plugin = $this->freshInstance();
            // template_redirect, then wp_enqueue_scripts
            $plugin->detect_frontend_fonts();
            $plugin->enqueue_frontend_assets();
        } finally {
            $wp_query = $saved_query;
        }

        $this->assertStringContainsString('"Seven"', $this->inline['typost-frontend']);
        $this->assertSame(['/fonts/five.woff2'], $this->hrefs($this->preloadService($plugin)->filter_preload_resources([])));
    }

    public function test_a_font_in_the_template_of_a_block_theme_is_preloaded_after_the_content_fonts() {
        $this->seedFonts();
        $this->content(['id:5']);
        $wp_head_done = 0;
        Functions\when('wp_is_block_theme')->justReturn(true);
        Functions\when('did_action')->alias(function ($hook) use (&$wp_head_done) {
            return 'wp_head' === $hook ? $wp_head_done : 0;
        });

        $plugin = $this->freshInstance();
        // template-loader.php: the template loads and renders before wp_head (#481)
        $plugin->start_collecting_rendered_block_fonts('/theme/template-canvas.php');
        $block = '<div class="wp-block-typost"><p style="font-family: var(--font-7)" class="typost-styled" data-font-id="7">Header</p></div>';
        $plugin->collect_rendered_block_font_ids($block, ['blockName' => 'typost/block', 'attrs' => ['fontId' => 7], 'innerBlocks' => []]);
        $wp_head_done = 1;
        $plugin->enqueue_frontend_assets();

        $this->assertSame(['/fonts/five.woff2', '/fonts/seven.woff2'], $this->hrefs($this->preloadService($plugin)->filter_preload_resources([])));
    }

    public function test_a_replaced_font_preloads_its_replacement() {
        $this->seedFonts();
        $this->options['typost_font_replacements'] = ['mappings' => [16 => 5], 'global_load' => [], 'next_id' => 21];
        $this->content(['id:16']);

        list($preloads) = $this->frontend();

        $this->assertSame(['/fonts/five.woff2'], $this->hrefs($preloads));
    }

    public function test_at_most_3_files_by_default_and_the_filter_changes_the_limit() {
        $this->seedFonts();
        $this->content(['id:3', 'id:5', 'id:7', 'id:9']);

        list($preloads) = $this->frontend();
        $this->assertSame(['/fonts/three-regular.woff2?v=2', '/fonts/five.woff2', '/fonts/seven.woff2'], $this->hrefs($preloads));

        Filters\expectApplied('typost_font_preload_limit')->once()->with(3)->andReturn(1);
        list($preloads) = $this->frontend();
        $this->assertSame(['/fonts/three-regular.woff2?v=2'], $this->hrefs($preloads));
    }

    public function test_a_limit_of_0_turns_preloading_off_for_the_page() {
        $this->seedFonts();
        $this->content(['id:3', 'id:20']);
        Filters\expectApplied('typost_font_preload_limit')->andReturn(0);

        list($preloads, $preconnects) = $this->frontend();

        $this->assertSame([], $preloads);
        // The limit counts files; the Adobe Fonts preconnect stays
        $this->assertCount(1, $preconnects);
    }

    public function test_a_bad_filter_value_uses_the_default_or_turns_preloading_off() {
        $this->seedFonts();
        $this->content(['id:3', 'id:5', 'id:7', 'id:9']);

        Filters\expectApplied('typost_font_preload_limit')->andReturn('many');
        list($preloads) = $this->frontend();
        $this->assertCount(3, $preloads);
    }

    public function test_a_negative_filter_value_turns_preloading_off() {
        $this->seedFonts();
        $this->content(['id:3']);

        Filters\expectApplied('typost_font_preload_limit')->andReturn(-1);
        list($preloads) = $this->frontend();
        $this->assertSame([], $preloads);
    }

    public function test_a_page_that_uses_an_adobe_fonts_kit_preconnects_to_the_kit_host() {
        $this->seedFonts();
        $this->content(['id:20']);

        list($preloads, $preconnects, $service) = $this->frontend();

        $this->assertContains('typost-adobe-twk', $this->enqueued);
        // Adobe only: no file to preload (the kit's files are not in the page's own CSS)
        $this->assertSame([], $preloads);
        // crossorigin: the font files load in CORS mode, on their own connection
        $this->assertSame([['href' => 'https://use.typekit.net', 'crossorigin' => 'anonymous']], $preconnects);
        // Other hint types are not changed
        $this->assertSame(['//example.com'], $service->filter_resource_hints(['//example.com'], 'dns-prefetch'));
    }

    public function test_two_kits_on_one_host_get_one_preconnect() {
        $this->seedFonts();
        $this->options['typost_adobe_fonts'][] = ['id' => 'adobe-21', 'name' => 'Other', 'font_id' => 21, 'kit_id' => 'okt', 'font_family' => 'other-pro', 'css_url' => 'https://use.typekit.net/okt.css'];
        $this->content(['id:20', 'id:21']);

        list(, $preconnects) = $this->frontend();

        $this->assertSame([['href' => 'https://use.typekit.net', 'crossorigin' => 'anonymous']], $preconnects);
    }

    public function test_the_option_off_turns_off_the_preloads_and_the_preconnect() {
        $this->seedFonts();
        $this->options['typost_preload_fonts'] = '0';
        $this->content(['id:3', 'id:20']);
        Filters\expectApplied('typost_font_preload_limit')->never();

        list($preloads, $preconnects) = $this->frontend();

        // The fonts still load
        $this->assertContains('typost-adobe-twk', $this->enqueued);
        $this->assertStringContainsString('"Three"', $this->inline['typost-frontend']);
        $this->assertSame([], $preloads);
        $this->assertSame([], $preconnects);
    }

    public function test_the_option_is_on_when_it_was_never_saved_and_when_it_is_on() {
        $this->seedFonts();
        $this->content(['id:3']);
        list($preloads) = $this->frontend();
        $this->assertCount(1, $preloads);

        $this->options['typost_preload_fonts'] = '1';
        list($preloads) = $this->frontend();
        $this->assertCount(1, $preloads);
    }

    public function test_nothing_in_the_editor_or_on_a_feed() {
        $this->seedFonts();
        // The editor reads the edited post, not the page cache: a kit that
        // loads on all pages loads there too
        $this->options['typost_adobe_fonts'][0]['load_on_all_pages'] = true;
        $this->content(['id:3', 'id:20']);

        // The editor runs enqueue_adobe_fonts() for its kits (Typost_Assets)
        $this->is_admin = true;
        $plugin = $this->freshInstance();
        $plugin->enqueue_adobe_fonts();
        $this->assertContains('typost-adobe-twk', $this->enqueued);
        $this->assertSame([], $this->preloadService($plugin)->filter_resource_hints([], 'preconnect'));

        $this->is_admin = false;
        $this->is_feed = true;
        list($preloads, $preconnects) = $this->frontend();
        $this->assertSame([], $preloads);
        $this->assertSame([], $preconnects);
    }

    public function test_the_callbacks_keep_what_other_code_added() {
        $this->seedFonts();
        $this->content(['id:5', 'id:20']);
        $plugin = $this->freshInstance();
        $plugin->enqueue_frontend_assets();
        $service = $this->preloadService($plugin);

        $theirs = ['href' => '/hero.jpg', 'as' => 'image'];
        $this->assertSame([$theirs, ['href' => '/fonts/five.woff2', 'as' => 'font', 'type' => 'font/woff2', 'crossorigin' => 'anonymous']], $service->filter_preload_resources([$theirs]));
        $this->assertSame(['https://a.example', ['href' => 'https://use.typekit.net', 'crossorigin' => 'anonymous']], $service->filter_resource_hints(['https://a.example'], 'preconnect'));
        // Not an array (another filter broke it): left as it is
        $this->assertSame('broken', $service->filter_preload_resources('broken'));
        $this->assertSame('broken', $service->filter_resource_hints('broken', 'preconnect'));
    }

    public function test_the_hooks_are_registered() {
        $main = file_get_contents(TYPOST_PLUGIN_DIR . '/typography-stylist.php');
        $this->assertStringContainsString("add_filter('wp_preload_resources', array(\$this->font_preload(), 'filter_preload_resources'));", $main);
        $this->assertStringContainsString("add_filter('wp_resource_hints', array(\$this->font_preload(), 'filter_resource_hints'), 10, 2);", $main);
    }
}
