<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;

/**
 * Tests for the language marks that the render_block filter writes into the
 * screen reader copy of a Typography Stylist block (#612).
 *
 * save.js removes every tag from the screen reader copy, so text with core's
 * Language format (<bdo lang dir>) had its language in the styled copy only,
 * which has aria-hidden="true". LinkedBlockRenderTest has the links, which
 * the same filter writes.
 */
class LanguageMarkRenderTest extends TestCase {

    const FRENCH = '<bdo lang="fr" dir="ltr">';

    protected function setUp(): void {
        parent::setUp();

        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }
    }

    /**
     * The rendered block without the place of each link, which has its own
     * tests in LinkedBlockRenderTest.
     */
    private function render($html) {
        $reflection = new \ReflectionClass(\Typost::class);
        $plugin = $reflection->newInstanceWithoutConstructor();
        $out = $plugin->mark_up_screen_reader_copy($html, array('blockName' => 'typost/block'));
        return preg_replace('/ style="--typost-link-place:\d+"/', '', $out);
    }

    /**
     * A block as save.js writes it.
     */
    private static function block($screen_reader, $styled, $styled_class = 'typost-styled') {
        return '<div class="wp-block-typost"><h2 class="screen-reader-text">' . $screen_reader . '</h2>'
            . '<h2 style="font-weight:400" class="' . $styled_class . '" aria-hidden="true">' . $styled . '</h2></div>';
    }

    public function test_the_language_mark_of_a_saved_block_is_in_the_screen_reader_copy() {
        // What the editor saved (tests/e2e/fixtures/saved-markup): the
        // filter must read the real output of save()
        $saved = file_get_contents(TYPOST_PLUGIN_DIR . '/tests/e2e/fixtures/saved-markup/language.html');
        $this->assertStringContainsString('<h2 class="visually-hidden">Say bonjour to all</h2>', $saved);
        $html = trim(preg_replace('/<!--.*?-->/s', '', $saved));

        // The styled first letter does not split the word, and the styled
        // copy does not change
        $expected = str_replace(
            '<h2 class="visually-hidden">Say bonjour to all</h2>',
            '<h2 class="visually-hidden">Say ' . self::FRENCH . 'bonjour</bdo> to all</h2>',
            $html
        );
        $this->assertSame($expected, $this->render($html));
        $this->assertSame($expected, $this->render($expected), 'running twice changes nothing more');
    }

    /**
     * @dataProvider styled_copies
     */
    public function test_the_screen_reader_copy_has_the_language_marks_and_no_other_tag($styled, $screen_reader) {
        $this->assertSame(self::block($screen_reader, $styled), $this->render(self::block('unused', $styled)));
    }

    public function styled_copies() {
        return array(
            'other formats around it and in it' => array(
                '<strong>Say</strong> <em>' . self::FRENCH . '<sup>bon</sup>jour</bdo></em>, <abbr title="All">all</abbr>',
                'Say ' . self::FRENCH . 'bonjour</bdo>, all',
            ),
            'right to left' => array(
                'Say <bdo lang="ar" dir="rtl">مرحبا</bdo>',
                'Say <bdo lang="ar" dir="rtl">مرحبا</bdo>',
            ),
            'a mark in a mark' => array(
                self::FRENCH . 'bon <bdo lang="de" dir="ltr">Tag</bdo> jour</bdo>',
                self::FRENCH . 'bon <bdo lang="de" dir="ltr">Tag</bdo> jour</bdo>',
            ),
            'a line break in it' => array(
                self::FRENCH . 'bon<br>jour</bdo><br>all',
                self::FRENCH . 'bon jour</bdo> all',
            ),
            // Only the language of another element, not what the element is
            'another element with a language' => array(
                '<strong lang="fr" class="x">bonjour</strong> <span class="typost-styled" lang="de" style="font-weight:700">G<span class="typost-styled">u</span>t</span>',
                '<span lang="fr">bonjour</span> <span lang="de">Gut</span>',
            ),
            'an anchor with a language, no href' => array(
                '<a id="x" lang="fr">bonjour</a>',
                '<span lang="fr">bonjour</span>',
            ),
            'only the lang and the dir' => array(
                '<bdo class="x" lang="fr" style="color:red" id="y" dir="ltr" data-lang="de">bonjour</bdo>',
                self::FRENCH . 'bonjour</bdo>',
            ),
            // The quotes stay as they are: the value of one attribute never
            // becomes another attribute
            'a quote in the value' => array(
                '<bdo lang=\'fr" onfocus="alert(1)\'>bonjour</bdo>',
                '<bdo lang=\'fr" onfocus="alert(1)\'>bonjour</bdo>',
            ),
            'an end tag missing' => array(
                'Say ' . self::FRENCH . 'bon<strong>jour',
                'Say ' . self::FRENCH . 'bonjour</bdo>',
            ),
            'an end tag too many, and a comment' => array(
                'Say</em> ' . self::FRENCH . '<!-- lang -->bon<img src="x.png" alt="x">jour</bdo></bdo>',
                'Say ' . self::FRENCH . 'bonjour</bdo>',
            ),
        );
    }

    /**
     * Two marks in the same language with nothing between them are one: the
     * editor writes two when a style starts or ends inside the marked word.
     * This is what it writes for "bonjour" as French, then "Say b" styled.
     */
    public function test_a_word_in_two_marks_is_one_word() {
        $styled = '<span class="typost-styled">Say ' . self::FRENCH . 'b</bdo></span>' . self::FRENCH . 'onjour</bdo> <bdo lang="de" dir="ltr">Gu</bdo><bdo lang="nl" dir="ltr">t</bdo>';

        $this->assertSame(
            self::block('Say ' . self::FRENCH . 'bonjour</bdo> <bdo lang="de" dir="ltr">Gu</bdo><bdo lang="nl" dir="ltr">t</bdo>', $styled),
            $this->render(self::block('Say bonjour Gut', $styled))
        );
    }

    /**
     * Markup written by hand can have both orders. The editor writes lang
     * first in the whole text, and kses writes dir first.
     */
    public function test_the_order_of_the_attributes_does_not_split_a_word() {
        $styled = '<strong>Say <bdo dir="ltr" lang="fr">b</bdo></strong>' . self::FRENCH . 'onjour</bdo> <bdo lang="ar" dir="rtl">x</bdo><bdo dir="ltr" lang="ar">y</bdo>';

        $this->assertSame(
            self::block('Say ' . self::FRENCH . 'bonjour</bdo> <bdo lang="ar" dir="rtl">x</bdo><bdo lang="ar" dir="ltr">y</bdo>', $styled),
            $this->render(self::block('Say bonjour xy', $styled)),
            'one mark for one language and direction, and two for two directions'
        );
    }

    /**
     * @dataProvider unchanged_markup
     */
    public function test_a_block_with_no_language_mark_is_unchanged($styled) {
        // "unused": a copy that the filter builds again would be another one
        $html = self::block('unused', $styled);
        $this->assertSame($html, $this->render($html));
    }

    public function unchanged_markup() {
        return array(
            'no tag'                  => array('Moonlit garden'),
            'the text of a mark'      => array('Write <code>&lt;bdo lang="fr"&gt;</code> or lang = fr'),
            'a direction only'        => array('<bdo dir="rtl">Moonlit</bdo>'),
            'another attribute'       => array('<span data-lang="fr" title=" lang=fr">Moonlit</span>'),
        );
    }

    /**
     * @dataProvider links
     */
    public function test_a_block_with_a_link_and_a_language_mark_has_both($styled, $screen_reader, $styled_after) {
        $this->assertSame(self::block($screen_reader, $styled_after), $this->render(self::block('unused', $styled)));
    }

    public function links() {
        $link  = '<a href="/g" data-typost-link="1">';
        $clone = '<a href="/g" tabindex="-1" data-typost-link="1">';
        return array(
            'next to each other' => array(
                'Read <a href="/g">the guide</a> or say ' . self::FRENCH . 'bonjour</bdo>',
                'Read ' . $link . 'the guide</a> or say ' . self::FRENCH . 'bonjour</bdo>',
                'Read ' . $clone . 'the guide</a> or say ' . self::FRENCH . 'bonjour</bdo>',
            ),
            'a link in a mark' => array(
                self::FRENCH . 'Lire <a href="/g">le guide</a></bdo>',
                self::FRENCH . 'Lire ' . $link . 'le guide</a></bdo>',
                self::FRENCH . 'Lire ' . $clone . 'le guide</a></bdo>',
            ),
            'a mark in a link' => array(
                '<a href="/g">Say ' . self::FRENCH . 'bonjour</bdo></a>',
                $link . 'Say ' . self::FRENCH . 'bonjour</bdo></a>',
                $clone . 'Say ' . self::FRENCH . 'bonjour</bdo></a>',
            ),
            'a link with a language' => array(
                '<a href="/g" lang="fr">le guide</a>',
                '<a href="/g" lang="fr" data-typost-link="1">le guide</a>',
                '<a href="/g" lang="fr" tabindex="-1" data-typost-link="1">le guide</a>',
            ),
            // Each joins the one before it only when its start tag is the same
            'two links in two marks' => array(
                self::FRENCH . '<a href="/g">un</a></bdo>' . self::FRENCH . '<a href="/h">deux</a></bdo>',
                self::FRENCH . $link . 'un</a><a href="/h" data-typost-link="2">deux</a></bdo>',
                self::FRENCH . $clone . 'un</a></bdo>' . self::FRENCH . '<a href="/h" tabindex="-1" data-typost-link="2">deux</a></bdo>',
            ),
            'one link in parts, in two marks' => array(
                self::FRENCH . '<a href="/g">un</a></bdo>' . self::FRENCH . '<a href="/g">deux</a></bdo>',
                self::FRENCH . $link . 'undeux</a></bdo>',
                self::FRENCH . $clone . 'un</a></bdo>' . self::FRENCH . $clone . 'deux</a></bdo>',
            ),
        );
    }

    /**
     * @dataProvider fit_lines
     */
    public function test_a_mark_over_fit_lines_is_one_mark($lines, $screen_reader) {
        $styled = '';
        foreach ($lines as $line) {
            $styled .= '<span class="typost-line" style="font-size:calc(0.5 * 100cqi)">' . $line . '</span>';
        }
        $out = $this->render(self::block('unused', $styled, 'typost-styled typost-fit'));

        $this->assertStringContainsString('<h2 class="screen-reader-text">' . $screen_reader . '</h2>', $out);
    }

    public function fit_lines() {
        $link = '<a href="/s" data-typost-link="1">';
        return array(
            'one mark in one line' => array(
                array('Say ' . self::FRENCH . 'bonjour</bdo>', 'to all'),
                'Say ' . self::FRENCH . 'bonjour</bdo> to all',
            ),
            'three lines' => array(
                array(self::FRENCH . 'Soldes</bdo>', '<span class="typost-styled">' . self::FRENCH . 'd\'été</bdo></span>', self::FRENCH . 'ici</bdo>'),
                self::FRENCH . 'Soldes d\'été ici</bdo>',
            ),
            'an empty part at the end of a line' => array(
                array('Say' . self::FRENCH . '</bdo>', self::FRENCH . 'bon jour</bdo>'),
                'Say' . self::FRENCH . ' bon jour</bdo>',
            ),
            'another language in each line' => array(
                array(self::FRENCH . 'Bonjour</bdo>', '<bdo lang="de" dir="ltr">Hallo</bdo>'),
                self::FRENCH . 'Bonjour</bdo> <bdo lang="de" dir="ltr">Hallo</bdo>',
            ),
            'a mark in a link over two lines' => array(
                array('<a href="/s">' . self::FRENCH . 'Soldes</bdo></a>', '<a href="/s">' . self::FRENCH . 'd\'été</bdo></a>'),
                $link . self::FRENCH . 'Soldes d\'été</bdo></a>',
            ),
            'a link in a mark over two lines' => array(
                array(self::FRENCH . '<a href="/s">Soldes</a></bdo>', self::FRENCH . '<a href="/s">d\'été</a> ici</bdo>'),
                self::FRENCH . $link . 'Soldes d\'été</a> ici</bdo>',
            ),
        );
    }
}
