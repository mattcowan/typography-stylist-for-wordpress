/**
 * CSS and JS that mirror each other (#358).
 *
 * Each case reads the stylesheet rule a JS function mirrors and checks that
 * the two agree, or checks a value the block writes against the code that
 * reads it back (the fit line sizes and the fit letter spacing, shared with
 * PHP through tests/fixtures/fit-line-sizes.json and
 * tests/fixtures/fit-letter-spacing.json), or a rule against the numbers PHP
 * writes (the links of the block). docs/twins.md lists every twin.
 */

import { create } from 'react-test-renderer';
import { initialHangApplies, buildFitFontSize, resolveBlockFontFamilyStyle, overrideKeysToMap } from '../utils';
import buildEditorStyle from '../editor-style';

jest.mock('@wordpress/block-editor');

// Imported after the mock, as save.test.js does
import save from '../save';

const fs = require('fs');
const path = require('path');

const styleCss = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');

describe('First Letter Hang alignment guard (style.css and initialHangApplies)', () => {
	// The rules that set --typost-hang-on: 0 from the visual element's own
	// inline text-align, optionally for one direction:
	// .wp-block-typost > :is(…)[:dir(ltr)]:is([style*="text-align:right"], …) { --typost-hang-on: 0; }
	const RULE = /\.wp-block-typost > :is\(\.typost-styled, \.typost-block-content\)(:dir\((ltr|rtl)\))?:is\(\[style\*="text-align:([a-z]+)"\], \[style\*="text-align: \3"\]\) \{\s*--typost-hang-on: 0;/g;
	const offRules = Array.from(styleCss.matchAll(RULE), (m) => ({ dir: m[2] || 'any', align: m[3] }));

	const cssTurnsHangOff = (align, isRtl) => offRules.some((rule) => rule.align === align && (rule.dir === 'any' || rule.dir === (isRtl ? 'rtl' : 'ltr')));

	test('the stylesheet rules are found (control)', () => {
		expect(offRules).toEqual([
			{ dir: 'any', align: 'center' },
			{ dir: 'ltr', align: 'right' },
			{ dir: 'rtl', align: 'left' },
		]);
	});

	test.each(['', 'left', 'right', 'center', 'justify'])('text-align "%s" in both directions', (align) => {
		[false, true].forEach((isRtl) => {
			expect(initialHangApplies(align, isRtl)).toBe(!cssTurnsHangOff(align, isRtl));
		});
	});
});

describe('block font family (save.js and resolveBlockFontFamilyStyle)', () => {
	// save() writes the font family inline; the editor preview, the fit
	// measurement and the QFT previews call resolveBlockFontFamilyStyle().
	const savedFontFamily = (attributes) => {
		const tree = create(save({ attributes: Object.assign({ content: 'Text', tagName: 'h2', features: [], fontSize: 'inherit', fontWeight: '400', letterSpacing: 0 }, attributes) })).toJSON();
		// The visual copy (the second child) carries the style object
		const visual = tree.children[1];
		return (visual.props.style && visual.props.style.fontFamily) || '';
	};

	test.each([
		['a font id', { fontId: 12 }],
		['a font id and a family name (the id wins)', { fontId: 7, fontFamily: 'Georgia' }],
		['a family name only', { fontFamily: 'Georgia' }],
		['neither', {}],
	])('%s', (label, attributes) => {
		expect(savedFontFamily(attributes)).toBe(resolveBlockFontFamilyStyle(attributes.fontId, attributes.fontFamily));
	});
});

describe('fit lines that grow with zoom (style.css and buildFitFontSize)', () => {
	test('a rem line reads the custom property the stylesheet sets, and a px line does not', () => {
		const rule = styleCss.match(/\.typost-line\[style\*="(--typost-fit-width)"\]/);
		expect(rule).not.toBeNull();
		expect(styleCss).toMatch(new RegExp(rule[1] + ':\\s*32rem'));
		expect(buildFitFontSize(0.25, 0, 'rem', 0.4)).toContain('var(' + rule[1] + ', 100cqi)');
		expect(buildFitFontSize(0.25, 0, 'px')).not.toContain(rule[1]);
	});
});

describe('focus on a link of the block (style.css and Typost::mark_up_screen_reader_copy(), #613)', () => {
	// PHP gives both copies of a link the same number, 1 to
	// Typost::LINK_FOCUS_NUMBERS. The stylesheet has one selector for each:
	// the focused link in the screen reader copy, and the link it marks. That
	// one is in any aria-hidden copy, because an extension can replace the
	// styled heading with copies that have no typost-styled class. The focused
	// link can be inside a language mark (#612), so no ">" before it.
	const php = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'typography-stylist.php'), 'utf8');
	const SELECTOR = /\.wp-block-typost:has\(> :not\(\[aria-hidden\]\) a\[data-typost-link="(\d+)"\]:focus\) \[aria-hidden="true"\] a\[data-typost-link="(\d+)"\]/g;
	const pairs = Array.from(styleCss.matchAll(SELECTOR), (m) => [Number(m[1]), Number(m[2])]);

	test('the stylesheet has a selector for each number that PHP writes', () => {
		const count = Number((php.match(/const LINK_FOCUS_NUMBERS = (\d+);/) || [])[1]);
		expect(count).toBeGreaterThan(0);
		expect(pairs).toEqual(Array.from({ length: count }, (_, i) => [i + 1, i + 1]));
	});

	test('the stylesheet moves the hidden link to the place that PHP writes', () => {
		// PHP writes a whole number, 0 to 100, in --typost-link-place
		expect(php).toMatch(/' style="--typost-link-place:' \. \(int\) round\(100 \* /);
		const clean = styleCss.replace(/\/\*[\s\S]*?\*\//g, '');
		const rule = (clean.match(/\.wp-block-typost > :not\(\[aria-hidden\]\) a\[data-typost-link\] \{([^}]*)\}/) || [])[1] || '';
		expect(rule).toContain('top: calc(var(--typost-link-place, 0) * 1%);');
		// The rest of the block above and below the link. 1cqh is 1% of the
		// hidden copy, which is as high as the block
		expect(rule).toContain('scroll-margin-top: min(var(--typost-link-place, 0) * 1cqh, 40vh);');
		expect(rule).toContain('scroll-margin-bottom: min((100 - var(--typost-link-place, 0)) * 1cqh, 40vh);');
		expect(clean).toMatch(/\.wp-block-typost \.screen-reader-text,\s*\.wp-block-typost > \.custom \{[^}]*height: 100%;[^}]*container-type: size;/);
	});

	test('the rule shows an outline, also in a browser without :has()', () => {
		const clean = styleCss.replace(/\/\*[\s\S]*?\*\//g, '');
		expect(clean).toMatch(/:focus\) \[aria-hidden="true"\] a\[data-typost-link="\d+"\] \{\s*outline: 3px auto/);
		expect(clean).toMatch(/@supports not selector\(:has\(a\)\) \{\s*\.wp-block-typost > :not\(\[aria-hidden\]\):focus-within \+ \[aria-hidden="true"\] a\[data-typost-link\] \{\s*outline: 3px auto/);
	});
});

describe('fit letter spacing (shared fixture with the PHP render filter, #458)', () => {
	const fixture = require('../../../tests/fixtures/fit-letter-spacing.json');
	const PROPERTY = '--typost-fit-letter-spacing';
	const fitAttributes = (letterSpacing) => ({ content: 'Moonlit<br>garden', tagName: 'h2', features: [], fontSize: 'fit', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fontWeight: '', letterSpacing, fitLineSizes: [0.3, 0.4] });

	test('the fixture is read', () => {
		// A control: an empty list would let every case pass by never running
		expect(fixture.cases.length).toBeGreaterThanOrEqual(5);
	});

	test('the fit line rule in style.css reads the property', () => {
		expect(styleCss).toMatch(new RegExp('\\.wp-block-typost \\.typost-fit \\.typost-line \\{\\s*letter-spacing: var\\(' + PROPERTY + '\\);\\s*\\}'));
	});

	test('the fixture has a case on top of a style', () => {
		// A control: the #451 override cases are read with their style fields
		expect(fixture.cases.some((c) => c.styleClass && c.value === 'normal')).toBe(true);
	});

	test.each(fixture.cases.map((c) => [c.label, c]))('%s', (label, c) => {
		// On top of a paragraph style: the style class and the override keys
		const onStyle = c.styleClass ? { styleClass: c.styleClass, overrideKeys: c.overrideKeys } : {};
		// save() writes the value the PHP filter copies
		const visual = create(save({ attributes: Object.assign(fitAttributes(c.letterSpacing), onStyle) })).toJSON().children[1];
		expect(visual.props.style.letterSpacing).toBe(c.value);
		// The editor writes the same value as the property
		const editor = buildEditorStyle(Object.assign(fitAttributes(c.letterSpacing), { fontId: 0, fontFamily: '', fontStyle: '', lineHeight: 0, sizePreviewUnit: 'rem', styleOverrides: c.styleClass ? overrideKeysToMap(c.overrideKeys) : null, fontVariationSettings: '', textAlign: '', initialHang: 0, textCase: '', fakeSmallCaps: true }));
		expect(editor.letterSpacing).toBe(c.value);
		expect(editor[PROPERTY]).toBe(c.value);
	});
});

describe('fit line sizes (shared fixture with the PHP render filter)', () => {
	const fixture = require('../../../tests/fixtures/fit-line-sizes.json');

	test('the fixture is read', () => {
		// A control: an empty list would let every case pass by never running
		expect(fixture.cases.length).toBeGreaterThanOrEqual(5);
	});

	test.each(fixture.cases.map((c) => [c.label, c]))('%s', (label, c) => {
		expect(buildFitFontSize(...c.args)).toBe(c.fontSize);
		// The ratio the PHP filter reads is the line ratio the block wrote
		expect(c.ratio).toBe(String(c.args[0]));
	});
});
