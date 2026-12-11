<?php
/**
 * "Show text first" (#488): which Adobe Fonts kits keep blocking the first
 * paint on a page, and how a kit that does not block is printed.
 *
 * A kit keeps blocking when the page uses one of its fonts for text whose
 * layout was measured with the real font: fit-to-width lines (ratios
 * measured with the font) and a First Letter Hang (an em offset set for the
 * real letter shape).
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

class AdobeKitBlockingTest extends TestCase {

    /** @var array Simulated wp_options storage */
    private $options = array();

    /** @var array Hook name => callback(value, ...args) for apply_filters */
    private $filters = array();

    /** Kits as get_adobe_fonts() returns them. */
    private $kits = array(
        array('id' => 'adobe-a-1', 'kit_id' => 'adobe-a', 'font_id' => 1, 'font_family' => 'bookmania'),
        array('id' => 'adobe-b-11', 'kit_id' => 'adobe-b', 'font_id' => 11, 'font_family' => 'please-vf'),
        array('id' => 'adobe-b-12', 'kit_id' => 'adobe-b', 'font_id' => 12, 'font_family' => 'please-poster-vf'),
        array('id' => 'adobe-c-20', 'kit_id' => 'adobe-c', 'font_id' => 20, 'font_family' => 'neo-sans', 'load_on_all_pages' => true),
        array('id' => 'adobe-d-30', 'kit_id' => 'adobe-d', 'font_id' => 30, 'font_families' => array('liza-text', 'liza-caps')),
    );

    protected function setUp(): void {
        parent::setUp();

        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }

        $this->options = array();
        $this->filters = array();
        $options = &$this->options;
        $filters = &$this->filters;
        Functions\when('get_option')->alias(function ($key, $default = false) use (&$options) {
            return array_key_exists($key, $options) ? $options[$key] : $default;
        });
        Functions\when('apply_filters')->alias(function ($hook, $value) use (&$filters) {
            $args = func_get_args();
            return isset($filters[$hook]) ? call_user_func_array($filters[$hook], array_slice($args, 1)) : $value;
        });
    }

    private function typost() {
        return (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();
    }

    /** The font detection service of a Typost instance, which holds this code (#378). */
    private function detection($typost) {
        $accessor = new \ReflectionMethod(\Typost::class, 'font_detection');
        $accessor->setAccessible(true);
        return $accessor->invoke($typost);
    }

    private function call($typost, $method, array $args) {
        $reflection = new \ReflectionMethod(\Typost_Font_Detection::class, $method);
        $reflection->setAccessible(true);
        return $reflection->invokeArgs($this->detection($typost), $args);
    }

    /**
     * The fonts of the measured elements in one piece of markup.
     *
     * @return array{refs: string[], inherits: bool}
     */
    private function measured($html) {
        $refs = array();
        $inherits = false;
        $typost = $this->typost();
        $method = new \ReflectionMethod(\Typost_Font_Detection::class, 'collect_measured_font_refs');
        $method->setAccessible(true);
        $method->invokeArgs($this->detection($typost), array($html, &$refs, &$inherits));
        $refs = array_values(array_unique($refs));
        sort($refs);
        return array('refs' => $refs, 'inherits' => $inherits);
    }

    private function savedFixture($name) {
        return file_get_contents(TYPOST_PLUGIN_DIR . '/tests/e2e/fixtures/saved-markup/' . $name);
    }

    // ---------------------------------------------------------------------
    // Measured elements in content
    // ---------------------------------------------------------------------

    public function test_the_saved_first_letter_hang_fixture_is_measured_text_with_the_theme_font() {
        $this->assertSame(array('refs' => array(), 'inherits' => true), $this->measured($this->savedFixture('first-letter-hang.html')));
    }

    public function test_the_saved_fit_fixture_is_measured_text_with_the_theme_font() {
        $this->assertSame(array('refs' => array(), 'inherits' => true), $this->measured($this->savedFixture('fit-rem-word-sizes.html')));
    }

    public function test_a_saved_block_without_fit_or_hang_is_not_measured() {
        $this->assertSame(array('refs' => array(), 'inherits' => false), $this->measured($this->savedFixture('responsive-rem.html')));
        $this->assertSame(array('refs' => array(), 'inherits' => false), $this->measured($this->savedFixture('inline-spans.html')));
    }

    public function test_a_fit_heading_counts_its_own_font_and_the_fonts_of_its_spans() {
        $html = '<div class="wp-block-typost"><h2 class="visually-hidden">Big news</h2>'
            . '<h2 style="font-family:var(--font-12);font-size:clamp(1rem, 2rem + 3vw, 4rem)" class="typost-styled typost-fit" aria-hidden="true" data-font-id="12">'
            . '<span class="typost-line" style="font-size:calc(0.1444 * 100cqi)">Big <span class="typost-styled" data-font-id="31" style="font-family:var(--font-31)">news</span></span></h2></div>'
            . '<p class="typost-styled" style="font-family:var(--font-11)" data-font-id="11">Body text in another kit.</p>';
        $this->assertSame(array('refs' => array('id:12', 'id:31'), 'inherits' => false), $this->measured($html));
    }

    public function test_a_hang_counts_only_above_zero() {
        $hung = '<h2 style="font-family:var(--font-1);--typost-hang:0.12" class="typost-styled" data-font-id="1">Swash</h2>';
        $this->assertSame(array('refs' => array('id:1'), 'inherits' => false), $this->measured($hung));
        // An override of a style's hang to none (#451) writes 0
        $none = '<h2 style="font-family:var(--font-1);--typost-hang:0" class="typost-styled typost-ps-3" data-font-id="1">Swash</h2>';
        $this->assertSame(array('refs' => array(), 'inherits' => false), $this->measured($none));
    }

    public function test_a_family_name_counts() {
        $html = '<h1 class="typost-styled typost-fit" data-font="bookmania, serif">Title</h1>';
        $this->assertSame(array('refs' => array('bookmania, serif'), 'inherits' => false), $this->measured($html));
    }

    public function test_the_element_ends_at_its_own_end_tag() {
        $html = '<div class="typost-fit"><div>inner</div><span data-font-id="2">a</span></div><span data-font-id="3">after</span>';
        $this->assertSame(array('refs' => array('id:2'), 'inherits' => true), $this->measured($html));
    }

    public function test_a_missing_end_tag_counts_the_rest_of_the_markup() {
        $html = '<h2 class="typost-fit">Title <span data-font-id="4">x</span><p data-font-id="5">y</p>';
        $this->assertSame(array('refs' => array('id:4', 'id:5'), 'inherits' => true), $this->measured($html));
    }

    public function test_a_class_is_matched_as_a_whole_token() {
        $this->assertSame(array('refs' => array(), 'inherits' => false), $this->measured('<h2 class="typost-fit-preview" data-font-id="6">x</h2>'));
    }

    public function test_classes_from_the_filter_mark_measured_text_and_style_fonts_count() {
        // Paragraph Styles: style 5 has a hang and font 33; style 50 has neither.
        $this->filters['typost_measured_layout_classes'] = function ($classes, $html) {
            $classes[] = 'typost-ps-5';
            $classes[] = 'not a class';
            return $classes;
        };
        $this->filters['typost_content_font_ids'] = function ($ids, $content) {
            if (preg_match('/typost-ps-5\b/', $content)) {
                $ids[] = 33;
            }
            return $ids;
        };
        $html = '<!-- wp:paragraph {"className":"typost-ps-5"} --><p class="typost-ps-5">Once upon a time</p><!-- /wp:paragraph -->'
            . '<p class="typost-ps-50" data-font-id="7">Body</p>';
        $this->assertSame(array('refs' => array('id:33'), 'inherits' => false), $this->measured($html));
    }

    public function test_markup_without_a_marker_is_not_parsed() {
        $calls = 0;
        $this->filters['typost_content_font_ids'] = function ($ids) use (&$calls) {
            $calls++;
            return $ids;
        };
        $this->assertSame(array('refs' => array(), 'inherits' => false), $this->measured('<p data-font-id="9" style="font-family:var(--font-9)">Body</p>'));
        $this->assertSame(0, $calls);
    }

    // ---------------------------------------------------------------------
    // Which kits block
    // ---------------------------------------------------------------------

    private function select(array $loaded, array $ids, array $families = array(), $inherits = false, array $forced = array()) {
        return $this->call($this->typost(), 'select_blocking_adobe_kits', array($this->kits, $loaded, $ids, $families, $inherits, $forced));
    }

    public function test_a_kit_blocks_when_measured_text_uses_one_of_its_fonts() {
        $loaded = array('adobe-a', 'adobe-b', 'adobe-c');
        $this->assertSame(array('adobe-b'), $this->select($loaded, array(12)));
        $this->assertSame(array(), $this->select($loaded, array()));
    }

    public function test_family_names_match_both_entry_shapes() {
        $loaded = array('adobe-a', 'adobe-d');
        $this->assertSame(array('adobe-a'), $this->select($loaded, array(), array('bookmania')));
        $this->assertSame(array('adobe-d'), $this->select($loaded, array(), array('liza-caps')));
    }

    public function test_a_kit_the_page_does_not_load_is_never_listed() {
        $this->assertSame(array(), $this->select(array('adobe-a'), array(12)));
    }

    public function test_text_with_the_theme_font_keeps_kits_for_every_page_blocking() {
        $loaded = array('adobe-a', 'adobe-b', 'adobe-c');
        // Font 1 forced by the theme, kit C loads on all pages, kit B only
        // because the content uses it.
        $this->assertSame(array('adobe-a', 'adobe-c'), $this->select($loaded, array(), array(), true, array(1)));
        $this->assertSame(array('adobe-c'), $this->select($loaded, array(), array(), true, array()));
        // Without inherited text, forced and all-pages kits do not block.
        $this->assertSame(array(), $this->select($loaded, array(), array(), false, array(1)));
    }

    public function test_the_page_decision_reads_the_queried_post_and_resolves_replacements() {
        // Font 16 was deleted and replaced by font 12 (kit B).
        $this->options['typost_font_replacements'] = array('mappings' => array(16 => '12'), 'global_load' => array(), 'next_id' => 40);
        $post = (object) array(
            'ID'           => 5,
            'post_content' => '<!-- wp:typost/block {"fontId":16,"fontSize":"fit"} --><div class="wp-block-typost"><h2 class="typost-styled typost-fit" data-font-id="16" style="font-family:var(--font-16)">Fit</h2></div><!-- /wp:typost/block -->'
                . '<p class="typost-styled" data-font-id="1">Body in kit A</p>',
        );
        Functions\when('is_singular')->justReturn(true);
        Functions\when('get_queried_object')->justReturn($post);
        $GLOBALS['wp_query'] = (object) array('posts' => array($post));

        $blocking = $this->call($this->typost(), 'get_blocking_adobe_kit_ids', array($this->kits, array('adobe-a', 'adobe-b'), array(1)));
        $this->assertSame(array('adobe-b'), $blocking);
    }

    public function test_the_page_decision_reads_each_post_of_a_list_page() {
        $first = (object) array('ID' => 6, 'post_excerpt' => '', 'post_content' => '<p class="typost-styled" data-font-id="11">Body</p>');
        $second = (object) array('ID' => 7, 'post_excerpt' => '', 'post_content' => '<h2 class="typost-styled typost-fit" data-font-id="1">Fit</h2>');
        Functions\when('is_singular')->justReturn(false);
        $GLOBALS['wp_query'] = (object) array('posts' => array($first, $second));

        $blocking = $this->call($this->typost(), 'get_blocking_adobe_kit_ids', array($this->kits, array('adobe-a', 'adobe-b'), array()));
        $this->assertSame(array('adobe-a'), $blocking);
    }

    // ---------------------------------------------------------------------
    // The printed link
    // ---------------------------------------------------------------------

    private function shownFirst(array $handles) {
        $typost = $this->typost();
        $property = new \ReflectionProperty(\Typost_Font_Detection::class, 'adobe_kit_handles_shown_first');
        $property->setAccessible(true);
        $property->setValue($this->detection($typost), array_fill_keys($handles, true));
        return $typost;
    }

    public function test_a_kit_shown_first_loads_as_print_with_an_onload_switch_and_a_noscript_copy() {
        $typost = $this->shownFirst(array('typost-adobe-adobe-b'));
        // The form WordPress prints (single quotes), and a form with double quotes.
        $single = "<link rel='stylesheet' id='typost-adobe-adobe-b-css' href='https://use.typekit.net/b.css?ver=adobe-b' media='all' />\n";
        $this->assertSame(
            "<link rel='stylesheet' id='typost-adobe-adobe-b-css' href='https://use.typekit.net/b.css?ver=adobe-b' media=\"print\" onload=\"this.onload=null;this.media='all'\" />\n"
            // The copy has no id: without JavaScript both links are elements.
            . "<noscript><link rel='stylesheet' href='https://use.typekit.net/b.css?ver=adobe-b' media='all' /></noscript>\n",
            $typost->filter_adobe_kit_style_tag($single, 'typost-adobe-adobe-b')
        );
        $double = '<link rel="stylesheet" id="typost-adobe-adobe-b-css" href="https://use.typekit.net/b.css?ver=adobe-b" media="all">' . "\n";
        $this->assertStringContainsString('media="print" onload="this.onload=null;this.media=\'all\'">', $typost->filter_adobe_kit_style_tag($double, 'typost-adobe-adobe-b'));
    }

    // ---------------------------------------------------------------------
    // The template markup copy (review of #488)
    // ---------------------------------------------------------------------

    private function withCollectedMarkup($typost, $markup) {
        $property = new \ReflectionProperty(\Typost_Font_Detection::class, 'rendered_block_markup');
        $property->setAccessible(true);
        $property->setValue($this->detection($typost), array($markup));
    }

    private function markupCopy($typost) {
        $property = new \ReflectionProperty(\Typost_Font_Detection::class, 'rendered_block_markup_read');
        $property->setAccessible(true);
        return $property->getValue($this->detection($typost));
    }

    public function test_the_template_markup_is_not_kept_when_kits_wait() {
        $markup = '<h2 class="typost-styled typost-fit" data-font-id="12">Fit</h2>';
        foreach (array(null, 'wait') as $mode) {
            if (null === $mode) {
                unset($this->options['typost_adobe_fonts_loading']);
            } else {
                $this->options['typost_adobe_fonts_loading'] = $mode;
            }
            $typost = $this->typost();
            $this->withCollectedMarkup($typost, $markup);
            $this->assertSame(array(12), $this->call($typost, 'get_rendered_block_font_ids', array()), var_export($mode, true));
            $this->assertSame(array(), $this->markupCopy($typost), var_export($mode, true));
        }
    }

    public function test_with_show_text_first_the_markup_read_by_the_font_scan_still_decides_the_kits() {
        // The font CSS (enqueue_custom_fonts_optimized()) reads and frees the
        // collected markup before enqueue_adobe_fonts() runs.
        $this->options['typost_adobe_fonts_loading'] = 'swap';
        $markup = '<h2 class="typost-styled typost-fit" data-font-id="12">Fit</h2>';
        $typost = $this->typost();
        $this->withCollectedMarkup($typost, $markup);
        $this->call($typost, 'get_rendered_block_font_ids', array());
        $this->assertSame(array($markup), $this->markupCopy($typost));

        Functions\when('is_singular')->justReturn(false);
        $GLOBALS['wp_query'] = (object) array('posts' => array());
        $this->assertSame(array('adobe-b'), $this->call($typost, 'get_blocking_adobe_kit_ids', array($this->kits, array('adobe-a', 'adobe-b'), array())));
    }

    // ---------------------------------------------------------------------
    // enqueue_adobe_fonts() leaves the default and the editor alone
    // ---------------------------------------------------------------------

    /**
     * Run enqueue_adobe_fonts() with two kits that load on all pages, and
     * record the styles it enqueues and the filters it adds.
     */
    private function enqueue($admin) {
        $this->options['typost_adobe_fonts'] = array(
            array('id' => 'adobe-a-1', 'kit_id' => 'adobe-a', 'font_id' => 1, 'font_family' => 'bookmania', 'css_url' => 'https://use.typekit.net/a.css', 'load_on_all_pages' => true),
            array('id' => 'adobe-b-11', 'kit_id' => 'adobe-b', 'font_id' => 11, 'font_family' => 'please-vf', 'css_url' => 'https://use.typekit.net/b.css', 'load_on_all_pages' => true),
        );
        $record = (object) array('styles' => array(), 'filters' => array());
        Functions\when('is_admin')->justReturn($admin);
        // A frontend page, not a feed or an embed (the #433 preconnect)
        Functions\when('is_feed')->justReturn(false);
        Functions\when('is_embed')->justReturn(false);
        Functions\when('esc_url')->returnArg();
        Functions\when('has_filter')->justReturn(false);
        Functions\when('wp_enqueue_style')->alias(function ($handle) use ($record) {
            $record->styles[] = $handle;
        });
        Functions\when('add_filter')->alias(function ($hook) use ($record) {
            $record->filters[] = $hook;
            return true;
        });
        // A page with body text only: no measured text.
        Functions\when('is_singular')->justReturn(true);
        Functions\when('get_queried_object')->justReturn((object) array('ID' => 9, 'post_content' => '<p data-font-id="11">Body</p>'));

        $typost = $this->typost();
        $typost->enqueue_adobe_fonts();
        $property = new \ReflectionProperty(\Typost_Font_Detection::class, 'adobe_kit_handles_shown_first');
        $property->setAccessible(true);
        $record->shown_first = $property->getValue($this->detection($typost));
        return $record;
    }

    public function test_by_default_kits_are_enqueued_as_before() {
        foreach (array(null, 'wait') as $mode) {
            if (null !== $mode) {
                $this->options['typost_adobe_fonts_loading'] = $mode;
            }
            $record = $this->enqueue(false);
            $this->assertSame(array('typost-adobe-adobe-a', 'typost-adobe-adobe-b'), $record->styles, var_export($mode, true));
            $this->assertNotContains('style_loader_tag', $record->filters, var_export($mode, true));
            $this->assertSame(array(), $record->shown_first, var_export($mode, true));
        }
    }

    public function test_the_editor_enqueues_kits_as_before_with_show_text_first() {
        $this->options['typost_adobe_fonts_loading'] = 'swap';
        $record = $this->enqueue(true);
        $this->assertSame(array('typost-adobe-adobe-a', 'typost-adobe-adobe-b'), $record->styles);
        $this->assertNotContains('style_loader_tag', $record->filters);
        $this->assertSame(array(), $record->shown_first);
    }

    public function test_on_the_frontend_show_text_first_marks_the_kits_and_adds_the_filter() {
        // Control for the two tests above: the same run on the frontend.
        $this->options['typost_adobe_fonts_loading'] = 'swap';
        $record = $this->enqueue(false);
        $this->assertSame(array('typost-adobe-adobe-a', 'typost-adobe-adobe-b'), $record->styles);
        $this->assertSame(array('style_loader_tag'), $record->filters);
        $this->assertSame(array('typost-adobe-adobe-a' => true, 'typost-adobe-adobe-b' => true), $record->shown_first);
    }

    public function test_other_handles_and_unknown_tag_forms_are_left_as_they_are() {
        $typost = $this->shownFirst(array('typost-adobe-adobe-b'));
        $blocking = "<link rel='stylesheet' id='typost-adobe-adobe-a-css' href='https://use.typekit.net/a.css' media='all' />\n";
        $this->assertSame($blocking, $typost->filter_adobe_kit_style_tag($blocking, 'typost-adobe-adobe-a'));
        $no_media = "<link rel='stylesheet' id='typost-adobe-adobe-b-css' href='https://use.typekit.net/b.css' />\n";
        $this->assertSame($no_media, $typost->filter_adobe_kit_style_tag($no_media, 'typost-adobe-adobe-b'));
        $this->assertNull($typost->filter_adobe_kit_style_tag(null, 'typost-adobe-adobe-b'));
    }
}
