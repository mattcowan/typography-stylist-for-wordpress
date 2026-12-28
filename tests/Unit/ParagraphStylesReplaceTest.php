<?php
/**
 * Tests for deleting a paragraph style and replacing it with another (#203):
 * the REST route and its permission, the stored references of deleted
 * styles, what every reader does with them (CSS, per-page CSS, fonts, the
 * GREP and nested engines), and that no new style takes one of those IDs.
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\ExportTestCase;
use Brain\Monkey\Functions;

class ParagraphStylesReplaceTest extends ExportTestCase {

    const ALIASES = 'typost_paragraph_styles_aliases';

    /** @var array Simulated transients */
    private $transients = array();

    /** @var array Autoload argument of each update_option() call, by key */
    private $autoload = array();

    /** @var bool What current_user_can( 'manage_options' ) returns */
    private $isAdmin = true;

    /** @var bool What current_user_can( 'edit_posts' ) returns */
    private $canEdit = true;

    protected function setUp(): void {
        parent::setUp();
        $options    = &$this->options;
        $transients = &$this->transients;
        $autoload   = &$this->autoload;
        Functions\when('update_option')->alias(function ($key, $value, $load = null) use (&$options, &$autoload) {
            $options[$key]  = $value;
            $autoload[$key] = $load;
            return true;
        });
        Functions\when('delete_option')->alias(function ($key) use (&$options) {
            unset($options[$key]);
            return true;
        });
        Functions\when('get_transient')->alias(function ($key) use (&$transients) {
            return array_key_exists($key, $transients) ? $transients[$key] : false;
        });
        Functions\when('set_transient')->alias(function ($key, $value) use (&$transients) {
            $transients[$key] = $value;
            return true;
        });
        Functions\when('delete_transient')->alias(function ($key) use (&$transients) {
            unset($transients[$key]);
            return true;
        });
        Functions\when('current_user_can')->alias(function ($cap) {
            return 'manage_options' === $cap ? $this->isAdmin : $this->canEdit;
        });
        Functions\when('rest_authorization_required_code')->justReturn(403);
        \Typost_PS_Grep::reset();
    }

    private function request(array $params, $id) {
        return new class($params, $id) implements \ArrayAccess {
            private $params;
            private $id;
            public function __construct($params, $id) { $this->params = $params; $this->id = $id; }
            public function get_param($key) { return array_key_exists($key, $this->params) ? $this->params[$key] : null; }
            public function has_param($key) { return array_key_exists($key, $this->params); }
            #[\ReturnTypeWillChange]
            public function offsetGet($key) { return 'id' === $key ? $this->id : null; }
            public function offsetExists($key): bool { return 'id' === $key; }
            public function offsetSet($key, $value): void {}
            public function offsetUnset($key): void {}
        };
    }

    private function styles() {
        return array(
            array('id' => 3, 'name' => 'Old', 'legacyId' => 'ps_1709312345_123', 'properties' => array('fontId' => 12, 'fontWeight' => '700')),
            array('id' => 4, 'name' => 'New', 'properties' => array('fontId' => 40, 'lineHeight' => 1.2)),
            array('id' => 5, 'name' => 'Newer', 'properties' => array('fontId' => 41, 'initialHang' => 0.2)),
        );
    }

    /** The module with a cold cache, as on a new request. */
    private function fresh(array $styles, array $aliases = array(), $next_id = 20) {
        $this->transients = array();
        if ($aliases) {
            $this->options[self::ALIASES] = $aliases;
        }
        return $this->module($styles, $next_id);
    }

    private function delete($module, $id, array $params = array()) {
        return $module->rest_delete_style($this->request($params, $id));
    }

    private function call($module, $method, array $args = array()) {
        $m = new \ReflectionMethod($module, $method);
        $m->setAccessible(true);
        return $m->invokeArgs($m->isStatic() ? null : $module, $args);
    }

    private function style($module, $id) {
        foreach ($module->get_styles() as $style) {
            if ($id === $style['id']) {
                return $style;
            }
        }
        return null;
    }

    // ---------------------------------------------------------------------
    // The delete
    // ---------------------------------------------------------------------

    public function test_a_delete_with_a_replacement_records_the_id_and_the_legacy_id() {
        $module   = $this->fresh($this->styles());
        $response = $this->delete($module, 3, array('replacement' => '4'));

        $this->assertSame(200, $response->get_status());
        $this->assertSame(array('deleted' => true, 'replacement' => 4, 'detached' => array(), 'grepChanged' => array(), 'nestedChanged' => array()), $response->get_data());
        $this->assertSame(array(3 => 4, 'ps_1709312345_123' => 4), $this->options[self::ALIASES]);
        $this->assertTrue($this->autoload[self::ALIASES], 'Every page view reads it, so it is autoloaded');
        $this->assertSame(array('3', 'ps_1709312345_123'), $this->style($module, 4)['aliases']);
        $this->assertNull($this->style($module, 3));
    }

    public function test_the_references_are_never_in_the_stored_styles_or_in_an_export_file() {
        $module = $this->fresh($this->styles());
        $this->delete($module, 3, array('replacement' => 4));
        // A later save goes through get_styles(), which has the references
        $this->call($module, 'save_styles', array($module->get_styles()));

        $this->assertStringNotContainsString('aliases', json_encode($this->options['typost_paragraph_styles']));
        $file = $this->exportWith($module, array('sections' => array('paragraphStyles')));
        $this->assertStringNotContainsString('aliases', $this->fileText($file['file']));
        $this->assertSame(array('3', 'ps_1709312345_123'), $this->style($module, 4)['aliases'], 'The save keeps them for the readers');
    }

    public function test_a_delete_without_a_replacement_stores_no_reference() {
        $module   = $this->fresh($this->styles());
        $response = $this->delete($module, 3);

        $this->assertSame(200, $response->get_status());
        $this->assertSame(0, $response->get_data()['replacement']);
        $this->assertArrayNotHasKey(self::ALIASES, $this->options);
        $this->assertArrayNotHasKey('aliases', $this->style($module, 4));
    }

    public function test_a_chain_points_every_reference_at_the_last_style() {
        $module = $this->fresh($this->styles());
        $this->delete($module, 3, array('replacement' => 4));
        $this->delete($module, 4, array('replacement' => 5));

        $this->assertEquals(array(3 => 5, 'ps_1709312345_123' => 5, 4 => 5), $this->options[self::ALIASES]);
        $this->assertEqualsCanonicalizing(array('3', 'ps_1709312345_123', '4'), $this->style($module, 5)['aliases']);
    }

    public function test_a_chain_that_ends_without_a_replacement_keeps_no_reference() {
        // 3 rendered in 4. The text of 4 loses its look, and so does the text of 3
        $module = $this->fresh($this->styles());
        $this->delete($module, 3, array('replacement' => 4));
        $this->delete($module, 4);

        $this->assertArrayNotHasKey(self::ALIASES, $this->options);
        $this->assertArrayNotHasKey('aliases', $this->style($module, 5));
    }

    public function test_a_delete_without_a_replacement_keeps_the_references_of_other_styles() {
        $module = $this->fresh($this->styles(), array(1 => 5, 2 => 4));
        $this->delete($module, 4);
        $this->assertSame(array(1 => 5), $this->options[self::ALIASES]);
    }

    public function test_rules_that_apply_the_deleted_style_apply_the_replacement() {
        $styles   = $this->styles();
        $styles[] = array('id' => 6, 'name' => 'Body', 'properties' => array(), 'grepRules' => array(
            array('pattern' => 'numbers', 'styleId' => 3),
            array('pattern' => 'acronyms', 'styleId' => 5),
        ), 'nestedRules' => array(
            array('styleId' => 5, 'unit' => 'words', 'count' => 1, 'end' => 'through'),
            array('styleId' => 3, 'unit' => 'words', 'count' => 2, 'end' => 'upto'),
        ));
        $module   = $this->fresh($styles);
        $response = $this->delete($module, 3, array('replacement' => 4))->get_data();

        $body = $this->style($module, 6);
        $this->assertSame(array(
            array('pattern' => 'numbers', 'styleId' => 4),
            array('pattern' => 'acronyms', 'styleId' => 5),
        ), $body['grepRules']);
        $this->assertSame(array(
            array('styleId' => 5, 'unit' => 'words', 'count' => 1, 'end' => 'through'),
            array('styleId' => 4, 'unit' => 'words', 'count' => 2, 'end' => 'upto'),
        ), $body['nestedRules']);
        $this->assertSame(array(6), $response['grepChanged']);
        $this->assertSame(array(6), $response['nestedChanged']);
    }

    public function test_a_rule_of_the_replacement_that_applied_the_deleted_style_goes() {
        // It would apply the style to itself, which the rule sanitizers refuse
        $styles = $this->styles();
        $styles[1]['grepRules']   = array(array('pattern' => 'numbers', 'styleId' => 3));
        $styles[1]['nestedRules'] = array(
            array('styleId' => 3, 'unit' => 'words', 'count' => 1, 'end' => 'through'),
            array('styleId' => 5, 'unit' => 'words', 'count' => 2, 'end' => 'through'),
        );
        $module   = $this->fresh($styles);
        $response = $this->delete($module, 3, array('replacement' => 4))->get_data();

        $new = $this->style($module, 4);
        $this->assertArrayNotHasKey('grepRules', $new);
        $this->assertSame(array(array('styleId' => 5, 'unit' => 'words', 'count' => 2, 'end' => 'through')), $new['nestedRules']);
        $this->assertSame(array(4), $response['grepChanged']);
        $this->assertSame(array(4), $response['nestedChanged']);
    }

    public function test_a_style_based_on_the_deleted_one_keeps_its_look_and_is_not_based_on_the_replacement() {
        $styles   = $this->styles();
        $styles[] = array('id' => 6, 'name' => 'Child', 'basedOn' => 3, 'properties' => array('letterSpacing' => 20));
        $module   = $this->fresh($styles);
        $before   = $this->style($module, 6);
        $response = $this->delete($module, 3, array('replacement' => 4))->get_data();

        $child = $this->style($module, 6);
        $this->assertSame(3, $before['basedOn']);
        $this->assertArrayNotHasKey('basedOn', $child);
        $this->assertEquals(array('fontId' => 12, 'fontWeight' => '700', 'letterSpacing' => 20), $child['properties']);
        $this->assertSame(array(6), $response['detached']);
    }

    public function test_the_replacement_can_be_a_style_based_on_the_deleted_one() {
        $styles   = $this->styles();
        $styles[] = array('id' => 6, 'name' => 'Child', 'basedOn' => 3, 'properties' => array('letterSpacing' => 20));
        $module   = $this->fresh($styles);
        $this->delete($module, 3, array('replacement' => 6));

        $child = $this->style($module, 6);
        $this->assertArrayNotHasKey('basedOn', $child);
        $this->assertSame(array('3', 'ps_1709312345_123'), $child['aliases']);
    }

    // ---------------------------------------------------------------------
    // Requests that are refused
    // ---------------------------------------------------------------------

    public function invalid_replacements() {
        return array(
            'the deleted style'         => array(3, 'A style cannot replace itself.'),
            'a style that is not there' => array(99, 'The replacement style does not exist.'),
            'a word'                    => array('New', 'The replacement style does not exist.'),
            'a legacy id'               => array('ps_1709312345_123', 'The replacement style does not exist.'),
            'zero'                      => array(0, 'The replacement style does not exist.'),
            'empty'                     => array('', 'The replacement style does not exist.'),
            'null'                      => array(null, 'The replacement style does not exist.'),
            'negative'                  => array(-4, 'The replacement style does not exist.'),
            'a fraction'                => array('4.5', 'The replacement style does not exist.'),
            'a list'                    => array(array(4), 'The replacement style does not exist.'),
            'a boolean'                 => array(true, 'The replacement style does not exist.'),
        );
    }

    /**
     * @dataProvider invalid_replacements
     */
    public function test_an_invalid_replacement_is_refused_and_changes_nothing($value, $message) {
        $styles   = $this->styles();
        $styles[] = array('id' => 6, 'name' => 'Body', 'basedOn' => 3, 'properties' => array(), 'grepRules' => array(array('pattern' => 'numbers', 'styleId' => 3)));
        $module   = $this->fresh($styles, array(1 => 3));
        $before   = $this->options;
        $response = $this->delete($module, 3, array('replacement' => $value));

        $this->assertSame(400, $response->get_status());
        $this->assertSame(array('message' => $message, 'field' => 'replacement'), $response->get_data());
        $this->assertSame($before, $this->options);
    }

    public function test_a_style_that_is_not_there_is_a_404_and_changes_nothing() {
        $module   = $this->fresh($this->styles());
        $before   = $this->options;
        $response = $this->delete($module, 99, array('replacement' => 4));
        $this->assertSame(404, $response->get_status());
        $this->assertSame($before, $this->options);
    }

    public function test_only_an_administrator_may_replace_and_an_author_may_still_delete() {
        $module        = $this->fresh($this->styles());
        $this->isAdmin = false;
        $this->assertTrue($module->check_delete_permissions($this->request(array(), 3)));

        foreach (array(4, '4', '', null) as $value) {
            $result = $module->check_delete_permissions($this->request(array('replacement' => $value), 3));
            $this->assertInstanceOf(\WP_Error::class, $result, var_export($value, true));
            $this->assertSame('rest_forbidden', $result->get_error_code());
            $this->assertSame(array('status' => 403), $result->get_error_data());
        }

        $this->isAdmin = true;
        $this->assertTrue($module->check_delete_permissions($this->request(array('replacement' => 4), 3)));

        $this->canEdit = false;
        $this->assertFalse($module->check_delete_permissions($this->request(array('replacement' => 4), 3)), 'The write check comes first');
    }

    // ---------------------------------------------------------------------
    // An ID with a reference is never given out again
    // ---------------------------------------------------------------------

    public function test_a_new_style_never_gets_the_id_of_a_replaced_style() {
        foreach (array('missing' => null, 'too low' => 2) as $label => $counter) {
            $module = $this->fresh(array(array('id' => 4, 'name' => 'New', 'properties' => array())), array(9 => 4, 'ps_1_2' => 4));
            if (null === $counter) {
                unset($this->options['typost_paragraph_styles_next_id']);
            } else {
                $this->options['typost_paragraph_styles_next_id'] = $counter;
            }
            $this->assertSame(10, $this->call($module, 'get_next_id'), 'The counter is ' . $label);
            $this->assertSame(11, $this->options['typost_paragraph_styles_next_id']);
        }
    }

    public function test_a_new_style_never_gets_the_target_of_a_reference() {
        // The styles option was emptied by hand: a new style with ID 12
        // would take the text of style 3
        $module = $this->fresh(array(), array(3 => 12), 1);
        $this->assertSame(13, $this->call($module, 'get_next_id'));
    }

    public function test_an_import_never_gives_out_the_id_of_a_replaced_style() {
        $source = $this->module(array(array('id' => 1, 'name' => 'Imported', 'properties' => array('lineHeight' => 1.5))), 2);
        $file   = \Typost_Export::parse_file($this->fileText($this->exportWith($source, array('sections' => array('paragraphStyles')))['file']));

        foreach (array('missing' => null, 'too low' => 5) as $label => $counter) {
            $this->fresh(array(array('id' => 4, 'name' => 'New', 'properties' => array())), array(9 => 4));
            if (null === $counter) {
                unset($this->options['typost_paragraph_styles_next_id']);
            } else {
                $this->options['typost_paragraph_styles_next_id'] = $counter;
            }
            (new \Typost_Export($this->site))->import($file, array());
            $this->assertSame(10, $this->storedStyle('Imported')['id'], 'The counter is ' . $label);
            $this->assertSame(11, $this->options['typost_paragraph_styles_next_id']);
        }
    }

    public function test_the_id_migration_never_gives_out_the_id_of_a_replaced_style() {
        $module = $this->fresh(array(array('id' => 'ps_1709312345_123', 'name' => 'Old format', 'properties' => array())), array(2 => 7));
        $this->call($module, 'maybe_migrate_ids');
        $this->assertSame(8, $this->options['typost_paragraph_styles'][0]['id']);

        unset($this->options[self::ALIASES]);
        $module = $this->fresh(array(array('id' => 'ps_1709312345_123', 'name' => 'Old format', 'properties' => array())));
        $this->call($module, 'maybe_migrate_ids');
        $this->assertSame(1, $this->options['typost_paragraph_styles'][0]['id'], 'From 1 with no reference, as before');
    }

    // ---------------------------------------------------------------------
    // Reading the references
    // ---------------------------------------------------------------------

    /** The fixture that the three JavaScript copies read too (style-refs.test.js). */
    private function fixture() {
        return json_decode(file_get_contents(TYPOST_PLUGIN_DIR . '/paragraph-styles/__tests__/fixtures/style-refs.json'), true);
    }

    public function test_the_references_of_a_style_match_the_shared_fixture() {
        $cases = $this->fixture()['refs'];
        $this->assertGreaterThanOrEqual(7, count($cases));
        $module = $this->fresh(array());
        foreach ($cases as $case) {
            $this->assertSame($case['refs'], $this->call($module, 'style_refs_of', array($case['style'])), $case['label']);
        }
    }

    public function test_a_reference_finds_the_style_the_shared_fixture_names() {
        $fixture = $this->fixture();
        $aliases = array();
        $styles  = array();
        foreach ($fixture['styles'] as $style) {
            foreach (isset($style['aliases']) ? $style['aliases'] : array() as $ref) {
                $aliases[$ref] = $style['id'];
            }
            unset($style['aliases']);
            $styles[] = $style;
        }
        $this->assertCount(3, $aliases);
        $module = $this->fresh($styles, $aliases);
        foreach (array_merge($fixture['lookups'], array($fixture['ownIdWins'])) as $case) {
            $found = array_column($this->call($module, 'styles_for_refs', array(array($case['ref']))), 'id');
            $this->assertSame(null === $case['id'] ? array() : array($case['id']), $found, $case['label']);
        }
    }

    public function test_a_stored_style_keeps_its_own_ids_over_a_reference() {
        // The styles option was restored from a backup, with style 3 in it
        $module = $this->fresh($this->styles(), array(3 => 4, 'ps_1709312345_123' => 4, 2 => 4));
        $this->assertSame(array('2'), $this->style($module, 4)['aliases']);
        $this->assertArrayNotHasKey('aliases', $this->style($module, 3));
        $this->assertStringNotContainsString('.typost-ps-3,', $module->generate_style_css($this->style($module, 4)));
    }

    public function test_a_broken_option_gives_no_reference() {
        $bad = array('a b' => 4, '3"] {}' => 4, 7 => 'x', 8 => 0, 9 => 99);
        $module = $this->fresh($this->styles(), $bad);
        $this->assertArrayNotHasKey('aliases', $this->style($module, 4));

        $module = $this->fresh($this->styles());
        $this->options[self::ALIASES] = 'not a list';
        $this->assertArrayNotHasKey('aliases', $this->style($module, 4));
    }

    public function test_the_references_are_not_in_the_style_cache_that_an_older_version_shares() {
        $module = $this->fresh($this->styles(), array(2 => 4));
        $this->assertSame(array('2'), $this->style($module, 4)['aliases']);
        // The second read comes from the cache, and so does a read after a save
        $this->assertStringNotContainsString('aliases', json_encode(get_transient('typost_paragraph_styles_cache')));
        $this->assertSame(array('2'), $this->style($module, 4)['aliases']);
        $this->call($module, 'save_styles', array($module->get_styles()));
        $this->assertStringNotContainsString('aliases', json_encode(get_transient('typost_paragraph_styles_cache')));

        // A cache that a version without the references wrote, as after a
        // rollback: the editor must still know that 4 replaces 2
        set_transient('typost_paragraph_styles_cache', $this->styles());
        $this->assertSame(array('2'), $this->style($module, 4)['aliases']);
    }

    public function test_the_list_and_the_card_send_the_references_to_the_editors() {
        $module = $this->fresh($this->styles(), array(2 => 4));
        $sent   = array_column($module->rest_get_styles($this->request(array(), 0))->get_data(), 'aliases', 'id');
        $this->assertSame(array(4 => array('2')), $sent);
        $this->assertSame(array('2'), \Typost_Paragraph_Styles::prepare_style_for_client($this->style($module, 4), $module->get_styles())['aliases']);
    }

    // ---------------------------------------------------------------------
    // The page: CSS, fonts and rules for text that names the deleted style
    // ---------------------------------------------------------------------

    public function references() {
        return array(
            'a Typography Stylist block' => array('<h2 class="typost-styled typost-ps-3" aria-hidden="true">Title</h2>'),
            'a core heading'             => array('<!-- wp:heading {"className":"typost-styled typost-ps-3"} --><h2 class="wp-block-heading typost-styled typost-ps-3">Title</h2><!-- /wp:heading -->'),
            'an inline span'             => array('<p>Some <span class="typost-styled" data-style-id="3">text</span></p>'),
            'a legacy id'                => array('<h2 class="typost-styled typost-ps-ps_1709312345_123">Title</h2>'),
        );
    }

    /**
     * @dataProvider references
     */
    public function test_the_page_loads_the_replacements_font_and_css($content) {
        $module = $this->fresh($this->styles());
        $this->assertSame(array(12), $module->font_ids_from_content(array(), $content), 'Before the delete');
        $this->delete($module, 3, array('replacement' => 4));

        $this->assertSame(array(40), $module->font_ids_from_content(array(), $content));
        $used = $this->call($module, 'styles_for_refs', array($this->call($module, 'style_refs_from_content', array($content))));
        $this->assertSame(array(4), array_column($used, 'id'));
        $css = $module->generate_style_css($used[0]);
        $this->assertStringContainsString('.typost-styled[data-style-id="3"]', $css);
        $this->assertStringContainsString('.typost-styled.typost-ps-ps_1709312345_123', $css);
        $this->assertStringContainsString('font-family: var(--font-40)', $css);
    }

    /**
     * @dataProvider references
     */
    public function test_with_no_replacement_the_page_loads_nothing_for_it($content) {
        $module = $this->fresh($this->styles());
        $this->delete($module, 3);
        $this->assertSame(array(), $module->font_ids_from_content(array(), $content));
    }

    public function test_the_delete_clears_the_font_detection_caches() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $module = $this->fresh($this->styles());
        $property = (new \ReflectionClass(\Typost::class))->getProperty('instance');
        $property->setAccessible(true);
        $counter = new class {
            public $calls = 0;
            public function clear_font_detection_cache() { $this->calls++; }
        };
        $saved = $property->getValue();
        $property->setValue(null, $counter);
        $this->delete($module, 3, array('replacement' => 4));
        $property->setValue(null, $saved);
        $this->assertSame(1, $counter->calls, 'A post whose fonts were detected before the delete is detected again');
    }

    public function test_a_core_block_hangs_for_the_deleted_id_too() {
        $module = $this->fresh($this->styles());
        $this->delete($module, 3, array('replacement' => 5));
        $css = $module->generate_style_css($this->style($module, 5));
        $this->assertStringContainsString('.typost-styled.typost-ps-5:is(p, h1', $css);
        $this->assertStringContainsString('.typost-styled.typost-ps-3:is(p, h1', $css);
        // No core block carries a legacy id
        $this->assertStringNotContainsString('.typost-styled.typost-ps-ps_1709312345_123:is(p, h1', $css);
        $this->assertSame(
            array('typost-ps-5', 'typost-ps-3', 'typost-ps-ps_1709312345_123'),
            $module->measured_layout_classes(array(), '<h2 class="typost-styled typost-ps-3">Title</h2>')
        );
    }

    public function test_the_rules_of_the_replacement_run_on_text_that_names_the_deleted_style() {
        $styles = $this->styles();
        $grep   = array(array('pattern' => 'numbers', 'styleId' => 5));
        $nested = array(array('styleId' => 5, 'unit' => 'words', 'count' => 1, 'end' => 'through'));
        $styles[1]['grepRules']   = $grep;
        $styles[1]['nestedRules'] = $nested;
        $module = $this->fresh($styles);
        $this->delete($module, 3, array('replacement' => 4));

        $grep_map   = $this->call($module, 'get_grep_style_map');
        $nested_map = $this->call($module, 'get_nested_style_map');
        foreach (array('4', '3', 'ps_1709312345_123') as $ref) {
            $this->assertSame($grep, $this->rulesFor($grep_map, $ref), 'GREP rules for ' . $ref);
            $this->assertSame($nested, $this->rulesFor($nested_map, $ref), 'Nested rules for ' . $ref);
        }
    }

    /** The rules a style map has for a reference, in either map's shape. */
    private function rulesFor(array $map, $ref) {
        $rules = isset($map['rules']) ? $map['rules'] : $map;
        return isset($rules[$ref]) ? $rules[$ref] : null;
    }
}
