/**
 * Test Suite: the weight the Quick Feature Toggles check for "Inherit from
 * block" (Boldguard, #466 and #417)
 *
 * Selected text set to "Inherit from block" renders at the block's weight.
 * A block with no weight of its own (fontWeight '': every new block from the
 * inserter since #417, and a block after "Remove all styling") renders at
 * the theme's weight, so the check must read the weight the block renders
 * at. Before, it read '' and never warned: on a theme with bold headings, a
 * font with no bold face picked for a word of a new heading showed a lighter
 * face with no warning.
 */

import getWeightFaceHelp, { getInheritedWeight } from '../components/weight-face-help';

const MAP = { 6: { family: 'Light Regular', availableWeights: ['300', '400'] } };
const ON = { boldguard: true };

describe('getInheritedWeight', () => {
	test('the block has a weight: that weight, and the rendered weight is not read', () => {
		const read = jest.fn(() => '700');
		expect(getInheritedWeight('300', read)).toBe('300');
		expect(getInheritedWeight('400', read)).toBe('400');
		expect(read).not.toHaveBeenCalled();
	});

	test('no weight of its own (\'\'): the weight the block renders at', () => {
		expect(getInheritedWeight('', () => '700')).toBe('700');
	});

	test('no weight, and the rendered weight is unknown: \'\' (no warning, no guess)', () => {
		expect(getInheritedWeight('', () => '')).toBe('');
		expect(getInheritedWeight('', () => undefined)).toBe('');
		expect(getInheritedWeight('', undefined)).toBe('');
	});

	test('undefined or null block weight counts as no weight', () => {
		expect(getInheritedWeight(undefined, () => '700')).toBe('700');
		expect(getInheritedWeight(null, () => '700')).toBe('700');
	});

	test('a reader that throws gives \'\'', () => {
		expect(getInheritedWeight('', () => {
			throw new Error('no canvas');
		})).toBe('');
	});
});

describe('the warning for Inherit on a block with no weight of its own', () => {
	test('a theme-bold block and a font with no bold face: the warning', () => {
		expect(getWeightFaceHelp(6, MAP, getInheritedWeight('', () => '700'), ON))
			.toBe('This font has no 700 weight. The page shows its nearest weight, 400.');
	});

	test('a theme-normal block: no warning', () => {
		expect(getWeightFaceHelp(6, MAP, getInheritedWeight('', () => '400'), ON)).toBe('');
	});
});
