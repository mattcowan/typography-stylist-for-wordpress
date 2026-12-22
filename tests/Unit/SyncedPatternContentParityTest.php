<?php
/**
 * The two readers of synced pattern content (#358, #392).
 *
 * Typost_Font_Detection::get_synced_pattern_content() (the editor's Adobe
 * kit scan and the "Show text first" scan) and
 * Typost_Paragraph_Styles::get_synced_pattern_content() (the style
 * references of a post) both parse the content with parse_blocks() and
 * collect the `ref` attribute of each core/block, so they read the same
 * patterns as WordPress renders. The module keeps its own copy because it
 * uses public API only; this test keeps the two copies in step.
 *
 * parse_blocks() is WordPress's own parser (WP_Block_Parser), loaded from
 * TYPOST_WP_DIR; without it the test is skipped.
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use TypographyStylist\Tests\Support\BlockParser;
use Brain\Monkey\Functions;

class SyncedPatternContentParityTest extends TestCase {

    /** @var array<int, object> Posts get_post() returns, by ID */
    private $posts = array();

    protected function setUp(): void {
        parent::setUp();
        if (!BlockParser::load()) {
            $this->markTestSkipped('Set TYPOST_WP_DIR to a WordPress checkout with wp-includes/class-wp-block-parser.php to run this test.');
        }
        if (!defined('HOUR_IN_SECONDS')) {
            define('HOUR_IN_SECONDS', 3600);
        }
        static $loaded = false;
        if (!$loaded) {
            require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
            Functions\when('plugin_dir_path')->justReturn(TYPOST_PLUGIN_DIR . '/paragraph-styles/');
            Functions\when('plugin_dir_url')->justReturn('http://localhost/paragraph-styles/');
            require_once TYPOST_PLUGIN_DIR . '/paragraph-styles/paragraph-styles.php';
            $loaded = true;
        }
        Functions\when('parse_blocks')->alias(array(BlockParser::class, 'parse'));
        // Core's reader used absint() before #392; kept so the test also
        // runs on that code (red then green)
        Functions\when('absint')->alias(function ($v) { return abs((int) $v); });
        Functions\when('get_post')->alias(function ($id) {
            return isset($this->posts[$id]) ? $this->posts[$id] : null;
        });
    }

    private function pattern($id, $content, $type = 'wp_block') {
        $this->posts[$id] = (object) array('ID' => $id, 'post_type' => $type, 'post_content' => $content);
    }

    private function ref($id) {
        return '<!-- wp:block {"ref":' . $id . '} /-->';
    }

    /** The content each copy reads for $content, as a list of pattern contents. */
    private function read($class, $content) {
        $object  = (new \ReflectionClass($class))->newInstanceWithoutConstructor();
        $visited = array();
        $call    = \Closure::bind(function ($content) use (&$visited) {
            return $this->get_synced_pattern_content($content, $visited);
        }, $object, $class);
        $out = $call($content);
        return '' === $out ? array() : explode("\n", substr($out, 1));
    }

    private function both($content) {
        return array(
            // The core copy lives in the font detection service (#378)
            'core'   => $this->read(\Typost_Font_Detection::class, $content),
            'module' => $this->read(\Typost_Paragraph_Styles::class, $content),
        );
    }

    public function test_one_pattern() {
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both('<!-- wp:paragraph --><p>x</p><!-- /wp:paragraph -->' . $this->ref(5)));
    }

    public function test_a_pattern_inside_a_group() {
        $this->pattern(5, 'P5');
        $content = '<!-- wp:group --><div class="wp-block-group">' . $this->ref(5) . '</div><!-- /wp:group -->';
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both($content));
    }

    public function test_nested_patterns_in_document_order() {
        $this->pattern(5, 'P5' . $this->ref(6));
        $this->pattern(6, 'P6');
        $this->pattern(7, 'P7');
        $result = $this->both($this->ref(5) . $this->ref(7));
        $this->assertSame($result['core'], $result['module']);
        $this->assertSame(array('P5' . $this->ref(6), 'P6', 'P7'), $result['core']);
    }

    public function test_a_loop_reads_each_pattern_once() {
        $this->pattern(8, 'P8' . $this->ref(9));
        $this->pattern(9, 'P9' . $this->ref(8));
        $result = $this->both($this->ref(8) . $this->ref(8));
        $this->assertSame($result['core'], $result['module']);
        $this->assertSame(array('P8' . $this->ref(9), 'P9' . $this->ref(8)), $result['core']);
    }

    public function test_the_depth_cap_is_the_same() {
        for ($id = 11; $id <= 20; $id++) {
            $this->pattern($id, 'P' . $id . $this->ref($id + 1));
        }
        $result = $this->both($this->ref(11));
        $this->assertSame($result['core'], $result['module']);
        $this->assertCount(6, $result['core']);
    }

    public function test_a_post_that_is_not_a_pattern_is_skipped() {
        $this->pattern(5, 'P5', 'page');
        $this->assertSame(array('core' => array(), 'module' => array()), $this->both($this->ref(5)));
    }

    public function test_a_ref_in_text_that_is_not_a_block_is_ignored() {
        $this->pattern(5, 'P5');
        $content = '<!-- wp:paragraph --><p>wp:block {"ref":5} and &lt;!-- wp:block {"ref":5} /--&gt;</p><!-- /wp:paragraph -->';
        $this->assertSame(array('core' => array(), 'module' => array()), $this->both($content));
    }

    public function test_escaped_json_in_other_attributes() {
        $this->pattern(5, 'P5');
        // Block comments escape < > and " inside attribute strings
        $attrs   = json_encode(array('ref' => 5, 'content' => array('note' => '<b> "q"')), JSON_HEX_TAG | JSON_HEX_QUOT);
        $content = '<!-- wp:block ' . $attrs . ' /-->';
        $this->assertStringContainsString('<', $content);
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both($content));
    }

    public function test_a_ref_stored_as_a_string() {
        // Hand-written, imported or REST content; the editor writes a number.
        // WordPress renders it: get_post('5') reads post 5.
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both('<!-- wp:block {"ref":"5"} /-->'));
    }

    public function test_a_ref_that_wordpress_does_not_render_is_not_read() {
        // The block type's schema keeps a numeric ref only, and get_post()
        // finds no post for an ID below 1
        $this->pattern(1, 'P1');
        $this->pattern(5, 'P5');
        foreach (array('{"ref":-5}', '{"ref":"5x"}', '{"ref":true}', '{"ref":[5]}', '{"ref":"0"}', '{"ref":null}') as $attrs) {
            $this->assertSame(array('core' => array(), 'module' => array()), $this->both('<!-- wp:block ' . $attrs . ' /-->'), $attrs);
        }
    }

    public function test_a_ref_stored_as_a_float_is_the_pattern_of_its_integer() {
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both('<!-- wp:block {"ref":5.0} /-->'));
    }

    public function test_a_space_after_the_colon() {
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both('<!-- wp:block {"ref": 5} /-->'));
    }

    public function test_the_namespaced_block_name_is_read() {
        // The serializer writes wp:block. The parser names wp:core/block
        // core/block too, and WordPress renders it as the same block.
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both('<!-- wp:core/block {"ref":5} /-->'));
    }

    public function test_a_namespaced_block_inside_a_pattern_is_read() {
        $this->pattern(5, 'P5<!-- wp:core/block {"ref":6} /-->');
        $this->pattern(6, 'P6');
        $result = $this->both('<!-- wp:core/block {"ref":5} /-->');
        $this->assertSame($result['core'], $result['module']);
        $this->assertSame(array('P5<!-- wp:core/block {"ref":6} /-->', 'P6'), $result['core']);
    }

    public function test_a_ref_after_a_stray_closing_delimiter_is_not_read() {
        // The parser reads all that follows a closer with no opener as plain
        // HTML, and WordPress renders it so: the pattern does not render.
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array(), 'module' => array()), $this->both('<!-- /wp:group --><!-- wp:block {"ref":5} /-->'));
    }

    public function test_a_name_that_only_starts_with_block_is_not_a_pattern() {
        $this->pattern(5, 'P5');
        $this->assertSame(array('core' => array(), 'module' => array()), $this->both('<!-- wp:blocks/thing {"ref":5} /--><!-- wp:block{"ref":5} /-->'));
    }

    public function test_the_block_s_own_ref_wins_over_one_inside_another_attribute() {
        // render_block_core_block() renders $attributes['ref'], the block's
        // own top-level attribute: pattern 5, not the 9 inside metadata.
        $this->pattern(5, 'P5');
        $this->pattern(9, 'P9');
        $this->assertSame(array('core' => array('P5'), 'module' => array('P5')), $this->both('<!-- wp:block {"metadata":{"ref":9},"ref":5} /-->'));
    }
}
