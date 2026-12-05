/**
 * The dialog states that assets/js/__tests__/span-builder-twins.test.js runs
 * the inline editor's span builder and Convert's span builder on (#472), and
 * how each caller in block-editor.js calls its builder.
 *
 * The golden fixture assets/js/__tests__/fixtures/span-builders.json holds
 * the exact output of both builders for every case here, generated from the
 * code before #472 changed the builders; the cases that #532 changed (values
 * that no control gives, and the quotes of a family list with no font ID)
 * and the cases it added, from the code of #532; the size cases that #553
 * changed and added (values that no control gives), from the code of #553.
 * A case added here needs its golden output: generate it from the code as
 * it is, never write it by hand.
 *
 * This file is outside every folder Jest collects (`__tests__`, `test/`,
 * `*.test.js`), so it is a helper, not a test. It does not ship (`/tests` is
 * in .distignore).
 */

const { buildFormatAttributes } = require('../../assets/js/inline-editor/apply-features.js');
const { buildConvertSpanParts } = require('../../assets/js/inline-editor/convert-to-block.js');
const { normalizeTextCase } = require('../../assets/js/text-case.js');

// The dialog state with nothing set, as clearFeatures() leaves it
const EMPTY = {
	selectedFeatures: [],
	selectedFont: '',
	selectedFontId: 0,
	fontSize: 'inherit',
	fontSizeMin: 16,
	fontSizePreferred: 24,
	fontSizeMax: 32,
	fontWeight: '400',
	fontStyle: '',
	textCase: '',
	fakeSmallCaps: true,
	letterSpacing: 0,
	lineHeight: 0,
	paragraphStyleId: 0,
	animationId: 0,
	fontVariationSettings: '',
};

// What the callers in block-editor.js pass beside the state: the weight the
// span gets (resolveWeightToWrite()), the raw feature value of the selection
// (resolveRawFeatureSettings()) and the unit of the size
const NO_INPUT = { weight: '', rawFeatureSettings: '', sizeUnit: 'rem' };

// Every setting the span can carry (the acceptance criterion of #472)
const FULL = {
	state: Object.assign({}, EMPTY, {
		selectedFeatures: ['dlig', 'salt'],
		selectedFont: 'Bookmania',
		selectedFontId: 7,
		fontStyle: 'italic',
		letterSpacing: 25,
		lineHeight: 1.2,
		fontSize: 'responsive',
		fontSizeMin: 18,
		fontSizePreferred: 28,
		fontSizeMax: 48,
		textCase: 'small-caps',
		fakeSmallCaps: false,
		fontVariationSettings: '"wght" 650, "opsz" 36',
	}),
	input: { weight: '700', rawFeatureSettings: '"salt" 2', sizeUnit: 'rem' },
};

/**
 * One case: the state plus the inputs, on top of the empty state.
 *
 * @param {Object} stateChanges   Changes to EMPTY
 * @param {Object} [inputChanges] Changes to NO_INPUT
 * @return {{state: Object, input: Object}}
 */
function only(stateChanges, inputChanges) {
	return {
		state: Object.assign({}, EMPTY, stateChanges),
		input: Object.assign({}, NO_INPUT, inputChanges),
	};
}

// The states both builders write the same span for, apart from the named
// differences: each property alone, each size unit, and all of them.
const SAME = {
	'the full state (font, weight, italic, letter spacing, line height, size, case, axes, features)': FULL,
	'the empty state': only({}),
	'features': only({ selectedFeatures: ['liga', 'dlig'] }),
	'a raw feature value and a toggled tag it does not name': only({ selectedFeatures: ['salt', 'liga'] }, { rawFeatureSettings: '"salt" 2' }),
	'a raw feature value alone': only({}, { rawFeatureSettings: '"ss01" 1, "salt" 3' }),
	'a font with an ID': only({ selectedFont: 'Bookmania', selectedFontId: 7 }),
	'a font with an ID as a string': only({ selectedFont: 'Bookmania', selectedFontId: '12' }),
	'a font with no ID (a theme font)': only({ selectedFont: 'Georgia' }),
	'a font ID with no family name': only({ selectedFontId: 9 }),
	'a weight': only({}, { weight: '700' }),
	'a weight as a number': only({}, { weight: 700 }),
	'italic': only({ fontStyle: 'italic' }),
	'font style normal': only({ fontStyle: 'normal' }),
	'a letter spacing': only({ letterSpacing: 25 }),
	'a negative letter spacing': only({ letterSpacing: -40 }),
	'a line height': only({ lineHeight: 1.2 }),
	'a responsive size in rem': only({ fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32 }, { sizeUnit: 'rem' }),
	'a responsive size in rem, slope limited for zoom': only({ fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 16, fontSizeMax: 120 }, { sizeUnit: 'rem' }),
	'a responsive size in px': only({ fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32 }, { sizeUnit: 'px' }),
	'a fixed size in rem': only({ fontSize: '64' }, { sizeUnit: 'rem' }),
	'a fixed size in px': only({ fontSize: '64' }, { sizeUnit: 'px' }),
	'a fixed size written with px': only({ fontSize: '40px' }, { sizeUnit: 'rem' }),
	'a fit size (from a fit-mode paragraph style)': only({ fontSize: 'fit' }, { sizeUnit: 'rem' }),
	'Uppercase': only({ textCase: 'uppercase' }),
	'Small Caps, fake small caps on': only({ textCase: 'small-caps' }),
	'All Small Caps, fake small caps off': only({ textCase: 'all-small-caps', fakeSmallCaps: false }),
	'a case value that is not a case': only({ textCase: 'shouting' }),
	'axes': only({ fontVariationSettings: '"wght" 650, "opsz" 36' }),
	'axes that are not a valid list': only({ fontVariationSettings: '"wght" 700; color:red' }),
};

// Values that no control of the dialog gives, but that an extension or a
// span written by hand can put in the state. Convert sanitizes each value.
// The inline editor sanitized only the axes; since #532 both sanitize each
// value with the same rules, so for these cases both write the same span;
// since #553 also for the size and its sliders (Convert alone gave a size
// slider its default before, sizeSliderDefaults). The golden output of
// these cases is the code of #532, and of #553 for the size cases: the
// cases that each changed are listed in its pull request.
const SANITIZING = {
	'a feature tag with a semicolon': only({ selectedFeatures: ['liga', 'ss01;color:red'] }),
	'a feature tag that sanitizes to nothing': only({ selectedFeatures: ['liga', '"'] }),
	'a raw feature value with a semicolon and angle brackets': only({}, { rawFeatureSettings: '"salt" 2; color: red<b>' }),
	'a raw feature value of spaces only': only({}, { rawFeatureSettings: '  ' }),
	'a font ID that is not positive': only({ selectedFont: 'Georgia', selectedFontId: -3 }),
	'a font ID with text after the number': only({ selectedFont: 'Bookmania', selectedFontId: '7x' }),
	'a family name with quotes and a semicolon': only({ selectedFont: '"Bad";Font' }),
	'a family list with a quote that does not pair up': only({ selectedFont: '"Inter, serif' }),
	'a family name that sanitizes to nothing': only({ selectedFont: '";' }),
	'a weight with a semicolon': only({}, { weight: '700;color:red' }),
	'a weight that sanitizes to nothing': only({}, { weight: '";' }),
	'a font style with a quote': only({ fontStyle: 'italic"' }),
	'a letter spacing that is not a number': only({ letterSpacing: 'wide' }),
	'a negative line height': only({ lineHeight: -1 }),
	'a line height with a unit': only({ lineHeight: '1.5em' }),
	'a responsive size with a slider at 0': only({ fontSize: 'responsive', fontSizeMin: 0, fontSizePreferred: 24, fontSizeMax: 32 }, { sizeUnit: 'px' }),
	// #553: an apply event's size and slider values
	'a size with a declaration after it': only({ fontSize: '64;color:red' }, { sizeUnit: 'rem' }),
	'a responsive size with a slider value with a semicolon': only({ fontSize: 'responsive', fontSizeMin: '1;x', fontSizePreferred: 24, fontSizeMax: 32 }, { sizeUnit: 'rem' }),
	'a responsive size in px with sliders that are not numbers': only({ fontSize: 'responsive', fontSizeMin: '20;color:red', fontSizePreferred: 'abc', fontSizeMax: -3 }, { sizeUnit: 'px' }),
};

// The other named differences
const OTHER = {
	'the full state under a paragraph style': { state: Object.assign({}, FULL.state, { paragraphStyleId: 5 }), input: FULL.input },
	'a paragraph style alone': only({ paragraphStyleId: 'ps-3' }),
	'a paragraph style ID "0" as a string': only({ paragraphStyleId: '0', selectedFeatures: ['liga'] }),
	'an animation ID and a feature': only({ animationId: 3, selectedFeatures: ['liga'] }),
	'an animation ID alone': only({ animationId: 3 }),
	// The Glyphs Panel writes a WordPress Font Library family (a quoted
	// list) into data-font with no data-font-id; the next apply reads it
	// back. Since #532 both quote a name only when it needs quotes, with
	// single quotes (kses drops a double-quoted family before WordPress
	// 7.0.1); Convert removed every quote before.
	'a quoted family list with no font ID (a WordPress Font Library family that the Glyphs Panel wrote)': only({ selectedFont: '"Press Start 2P", system-ui' }),
};

/**
 * Every case, by group and label.
 *
 * @return {Object<string, Object<string, {state: Object, input: Object}>>}
 */
function allCases() {
	return { same: SAME, sanitizing: SANITIZING, other: OTHER };
}

/**
 * Run the inline editor's builder as _doApplyFeatures() in block-editor.js
 * calls it.
 *
 * @param {{state: Object, input: Object}} c
 * @return {Object} Format attributes
 */
function runInline(c) {
	return buildFormatAttributes(c.state, {
		weightToWrite: c.input.weight,
		caseValue: normalizeTextCase(c.state.textCase),
		rawFeatureSettings: c.input.rawFeatureSettings,
		sizeUnit: c.input.sizeUnit,
	});
}

/**
 * Run Convert's builder as buildPartialConvertContent() calls it.
 *
 * @param {{state: Object, input: Object}} c
 * @return {Object} Span parts
 */
function runConvert(c) {
	return buildConvertSpanParts(c.state, c.input.weight, c.input.sizeUnit, c.input.rawFeatureSettings);
}

module.exports = {
	EMPTY: EMPTY,
	NO_INPUT: NO_INPUT,
	FULL: FULL,
	only: only,
	SAME: SAME,
	SANITIZING: SANITIZING,
	OTHER: OTHER,
	allCases: allCases,
	runInline: runInline,
	runConvert: runConvert,
};
