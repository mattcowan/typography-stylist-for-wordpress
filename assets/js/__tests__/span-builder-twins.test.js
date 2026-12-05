/**
 * The span builders of the inline editor and of Convert to block (#472,
 * docs/twins.md).
 *
 * buildFormatAttributes() (inline-editor/apply-features.js) writes the span
 * when the author applies a setting in the inline editor.
 * buildConvertSpanParts() (inline-editor/convert-to-block.js) writes the span
 * when the author converts part of a Paragraph to a Typography Stylist block.
 * Both build it from the same dialog state. They were twins; since #472 both
 * call one builder, buildSpanAttributes() (span-attributes.js), each with its
 * own options (INLINE_SPAN_OPTIONS, CONVERT_SPAN_OPTIONS).
 *
 * Three kinds of test:
 * - golden: the exact output of each builder (the attribute map in its key
 *   order, and the style string byte for byte) for every case of
 *   tests/js/span-builder-cases.js, as the code wrote it before #472 changed
 *   the builders (fixtures/span-builders.json); for the cases that #532
 *   changed (values that no control gives) and added, as the code of #532
 *   writes it. A change here is a change to saved content.
 * - compare: both builders on the same states, as maps: the data attributes
 *   by name and value, and the style declarations as a set.
 * - options: each option of the shared builder changes the span of at least
 *   one case, so no option is dead.
 *
 * The builders differ on purpose in five places (each is one or more options
 * of the shared builder). Each is a named case whose label starts with
 * `differs:` and pins what each one writes, so a change to one of them is a
 * decision, not a fix:
 * - data-font (the inline editor writes the family name; Convert does not);
 * - the order of the declarations and of the data attributes;
 * - the sanitizing: since #532 both sanitize each value with the same rules
 *   (the inline editor sanitized only the axes before, and Convert removed
 *   every quote of a family list), and since #553 the size and its sliders
 *   too (only Convert gave a size slider that is not a number, or 0, its
 *   default before: sizeSliderDefaults, now gone). No difference is left;
 * - a paragraph style (the inline editor writes data-style-id and no style;
 *   Convert has no style case);
 * - data-animation-id (the inline editor writes it; Convert does not).
 *
 * The Quick Feature Toggles are a third writer of these spans. They are not
 * compared here: each of their controls builds its own attributes inside an
 * action of the block's Quick Feature Toggles factories (qft/*-actions.js),
 * not in a function that takes a dialog state.
 */

const fs = require('fs');
const path = require('path');

const { FULL, only, SAME, SANITIZING, OTHER, allCases, runInline, runConvert } = require('../../../tests/js/span-builder-cases.js');

const { buildSpanAttributes, INLINE_SPAN_OPTIONS, CONVERT_SPAN_OPTIONS } = require('../span-attributes.js');
const { normalizeTextCase } = require('../text-case.js');

const GOLDEN = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'span-builders.json'), 'utf8'));

/**
 * The style declarations of a style string, in order, as [property, value].
 *
 * @param {string|undefined} style
 * @return {Array<Array<string>>}
 */
function declarations(style) {
	return String(style || '')
		.split(';')
		.map((declaration) => declaration.trim())
		.filter(Boolean)
		.map((declaration) => {
			const colon = declaration.indexOf(':');
			return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()];
		});
}

/**
 * A builder's result in one form: the data attributes (values as strings,
 * in the order the builder wrote them), the other keys of the attribute
 * map, and the style.
 *
 * @param {Object}  attributes Attribute map
 * @param {?string} style      Style string, or undefined for none
 * @return {{data: Object, other: string[], style: (string|undefined), declarations: Array}}
 */
function view(attributes, style) {
	const data = {};
	const other = [];
	Object.keys(attributes).forEach((key) => {
		if (key.indexOf('data-') === 0) {
			data[key] = String(attributes[key]);
		} else if (key !== 'style') {
			other.push(key);
		}
	});
	return { data: data, other: other, style: style, declarations: declarations(style) };
}

function inlineView(c) {
	const attributes = runInline(c);
	return view(attributes, attributes.style);
}

function convertView(c) {
	const parts = runConvert(c);
	return view(parts.attributes, parts.styleString);
}

/**
 * The declarations as a sorted list of "property: value", so the order does
 * not count (differs: the order).
 *
 * @param {Array<Array<string>>} list
 * @return {string[]}
 */
function declarationSet(list) {
	return list.map(([property, value]) => property + ': ' + value).sort();
}

/**
 * Where the two results differ, apart from the named differences that
 * every state shows (data-font, the order). An empty list is the same span.
 *
 * @param {Object} inline  inlineView()
 * @param {Object} convert convertView()
 * @return {string[]} One line per difference
 */
function differences(inline, convert) {
	const found = [];
	const inlineData = Object.assign({}, inline.data);
	// differs: data-font
	delete inlineData['data-font'];
	const names = new Set(Object.keys(inlineData).concat(Object.keys(convert.data)));
	Array.from(names).sort().forEach((name) => {
		if (inlineData[name] !== convert.data[name]) {
			found.push(`${name}: inline ${JSON.stringify(inlineData[name])}, convert ${JSON.stringify(convert.data[name])}`);
		}
	});
	const inlineSet = declarationSet(inline.declarations);
	const convertSet = declarationSet(convert.declarations);
	inlineSet.filter((d) => convertSet.indexOf(d) === -1).forEach((d) => found.push(`only inline: ${d}`));
	convertSet.filter((d) => inlineSet.indexOf(d) === -1).forEach((d) => found.push(`only convert: ${d}`));
	inline.other.forEach((key) => found.push(`inline key ${key}`));
	convert.other.forEach((key) => found.push(`convert key ${key}`));
	return found;
}

/**
 * The golden cases as [group, label, case, golden] rows.
 *
 * @return {Array}
 */
function goldenRows() {
	const groups = allCases();
	const rows = [];
	Object.keys(groups).forEach((group) => {
		Object.keys(groups[group]).forEach((label) => {
			rows.push([group, label, groups[group][label], GOLDEN.cases[group] && GOLDEN.cases[group][label]]);
		});
	});
	return rows;
}

describe('span builders: the output before #472, byte for byte (golden)', () => {
	test('the fixture has every case and no other', () => {
		const groups = allCases();
		expect(Object.keys(GOLDEN.cases)).toEqual(Object.keys(groups));
		Object.keys(groups).forEach((group) => {
			expect(Object.keys(GOLDEN.cases[group])).toEqual(Object.keys(groups[group]));
		});
		// An empty table passes by never running
		expect(goldenRows().length).toBeGreaterThanOrEqual(40);
	});

	test.each(goldenRows())('golden: %s: %s', (group, label, c, golden) => {
		const inline = runInline(c);
		const convert = runConvert(c);
		// toStrictEqual also sees a key whose value is undefined, and the
		// type of each value; the JSON text also sees the key order
		expect(inline).toStrictEqual(golden.inline);
		expect(JSON.stringify(inline)).toBe(JSON.stringify(golden.inline));
		expect(convert).toStrictEqual(golden.convert);
		expect(JSON.stringify(convert)).toBe(JSON.stringify(golden.convert));
	});
});

describe('the shared span builder (span-attributes.js)', () => {
	test('both callers set every option, each to true or false', () => {
		const keys = Object.keys(INLINE_SPAN_OPTIONS);
		// Since #532 the sanitizing is no option, and since #553 neither are
		// the size slider defaults: an option added or removed is a decision
		expect(keys).toEqual(['writeFontName', 'paragraphStyle', 'writeAnimationId', 'caseAfterSize']);
		expect(Object.keys(CONVERT_SPAN_OPTIONS)).toEqual(keys);
		keys.forEach((key) => {
			expect(typeof INLINE_SPAN_OPTIONS[key]).toBe('boolean');
			expect(typeof CONVERT_SPAN_OPTIONS[key]).toBe('boolean');
		});
	});

	// An option that changes nothing for any case would be a difference no
	// test can see: each one must change the span of at least one case
	test.each(Object.keys(INLINE_SPAN_OPTIONS))('the option %s changes the span of a case', (key) => {
		const groups = allCases();
		const flipped = Object.assign({}, INLINE_SPAN_OPTIONS, { [key]: !INLINE_SPAN_OPTIONS[key] });
		const changed = Object.keys(groups).some((group) => Object.keys(groups[group]).some((label) => {
			const c = groups[group][label];
			const input = { weight: c.input.weight, textCase: normalizeTextCase(c.state.textCase), rawFeatureSettings: c.input.rawFeatureSettings, sizeUnit: c.input.sizeUnit };
			return JSON.stringify(buildSpanAttributes(c.state, input, INLINE_SPAN_OPTIONS)) !== JSON.stringify(buildSpanAttributes(c.state, input, flipped));
		}));
		expect(changed).toBe(true);
	});
});

describe('the inline editor sanitizes each value, as Convert does (#532)', () => {
	// An apply event (typost-apply-block-properties) puts its values into the
	// dialog state as they come (buildApplyEventState()), and the span
	// builder writes them

	/**
	 * The characters that can end a declaration or the markup, or a string
	 * of the CSS, in the declarations of a style: every quote but the pairs
	 * around a feature tag
	 *
	 * @param {string} style
	 * @return {string[]} The declarations that have one
	 */
	function unsafeDeclarations(style) {
		return declarations(style)
			.filter(([property, value]) => /[;<>]/.test(value) || /["']/.test(property === 'font-feature-settings' ? value.replace(/"[^"]*" \d+/g, '') : value))
			.map(([property, value]) => property + ': ' + value);
	}

	test('a weight, a font style, a family name and feature tags with ; < > or a quote', () => {
		const c = only({ selectedFeatures: ['ss01"', 'liga;color:red', '<b>'], selectedFont: 'Evil;Font<b>"', fontStyle: 'italic;color:red' }, { weight: '700;color:red' });
		const attributes = runInline(c);
		expect(attributes.style).toBe('font-feature-settings: "ss01" 1, "ligacolor:red" 1, "b" 1; font-family: EvilFontb; font-weight: 700color:red; font-style: italiccolor:red');
		expect(unsafeDeclarations(attributes.style)).toEqual([]);
		expect(declarations(attributes.style)).toHaveLength(4);
		expect(attributes['data-features']).toBe('ss01,ligacolor:red,b');
		expect(attributes['data-fontweight']).toBe('700color:red');
		expect(attributes['data-fontstyle']).toBe('italiccolor:red');
		// The family name the span holds is not CSS: it is kept as read
		// (the serializer escapes it, and the PHP font scan matches it)
		expect(attributes['data-font']).toBe('Evil;Font<b>"');
	});

	test('control: a ; adds a declaration (the count sees it), and the check finds a quote', () => {
		expect(declarations('font-weight: 700;color:red')).toHaveLength(2);
		expect(unsafeDeclarations('font-family: "Bad;Font')).toEqual(['font-family: "Bad']);
		expect(unsafeDeclarations('font-feature-settings: "liga" 1, "ss01"x" 1')).toEqual(['font-feature-settings: "liga" 1, "ss01"x" 1']);
		expect(unsafeDeclarations('font-feature-settings: "liga" 1, "ss01" 1')).toEqual([]);
	});

	test('a raw feature value loses ; and angle brackets, and keeps its quotes', () => {
		const attributes = runInline(only({}, { rawFeatureSettings: '"salt" 2; color: red<b>' }));
		expect(attributes['data-feature-settings']).toBe('"salt" 2 color: redb');
		expect(attributes.style).toBe('font-feature-settings: "salt" 2 color: redb');
	});

	test('a weight that sanitizes to nothing writes no weight, in both builders', () => {
		const c = only({}, { weight: '";' });
		expect(runInline(c)).toEqual({ style: '' });
		expect(runConvert(c).attributes).toEqual({});
		expect(runConvert(c).styleString).toBe('');
	});

	test('a font ID that is not a positive number writes no data-font-id and no var(--font-…)', () => {
		[-3, 0, '0', 'abc', '', null, undefined, NaN, '-7'].forEach((id) => {
			const attributes = runInline(only({ selectedFontId: id }));
			expect(attributes).toEqual({ style: '' });
		});
		// The family name is then the font, as for a font with no ID
		expect(runInline(only({ selectedFont: 'Georgia', selectedFontId: -3 }))).toEqual({ 'data-font': 'Georgia', style: 'font-family: Georgia' });
		// The number at the start of the ID is the ID
		expect(runInline(only({ selectedFont: 'Bookmania', selectedFontId: '5;color:red' }))).toEqual({ 'data-font': 'Bookmania', 'data-font-id': '5', style: 'font-family: var(--font-5)' });
	});

	test('a negative or non-numeric line height writes no line-height', () => {
		[-1, -0.5, '-2', 'tall', '', null, undefined, NaN, 0, '0'].forEach((lineHeight) => {
			expect(runInline(only({ lineHeight: lineHeight }))).toEqual({ style: '' });
		});
	});

	test('a letter spacing that is not a number writes no letter-spacing', () => {
		['wide', '', null, undefined, NaN, '0'].forEach((letterSpacing) => {
			expect(runInline(only({ letterSpacing: letterSpacing }))).toEqual({ style: '' });
		});
	});
});

describe('the inline editor writes the same span as before #532 for every value a control gives', () => {
	// The feature tags of the feature list (includes/available-features.php)
	const FEATURE_TAGS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'includes', 'available-features.php'), 'utf8')
		.match(/'id' => '[^']*'/g)
		.map((line) => line.slice("'id' => '".length, -1));

	test('the feature list was read', () => {
		expect(FEATURE_TAGS.length).toBeGreaterThanOrEqual(40);
		expect(FEATURE_TAGS).toContain('liga');
	});

	test('each feature tag of the feature list', () => {
		FEATURE_TAGS.forEach((tag) => {
			expect(runInline(only({ selectedFeatures: [tag] }))).toEqual({ 'data-features': tag, style: `font-feature-settings: "${tag}" 1` });
		});
		expect(runInline(only({ selectedFeatures: FEATURE_TAGS })).style).toBe('font-feature-settings: ' + FEATURE_TAGS.map((tag) => `"${tag}" 1`).join(', '));
	});

	test('the raw feature values the Glyphs Panel writes (an indexed alternate, a tag turned off)', () => {
		['"salt" 2', '"swsh" 0', '"salt" 3, "swsh" 0', '"ss01" 2, "swsh" 0, "dlig" 1, "liga" 1'].forEach((raw) => {
			expect(runInline(only({}, { rawFeatureSettings: raw }))).toEqual({ 'data-feature-settings': raw, style: `font-feature-settings: ${raw}` });
		});
	});

	test('each weight of the weight list, and a weight from a weight control hook', () => {
		['100', '200', '300', '400', '500', '600', '700', '800', '900', '350', '1000', '1'].forEach((weight) => {
			expect(runInline(only({}, { weight: weight }))).toEqual({ 'data-fontweight': weight, style: `font-weight: ${weight}` });
		});
	});

	test('each font style', () => {
		['normal', 'italic', 'oblique'].forEach((fontStyle) => {
			expect(runInline(only({ fontStyle: fontStyle }))).toEqual({ 'data-fontstyle': fontStyle, style: `font-style: ${fontStyle}` });
		});
		expect(runInline(only({ fontStyle: '' }))).toEqual({ style: '' });
	});

	test('each letter spacing of the slider (-200 to 200)', () => {
		for (let spacing = -200; spacing <= 200; spacing++) {
			const expected = spacing === 0 ? { style: '' } : { 'data-letterspacing': String(spacing), style: `letter-spacing: ${spacing / 1000}em` };
			expect(runInline(only({ letterSpacing: spacing }))).toEqual(expected);
		}
	});

	test('each line height of the slider (0.5 to 3), with the float noise of a sum, and 0 (the reset)', () => {
		const values = [];
		for (let tenth = 5; tenth <= 30; tenth++) {
			values.push(tenth / 10, parseFloat((tenth / 10).toFixed(1)), 0.5 + (tenth - 5) * 0.1);
		}
		values.push(1.25, 1.333, 2.999);
		values.forEach((lineHeight) => {
			expect(runInline(only({ lineHeight: lineHeight }))).toEqual({ 'data-lineheight': String(lineHeight), style: `line-height: ${lineHeight}` });
		});
		expect(runInline(only({ lineHeight: 0 }))).toEqual({ style: '' });
	});

	test('each font ID, as a number and as a string', () => {
		for (let id = 1; id <= 300; id++) {
			const expected = { 'data-font': 'Bookmania', 'data-font-id': String(id), style: `font-family: var(--font-${id})` };
			expect(runInline(only({ selectedFont: 'Bookmania', selectedFontId: id }))).toEqual(expected);
			expect(runInline(only({ selectedFont: 'Bookmania', selectedFontId: String(id) }))).toEqual(expected);
		}
	});

	// A font with no ID: the Glyphs Panel writes a WordPress Font Library
	// family (its fontFamily, often a quoted list) into data-font with no
	// data-font-id, and the next apply reads it back. kses drops a
	// double-quoted family before WordPress 7.0.1 (the serializer writes
	// &quot;, kses.md), so a name is quoted only when it needs quotes, and
	// then with single quotes. Without its quotes, "Press Start 2P" is not a
	// valid family name. data-font keeps the name as read.
	const QUOTING = [
		// A valid unquoted family: no quotes
		['"Inter", system-ui, sans-serif', 'Inter, system-ui, sans-serif'],
		['"Playfair Display", Georgia, serif', 'Playfair Display, Georgia, serif'],
		['system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif', 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, Noto Sans, sans-serif'],
		['\'Single Quoted\', serif', 'Single Quoted, serif'],
		['"Fira_Sans-2", serif', 'Fira_Sans-2, serif'],
		['"Zapf Ä Dingbats"', 'Zapf Ä Dingbats'],
		// A name that needs quotes: single quotes
		['"Press Start 2P"', '\'Press Start 2P\''],
		['"Press Start 2P", system-ui', '\'Press Start 2P\', system-ui'],
		['"Font -2X", serif', '\'Font -2X\', serif'],
		['"Dr. Sugi"', '\'Dr. Sugi\''],
		['"Two  Spaces"', '\'Two  Spaces\''],
		['"-"', '\'-\''],
		// A quoted generic family or CSS keyword keeps single quotes (unquoted,
		// it would mean the generic family); an unquoted one stays unquoted
		['"serif", "Sans-Serif", "inherit", "default", "ui-rounded"', '\'serif\', \'Sans-Serif\', \'inherit\', \'default\', \'ui-rounded\''],
		['Georgia, serif', 'Georgia, serif'],
		// A name with a single quote keeps double quotes
		['"A Family\'s Name", serif', '"A Family\'s Name", serif'],
		// A name with a double quote keeps single quotes (the serializer writes
		// the " as &quot;, so kses before WordPress 7.0.1 drops it, kses.md)
		['\'Say "Hi"\', serif', '\'Say "Hi"\', serif'],
		// Unquoted names stay as they are
		['Georgia', 'Georgia'],
		['Bookmania, serif', 'Bookmania, serif'],
	];

	test.each(QUOTING)('the one change for a value a control gives: a family list with no font ID: %s', (family, css) => {
		expect(runInline(only({ selectedFont: family }))).toEqual({ 'data-font': family, style: `font-family: ${css}` });
		expect(runConvert(only({ selectedFont: family })).styleString).toBe(`font-family: ${css}`);
	});

	// A quoted name with nothing left after sanitizing ('";"' loses its
	// semicolon) is left out of the list, with its comma; a list with no name
	// left writes no declaration, as a family that sanitizes to nothing
	test('a quoted name that sanitizes to nothing is left out of the list', () => {
		const { sanitizeFontFamilyList } = require('../inline-editor/sanitize.js');
		expect(sanitizeFontFamilyList('";"')).toBe('');
		expect(sanitizeFontFamilyList('""')).toBe('');
		expect(sanitizeFontFamilyList('"", serif')).toBe('serif');
		expect(sanitizeFontFamilyList('";", serif')).toBe('serif');
		expect(sanitizeFontFamilyList('serif, \'\'')).toBe('serif');
		expect(sanitizeFontFamilyList('Inter, "  ", serif')).toBe('Inter, serif');
		expect(runConvert(only({ selectedFont: '";"' })).styleString).toBe('');
		expect(runInline(only({ selectedFont: '";"' })).style).toBeFalsy();
	});

	test('a family list with a quote that does not pair up loses its quotes', () => {
		expect(runInline(only({ selectedFont: '"Inter, serif' })).style).toBe('font-family: Inter, serif');
		expect(runInline(only({ selectedFont: '"Inter" serif' })).style).toBe('font-family: Inter serif');
		// A backslash (a CSS escape) is removed first, so it cannot hide a quote
		expect(runInline(only({ selectedFont: '"Inter\\", "serif' })).style).toBe('font-family: Inter, serif');
		expect(runInline(only({ selectedFont: '"Inter\\", serif' })).style).toBe('font-family: Inter, serif');
	});
});

describe('span builders of the inline editor and of Convert to block (#472)', () => {
	test.each(Object.entries(SAME))('same: %s', (label, c) => {
		expect(differences(inlineView(c), convertView(c))).toEqual([]);
	});

	test('the full state writes every attribute and declaration (the compare is not empty)', () => {
		const convert = convertView(FULL);
		expect(Object.keys(convert.data).sort()).toEqual([
			'data-fakesmallcaps',
			'data-feature-settings',
			'data-features',
			'data-font-id',
			'data-font-variation-settings',
			'data-fontsize',
			'data-fontsize-max',
			'data-fontsize-min',
			'data-fontsize-preferred',
			'data-fontstyle',
			'data-fontweight',
			'data-letterspacing',
			'data-lineheight',
			'data-textcase',
		]);
		expect(declarationSet(convert.declarations)).toEqual([
			'font-family: var(--font-7)',
			'font-feature-settings: "salt" 2, "dlig" 1',
			'font-size: clamp(1.125rem, 1.75rem + 1.875vw, 3rem)',
			'font-style: italic',
			'font-synthesis-small-caps: none',
			'font-variant-caps: small-caps',
			'font-variation-settings: "wght" 650, "opsz" 36',
			'font-weight: 700',
			'letter-spacing: 0.025em',
			'line-height: 1.2',
			'text-transform: none',
		]);
	});

	test('control: the compare reports a renamed attribute, a dropped declaration and a changed value', () => {
		const inline = inlineView(FULL);
		const renamed = convertView(FULL);
		renamed.data['data-weight'] = renamed.data['data-fontweight'];
		delete renamed.data['data-fontweight'];
		expect(differences(inline, renamed)).toEqual([
			'data-fontweight: inline "700", convert undefined',
			'data-weight: inline undefined, convert "700"',
		]);
		const dropped = convertView(FULL);
		dropped.declarations = dropped.declarations.filter(([property]) => property !== 'line-height');
		expect(differences(inline, dropped)).toEqual(['only inline: line-height: 1.2']);
		const changed = convertView(FULL);
		changed.data['data-features'] = 'dlig';
		expect(differences(inline, changed)).toEqual(['data-features: inline "dlig,salt", convert "dlig"']);
	});

	test('differs: data-font: the inline editor writes the family name, Convert does not (the Quick Feature Toggles do not write it)', () => {
		const withId = only({ selectedFont: 'Bookmania', selectedFontId: 7 });
		expect(inlineView(withId).data).toEqual({ 'data-font': 'Bookmania', 'data-font-id': '7' });
		expect(convertView(withId).data).toEqual({ 'data-font-id': '7' });

		const noId = only({ selectedFont: 'Georgia' });
		expect(inlineView(noId).data).toEqual({ 'data-font': 'Georgia' });
		expect(convertView(noId).data).toEqual({});
		// The declaration is the same in both
		expect(inlineView(noId).style).toBe('font-family: Georgia');
		expect(convertView(noId).style).toBe('font-family: Georgia');
	});

	test('differs: the order: the inline editor writes the case before the letter spacing, Convert after the size', () => {
		const inline = inlineView(FULL);
		const convert = convertView(FULL);
		expect(inline.declarations.map(([property]) => property)).toEqual([
			'font-feature-settings',
			'font-family',
			'font-weight',
			'font-style',
			'text-transform',
			'font-variant-caps',
			'font-synthesis-small-caps',
			'letter-spacing',
			'line-height',
			'font-size',
			'font-variation-settings',
		]);
		expect(convert.declarations.map(([property]) => property)).toEqual([
			'font-feature-settings',
			'font-family',
			'font-weight',
			'font-style',
			'letter-spacing',
			'line-height',
			'font-size',
			'text-transform',
			'font-variant-caps',
			'font-synthesis-small-caps',
			'font-variation-settings',
		]);
		// The data attributes follow the declarations. Convert's plain-text
		// branch writes them in this order, so it is saved markup
		expect(Object.keys(inline.data)).toEqual([
			'data-feature-settings',
			'data-features',
			'data-font',
			'data-font-id',
			'data-fontweight',
			'data-fontstyle',
			'data-textcase',
			'data-fakesmallcaps',
			'data-letterspacing',
			'data-lineheight',
			'data-fontsize',
			'data-fontsize-min',
			'data-fontsize-preferred',
			'data-fontsize-max',
			'data-font-variation-settings',
		]);
		expect(Object.keys(convert.data)).toEqual([
			'data-feature-settings',
			'data-features',
			'data-font-id',
			'data-fontweight',
			'data-fontstyle',
			'data-letterspacing',
			'data-lineheight',
			'data-fontsize',
			'data-fontsize-min',
			'data-fontsize-preferred',
			'data-fontsize-max',
			'data-textcase',
			'data-fakesmallcaps',
			'data-font-variation-settings',
		]);
	});

	// Each row pins the data attributes and the style of each builder for a
	// value that no control of the dialog gives (tests/js/span-builder-cases.js).
	// Since #532 the inline editor writes Convert's span (with data-font) for
	// each, and since #553 also for the size and its sliders.
	const SANITIZED = {
		'a feature tag with a semicolon': [
			{ data: { 'data-features': 'liga,ss01color:red' }, style: 'font-feature-settings: "liga" 1, "ss01color:red" 1' },
			{ data: { 'data-features': 'liga,ss01color:red' }, style: 'font-feature-settings: "liga" 1, "ss01color:red" 1' },
		],
		'a feature tag that sanitizes to nothing': [
			{ data: { 'data-features': 'liga' }, style: 'font-feature-settings: "liga" 1' },
			{ data: { 'data-features': 'liga' }, style: 'font-feature-settings: "liga" 1' },
		],
		'a raw feature value with a semicolon and angle brackets': [
			{ data: { 'data-feature-settings': '"salt" 2 color: redb' }, style: 'font-feature-settings: "salt" 2 color: redb' },
			{ data: { 'data-feature-settings': '"salt" 2 color: redb' }, style: 'font-feature-settings: "salt" 2 color: redb' },
		],
		'a raw feature value of spaces only': [
			{ data: {}, style: '' },
			{ data: {}, style: '' },
		],
		'a font ID that is not positive': [
			{ data: { 'data-font': 'Georgia' }, style: 'font-family: Georgia' },
			{ data: {}, style: 'font-family: Georgia' },
		],
		'a font ID with text after the number': [
			{ data: { 'data-font': 'Bookmania', 'data-font-id': '7' }, style: 'font-family: var(--font-7)' },
			{ data: { 'data-font-id': '7' }, style: 'font-family: var(--font-7)' },
		],
		// data-font is not CSS: it keeps the name as the state holds it
		'a family name with quotes and a semicolon': [
			{ data: { 'data-font': '"Bad";Font' }, style: 'font-family: BadFont' },
			{ data: {}, style: 'font-family: BadFont' },
		],
		'a family list with a quote that does not pair up': [
			{ data: { 'data-font': '"Inter, serif' }, style: 'font-family: Inter, serif' },
			{ data: {}, style: 'font-family: Inter, serif' },
		],
		// Tested after it is sanitized: no empty declaration (#532)
		'a family name that sanitizes to nothing': [
			{ data: {}, style: '' },
			{ data: {}, style: '' },
		],
		'a weight with a semicolon': [
			{ data: { 'data-fontweight': '700color:red' }, style: 'font-weight: 700color:red' },
			{ data: { 'data-fontweight': '700color:red' }, style: 'font-weight: 700color:red' },
		],
		// Tested after it is sanitized: no empty declaration (#532; Convert
		// wrote 'font-weight: ' before)
		'a weight that sanitizes to nothing': [
			{ data: {}, style: '' },
			{ data: {}, style: '' },
		],
		'a font style with a quote': [
			{ data: { 'data-fontstyle': 'italic' }, style: 'font-style: italic' },
			{ data: { 'data-fontstyle': 'italic' }, style: 'font-style: italic' },
		],
		'a letter spacing that is not a number': [
			{ data: {}, style: '' },
			{ data: {}, style: '' },
		],
		'a negative line height': [
			{ data: {}, style: '' },
			{ data: {}, style: '' },
		],
		'a line height with a unit': [
			{ data: { 'data-lineheight': '1.5' }, style: 'line-height: 1.5' },
			{ data: { 'data-lineheight': '1.5' }, style: 'line-height: 1.5' },
		],
		// #553: the inline editor wrote the 0 (clamp(0px, …)) before
		'a responsive size with a slider at 0': [
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(16px, 1.5rem + 1vw, 32px)',
			},
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(16px, 1.5rem + 1vw, 32px)',
			},
		],
		// #553: no size, as Inherit (both wrote data-fontsize="64;color:red"
		// and the clamp of the sliders before)
		'a size with a declaration after it': [
			{ data: {}, style: '' },
			{ data: {}, style: '' },
		],
		// #553: the default (the inline editor wrote NaNvw, Convert 1px)
		'a responsive size with a slider value with a semicolon': [
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(1rem, 1.5rem + 1vw, 2rem)',
			},
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(1rem, 1.5rem + 1vw, 2rem)',
			},
		],
		// #553: each slider its default (the inline editor wrote a ';' into
		// the px clamp, Convert 20px for the first)
		'a responsive size in px with sliders that are not numbers': [
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(16px, 1.5rem + 1vw, 32px)',
			},
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(16px, 1.5rem + 1vw, 32px)',
			},
		],
	};

	test('every sanitizing case has its pinned outputs', () => {
		expect(Object.keys(SANITIZED)).toEqual(Object.keys(SANITIZING));
	});

	test.each(Object.keys(SANITIZING))('the sanitizing: %s', (label) => {
		const c = SANITIZING[label];
		const [inlineExpected, convertExpected] = SANITIZED[label];
		const inline = inlineView(c);
		const convert = convertView(c);
		expect({ data: inline.data, style: inline.style }).toEqual(inlineExpected);
		expect({ data: convert.data, style: convert.style }).toEqual(convertExpected);
	});

	// #532: the inline editor sanitizes each value with Convert's rules; #553:
	// the size and its sliders too
	test.each(Object.keys(SANITIZING))('same since #532: the sanitizing: %s', (label) => {
		expect(differences(inlineView(SANITIZING[label]), convertView(SANITIZING[label]))).toEqual([]);
	});

	test('same since #553: a size slider at 0 is the default in both builders (sizeSliderDefaults was Convert\'s alone)', () => {
		const c = SANITIZING['a responsive size with a slider at 0'];
		expect(inlineView(c).data['data-fontsize-min']).toBe('16');
		expect(convertView(c).data['data-fontsize-min']).toBe('16');
	});

	// #532: Convert removed every quote, and wrote the invalid
	// `font-family: Press Start 2P, system-ui`. Both now quote a name only
	// when it needs quotes, with single quotes (kses before WordPress 7.0.1
	// drops a double-quoted family)
	test('same since #532: a family list with no font ID quotes a name that needs quotes, in both builders', () => {
		const c = OTHER['a quoted family list with no font ID (a WordPress Font Library family that the Glyphs Panel wrote)'];
		expect(inlineView(c)).toEqual(expect.objectContaining({ data: { 'data-font': '"Press Start 2P", system-ui' }, style: 'font-family: \'Press Start 2P\', system-ui' }));
		expect(convertView(c)).toEqual(expect.objectContaining({ data: {}, style: 'font-family: \'Press Start 2P\', system-ui' }));
		expect(differences(inlineView(c), convertView(c))).toEqual([]);
		// A quote that does not pair up: both remove every quote
		expect(differences(inlineView(SANITIZING['a family list with a quote that does not pair up']), convertView(SANITIZING['a family list with a quote that does not pair up']))).toEqual([]);
	});

	test('differs: a paragraph style: the inline editor writes data-style-id and no style, Convert has no style case', () => {
		const styled = OTHER['the full state under a paragraph style'];
		const attributes = runInline(styled);
		// No style at all, not an empty one: the style's class renders the span
		expect(Object.prototype.hasOwnProperty.call(attributes, 'style')).toBe(false);
		// The data attributes stay (font detection reads them), with the style ID
		expect(inlineView(styled).data).toEqual(Object.assign({ 'data-style-id': '5' }, inlineView(FULL).data));

		// Convert writes the span it writes with no style
		const convert = runConvert(styled);
		expect(convert.attributes).not.toHaveProperty('data-style-id');
		expect(convert).toEqual(runConvert(FULL));

		const alone = OTHER['a paragraph style alone'];
		expect(runInline(alone)).toEqual({ 'data-style-id': 'ps-3' });
		expect(runConvert(alone)).toEqual(runConvert(only({})));

		// The inline editor reads any ID but the number 0 as a style: the
		// string '0' writes data-style-id="0" and no style
		const zero = OTHER['a paragraph style ID "0" as a string'];
		expect(runInline(zero)).toEqual({ 'data-style-id': '0', 'data-features': 'liga' });
		expect(runConvert(zero).styleString).toBe('font-feature-settings: "liga" 1');
	});

	test('differs: data-animation-id: the inline editor writes it, Convert does not (the Animations extension owns it)', () => {
		// Convert writes the attributes of the Quick Feature Toggles, which
		// write no animation ID. A selection with an animation ID is in a
		// span, so Convert takes the branch for text with tags, and the
		// applier keeps that span and its data-animation-id around the new one.
		const animated = OTHER['an animation ID and a feature'];
		expect(inlineView(animated).data).toEqual({ 'data-animation-id': '3', 'data-features': 'liga' });
		expect(convertView(animated).data).toEqual({ 'data-features': 'liga' });
		expect(convertView(animated).style).toBe(inlineView(animated).style);

		// Alone, the inline editor writes an empty style
		expect(runInline(OTHER['an animation ID alone'])).toEqual({ 'data-animation-id': '3', style: '' });
		expect(runConvert(OTHER['an animation ID alone']).attributes).toEqual({});
	});
});
