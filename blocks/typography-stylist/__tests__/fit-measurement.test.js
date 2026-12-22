/**
 * Fit-to-width measurement and editing value (#388).
 *
 * A post with a fit block that the author only opened was dirty on some
 * opens. The measurement writes the new ratios marked not persistent, but
 * the ratios were also in the RichText value. Core's RichText marks the last
 * block change as persistent whenever its value changes and its text does
 * not (useMarkPersistent in @wordpress/block-editor), so the write became a
 * persistent change, and core's block sync then sent it to the post as an
 * edit. The value now holds no ratio: each line reads its size from a
 * custom property that the block wrapper carries.
 *
 * The real editor path (dirty flag, undo, both browsers) is checked in
 * tests/e2e/saved-markup.spec.js and by hand.
 */

jest.mock('@wordpress/data', () => {
	const actions = {
		__unstableMarkNextChangeAsNotPersistent: jest.fn(),
	};
	return { dispatch: () => actions, __actions: actions };
}, { virtual: true });

jest.mock('@wordpress/block-editor', () => ({ store: 'core/block-editor' }), { virtual: true });

import { renderHook, act } from '@testing-library/react';
import { useLayoutEffect, useRef } from '@wordpress/element';
import useFitMeasurement from '../hooks/use-fit-measurement';
import {
	wrapFitLinesBySizeProperty,
	buildFitLineSizeProperties,
	fitLineSizeProperty,
	buildFitFontSize,
	buildFitLinesHtml,
	unwrapFitLines,
	computeHungFitRatio,
	computeFitWordRatio,
	buildFitProbeClassName,
} from '../utils';

const dataActions = require('@wordpress/data').__actions;

const CONTENT = 'Moonlit garden<br>party tonight';

function blockProps(overrides) {
	return Object.assign({
		fontSize: 'fit',
		content: CONTENT,
		fontId: '',
		fontFamily: '',
		fontWeight: '',
		fontStyle: '',
		letterSpacing: 0,
		features: [],
		fontVariationSettings: '',
		fitLineSizes: [0.1444, 0.1668],
		fitWordSizes: [0.2875, 0.2959],
		fitMaxSize: 0,
		setAttributes: jest.fn(),
		initialHang: 0,
		fitLineHangs: [],
		textAlign: '',
		blockFontSizeUnit: 'rem',
		clientId: 'fit-block',
		textCase: '',
		fakeSmallCaps: false,
	}, overrides);
}

describe('useFitMeasurement: the editing value holds no ratio', () => {
	it('a new measurement changes the line sizes, not the RichText value', () => {
		const { result, rerender } = renderHook((props) => useFitMeasurement(props), { initialProps: blockProps() });
		const before = result.current;
		rerender(blockProps({ fitLineSizes: [0.1484, 0.1781], fitWordSizes: [0.2937, 0.3216] }));
		expect(result.current.fitEditingValue).toBe(before.fitEditingValue);
		expect(result.current.fitLineSizeStyle).not.toEqual(before.fitLineSizeStyle);
		expect(result.current.fitLineSizeStyle).toEqual({
			[fitLineSizeProperty(0)]: buildFitFontSize(0.1484, 0, 'rem', 0.2937),
			[fitLineSizeProperty(1)]: buildFitFontSize(0.1781, 0, 'rem', 0.3216),
		});
	});

	it('a RichText that marks a same-text value change as persistent sees no change when only the ratios change', () => {
		// The rule of core's useMarkPersistent: a layout effect on the value
		// that marks the last change persistent when the text is the same.
		const marks = [];
		const useRichTextMark = (html) => {
			const previous = useRef(null);
			useLayoutEffect(() => {
				const text = html.replace(/<br>/g, '\n').replace(/<[^>]*>/g, '');
				if (previous.current !== null && previous.current === text) {
					marks.push(html);
				}
				previous.current = text;
			}, [html]);
		};
		const { rerender } = renderHook((props) => useRichTextMark(useFitMeasurement(props).fitEditingValue), { initialProps: blockProps() });
		rerender(blockProps({ fitLineSizes: [0.1484, 0.1781], fitWordSizes: [0.2937, 0.3216] }));
		rerender(blockProps({ fitLineSizes: [0.15, 0.18], fitWordSizes: [0.3, 0.33], fitMaxSize: 96 }));
		expect(marks).toEqual([]);
		// A hang is an author's edit and still changes the value
		rerender(blockProps({ fitLineSizes: [0.15, 0.18], fitWordSizes: [0.3, 0.33], fitMaxSize: 96, fitLineHangs: [0, 0.1] }));
		expect(marks).toHaveLength(1);
	});

	it('is empty unless the block is fit to width and has content', () => {
		const { result, rerender } = renderHook((props) => useFitMeasurement(props), { initialProps: blockProps({ fontSize: 'responsive' }) });
		expect(result.current).toEqual({ fitEditingValue: '', fitLineSizeStyle: undefined });
		rerender(blockProps({ content: '' }));
		expect(result.current).toEqual({ fitEditingValue: '', fitLineSizeStyle: undefined });
		rerender(blockProps({ fitLineSizes: [], fitWordSizes: [] }));
		expect(result.current.fitLineSizeStyle).toBeUndefined();
		expect(result.current.fitEditingValue).not.toBe('');
	});
});

describe('wrapFitLinesBySizeProperty', () => {
	it('wraps each line with a size read from its custom property, keeping the <br> separators', () => {
		expect(wrapFitLinesBySizeProperty(CONTENT, [])).toBe(
			'<span class="typost-line" style="font-size:var(--typost-fit-line-0)">Moonlit garden</span>'
			+ '<br><span class="typost-line" style="font-size:var(--typost-fit-line-1)">party tonight</span>'
		);
	});

	it('keeps the hang of lines 2+ after the size, as the frontend tag does', () => {
		expect(wrapFitLinesBySizeProperty('one<br>two', [0.3, 0.12])).toBe(
			'<span class="typost-line" style="font-size:var(--typost-fit-line-0)">one</span>'
			+ '<br><span class="typost-line" style="font-size:var(--typost-fit-line-1);--typost-line-hang:0.12">two</span>'
		);
	});

	it('leaves empty lines unwrapped and keeps the line index of the lines after them', () => {
		expect(wrapFitLinesBySizeProperty('one<br><br>three', [])).toBe(
			'<span class="typost-line" style="font-size:var(--typost-fit-line-0)">one</span>'
			+ '<br><br><span class="typost-line" style="font-size:var(--typost-fit-line-2)">three</span>'
		);
	});

	it('round-trips through unwrapFitLines, inline markup included', () => {
		const flat = 'A <span class="typost-styled" data-features="swsh" style="font-feature-settings: &quot;swsh&quot; 1">swash</span><br><br>three';
		expect(unwrapFitLines(wrapFitLinesBySizeProperty(flat, [0, 0.1, 0.2]))).toBe(flat);
	});

	it('returns an empty string for no content', () => {
		expect(wrapFitLinesBySizeProperty('', [])).toBe('');
		expect(wrapFitLinesBySizeProperty(undefined)).toBe('');
	});
});

describe('buildFitLineSizeProperties', () => {
	it('gives each measured line the font-size of its frontend line', () => {
		const sizes = [0.1484, 0.1781];
		const words = [0.2937, 0.3216];
		const properties = buildFitLineSizeProperties(CONTENT, sizes, 96, 'rem', words);
		const frontend = buildFitLinesHtml(CONTENT, sizes, 96, [], 'rem', words);
		const frontendSizes = Array.from(frontend.matchAll(/font-size:([^"]*)"/g), (m) => m[1]);
		expect(Object.values(properties)).toEqual(frontendSizes);
		expect(Object.keys(properties)).toEqual([ '--typost-fit-line-0', '--typost-fit-line-1' ]);
	});

	it('writes px lines as px lines', () => {
		expect(buildFitLineSizeProperties('one', [0.2], 0, 'px')).toEqual({ '--typost-fit-line-0': 'calc(0.2 * 100cqi)' });
	});

	it('gives no property to a line without a usable ratio or with no text', () => {
		expect(buildFitLineSizeProperties('one<br><br>three<br>four', [0.1, 0.2, 0.3, 'x'], 0, 'px')).toEqual({
			'--typost-fit-line-0': 'calc(0.1 * 100cqi)',
			'--typost-fit-line-2': 'calc(0.3 * 100cqi)',
		});
		expect(buildFitLineSizeProperties('one', null, 0, 'px')).toEqual({});
		expect(buildFitLineSizeProperties('', [0.1], 0, 'px')).toEqual({});
	});
});

describe('useFitMeasurement: the probe renders the attributes the heading renders (#458)', () => {
	// A style apply copies the style's values into the attributes, and a
	// style with no weight gave fontWeight '400' before #614 (blocks saved
	// then still hold it). Under the style that copy
	// does not render (buildEditorStyle(), save.js): the heading shows the
	// theme's weight. The probe measured at 400 anyway, so in a theme with
	// bold headings the lines were 5% to 8% wider than the box.
	const STYLED = { styleClass: 'typost-ps-9', fontWeight: '400', fontId: 12, fontStyle: 'italic', letterSpacing: -30, features: ['liga'], fontVariationSettings: '"wght" 650', textCase: 'uppercase' };
	let probeStyle;
	let rectSpy;

	beforeEach(() => {
		jest.useFakeTimers();
		document.body.innerHTML = '<div data-block="fit-block"><h2 class="typost-block-content typost-styled typost-fit typost-ps-9"></h2></div>';
		probeStyle = null;
		rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
			if (this.style.left === '-9999px' && !probeStyle) {
				probeStyle = {
					fontFamily: this.style.fontFamily,
					fontWeight: this.style.fontWeight,
					fontStyle: this.style.fontStyle,
					letterSpacing: this.style.letterSpacing,
					fontFeatureSettings: this.style.fontFeatureSettings,
					fontVariationSettings: this.style.fontVariationSettings,
					textTransform: this.style.textTransform,
				};
			}
			return { width: 500, height: 100, top: 0, left: 0, right: 500, bottom: 100, x: 0, y: 0 };
		});
	});

	afterEach(() => {
		rectSpy.mockRestore();
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	function measureProbe(props) {
		renderHook((p) => useFitMeasurement(p), { initialProps: blockProps(props) });
		act(() => {
			jest.advanceTimersByTime(400);
		});
		return probeStyle;
	}

	const NONE = { fontFamily: '', fontWeight: '', fontStyle: '', letterSpacing: '', fontFeatureSettings: '', fontVariationSettings: '', textTransform: '' };
	const ALL = { fontFamily: 'var(--font-12)', fontWeight: '400', fontStyle: 'italic', letterSpacing: '-0.03em', fontFeatureSettings: '"liga" 1', fontVariationSettings: '"wght" 650', textTransform: 'uppercase' };

	it('under a paragraph style, sets none of the block attributes the style class renders', () => {
		expect(measureProbe(Object.assign({ styleOverrides: {} }, STYLED))).toEqual(NONE);
	});

	it('under a paragraph style, sets only the attributes the block overrides', () => {
		expect(measureProbe(Object.assign({ styleOverrides: { fontWeight: true, letterSpacing: true } }, STYLED)))
			.toEqual(Object.assign({}, NONE, { fontWeight: '400', letterSpacing: '-0.03em' }));
	});

	it('without a paragraph style, sets every attribute, as before', () => {
		expect(measureProbe(Object.assign({}, STYLED, { styleClass: '', styleOverrides: null }))).toEqual(ALL);
	});
});

describe('useFitMeasurement: the probe resets win over !important rules (#389)', () => {
	// A stylesheet declaration marked !important wins over a plain inline
	// declaration. A theme's h2 { text-indent: 2em !important } therefore
	// kept its indent on the probe, the probe was measured wider than the
	// line, and the line filled less than its box. jsdom applies no style
	// sheet, so these tests check that each reset is an important inline
	// declaration and that a copied property is not; the cascade itself is
	// checked in a browser.
	const RESETS = ['margin', 'padding', 'border', 'width', 'min-width', 'max-width', 'text-indent', 'hyphens', 'word-break', 'overflow-wrap', 'position', 'left', 'top', 'visibility', 'white-space', 'font-size', 'font-optical-sizing'];
	const COPIED = ['font-family', 'font-weight', 'font-style', 'letter-spacing', 'font-feature-settings', 'font-variation-settings', 'text-transform', 'text-align', 'color'];
	let calls;
	let rectSpy;

	beforeEach(() => {
		jest.useFakeTimers();
		document.body.innerHTML = '<div data-block="fit-block"><h2 class="typost-block-content typost-styled typost-fit" style="text-align: right; color: red; text-indent: 3em; width: 50%"></h2></div>';
		calls = [];
		rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
			if (this.style.left === '-9999px') {
				const span = this.querySelector('[data-fontsize]');
				calls.push({
					whiteSpace: this.style.whiteSpace,
					width: this.style.width,
					textIndent: this.style.textIndent,
					notImportant: RESETS.filter((name) => this.style.getPropertyPriority(name) !== 'important'),
					copied: COPIED.filter((name) => this.style.getPropertyValue(name) !== ''),
					copiedImportant: COPIED.filter((name) => this.style.getPropertyPriority(name) === 'important'),
					spanFontSize: span ? [span.style.getPropertyValue('font-size'), span.style.getPropertyPriority('font-size')] : null,
				});
			}
			return { width: 500, height: 100, top: 0, left: 0, right: 500, bottom: 100, x: 0, y: 0 };
		});
	});

	afterEach(() => {
		rectSpy.mockRestore();
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	function measure(props) {
		renderHook((p) => useFitMeasurement(p), { initialProps: blockProps(props) });
		act(() => {
			jest.advanceTimersByTime(400);
		});
		return calls;
	}

	it('makes every reset important, in every measurement of every line', () => {
		const result = measure();
		// Two lines, each measured on one line and at min-content (rem)
		expect(result).toHaveLength(4);
		result.forEach((call) => {
			expect(call.notImportant).toEqual([]);
			// The heading's own text-indent is copied with its style and reset
			expect(call.textIndent).toBe('0');
		});
	});

	it('measures each line at width auto and its widest word at min-content, line 2 included', () => {
		// After the word measurement of line 1 the width went back to '', not
		// to the reset, so a stylesheet width reached the probe from line 2 on
		expect(measure().map((call) => [call.whiteSpace, call.width])).toEqual([
			['nowrap', 'auto'],
			['normal', 'min-content'],
			['nowrap', 'auto'],
			['normal', 'min-content'],
		]);
	});

	it('leaves the properties copied from the heading and the block plain, so they follow the heading', () => {
		const result = measure({ fontId: 12, fontWeight: '700', fontStyle: 'italic', letterSpacing: -30, features: ['liga'], fontVariationSettings: '"wght" 650', textCase: 'uppercase' });
		expect(result[0].copied).toEqual(COPIED);
		expect(result[0].copiedImportant).toEqual([]);
	});

	it('gives an inline size span the inherited size, as the fit line rule does (font-size: inherit !important)', () => {
		const result = measure({ content: 'A <span class="typost-styled typost-ps-3" data-fontsize="64" style="font-size: 4rem">big</span> word<br>party tonight' });
		expect(result[0].spanFontSize).toEqual(['inherit', 'important']);
	});

	it('is left out of a paragraph style\'s First line rule, which an inline reset cannot reach', () => {
		// ::first-line is a pseudo-element: no inline declaration on the
		// probe can undo it, so the rule's guard must leave the probe out.
		// The fit heading has typost-fit, so it takes no First line; the
		// probe has the style class but not typost-fit, and the rule styled
		// every line it measured.
		const fs = require('fs');
		const path = require('path');
		const php = fs.readFileSync(path.join(__dirname, '../../../paragraph-styles/paragraph-styles.php'), 'utf8');
		const selector = /'\.typost-ps-' \. \$ref \. ':not\(([^)]*)\)::first-line'/.exec(php);
		expect(selector).not.toBeNull();
		const excluded = selector[1].split(',').map((s) => s.trim().replace(/^\./, ''));
		const probe = buildFitProbeClassName('typost-block-content typost-styled typost-fit typost-fit-editing typost-ps-3 typost-hang block-editor-rich-text__editable rich-text').split(' ');
		expect(probe).toContain('typost-ps-3');
		expect(excluded).toContain('typost-fit');
		expect(probe.filter((name) => excluded.includes(name))).not.toEqual([]);
	});
});

describe('useFitMeasurement: theme rules that style part of a heading (#555)', () => {
	// The probe is the heading's tag, so a theme's h2::first-letter styled
	// the first letter of every line it measured (the heading shows it on
	// line 1 only), and a theme's word-break: break-all or overflow-wrap:
	// anywhere let the widest-word measurement break inside a word. jsdom
	// applies no style sheet: these tests check what the probe holds and
	// declares at each measurement; the cascade is checked in a browser
	// (tests/e2e/fit-theme-rules.spec.js).
	let calls;
	let rectSpy;

	beforeEach(() => {
		jest.useFakeTimers();
		document.body.innerHTML = '<div data-block="fit-block"><h2 class="typost-block-content typost-styled typost-fit"></h2></div>';
		calls = [];
		rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
			if (this.style.left === '-9999px') {
				calls.push({
					// Without the hyphens reset each element gets (#208)
					html: this.innerHTML.replace(/ style="[^"]*"/g, ''),
					whiteSpace: this.style.whiteSpace,
					wordBreak: [this.style.getPropertyValue('word-break'), this.style.getPropertyPriority('word-break')],
					overflowWrap: [this.style.getPropertyValue('overflow-wrap'), this.style.getPropertyPriority('overflow-wrap')],
				});
			}
			return { width: 500, height: 100, top: 0, left: 0, right: 500, bottom: 100, x: 0, y: 0 };
		});
	});

	afterEach(() => {
		rectSpy.mockRestore();
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	function measure(props) {
		renderHook((p) => useFitMeasurement(p), { initialProps: blockProps(props) });
		act(() => {
			jest.advanceTimersByTime(400);
		});
		return calls;
	}

	it('measures line 1 as the first line and every later line after a line break, as in the heading', () => {
		// After the <br> the text is on the probe's second line, which
		// ::first-letter and the heading's first line do not reach
		const result = measure({ content: 'Moonlit garden<br>party <em>tonight</em><br>under silver stars' });
		expect(result.map((call) => [call.whiteSpace, call.html])).toEqual([
			['nowrap', 'Moonlit garden'],
			['normal', 'Moonlit garden'],
			['nowrap', '<br>party <em>tonight</em>'],
			['normal', '<br>party <em>tonight</em>'],
			['nowrap', '<br>under silver stars'],
			['normal', '<br>under silver stars'],
		]);
	});

	it('measures a px block\'s later lines after a line break too', () => {
		// A px block measures no words, so one call per line
		expect(measure({ blockFontSizeUnit: 'px' }).map((call) => call.html)).toEqual(['Moonlit garden', '<br>party tonight']);
	});

	it('resets word-break and overflow-wrap to normal, important, in every measurement', () => {
		const result = measure();
		expect(result).toHaveLength(4);
		result.forEach((call) => {
			expect(call.wordBreak).toEqual(['normal', 'important']);
			expect(call.overflowWrap).toEqual(['normal', 'important']);
		});
	});

	it('resets the line-breaking properties to the values the frontend fit line uses where it wraps (style.css)', () => {
		// The zoom floor rule is the only place a fit line wraps. Its values
		// and the probe's must agree, or the word sizes describe words the
		// line breaks differently.
		const fs = require('fs');
		const path = require('path');
		const styleCss = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
		const rule = /\.typost-line\[style\*="--typost-fit-width"\] \{([^}]*)\}/.exec(styleCss);
		expect(rule).not.toBeNull();
		const declared = (name) => {
			const match = new RegExp(`(?:^|;|\\s)${name}:\\s*([^;]+);`).exec(rule[1]);
			return match ? match[1].trim() : null;
		};
		const probe = measure()[1];
		expect(declared('white-space')).toBe(probe.whiteSpace);
		expect(declared('overflow-wrap')).toBe(probe.overflowWrap[0]);
		expect(declared('word-break')).toBe(probe.wordBreak[0]);
	});
});

describe('useFitMeasurement: the measurement write', () => {
	// jsdom lays nothing out: the probe reports 500px as one line and 250px
	// at min-content
	const NOWRAP_WIDTH = 500;
	const WORD_WIDTH = 250;
	let rectSpy;

	beforeEach(() => {
		jest.useFakeTimers();
		dataActions.__unstableMarkNextChangeAsNotPersistent.mockClear();
		document.body.innerHTML = '<div data-block="fit-block"><h2 class="typost-block-content typost-fit"></h2></div>';
		rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
			const width = this.style.whiteSpace === 'normal' ? WORD_WIDTH : NOWRAP_WIDTH;
			return { width, height: 100, top: 0, left: 0, right: width, bottom: 100, x: 0, y: 0 };
		});
	});

	afterEach(() => {
		rectSpy.mockRestore();
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	const measured = {
		fitLineSizes: [computeHungFitRatio(100, NOWRAP_WIDTH, 0), computeHungFitRatio(100, NOWRAP_WIDTH, 0)],
		fitWordSizes: [computeFitWordRatio(100, WORD_WIDTH, 0), computeFitWordRatio(100, WORD_WIDTH, 0)],
	};

	it('marks the write of other ratios not persistent, before it writes', () => {
		const setAttributes = jest.fn(() => {
			expect(dataActions.__unstableMarkNextChangeAsNotPersistent).toHaveBeenCalledTimes(1);
		});
		renderHook((props) => useFitMeasurement(props), { initialProps: blockProps({ setAttributes }) });
		act(() => {
			jest.advanceTimersByTime(400);
		});
		expect(setAttributes).toHaveBeenCalledTimes(1);
		expect(setAttributes).toHaveBeenCalledWith(measured);
		// Kept out of the undo history (WordPress 7.1 or later; older
		// versions ignore the argument): the first undo after an edit then
		// goes back to the opened post, with no second step that brings
		// back only the stored ratios
		expect(dataActions.__unstableMarkNextChangeAsNotPersistent).toHaveBeenCalledWith({ history: 'ignore' });
	});

	it('writes nothing when the stored ratios already match', () => {
		const setAttributes = jest.fn();
		renderHook((props) => useFitMeasurement(props), { initialProps: blockProps(Object.assign({ setAttributes }, measured)) });
		act(() => {
			jest.advanceTimersByTime(400);
		});
		expect(setAttributes).not.toHaveBeenCalled();
		expect(dataActions.__unstableMarkNextChangeAsNotPersistent).not.toHaveBeenCalled();
	});
});
