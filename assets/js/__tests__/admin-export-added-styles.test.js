/**
 * The styles an export adds, as the Export & Import tab names them before
 * the export (addedItems()) and as the server adds them (#358, #391).
 *
 * The server side reads the same fixture in
 * tests/Unit/ParagraphStylesExportAddedStylesTest.php, which also checks
 * that Typost_PS_Transfer::items() gives the tab the `rows` used here.
 */

const { addedItems } = require( '../admin-export' );
const fixture = require( '../../../paragraph-styles/__tests__/fixtures/export-added-styles.json' );

test( 'the fixture is read', () => {
	expect( fixture.cases.length ).toBeGreaterThanOrEqual( 20 );
} );

describe.each( fixture.cases.map( ( c ) => [ c.label, c ] ) )( '%s', ( label, c ) => {
	test( 'the tab names what the fixture says, in that order', () => {
		expect( addedItems( c.rows, c.items ).map( ( added ) => added.note ) ).toEqual( c.client );
	} );

	test( 'the server adds the same styles in the same order for the same reasons', () => {
		// The notes of the export are the tab's sentences in the past tense.
		expect( c.server.map( ( note ) => note.replace( '” was added because ', '” is added too, because ' ) ) ).toEqual( c.client );
	} );
} );
