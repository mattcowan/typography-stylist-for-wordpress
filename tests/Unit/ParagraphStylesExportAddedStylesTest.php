<?php
/**
 * The styles an export adds, as the server adds them (#358, #391).
 *
 * The Export & Import tab names the added styles before the export with
 * addedItems() in assets/js/admin-export.js, from the rows of
 * Typost_PS_Transfer::items(); the server adds them in
 * Typost_PS_Transfer::export(). Both read
 * paragraph-styles/__tests__/fixtures/export-added-styles.json (the Jest
 * reader is assets/js/__tests__/admin-export-added-styles.test.js).
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\ExportTestCase;

class ParagraphStylesExportAddedStylesTest extends ExportTestCase {

    public function fixtureCases() {
        $json  = file_get_contents(TYPOST_PLUGIN_DIR . '/paragraph-styles/__tests__/fixtures/export-added-styles.json');
        $cases = array();
        foreach (json_decode($json, true)['cases'] as $case) {
            $cases[$case['label']] = array($case);
        }
        return $cases;
    }

    /** The module with a case's styles stored. */
    private function caseModule(array $case) {
        return $this->module(array_map(function ($style) {
            return $style + array('properties' => array());
        }, $case['styles']), 100);
    }

    /**
     * @dataProvider fixtureCases
     */
    public function test_the_tab_gets_the_rows_the_fixture_says($case) {
        $this->assertSame($case['rows'], (new \Typost_PS_Transfer($this->caseModule($case)))->items());
    }

    /**
     * @dataProvider fixtureCases
     */
    public function test_the_server_adds_what_the_fixture_says($case) {
        $result = $this->exportWith(
            $this->caseModule($case),
            array('sections' => array('paragraphStyles'), 'sectionArgs' => array('paragraphStyles' => array('items' => $case['items'])))
        );
        $this->assertSame($case['server'], $result['notes']);
        // Every style in the file is a chosen one or one that a note names.
        $this->assertCount(count($case['items']) + count($case['server']), $result['file']['sections']['paragraphStyles']);
    }

    /**
     * @dataProvider fixtureCases
     */
    public function test_the_tab_and_the_server_say_the_same($case) {
        // The notes of the export are the tab's sentences in the past tense.
        $this->assertSame($case['client'], str_replace('” was added because ', '” is added too, because ', $case['server']));
    }

    /**
     * @dataProvider fixtureCases
     */
    public function test_a_whole_export_adds_nothing($case) {
        $result = $this->exportWith($this->caseModule($case), array('sections' => array('paragraphStyles')));
        $this->assertSame(array(), $result['notes']);
        $this->assertCount(count($case['styles']), $result['file']['sections']['paragraphStyles']);
    }

    public function test_the_fixture_is_read() {
        // A control: an empty provider would let every case above pass by
        // never running.
        $this->assertGreaterThanOrEqual(20, count($this->fixtureCases()));
    }
}
