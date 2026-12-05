/**
 * The font size that the Typography Stylist block takes from an apply
 * event, and that its Quick Feature Toggles write into a span, is
 * sanitized (#553).
 *
 * The block's side of typost-apply-block-properties (source 'qft' or
 * 'inspector', hooks/use-apply-block-properties.js) copied the event's
 * fontSize and slider values into the block attributes and into the Quick
 * Feature Toggles' state as they came. save() then wrote a slider value
 * such as '1;x' into the block's clamp(), and the next size apply of the
 * Quick Feature Toggles (buildInlineFontSizeSpan(), qft/font-actions.js)
 * wrote a size such as '64;color:red' into a span as it was.
 *
 * Three kinds of test:
 * - buildInlineFontSizeSpan(): each size and each slider value, valid or not,
 *   and the same span as before #553 for every value a control gives,
 *   compared with a copy of the function before #553;
 * - the bridge: what an apply event writes into the attributes and the
 *   Quick Feature Toggles' state, and the markup save() then writes;
 * - the slider defaults are the block's.
 */

import fs from 'fs';
import path from 'path';
import { renderHook } from '@testing-library/react';
import { create } from 'react-test-renderer';

import save from '../save';
import blockJson from '../block.json';
import useApplyBlockProperties from '../hooks/use-apply-block-properties';
import { buildInlineFontSizeSpan, buildResponsiveClamp, formatFontSizeLength, parseFixedFontSize } from '../utils';

/**
 * buildInlineFontSizeSpan() before #553, unchanged.
 */
function spanBefore(size, fontSizeMin, fontSizePreferred, fontSizeMax, unit) {
	if (!size || size === 'inherit') {
		return null;
	}
	if (size === 'responsive') {
		const fontSize = buildResponsiveClamp(fontSizeMin, fontSizePreferred, fontSizeMax, unit);
		return {
			attributes: {
				'data-fontsize': 'responsive',
				'data-fontsize-min': String(fontSizeMin),
				'data-fontsize-preferred': String(fontSizePreferred),
				'data-fontsize-max': String(fontSizeMax)
			},
			fontSize,
			styleString: `font-size: ${fontSize}`
		};
	}
	const fixedPx = parseFixedFontSize(size);
	const fontSize = fixedPx !== null ? formatFontSizeLength(fixedPx, unit) : size;
	return {
		attributes: { 'data-fontsize': size },
		fontSize,
		styleString: `font-size: ${fontSize}`
	};
}

const QFT_DEFAULTS = [16, 32, 64];

describe('the Quick Feature Toggles write only a size a span can have (#553)', () => {
	const NO_SIZE = ['64;color:red', '1;x', 'responsive;color:red', 'Responsive', '2em', '0', 0, '-64', -64, '1e3', ' 64 ', 'Infinity', Infinity, NaN, {}, ['64'], true, null, undefined, '', 'inherit'];

	test.each(NO_SIZE.map((size) => [JSON.stringify(size) === undefined ? String(size) : JSON.stringify(size), size]))('no size: %s', (label, size) => {
		['rem', 'px'].forEach((unit) => {
			expect(buildInlineFontSizeSpan(size, 16, 32, 64, unit)).toBeNull();
		});
	});

	const BAD_SLIDERS = [0, '0', -16, '1;x', '16;color:red', 'abc', '', null, undefined, NaN, Infinity, '1e3', ' 16 ', '16px', {}, true];

	test.each(BAD_SLIDERS.map((value) => [String(value) === '' ? '(empty)' : String(value), value]))('a slider value that is not a positive number takes the block\'s default: %s', (label, value) => {
		[0, 1, 2].forEach((position) => {
			const sliders = QFT_DEFAULTS.slice();
			sliders[position] = value;
			['rem', 'px'].forEach((unit) => {
				const span = buildInlineFontSizeSpan('responsive', sliders[0], sliders[1], sliders[2], unit);
				expect(span).toEqual(buildInlineFontSizeSpan('responsive', 16, 32, 64, unit));
				expect(span.styleString).not.toMatch(/;|NaN/);
			});
		});
	});

	test('the two values of the issue', () => {
		expect(buildInlineFontSizeSpan('64;color:red', 16, 32, 64, 'rem')).toBeNull();
		const span = buildInlineFontSizeSpan('responsive', '1;x', 32, 64, 'rem');
		expect(span.attributes['data-fontsize-min']).toBe('16');
		expect(span.styleString).toBe('font-size: clamp(1rem, 2rem + 3vw, 4rem)');
	});

	test('control: the copy of the function before #553 still writes the bug', () => {
		expect(spanBefore('64;color:red', 16, 32, 64, 'rem').styleString).toBe('font-size: 64;color:red');
		expect(spanBefore('responsive', '1;x', 32, 64, 'rem').styleString).toContain('NaN');
	});
});

describe('every size and slider value that a control gives writes the same span as before #553', () => {
	// The select gives Inherit and Responsive; the size detection
	// (parseInlineStylesAtCursor(), qft/control-actions.js) gives a span's
	// responsive size or fixed size, or a paragraph style's responsive, fit
	// or fixed size; a fixed size can be text with a decimal or with px
	const SIZES = ['inherit', 'responsive', 'fit', '12.5', '36.5', '.5', '0.5', '24px', '12.5px'];
	for (let px = 1; px <= 400; px++) {
		SIZES.push(px, String(px), px + 'px');
	}

	test('each size, at the block defaults and at other slider values', () => {
		let count = 0;
		SIZES.forEach((size) => {
			[[16, 32, 64], [13, 29, 42], ['16', '32', '64'], [8, 200, 8], [200, 8, 200]].forEach(([min, pref, max]) => {
				['rem', 'px'].forEach((unit) => {
					expect(buildInlineFontSizeSpan(size, min, pref, max, unit)).toEqual(spanBefore(size, min, pref, max, unit));
					count++;
				});
			});
		});
		expect(count).toBeGreaterThan(10000);
	});

	// The sliders give whole numbers from 8 to 200; the detection gives
	// parseInt() of a span's value
	test('each slider value, in each of the three places, as a number and as text', () => {
		let count = 0;
		for (let value = 1; value <= 200; value++) {
			[value, String(value)].forEach((slider) => {
				[[slider, 32, 64], [16, slider, 64], [16, 32, slider], [slider, slider, slider]].forEach(([min, pref, max]) => {
					['rem', 'px'].forEach((unit) => {
						expect(buildInlineFontSizeSpan('responsive', min, pref, max, unit)).toEqual(spanBefore('responsive', min, pref, max, unit));
						count++;
					});
				});
			});
		}
		expect(count).toBe(200 * 2 * 4 * 2);
	});

	// No control applies 'fit' here (the select has no Fit, and its sliders
	// show only for Responsive), so it is written as before: data-fontsize
	// and a font-size of "fit", which a browser ignores
	test('fit is written as before', () => {
		expect(buildInlineFontSizeSpan('fit', 16, 32, 64, 'rem')).toEqual({
			attributes: { 'data-fontsize': 'fit' },
			fontSize: 'fit',
			styleString: 'font-size: fit'
		});
	});
});

describe('the block\'s side of the apply event takes only sizes the block can have (#553)', () => {
	const DEFAULTS = {};
	Object.keys(blockJson.attributes).forEach((key) => {
		if (blockJson.attributes[key].default !== undefined) {
			DEFAULTS[key] = blockJson.attributes[key].default;
		}
	});

	// Render the hook for one block, selected, with its Quick Feature
	// Toggles open; send one event; give back what it set
	function sendEvent(source, properties) {
		const calls = { attributes: [], fontSize: [], fontSizeMin: [], fontSizePreferred: [], fontSizeMax: [] };
		const { result, unmount } = renderHook(() => useApplyBlockProperties({
			setAttributes: (attrs) => calls.attributes.push(attrs),
			setInlineFontFamily: () => {},
			setInlineFontWeight: () => {},
			setInlineLetterSpacing: () => {},
			setInlineLineHeight: () => {},
			setInlineFontSize: (value) => calls.fontSize.push(value),
			setInlineFontSizeMin: (value) => calls.fontSizeMin.push(value),
			setInlineFontSizePreferred: (value) => calls.fontSizePreferred.push(value),
			setInlineFontSizeMax: (value) => calls.fontSizeMax.push(value),
			applyParagraphStyleRef: { current: null },
			applyFontVariationSettingsRef: { current: null }
		}));
		result.current.current = {
			fontIdMap: {},
			fontWeight: '',
			getClosestWeight: (weight) => weight,
			clientId: 'block-1',
			isPopoverOpen: true,
			selectedBlockClientId: 'block-1',
			styleClass: '',
			textAlign: ''
		};
		document.dispatchEvent(new CustomEvent('typost-apply-block-properties', { detail: { source, properties } }));
		unmount();
		expect(calls.attributes).toHaveLength(1);
		return calls;
	}

	// The style attribute of each element that save() writes
	function savedStyles(attributes) {
		const styles = [];
		const walk = (node) => {
			if (!node || typeof node !== 'object') {
				return;
			}
			if (Array.isArray(node)) {
				node.forEach(walk);
				return;
			}
			if (node.props && node.props.style) {
				styles.push(typeof node.props.style === 'string' ? node.props.style : JSON.stringify(node.props.style));
			}
			if (node.props && node.props.dangerouslySetInnerHTML) {
				styles.push(node.props.dangerouslySetInnerHTML.__html);
			}
			walk(node.children);
		};
		walk(create(save({ attributes: Object.assign({}, DEFAULTS, { content: 'Moonlit garden party' }, attributes) })).toJSON());
		return styles.join('\n');
	}

	test.each(['qft', 'inspector'])('a size that is not one the block can have is Inherit (%s)', (source) => {
		const calls = sendEvent(source, { fontSize: '64;color:red' });
		expect(calls.attributes[0].fontSize).toBe('inherit');
		expect(calls.fontSize).toEqual(['inherit']);
	});

	test.each(['qft', 'inspector'])('a slider value that is not a positive number takes the block\'s default (%s)', (source) => {
		const calls = sendEvent(source, { fontSize: 'responsive', fontSizeMin: '1;x', fontSizePreferred: -2, fontSizeMax: 'abc' });
		expect(calls.attributes[0]).toEqual(expect.objectContaining({ fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64 }));
		expect([calls.fontSizeMin, calls.fontSizePreferred, calls.fontSizeMax]).toEqual([[16], [32], [64]]);
	});

	// save() splits its declarations at ';' into a style object, so a ';' in
	// a value cuts the size short ("clamp(1") and drops the rest
	test.each(['rem', 'px'])('save() then writes the size of the default sliders (%s)', (unit) => {
		const calls = sendEvent('inspector', { fontSize: 'responsive', fontSizeMin: '1;x' });
		const styles = savedStyles(Object.assign({ fontSizeUnit: unit }, calls.attributes[0]));
		expect(styles).toContain(JSON.stringify(buildResponsiveClamp(16, 32, 64, unit)));
		expect(styles).not.toMatch(/NaN|1;x|"clamp\(1"/);
	});

	test('control: save() writes a broken size when a bad slider value reaches the attributes', () => {
		expect(savedStyles({ fontSizeUnit: 'px', fontSize: 'responsive', fontSizeMin: '1;x' })).toContain('"fontSize":"clamp(1"');
		expect(savedStyles({ fontSizeUnit: 'rem', fontSize: 'responsive', fontSizeMin: '1;x' })).toContain('NaNvw');
		// and a good one when it does not
		expect(savedStyles({ fontSizeUnit: 'px', fontSize: 'responsive' })).toContain(JSON.stringify(buildResponsiveClamp(16, 32, 64, 'px')));
	});

	test('a key the event does not send stays out of the attributes', () => {
		const calls = sendEvent('inspector', { letterSpacing: 20 });
		expect(calls.attributes[0]).not.toHaveProperty('fontSize');
		expect(calls.attributes[0]).not.toHaveProperty('fontSizeMin');
		expect(calls.fontSize).toEqual([]);
	});

	// The block's select gives Inherit, Responsive and Fit; a paragraph style
	// gives those and a fixed size as it stores it; the block's sliders give
	// whole numbers (8 to 120 in the sidebar, 8 to 200 in the Quick Feature
	// Toggles), a paragraph style absint() of its values
	test('every size and slider value a control gives is written as it is', () => {
		const sizes = ['inherit', 'responsive', 'fit', '64', 64, '12.5', '.5', '0.5', '64px'];
		sizes.forEach((size) => {
			const calls = sendEvent('inspector', { fontSize: size });
			expect(calls.attributes[0].fontSize).toBe(size);
			expect(calls.fontSize).toEqual([size]);
		});
		for (let value = 1; value <= 200; value += 7) {
			[value, String(value)].forEach((slider) => {
				const calls = sendEvent('qft', { fontSize: 'responsive', fontSizeMin: slider, fontSizePreferred: slider, fontSizeMax: slider });
				expect(calls.attributes[0]).toEqual(expect.objectContaining({ fontSizeMin: slider, fontSizePreferred: slider, fontSizeMax: slider }));
				expect([calls.fontSizeMin, calls.fontSizePreferred, calls.fontSizeMax]).toEqual([[slider], [slider], [slider]]);
			});
		}
	});
});

describe('the block\'s slider defaults (#553)', () => {
	test('block.json, the Quick Feature Toggles\' resets and the sanitizers use 16, 32 and 64', () => {
		expect([blockJson.attributes.fontSizeMin.default, blockJson.attributes.fontSizePreferred.default, blockJson.attributes.fontSizeMax.default]).toEqual(QFT_DEFAULTS);
		const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
		// The reset in resetFontSize() and in revertInlineControl()
		[read('qft/font-actions.js'), read('qft/control-actions.js')].forEach((source) => {
			['Min', 'Preferred', 'Max'].forEach((name, i) => {
				const values = Array.from(source.matchAll(new RegExp('setInlineFontSize' + name + '\\((?:has\\(\'fontSize' + name + '\'\\) \\? detected\\.fontSize' + name + ' : )?(\\d+)\\)', 'g'))).map((m) => Number(m[1]));
				expect(values.length).toBeGreaterThanOrEqual(1);
				values.forEach((value) => expect(value).toBe(QFT_DEFAULTS[i]));
			});
		});
		// The defaults of the bridge and of buildInlineFontSizeSpan()
		expect(read('hooks/use-apply-block-properties.js')).toContain('BLOCK_FONT_SIZE_SLIDER_DEFAULTS = { min: 16, preferred: 32, max: 64 }');
		const utils = read('utils.js');
		const body = utils.slice(utils.indexOf('export function buildInlineFontSizeSpan('), utils.indexOf('\n}\n', utils.indexOf('export function buildInlineFontSizeSpan(')));
		expect(Array.from(body.matchAll(/sanitizeFontSizeSlider\(fontSize\w+, (\d+)\)/g)).map((m) => Number(m[1]))).toEqual(QFT_DEFAULTS);
	});
});
