<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;

/**
 * Tests for the render_block filter that makes the links of a Typography
 * Stylist block work for screen reader and keyboard users (#613).
 *
 * save.js removes every tag from the screen reader copy and keeps the links
 * in the styled copy, which has aria-hidden="true". The filter writes the
 * links into the screen reader copy and takes the ones in the styled copy out
 * of the Tab order.
 */
class LinkedBlockRenderTest extends TestCase {

    protected function setUp(): void {
        parent::setUp();

        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            $loaded = true;
        }
    }

    private function render($html, $block_name = 'typost/block') {
        $reflection = new \ReflectionClass(\Typost::class);
        $plugin = $reflection->newInstanceWithoutConstructor();
        return $plugin->add_links_to_screen_reader_copy($html, array('blockName' => $block_name));
    }

    /**
     * A block as save.js writes it.
     */
    private static function block($screen_reader, $styled, $styled_class = 'typost-styled') {
        return '<div class="wp-block-typost"><h2 class="screen-reader-text">' . $screen_reader . '</h2>'
            . '<h2 style="font-weight:400" class="' . $styled_class . '" aria-hidden="true">' . $styled . '</h2></div>';
    }

    public function test_the_links_of_a_saved_block_are_in_the_screen_reader_copy() {
        // What the editor saved (tests/e2e/fixtures/saved-markup): the
        // filter must read the real output of save()
        $saved = file_get_contents(TYPOST_PLUGIN_DIR . '/tests/e2e/fixtures/saved-markup/link.html');
        $this->assertStringContainsString('<h2 class="visually-hidden">Read the guide or say bonjour</h2>', $saved);
        $html = "\n" . trim(preg_replace('/<!--.*?-->/s', '', $saved)) . "\n";

        $this->assertSame(
            "\n" . '<div class="wp-block-typost">'
            . '<h2 class="visually-hidden">Read <a href="#guide" data-typost-link="1">the guide</a> or say <a href="#bonjour" target="_blank" rel="noreferrer noopener" data-typost-link="2">bonjour</a></h2>'
            . '<h2 style="font-weight:400" class="typost-styled" aria-hidden="true">Read <a href="#guide" tabindex="-1" data-typost-link="1">the <span class="typost-styled" data-features="swsh" style="font-feature-settings: &quot;swsh&quot; 1">guide</span></a> or say <a href="#bonjour" target="_blank" rel="noreferrer noopener" tabindex="-1" data-typost-link="2">bonjour</a></h2>'
            . '</div>' . "\n",
            $this->render($html)
        );
    }

    /**
     * @dataProvider unchanged_markup
     */
    public function test_a_block_with_no_link_is_unchanged($html, $block_name = 'typost/block') {
        $this->assertSame($html, $this->render($html, $block_name));
    }

    public function unchanged_markup() {
        $link = self::block('Guide', '<a href="/g">Guide</a>');
        return array(
            'no link'               => array(self::block('Moonlit garden', 'Moonlit<br>garden')),
            'another tag with an a' => array(self::block('CSS', '<abbr title="Cascading Style Sheets">CSS</abbr>')),
            // Not a link and not a Tab stop
            'an anchor, no href'    => array(self::block('Moonlit', '<a id="x">Moonlit</a>')),
            'another block'         => array($link, 'core/heading'),
            'no aria-hidden copy'   => array(str_replace(' aria-hidden="true"', '', $link)),
            'one copy only'         => array('<div class="wp-block-typost"><h2 aria-hidden="true"><a href="/g">Guide</a></h2></div>'),
        );
    }

    public function test_running_twice_changes_nothing_more() {
        $once = $this->render(self::block('Guide', '<a href="/g" id="ref">Guide</a>'));

        $this->assertStringContainsString('data-typost-link="1"', $once);
        $this->assertSame($once, $this->render($once));
    }

    /**
     * @dataProvider wrappers
     */
    public function test_every_tag_and_wrapper_of_the_block_is_read($open, $tag) {
        $html = $open . '<' . $tag . ' class="my-hidden">Go</' . $tag . '><' . $tag . ' class="typost-styled" aria-hidden="true" data-font-id="3"><a href="/g">Go</a></' . $tag . '></div>';

        $this->assertSame(
            $open . '<' . $tag . ' class="my-hidden"><a href="/g" data-typost-link="1">Go</a></' . $tag . '><' . $tag . ' class="typost-styled" aria-hidden="true" data-font-id="3"><a href="/g" tabindex="-1" data-typost-link="1">Go</a></' . $tag . '></div>',
            $this->render($html)
        );
    }

    public function wrappers() {
        return array(
            'heading'                 => array('<div class="wp-block-typost">', 'h1'),
            'paragraph'               => array('<div class="wp-block-typost">', 'p'),
            'div'                     => array('<div class="wp-block-typost">', 'div'),
            'wrapper with attributes' => array('<div id="top" class="wp-block-typost alignwide" style="color:red">', 'h2'),
        );
    }

    public function test_the_two_copies_share_the_attributes_of_the_link() {
        $out = $this->render(self::block('Go', '<a class="popup" style="color:red" href="/g?a=1&amp;b=2" id="ref-1" aria-label="Go there" data-id="7" tabindex="0" download>Go</a>'));

        // An id is on one element only: the one that can take focus
        $this->assertSame(self::block(
            '<a class="popup" href="/g?a=1&amp;b=2" id="ref-1" aria-label="Go there" data-id="7" download data-typost-link="1">Go</a>',
            '<a class="popup" style="color:red" href="/g?a=1&amp;b=2" aria-label="Go there" data-id="7" download tabindex="-1" data-typost-link="1">Go</a>'
        ), $out);
    }

    public function test_text_inside_a_quoted_attribute_is_not_an_attribute() {
        $title = 'title="5 > 4, id=5 style=\'x\' tabindex=3"';

        $this->assertSame(
            self::block(
                '<a ' . $title . ' href="/g" data-typost-link="1">Go</a>',
                '<a ' . $title . ' href="/g" tabindex="-1" data-typost-link="1">Go</a>'
            ),
            $this->render(self::block('Go', '<a ' . $title . ' href="/g">Go</a>'))
        );
    }

    public function test_attributes_in_the_order_that_kses_writes_are_read() {
        // WordPress 7.2 writes them in alphabetical order when an author saves
        $line = '<span class="typost-line" style="font-size:9cqi">';
        $this->assertSame(
            '<div class="wp-block-typost"><h2 class="screen-reader-text"><a href="/a" data-typost-link="1">Big sale</a></h2>'
            . '<h2 aria-hidden="true" class="typost-styled typost-fit" style="font-weight:400">'
            . $line . '<a href="/a" tabindex="-1" data-typost-link="1">Big</a></span>' . $line . '<a href="/a" tabindex="-1" data-typost-link="1">sale</a></span></h2></div>',
            $this->render(
                '<div class="wp-block-typost"><h2 class="screen-reader-text">Big sale</h2>'
                . '<h2 aria-hidden="true" class="typost-styled typost-fit" style="font-weight:400">'
                . $line . '<a href="/a">Big</a></span>' . $line . '<a href="/a">sale</a></span></h2></div>'
            )
        );
    }

    public function test_a_line_break_in_a_link_is_a_space() {
        $this->assertSame(
            self::block(
                'See <a href="/g" data-typost-link="1">the guide</a> now',
                'See <a href="/g" tabindex="-1" data-typost-link="1">the<br>guide</a><br>now'
            ),
            $this->render(self::block('See the guide now', 'See <a href="/g">the<br>guide</a><br>now'))
        );
    }

    /**
     * @dataProvider fit_lines
     */
    public function test_a_link_over_fit_lines_is_one_link($lines, $screen_reader, $numbers) {
        $styled = '';
        foreach ($lines as $line) {
            $styled .= '<span class="typost-line" style="font-size:calc(0.5 * 100cqi)">' . $line . '</span>';
        }
        $out = $this->render(self::block('unused', $styled, 'typost-styled typost-fit'));

        $this->assertStringContainsString('<h2 class="screen-reader-text">' . $screen_reader . '</h2>', $out);
        preg_match_all('/tabindex="-1" data-typost-link="(\d+)"/', $out, $matches);
        $this->assertSame($numbers, $matches[1]);
    }

    public function fit_lines() {
        return array(
            'the whole text, three lines' => array(
                array('<a href="/s">Big</a>', '<a href="/s">summer</a>', '<a href="/s">sale</a>'),
                '<a href="/s" data-typost-link="1">Big summer sale</a>',
                array('1', '1', '1'),
            ),
            'part of two lines, in a span' => array(
                array('See <span class="typost-styled"><a href="/s">the</a></span>', '<span class="typost-styled"><a href="/s">sale</a></span> now'),
                'See <a href="/s" data-typost-link="1">the sale</a> now',
                array('1', '1'),
            ),
            // cloneContents() writes an empty link where one starts or ends
            // at the line break
            'an empty part at the end of a line' => array(
                array('See<a href="/s"></a>', '<a href="/s">the sale</a>'),
                'See<a href="/s" data-typost-link="1"> the sale</a>',
                array('1', '1'),
            ),
            'one link in each line' => array(
                array('<a href="/a">Summer</a>', '<a href="/b">Winter</a>'),
                '<a href="/a" data-typost-link="1">Summer</a> <a href="/b" data-typost-link="2">Winter</a>',
                array('1', '2'),
            ),
            'the same link again, not at a line break' => array(
                array('<a href="/a">Here</a> or', '<a href="/a">here</a> <a href="/a">or here</a>'),
                '<a href="/a" data-typost-link="1">Here</a> or <a href="/a" data-typost-link="2">here</a> <a href="/a" data-typost-link="3">or here</a>',
                array('1', '2', '3'),
            ),
        );
    }

    public function test_an_image_in_a_link_gives_its_alternative_text() {
        $out = $this->render(self::block('', '<img src="x.png" alt="Not in a link"> <a href="/g"><img src="y.png" alt="A &quot;moon&quot; <b>"></a>'));

        // Escaped: the text of an attribute can hold a "<"
        $this->assertStringContainsString('<h2 class="screen-reader-text"> <a href="/g" data-typost-link="1">A &quot;moon&quot; &lt;b&gt;</a></h2>', $out);
    }

    public function test_link_11_has_the_number_of_link_1_again() {
        $styled = '';
        for ($i = 1; $i <= 12; $i++) {
            $styled .= '<a href="#l' . $i . '">' . $i . '</a> ';
        }
        $out = $this->render(self::block('unused', $styled));

        $this->assertStringContainsString('<a href="#l10" data-typost-link="10">10</a> <a href="#l11" data-typost-link="1">11</a> <a href="#l12" data-typost-link="2">12</a>', $out);
        $this->assertStringContainsString('<a href="#l11" tabindex="-1" data-typost-link="1">', $out);
    }

    public function test_the_filter_runs_before_the_filters_that_change_the_styled_copy() {
        // Nested styles run at 8, GREP styles at 9 and extensions at 10
        $source = file_get_contents(TYPOST_PLUGIN_DIR . '/typography-stylist.php');

        $this->assertSame(1, preg_match("/^\\s*add_filter\\('render_block', array\\(\\\$this, 'add_links_to_screen_reader_copy'\\), 7, 2\\);/m", $source));
    }
}
