/**
 * Boldguard (#466): the help text under a weight control when the font has
 * no face for the chosen weight.
 *
 * Two copies build the text, one per editor build, because each calls __()
 * in its own bundle (like getCategoryTitle): getWeightFaceHelp() in
 * assets/js/inline-editor/feature-options.js (the inline editor) and in
 * blocks/typography-stylist/components/weight-face-help.js (the block's
 * sidebar and Quick Feature Toggles). They must give the same text.
 */

// The inline editor's build reads wp.i18n at run time; the block imports
// @wordpress/i18n. Both get the same package here.
global.wp = Object.assign({}, global.wp, { i18n: require('@wordpress/i18n') });

const inline = require('../inline-editor/feature-options.js').getWeightFaceHelp;
const block = require('../../../blocks/typography-stylist/components/weight-face-help.js').default;

const MAP = {
	3: { family: 'Regular Bold', availableWeights: ['400', '700'] },
	4: { family: 'No list', availableWeights: [] },
	5: { family: 'Variable', availableWeights: ['300', '400', '500', '600', '700', '800'] },
	6: { family: 'Light Regular', availableWeights: ['300', '400'] },
};
const ON = { boldguard: true };
const OFF = { boldguard: false };

const CASES = [
	['a weight the font has', 3, '700', ON],
	['a weight the font lacks', 3, '300', ON],
	['bold in a font with no face of 600 or more', 6, '700', ON],
	['no list of weights', 4, '900', ON],
	['a variable range that covers the weight', 5, '600', ON],
	['a variable range that does not cover the weight', 5, '900', ON],
	['no font', 0, '700', ON],
	['a font not in the map', 9, '700', ON],
	['inherit', 6, 'inherit', ON],
	['no weight', 6, '', ON],
	['Boldguard off', 6, '700', OFF],
	['Boldguard never saved (no key)', 6, '700', {}],
];

describe('getWeightFaceHelp (the block and the inline editor)', () => {
	test.each(CASES)('%s: both copies give the same text', (label, fontId, weight, data) => {
		expect(block(fontId, MAP, weight, data)).toBe(inline(fontId, MAP, weight, data));
	});

	test('names the chosen weight and the weight the page shows', () => {
		const text = inline(6, MAP, '700', ON);
		expect(text).toBe('This font has no 700 weight. The page shows its nearest weight, 400.');
		expect(inline(5, MAP, '900', ON)).toBe('This font has no 900 weight. The page shows its nearest weight, 800.');
	});

	test('a key that is missing reads as on (the default)', () => {
		expect(inline(6, MAP, '700', {})).not.toBe('');
		expect(inline(6, MAP, '700', undefined)).not.toBe('');
	});

	test('no text when there is nothing to warn about, or Boldguard is off', () => {
		['a weight the font has', 'no list of weights', 'a variable range that covers the weight', 'no font', 'a font not in the map', 'inherit', 'no weight', 'Boldguard off'].forEach((label) => {
			const [, fontId, weight, data] = CASES.find((c) => c[0] === label);
			expect(inline(fontId, MAP, weight, data)).toBe('');
			expect(block(fontId, MAP, weight, data)).toBe('');
		});
	});
});
