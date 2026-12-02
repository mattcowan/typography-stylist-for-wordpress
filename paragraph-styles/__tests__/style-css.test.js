/**
 * The main rule of a paragraph style (#358).
 *
 * buildStyleCssBlock() must match generate_style_css() in
 * paragraph-styles.php byte for byte, so both read
 * fixtures/style-css.json (the PHP reader is
 * tests/Unit/ParagraphStylesStyleCssTest.php). A case with a "php" key is a
 * known difference between the two generators: JS is held to "css" and PHP
 * to "php", so a change to either side is deliberate.
 */

const fixture = require('./fixtures/style-css.json');
const { buildStyleCssBlock } = require('../assets/js/lib/ps-utils');

describe('style CSS (shared fixture)', () => {
	test('the fixture is read', () => {
		// A control: an empty list would let every case pass by never running
		expect(fixture.cases.length).toBeGreaterThanOrEqual(40);
	});

	test.each(fixture.cases.map((c) => [c.label, c]))('%s', (label, c) => {
		// "boldguard": Boldguard (#466) on for the case; off when absent
		expect(buildStyleCssBlock(c.style, c.boldguard === true)).toBe(c.css);
	});

	test('the fixture has Boldguard cases (control)', () => {
		expect(fixture.cases.filter((c) => c.boldguard === true).length).toBeGreaterThanOrEqual(3);
	});

	test('every known difference names what PHP writes instead', () => {
		const differs = fixture.cases.filter((c) => /^differs:/.test(c.label));
		expect(differs.length).toBeGreaterThan(0);
		differs.forEach((c) => {
			expect(typeof c.php).toBe('string');
			expect(c.php).not.toBe(c.css);
		});
		// And only those: a "php" key on any other case would hide a drift
		fixture.cases.filter((c) => !/^differs:/.test(c.label)).forEach((c) => {
			expect(c.php).toBeUndefined();
		});
	});
});

describe('Boldguard (#466) without an argument reads typostData', () => {
	const style = { id: 8, properties: { fontWeight: '700' } };
	const has = (css) => css.includes('font-synthesis-weight: none;\n    font-synthesis-style: none;');

	afterEach(() => {
		delete global.typostData;
	});

	test('no typostData (the settings page, which takes its CSS from the server): off', () => {
		expect(has(buildStyleCssBlock(style))).toBe(false);
	});

	test('editor data with no key (cached before the option existed): on, the default', () => {
		global.typostData = {};
		expect(has(buildStyleCssBlock(style))).toBe(true);
	});

	test.each([[true, true], ['1', true], ['', false], ['0', false], [false, false], [null, false]])('typostData.boldguard %p: %p', (value, expected) => {
		global.typostData = { boldguard: value };
		expect(has(buildStyleCssBlock(style))).toBe(expected);
	});

	test('a boolean argument wins over typostData', () => {
		global.typostData = { boldguard: true };
		expect(has(buildStyleCssBlock(style, false))).toBe(false);
		global.typostData = { boldguard: false };
		expect(has(buildStyleCssBlock(style, true))).toBe(true);
	});
});
