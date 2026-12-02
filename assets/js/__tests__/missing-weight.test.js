/**
 * Boldguard (#466): getMissingWeightFallback() in assets/js/font-weights.js.
 *
 * The weight controls warn when the chosen weight has no real face in the
 * chosen font, and name the weight the browser shows instead. A font with no
 * list of weights gets no warning (the plugin cannot know), and a variable
 * font's range is stored as every hundred inside it, so a weight inside the
 * range has a face.
 */

const { getMissingWeightFallback, isBoldguardEnabled } = require('../font-weights.js');

describe('isBoldguardEnabled', () => {
	test('a key that is not there reads as on, the default (data cached before the option existed)', () => {
		expect(isBoldguardEnabled(undefined)).toBe(true);
		expect(isBoldguardEnabled(null)).toBe(true);
		expect(isBoldguardEnabled({})).toBe(true);
		expect(isBoldguardEnabled({ boldguard: undefined })).toBe(true);
	});

	test('reads the localized forms of on and off', () => {
		expect(isBoldguardEnabled({ boldguard: true })).toBe(true);
		expect(isBoldguardEnabled({ boldguard: '1' })).toBe(true);
		// wp_localize_script() turns false into "" and an uncast '0' stays "0"
		expect(isBoldguardEnabled({ boldguard: false })).toBe(false);
		expect(isBoldguardEnabled({ boldguard: '' })).toBe(false);
		expect(isBoldguardEnabled({ boldguard: '0' })).toBe(false);
		expect(isBoldguardEnabled({ boldguard: 'false' })).toBe(false);
		expect(isBoldguardEnabled({ boldguard: null })).toBe(false);
	});
});

const REGULAR_BOLD = ['400', '700'];
const LIGHT_REGULAR = ['300', '400'];

describe('getMissingWeightFallback', () => {
	test('a weight the font has gives no warning', () => {
		expect(getMissingWeightFallback('400', REGULAR_BOLD)).toBe('');
		expect(getMissingWeightFallback('700', REGULAR_BOLD)).toBe('');
		expect(getMissingWeightFallback(700, REGULAR_BOLD)).toBe('');
	});

	test('an empty or missing list of weights gives no warning', () => {
		expect(getMissingWeightFallback('300', [])).toBe('');
		expect(getMissingWeightFallback('300', undefined)).toBe('');
		expect(getMissingWeightFallback('300', null)).toBe('');
		expect(getMissingWeightFallback('300', 'not a list')).toBe('');
	});

	test('a variable range that covers the weight gives no warning', () => {
		// derive_available_weights_from_faces() stores "300 800" as each hundred inside it
		const range = ['300', '400', '500', '600', '700', '800'];
		expect(getMissingWeightFallback('600', range)).toBe('');
		expect(getMissingWeightFallback('450', range)).toBe('');
		expect(getMissingWeightFallback('900', range)).toBe('800');
	});

	test('no weight, inherit and other values that are not a weight give no warning', () => {
		// constructor, toString, __proto__: names that Object.prototype has (PR #538 review: one crashed)
		['', 'inherit', 'initial', 'bolder', 'lighter', 'abc', null, undefined, NaN, true, {}, 'constructor', 'toString', '__proto__', 'hasOwnProperty'].forEach((value) => {
			expect(getMissingWeightFallback(value, REGULAR_BOLD)).toBe('');
		});
	});

	test('the keywords normal and bold are read as 400 and 700', () => {
		expect(getMissingWeightFallback('normal', ['300', '700'])).toBe('300');
		expect(getMissingWeightFallback('bold', LIGHT_REGULAR)).toBe('400');
		expect(getMissingWeightFallback(' Bold ', REGULAR_BOLD)).toBe('');
	});

	test('names the face the browser picks (CSS font matching), not only the closest number', () => {
		// Above 500: heavier faces first, then lighter
		expect(getMissingWeightFallback('600', ['400', '800'])).toBe('800');
		expect(getMissingWeightFallback('700', LIGHT_REGULAR)).toBe('400');
		// Below 400: lighter faces first, then heavier
		expect(getMissingWeightFallback('300', ['200', '400'])).toBe('200');
		expect(getMissingWeightFallback('300', REGULAR_BOLD)).toBe('400');
		// 400: up to 500 first, then lighter, then heavier
		expect(getMissingWeightFallback('400', ['500', '700'])).toBe('500');
		expect(getMissingWeightFallback('400', ['300', '700'])).toBe('300');
		expect(getMissingWeightFallback('400', ['700'])).toBe('700');
		// 500: 400 before heavier faces
		expect(getMissingWeightFallback('500', ['400', '600'])).toBe('400');
		expect(getMissingWeightFallback('500', ['600', '900'])).toBe('600');
	});

	test('returns the weight as the list writes it, and ignores entries that are not weights', () => {
		expect(getMissingWeightFallback('900', [400, 700])).toBe('700');
		expect(getMissingWeightFallback('900', ['x', '', '700'])).toBe('700');
		expect(getMissingWeightFallback('900', ['x', ''])).toBe('');
	});

	test('a weight between hundreds is read as its nearest hundred, as the face list is', () => {
		expect(getMissingWeightFallback('650', REGULAR_BOLD)).toBe('');
		expect(getMissingWeightFallback('640', REGULAR_BOLD)).toBe('700');
		expect(getMissingWeightFallback('1000', REGULAR_BOLD)).toBe('700');
		expect(getMissingWeightFallback('1000', ['400', '900'])).toBe('');
	});
});
