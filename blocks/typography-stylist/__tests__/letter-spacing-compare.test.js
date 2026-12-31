/**
 * One rule compares letter spacing with a style's in the "(modified)" badge
 * (isStyleModified), in Based On (computeStyleOverrides, and PHP
 * property_values_equal()), in the block preview (stylePropertyOverrides)
 * and in the panel of a core block (coreBlockStyleDifferences): #398,
 * docs/twins.md row 67.
 *
 * The cases are the letter spacing cases of the shared Based On fixture,
 * which PHP reads too (ParagraphStylesBasedOnTest).
 */
import { stylePropertyOverrides } from '../utils';

const psUtils = require('../../../paragraph-styles/assets/js/lib/ps-utils.js');
const fixture = require('../../../paragraph-styles/__tests__/fixtures/based-on.json');

const cases = fixture.equality.filter(({ key }) => key === 'letterSpacing').map(({ label, a, b, equal }) => [label, a, b, equal]);

describe('letter spacing compares the same way in the badge, Based On and the block preview (#398)', () => {
	test('the fixture has equal and different cases', () => {
		expect(cases.filter(([, , , equal]) => equal).length).toBeGreaterThanOrEqual(5);
		expect(cases.filter(([, , , equal]) => !equal).length).toBeGreaterThanOrEqual(2);
	});

	test.each(cases)('%s', (label, a, b, equal) => {
		expect({
			badge: !psUtils.isStyleModified(a, b),
			badgeSwapped: !psUtils.isStyleModified(b, a),
			basedOn: !('letterSpacing' in psUtils.computeStyleOverrides(a, b)),
			preview: !('letterSpacing' in stylePropertyOverrides(a, b)),
			previewSwapped: !('letterSpacing' in stylePropertyOverrides(b, a)),
		}).toEqual({ badge: equal, badgeSwapped: equal, basedOn: equal, preview: equal, previewSwapped: equal });
	});

	// The block has the letter spacing that a style's CSS writes for one
	// value of the case, and the style has the other value. The panel reads
	// the block with readCoreBlockTypography()
	test.each(cases)('the panel of a core block: %s', (label, a, b, equal) => {
		const differences = (inBlock, inStyle) => {
			const written = `${(Math.trunc(parseFloat(inBlock.letterSpacing)) || 0) / 1000}em`;
			const read = psUtils.readCoreBlockTypography({ style: { typography: { letterSpacing: written } } });
			expect(read.keys).toEqual(['letterSpacing']);
			return psUtils.coreBlockStyleDifferences(read, inStyle);
		};
		const expected = equal ? [] : ['letterSpacing'];
		expect([differences(a, b), differences(b, a)]).toEqual([expected, expected]);
	});
});
