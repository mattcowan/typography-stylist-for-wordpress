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
 *   the builders (fixtures/span-builders.json). A change here is a change to
 *   saved content.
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
 * - the sanitizing (Convert sanitizes each value; the inline editor only the
 *   axes);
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
	// value that no control of the dialog gives (tests/js/span-builder-cases.js)
	const SANITIZED = {
		'a feature tag with a semicolon': [
			{ data: { 'data-features': 'liga,ss01;color:red' }, style: 'font-feature-settings: "liga" 1, "ss01;color:red" 1' },
			{ data: { 'data-features': 'liga,ss01color:red' }, style: 'font-feature-settings: "liga" 1, "ss01color:red" 1' },
		],
		'a feature tag that sanitizes to nothing': [
			{ data: { 'data-features': 'liga,"' }, style: 'font-feature-settings: "liga" 1, """ 1' },
			{ data: { 'data-features': 'liga' }, style: 'font-feature-settings: "liga" 1' },
		],
		'a raw feature value with a semicolon and angle brackets': [
			{ data: { 'data-feature-settings': '"salt" 2; color: red<b>' }, style: 'font-feature-settings: "salt" 2; color: red<b>' },
			{ data: { 'data-feature-settings': '"salt" 2 color: redb' }, style: 'font-feature-settings: "salt" 2 color: redb' },
		],
		'a raw feature value of spaces only': [
			{ data: { 'data-feature-settings': '  ' }, style: 'font-feature-settings:   ' },
			{ data: {}, style: '' },
		],
		'a font ID that is not positive': [
			{ data: { 'data-font': 'Georgia', 'data-font-id': '-3' }, style: 'font-family: var(--font--3)' },
			{ data: {}, style: 'font-family: Georgia' },
		],
		'a font ID with text after the number': [
			{ data: { 'data-font': 'Bookmania', 'data-font-id': '7x' }, style: 'font-family: var(--font-7x)' },
			{ data: { 'data-font-id': '7' }, style: 'font-family: var(--font-7)' },
		],
		'a family name with quotes and a semicolon': [
			{ data: { 'data-font': '"Bad";Font' }, style: 'font-family: "Bad";Font' },
			{ data: {}, style: 'font-family: BadFont' },
		],
		'a weight with a semicolon': [
			{ data: { 'data-fontweight': '700;color:red' }, style: 'font-weight: 700;color:red' },
			{ data: { 'data-fontweight': '700color:red' }, style: 'font-weight: 700color:red' },
		],
		// Convert tests the weight before it sanitizes it
		'a weight that sanitizes to nothing': [
			{ data: { 'data-fontweight': '";' }, style: 'font-weight: ";' },
			{ data: { 'data-fontweight': '' }, style: 'font-weight: ' },
		],
		'a font style with a quote': [
			{ data: { 'data-fontstyle': 'italic"' }, style: 'font-style: italic"' },
			{ data: { 'data-fontstyle': 'italic' }, style: 'font-style: italic' },
		],
		'a letter spacing that is not a number': [
			{ data: { 'data-letterspacing': 'wide' }, style: 'letter-spacing: NaNem' },
			{ data: {}, style: '' },
		],
		'a negative line height': [
			{ data: { 'data-lineheight': '-1' }, style: 'line-height: -1' },
			{ data: {}, style: '' },
		],
		'a line height with a unit': [
			{ data: { 'data-lineheight': '1.5em' }, style: 'line-height: 1.5em' },
			{ data: { 'data-lineheight': '1.5' }, style: 'line-height: 1.5' },
		],
		'a responsive size with a slider at 0': [
			{
				data: { 'data-fontsize': 'responsive', 'data-fontsize-min': '0', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' },
				style: 'font-size: clamp(0px, 1.5rem + 2vw, 32px)',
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

	test.each(Object.keys(SANITIZING))('differs: the sanitizing: %s', (label) => {
		const c = SANITIZING[label];
		const [inlineExpected, convertExpected] = SANITIZED[label];
		const inline = inlineView(c);
		const convert = convertView(c);
		expect({ data: inline.data, style: inline.style }).toEqual(inlineExpected);
		expect({ data: convert.data, style: convert.style }).toEqual(convertExpected);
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
