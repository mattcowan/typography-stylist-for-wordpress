/**
 * The font size that the inline editor and a partial Convert to block write
 * into a span is sanitized (#553).
 *
 * The span builder (span-attributes.js) and the patch of a mixed selection
 * or a style span (buildPatchFromPending() in inline-editor/apply-features.js)
 * both write the size with buildInlineFontSizeValue() and
 * buildInlineFontSizeAttributes() (font-size-units.js). An apply event
 * (typost-apply-block-properties) puts its values into the dialog state as
 * they come (buildApplyEventState()). Before #553, a size such as
 * '64;color:red' wrote data-fontsize="64;color:red" and a responsive size,
 * and a slider value such as '1;x' wrote clamp(0rem, 1.5rem + NaNvw, 2rem).
 *
 * Three kinds of test:
 * - the table: each size and each slider value, valid or not;
 * - the same span as before #553 for every size and slider value that a
 *   control gives, compared with a copy of the builders before #553;
 * - the whole span and the patch, for the two values of the issue.
 */

const fs = require('fs');
const path = require('path');

const units = require('../font-size-units.js');
const {
	buildInlineFontSizeValue,
	buildInlineFontSizeAttributes,
	isInlineFontSize,
	INLINE_FONT_SIZE_SLIDER_DEFAULTS,
	parseFixedFontSize,
	formatFontSizeLength,
	buildResponsiveClamp,
} = units;
const { buildSpanAttributes, INLINE_SPAN_OPTIONS, CONVERT_SPAN_OPTIONS } = require('../span-attributes.js');
const { buildPatchFromPending } = require('../inline-editor/apply-features.js');
const { buildApplyEventState } = require('../inline-editor/extension-bridge.js');
const { noStylingValues } = require('../inline-editor/dialog-values.js');

/**
 * buildInlineFontSizeValue() before #553, unchanged.
 */
function valueBefore(size, fontSizeMin, fontSizePreferred, fontSizeMax, unit) {
	if (!size || size === 'inherit') {
		return null;
	}
	const fixedPx = parseFixedFontSize(size);
	if (fixedPx !== null) {
		return formatFontSizeLength(fixedPx, unit);
	}
	return buildResponsiveClamp(fontSizeMin, fontSizePreferred, fontSizeMax, unit);
}

/**
 * buildInlineFontSizeAttributes() before #553, unchanged.
 */
function attributesBefore(size, fontSizeMin, fontSizePreferred, fontSizeMax) {
	if (!size || size === 'inherit') {
		return null;
	}
	const attrs = { 'data-fontsize': size === 'fit' ? 'responsive' : String(size) };
	if (parseFixedFontSize(size) === null) {
		attrs['data-fontsize-min'] = String(fontSizeMin);
		attrs['data-fontsize-preferred'] = String(fontSizePreferred);
		attrs['data-fontsize-max'] = String(fontSizeMax);
	}
	return attrs;
}

// The dialog state with nothing set
function emptyState(overrides) {
	return Object.assign({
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
	}, overrides);
}

const pending = (keys) => ({ keys: new Set(keys), featureToggles: [] });

describe('the sizes a span gets (#553)', () => {
	// A size that is not Inherit, Responsive, Fit or a positive number
	// writes no size
	const NO_SIZE = [
		['inherit', 'inherit'],
		['zero', 0],
		['zero as text', '0'],
		['zero in px', '0px'],
		['negative', -64],
		['negative as text', '-64'],
		['Infinity', Infinity],
		['Infinity as text', 'Infinity'],
		['NaN', NaN],
		['an exponent', '1e3'],
		['spaces around a number', ' 64 '],
		['a space before px', '64 px'],
		['another unit', '2rem'],
		['null', null],
		['undefined', undefined],
		['empty', ''],
		['an object', {}],
		['an array', ['64']],
		['true', true],
		['a semicolon after a slider value', '1;x'],
		['a declaration after a number', '64;color:red'],
		['a declaration after responsive', 'responsive;color:red'],
		['Responsive with a capital', 'Responsive'],
	];

	test.each(NO_SIZE)('no size: %s', (label, size) => {
		expect(isInlineFontSize(size)).toBe(false);
		['rem', 'px'].forEach((unit) => {
			expect(buildInlineFontSizeValue(size, 16, 24, 32, unit)).toBeNull();
		});
		expect(buildInlineFontSizeAttributes(size, 16, 24, 32)).toBeNull();
	});

	// [label, size, rem value, px value, attributes]
	const SIZES = [
		['responsive', 'responsive', 'clamp(1rem, 1.5rem + 1vw, 2rem)', 'clamp(16px, 1.5rem + 1vw, 32px)', { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' }],
		['fit (from a fit-mode paragraph style)', 'fit', 'clamp(1rem, 1.5rem + 1vw, 2rem)', 'clamp(16px, 1.5rem + 1vw, 32px)', { 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' }],
		['a fixed number', 64, '4rem', '64px', { 'data-fontsize': '64' }],
		['a fixed number as text', '64', '4rem', '64px', { 'data-fontsize': '64' }],
		['a fixed size in px', '64px', '4rem', '64px', { 'data-fontsize': '64px' }],
		['a fixed decimal', '12.5', '0.78125rem', '12.5px', { 'data-fontsize': '12.5' }],
		// A paragraph style stores a size with no digit before the point
		// (sanitize_properties()). parseFixedFontSize() does not read it as
		// fixed, so it writes the clamp of the sliders, as before #553
		['a decimal with no digit before the point', '.5', 'clamp(1rem, 1.5rem + 1vw, 2rem)', 'clamp(16px, 1.5rem + 1vw, 32px)', { 'data-fontsize': '.5', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' }],
	];

	test.each(SIZES)('a size: %s', (label, size, rem, px, attributes) => {
		expect(isInlineFontSize(size)).toBe(true);
		expect(buildInlineFontSizeValue(size, 16, 24, 32, 'rem')).toBe(rem);
		expect(buildInlineFontSizeValue(size, 16, 24, 32, 'px')).toBe(px);
		expect(buildInlineFontSizeAttributes(size, 16, 24, 32)).toEqual(attributes);
	});

	test('the slider defaults are the dialog\'s', () => {
		expect(INLINE_FONT_SIZE_SLIDER_DEFAULTS).toEqual({ min: 16, preferred: 24, max: 32 });
	});

	// A slider value that is not a positive number takes its default
	const BAD_SLIDERS = [0, '0', -16, '-16', '1;x', '16;color:red', 'abc', '', null, undefined, NaN, Infinity, -Infinity, 'Infinity', '1e3', ' 16 ', '16px', {}, ['16'], true];

	test.each(BAD_SLIDERS.map((value) => [String(value) === '' ? '(empty)' : (typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)), value]))('a slider value that is not a positive number takes its default: %s', (label, value) => {
		const defaults = [16, 24, 32];
		[0, 1, 2].forEach((position) => {
			const sliders = defaults.slice();
			sliders[position] = value;
			['rem', 'px'].forEach((unit) => {
				const css = buildInlineFontSizeValue('responsive', sliders[0], sliders[1], sliders[2], unit);
				expect(css).toBe(buildResponsiveClamp(16, 24, 32, unit));
				expect(css).not.toMatch(/;|NaN|Infinity/);
			});
			expect(buildInlineFontSizeAttributes('responsive', sliders[0], sliders[1], sliders[2])).toEqual({
				'data-fontsize': 'responsive',
				'data-fontsize-min': '16',
				'data-fontsize-preferred': '24',
				'data-fontsize-max': '32',
			});
		});
	});

	test('a positive slider value is kept as it is', () => {
		expect(buildInlineFontSizeAttributes('responsive', '18', 28.5, '.5')).toEqual({
			'data-fontsize': 'responsive',
			'data-fontsize-min': '18',
			'data-fontsize-preferred': '28.5',
			'data-fontsize-max': '.5',
		});
		expect(buildInlineFontSizeValue('responsive', '18', 28.5, 48, 'px')).toBe('clamp(18px, 1.78125rem + 1.875vw, 48px)');
	});

	test('a fixed size has no slider values, so bad ones do not matter', () => {
		expect(buildInlineFontSizeValue('64', '1;x', NaN, null, 'rem')).toBe('4rem');
		expect(buildInlineFontSizeAttributes('64', '1;x', NaN, null)).toEqual({ 'data-fontsize': '64' });
	});
});

describe('every size and slider value that a control gives writes the same span as before #553', () => {
	// The size select gives Inherit and Responsive; a paragraph style gives
	// Fit and a fixed size (a number from the Edit form, kept as text by
	// sanitize_properties(), or a px size saved in the inline editor); a span
	// read back gives what it holds
	const SIZES = ['inherit', 'responsive', 'fit', '12.5', '.5', '0.5', '0064', '64px', '12.5px'];
	for (let px = 1; px <= 400; px++) {
		SIZES.push(px, String(px), px + 'px');
	}
	// The sliders give whole numbers from 8 to 120; a span read back gives
	// parseInt() of its value; a paragraph style gives absint() of its value
	const SLIDERS = [];
	for (let value = 1; value <= 200; value++) {
		SLIDERS.push(value);
	}

	test('each size, at the slider defaults and at other slider values', () => {
		let count = 0;
		SIZES.forEach((size) => {
			[[16, 24, 32], [18, 28, 48], ['16', '24', '32'], [8, 120, 8], [120, 8, 120]].forEach(([min, pref, max]) => {
				['rem', 'px'].forEach((unit) => {
					expect(buildInlineFontSizeValue(size, min, pref, max, unit)).toBe(valueBefore(size, min, pref, max, unit));
				});
				expect(buildInlineFontSizeAttributes(size, min, pref, max)).toEqual(attributesBefore(size, min, pref, max));
				count++;
			});
		});
		expect(count).toBeGreaterThan(5000);
	});

	test('each slider value, in each of the three places, as a number and as text', () => {
		let count = 0;
		SLIDERS.forEach((value) => {
			[value, String(value)].forEach((slider) => {
				[[slider, 24, 32], [16, slider, 32], [16, 24, slider], [slider, slider, slider]].forEach(([min, pref, max]) => {
					['responsive', 'fit'].forEach((size) => {
						['rem', 'px'].forEach((unit) => {
							expect(buildInlineFontSizeValue(size, min, pref, max, unit)).toBe(valueBefore(size, min, pref, max, unit));
						});
						expect(buildInlineFontSizeAttributes(size, min, pref, max)).toEqual(attributesBefore(size, min, pref, max));
						count++;
					});
				});
			});
		});
		expect(count).toBe(200 * 2 * 4 * 2);
	});

	test('control: the copy of the builders before #553 still writes the bug', () => {
		expect(attributesBefore('64;color:red', 16, 24, 32)['data-fontsize']).toBe('64;color:red');
		expect(valueBefore('responsive', '1;x', 24, 32, 'rem')).toContain('NaN');
	});
});

describe('the span and the patch get no ; and no NaN (#553)', () => {
	// The data attributes and the declarations of a span, with no ; but the
	// ones between declarations
	function checkSpan(attributes, styleString) {
		Object.keys(attributes).forEach((key) => {
			expect(String(attributes[key])).not.toMatch(/;|NaN/);
		});
		const declarations = String(styleString || '').split(';').map((d) => d.trim()).filter(Boolean);
		declarations.forEach((declaration) => {
			expect(declaration).not.toMatch(/NaN/);
			// One property and one value
			expect(declaration).toMatch(/^[a-z-]+: [^:]+$/);
		});
		return declarations;
	}

	const EVENT_STATES = [
		['an apply event with fontSize 64;color:red', { fontSize: '64;color:red' }],
		['an apply event with a slider value 1;x', { fontSize: 'responsive', fontSizeMin: '1;x' }],
		['an apply event with every slider value bad', { fontSize: 'responsive', fontSizeMin: '1;x', fontSizePreferred: 'abc', fontSizeMax: -3 }],
	];

	test.each(EVENT_STATES)('the inline editor\'s span: %s', (label, props) => {
		// The state as the apply event sets it
		const state = Object.assign(emptyState(), buildApplyEventState({ properties: props }, props, emptyState(), () => ''));
		['rem', 'px'].forEach((unit) => {
			[INLINE_SPAN_OPTIONS, CONVERT_SPAN_OPTIONS].forEach((options) => {
				const span = buildSpanAttributes(state, { weight: '', textCase: '', rawFeatureSettings: '', sizeUnit: unit }, options);
				checkSpan(span.attributes, span.styleString);
			});
		});
	});

	test('fontSize 64;color:red writes no size; a slider value 1;x takes its default', () => {
		const input = { weight: '', textCase: '', rawFeatureSettings: '', sizeUnit: 'rem' };
		const bad = buildSpanAttributes(emptyState({ fontSize: '64;color:red' }), input, INLINE_SPAN_OPTIONS);
		expect(bad.attributes).toEqual({});
		expect(bad.styleString).toBe('');
		const slider = buildSpanAttributes(emptyState({ fontSize: 'responsive', fontSizeMin: '1;x' }), input, INLINE_SPAN_OPTIONS);
		expect(slider.attributes).toEqual({ 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' });
		expect(slider.styleString).toBe('font-size: clamp(1rem, 1.5rem + 1vw, 2rem)');
		// Convert gave 1 before: parseFloat('1;x')
		const convert = buildSpanAttributes(emptyState({ fontSize: 'responsive', fontSizeMin: '1;x' }), input, CONVERT_SPAN_OPTIONS);
		expect(convert.styleString).toBe('font-size: clamp(1rem, 1.5rem + 1vw, 2rem)');
	});

	test('the patch of a mixed selection or a style span: a bad size removes the size, as Inherit does', () => {
		const patch = buildPatchFromPending(emptyState({ fontSize: '64;color:red' }), pending(['fontSize']), false);
		expect(patch.dataAttrs).toEqual({ 'data-fontsize': null, 'data-fontsize-min': null, 'data-fontsize-preferred': null, 'data-fontsize-max': null });
		expect(patch.styleDecls).toEqual({ 'font-size': null });
	});

	test('the patch: a slider value 1;x takes its default', () => {
		const patch = buildPatchFromPending(emptyState({ fontSize: 'responsive', fontSizeMin: '1;x' }), pending(['fontSize']), false);
		expect(patch.dataAttrs).toEqual({ 'data-fontsize': 'responsive', 'data-fontsize-min': '16', 'data-fontsize-preferred': '24', 'data-fontsize-max': '32' });
		expect(patch.styleDecls['font-size']).not.toMatch(/;|NaN/);
		expect(patch.styleDecls['font-size']).toBe(buildResponsiveClamp(16, 24, 32, units.getNewFontSizeUnit()));
	});
});

describe('the slider defaults are the defaults of the inline editor\'s controls (#553)', () => {
	test('the apply bridge gives a slider with no value the same defaults', () => {
		const props = { fontSizeMin: 0, fontSizePreferred: 0, fontSizeMax: 0 };
		const state = buildApplyEventState({ properties: props }, props, emptyState(), () => '');
		expect([state.fontSizeMin, state.fontSizePreferred, state.fontSizeMax]).toEqual([
			INLINE_FONT_SIZE_SLIDER_DEFAULTS.min,
			INLINE_FONT_SIZE_SLIDER_DEFAULTS.preferred,
			INLINE_FONT_SIZE_SLIDER_DEFAULTS.max,
		]);
	});

	test('the dialog starts and resets with the same defaults (block-editor.js)', () => {
		const source = fs.readFileSync(path.join(__dirname, '..', 'block-editor.js'), 'utf8');
		const found = { min: [], preferred: [], max: [] };
		const pattern = /fontSize(Min|Preferred|Max): (?:this\.getActiveFontSize\1\(\) \|\| )?(\d+),/g;
		let match;
		while ((match = pattern.exec(source)) !== null) {
			found[match[1].toLowerCase()].push(Number(match[2]));
		}
		// The initial state and the state of a new selection
		['min', 'preferred', 'max'].forEach((key) => {
			expect(found[key].length).toBeGreaterThanOrEqual(2);
			found[key].forEach((value) => expect(value).toBe(INLINE_FONT_SIZE_SLIDER_DEFAULTS[key]));
		});
		// The reset ("Clear") takes the values for text with no styling (#635)
		const reset = noStylingValues();
		expect([reset.fontSizeMin, reset.fontSizePreferred, reset.fontSizeMax]).toEqual([
			INLINE_FONT_SIZE_SLIDER_DEFAULTS.min,
			INLINE_FONT_SIZE_SLIDER_DEFAULTS.preferred,
			INLINE_FONT_SIZE_SLIDER_DEFAULTS.max,
		]);
		// The readers of a span with no slider value
		['Min', 'Preferred', 'Max'].forEach((name) => {
			const reader = source.match(new RegExp('getActiveFontSize' + name + '\\(\\) \\{[\\s\\S]*?return (\\d+);'));
			expect(Number(reader[1])).toBe(INLINE_FONT_SIZE_SLIDER_DEFAULTS[name.toLowerCase()]);
		});
	});
});
