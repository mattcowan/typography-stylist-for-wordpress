/**
 * Tests for the inline editor apply rules (assets/js/inline-apply-rules.js).
 *
 * QA 2026-09 Session E: E-2 (a feature toggle must not write the display
 * default weight), E-3 (a partial-selection convert must not restyle the
 * whole block), E-1 (the inline modal warns about out-of-order sizes).
 */
const {
	isValidFontSizeRange,
	resolveWeightToWrite,
	buildConvertBlockAttributes,
	resolvePresetFontState,
	resolveApplyWeightChoice,
	resolveSpanExplicitFontId,
	resolveStyleSpanAttributes,
	resolveSetFontWeight,
} = require('../../../assets/js/inline-apply-rules.js');

describe('resolveStyleSpanAttributes (inline editor readers, #450)', () => {
	// The style now. The spans below were styled when it had other values.
	const styles = [{
		id: 12,
		properties: {
			fontId: 9,
			fontWeight: '300',
			fontStyle: 'normal',
			features: ['liga', 'onum'],
			letterSpacing: 100,
			lineHeight: 1.6,
			fontSize: 'responsive',
			fontSizeMin: 18,
			fontSizePreferred: 22,
			fontSizeMax: 30,
			textCase: 'small-caps',
			fakeSmallCaps: false,
			fontVariationSettings: '"wght" 300',
		},
	}, { id: 13, properties: { fontWeight: '700' } }];
	const old = {
		'data-style-id': '12',
		'data-font': 'Old Family',
		'data-font-id': '4',
		'data-fontweight': '400',
		'data-fontstyle': 'italic',
		'data-features': 'dlig',
		'data-letterspacing': '50',
		'data-lineheight': '1.2',
		'data-fontsize': '24',
		'data-textcase': 'uppercase',
		'data-font-variation-settings': '"wght" 500',
		'data-feature-settings': '"salt" 2',
		class: 'typost-styled',
	};

	it('an untouched style span reads the style as it is now', () => {
		expect(resolveStyleSpanAttributes(old, styles)).toEqual({
			'data-style-id': '12',
			'data-font-id': '9',
			// The weight has its own reader; glyph alternates are glyph-level
			'data-fontweight': '400',
			'data-feature-settings': '"salt" 2',
			'data-fontstyle': 'normal',
			'data-features': 'liga,onum',
			'data-letterspacing': '100',
			'data-lineheight': '1.6',
			'data-fontsize': 'responsive',
			'data-fontsize-min': '18',
			'data-fontsize-preferred': '22',
			'data-fontsize-max': '30',
			'data-textcase': 'small-caps',
			'data-fakesmallcaps': 'false',
			'data-font-variation-settings': '"wght" 300',
			class: 'typost-styled',
		});
	});

	it('a value the span declares in its style attribute is the text\'s own', () => {
		const attrs = Object.assign({}, old, { style: 'letter-spacing: 0.05em; font-feature-settings: "dlig" 1; text-transform: uppercase; font-variant-caps: normal' });
		const out = resolveStyleSpanAttributes(attrs, styles);
		expect(out['data-letterspacing']).toBe('50');
		expect(out['data-features']).toBe('dlig');
		expect(out['data-textcase']).toBe('uppercase');
		expect(out['data-fakesmallcaps']).toBeUndefined();
		// Not declared: from the style
		expect(out['data-lineheight']).toBe('1.6');
		expect(out['data-fontstyle']).toBe('normal');
	});

	it('a key the style does not set is removed', () => {
		const out = resolveStyleSpanAttributes({ 'data-style-id': '13', 'data-features': 'dlig', 'data-fontsize': '24' }, styles);
		expect(out).toEqual({ 'data-style-id': '13' });
	});

	it('no style, an unknown style, or no attributes: returned as they are', () => {
		const plain = { 'data-features': 'dlig' };
		expect(resolveStyleSpanAttributes(plain, styles)).toBe(plain);
		const deleted = { 'data-style-id': '99', 'data-features': 'dlig' };
		expect(resolveStyleSpanAttributes(deleted, styles)).toBe(deleted);
		const zero = { 'data-style-id': '0', 'data-features': 'dlig' };
		expect(resolveStyleSpanAttributes(zero, styles)).toBe(zero);
		expect(resolveStyleSpanAttributes(old, undefined)).toBe(old);
		expect(resolveStyleSpanAttributes(undefined, styles)).toEqual({});
	});

	it('a fluid size without its three sizes writes none', () => {
		const out = resolveStyleSpanAttributes({ 'data-style-id': '5', 'data-fontsize': '24' }, [{ id: 5, properties: { fontSize: 'responsive' } }]);
		expect(out['data-fontsize']).toBeUndefined();
	});
});

describe('resolveSetFontWeight (PR #280 review)', () => {
	it('a pick in this popover session wins over the stored weight', () => {
		// The pick reaches the span only after the debounced apply; until
		// then the span still stores the old weight
		expect(resolveSetFontWeight({ stored: '700', picked: true, pickedWeight: '400' })).toBe('400');
	});

	it('a pick wins over the paragraph style weight', () => {
		expect(resolveSetFontWeight({ picked: true, pickedWeight: '300', styleWeight: '600' })).toBe('300');
	});

	it('without a pick: the stored weight, then the style weight, then none', () => {
		expect(resolveSetFontWeight({ stored: '700', styleWeight: '600' })).toBe('700');
		expect(resolveSetFontWeight({ styleWeight: '600' })).toBe('600');
		expect(resolveSetFontWeight({})).toBe('');
		expect(resolveSetFontWeight(null)).toBe('');
	});

	it('a pending clear reports no weight, also on text that stores one', () => {
		// The apply handler sets the popover weight to '400' for a clear;
		// that value is not a weight set on the text
		expect(resolveSetFontWeight({ cleared: true, stored: '700', picked: true, pickedWeight: '400' })).toBe('');
		expect(resolveSetFontWeight({ cleared: true, picked: true, pickedWeight: '400' })).toBe('');
	});

	it('after a clear, the paragraph style weight still renders through the class', () => {
		expect(resolveSetFontWeight({ cleared: true, stored: '700', picked: true, pickedWeight: '400', styleWeight: '600' })).toBe('600');
	});

	it('a pick with no weight value falls back like no pick', () => {
		expect(resolveSetFontWeight({ stored: '700', picked: true, pickedWeight: '' })).toBe('700');
	});
});

describe('resolveSpanExplicitFontId (review of #278)', () => {
	const styles = [
		{ id: '4', properties: { fontId: 36, fontWeight: '600' } },
		{ id: '9', properties: { textCase: 'uppercase' } },
	];

	it('a span with no paragraph style reports its data-font-id', () => {
		expect(resolveSpanExplicitFontId({ dataFontId: '12' }, styles)).toBe(12);
		expect(resolveSpanExplicitFontId({}, styles)).toBe(0);
		expect(resolveSpanExplicitFontId(null, styles)).toBe(0);
	});

	it('a style span with no data-font-id reports the style font (style updated after apply)', () => {
		expect(resolveSpanExplicitFontId({ styleId: '4' }, styles)).toBe(36);
		expect(resolveSpanExplicitFontId({ styleId: 4 }, styles)).toBe(36);
	});

	it('the style font wins over a stale data-font-id that renders nothing', () => {
		// The apply path writes no inline font-family under a style
		expect(resolveSpanExplicitFontId({ styleId: '4', dataFontId: '12' }, styles)).toBe(36);
		expect(resolveSpanExplicitFontId({ styleId: '9', dataFontId: '12' }, styles)).toBe(0);
	});

	it('a style without a font, or a deleted style, reports 0', () => {
		expect(resolveSpanExplicitFontId({ styleId: '9' }, styles)).toBe(0);
		expect(resolveSpanExplicitFontId({ styleId: '77' }, styles)).toBe(0);
		expect(resolveSpanExplicitFontId({ styleId: '4' }, undefined)).toBe(0);
	});

	it('an inline font-family declaration beats the class', () => {
		expect(resolveSpanExplicitFontId({ styleId: '4', dataFontId: '12', styleAttr: 'font-family: var(--font-12)' }, styles)).toBe(12);
	});

	it('styleId 0 or empty means no style', () => {
		expect(resolveSpanExplicitFontId({ styleId: '0', dataFontId: '12' }, styles)).toBe(12);
		expect(resolveSpanExplicitFontId({ styleId: '', dataFontId: '12' }, styles)).toBe(12);
	});
});

describe('resolveApplyWeightChoice (apply event weight, #278)', () => {
	it('a weight from an extension counts as picked; a falsy one clears', () => {
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '600' } })).toEqual({ authorPicked: true, clearWeight: false });
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '' } })).toEqual({ authorPicked: false, clearWeight: true });
	});

	it('leaves the weight untouched when the key is absent', () => {
		expect(resolveApplyWeightChoice({ properties: { fontId: 3 } })).toBeNull();
		expect(resolveApplyWeightChoice({ properties: {}, paragraphStyleId: 0 })).toBeNull();
		expect(resolveApplyWeightChoice(null)).toBeNull();
	});

	it('Detach (paragraphStyleId 0) keeps the weight it hands back, also with features', () => {
		// The Detach payload carries the style's weight and features. The
		// handler resets its pending changes for it, which used to skip the
		// weight, so the span lost the style's weight.
		const detach = { properties: { fontId: 36, fontWeight: '600', features: ['ss01'] }, paragraphStyleId: 0, styleClass: '' };
		expect(resolveApplyWeightChoice(detach)).toEqual({ authorPicked: true, clearWeight: false });
		expect(resolveApplyWeightChoice(Object.assign({}, detach, { paragraphStyleId: '0' }))).toEqual({ authorPicked: true, clearWeight: false });
	});

	it('applying a style does not mark its weight as picked', () => {
		// Under a style the class renders the weight; normalizeApplyProperties
		// sends '' for a style without one (#614; '400' before)
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '' }, paragraphStyleId: 4 })).toBeNull();
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '400' }, paragraphStyleId: 4 })).toBeNull();
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '700' }, paragraphStyleId: '4' })).toBeNull();
	});

	it('a features or animation payload replaces the format and keeps the old rule', () => {
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '700', features: ['liga'] } })).toBeNull();
		expect(resolveApplyWeightChoice({ properties: { fontWeight: '700' }, animationId: 2 })).toBeNull();
	});
});

describe('isValidFontSizeRange (inline modal, E-1)', () => {
	it('accepts sizes in non-decreasing order', () => {
		expect(isValidFontSizeRange(16, 24, 32)).toBe(true);
		expect(isValidFontSizeRange(16, 16, 16)).toBe(true);
	});

	it('rejects a minimum above the maximum', () => {
		expect(isValidFontSizeRange(64, 24, 16)).toBe(false);
	});

	it('rejects a preferred size outside the range', () => {
		expect(isValidFontSizeRange(16, 40, 32)).toBe(false);
		expect(isValidFontSizeRange(16, 8, 32)).toBe(false);
	});

	it('coerces numeric strings and ignores non-numbers', () => {
		expect(isValidFontSizeRange('64', '24', '16')).toBe(false);
		expect(isValidFontSizeRange('', 24, 32)).toBe(true);
	});
});

describe('resolveWeightToWrite (E-2)', () => {
	it('keeps a weight the selection already carries', () => {
		expect(resolveWeightToWrite({ explicitWeight: '600', authorPicked: false, stateWeight: '400' })).toBe('600');
	});

	it('writes the modal weight only when the author picked it', () => {
		expect(resolveWeightToWrite({ explicitWeight: '', authorPicked: true, stateWeight: '700' })).toBe('700');
	});

	it('writes nothing for the display default or an inherited weight', () => {
		// A feature toggle on a theme-bold heading: state shows 700 (rendered),
		// the author never touched the select, nothing is stored yet.
		expect(resolveWeightToWrite({ explicitWeight: '', authorPicked: false, stateWeight: '700' })).toBe('');
		expect(resolveWeightToWrite({ explicitWeight: '', authorPicked: false, stateWeight: '400' })).toBe('');
	});

	it('lets a pick in this session replace the stored weight', () => {
		// Changing the weight of already-weighted text must write the new value
		expect(resolveWeightToWrite({ explicitWeight: '300', authorPicked: true, stateWeight: '700' })).toBe('700');
	});

	it('writes nothing on an explicit clear, even over a stored weight', () => {
		expect(resolveWeightToWrite({ explicitWeight: '600', authorPicked: false, stateWeight: '400', clearWeight: true })).toBe('');
		expect(resolveWeightToWrite({ explicitWeight: '', authorPicked: true, stateWeight: '700', clearWeight: true })).toBe('');
	});

	it('a clear followed by a conversion writes no span weight (PR #194 re-review)', () => {
		// The bridge sets clearWeight on a falsy extension weight; the convert
		// path passes the same flag to the span resolver, so the stale stored
		// weight never reaches the converted block's span.
		const facts = { explicitWeight: '600', authorPicked: false, stateWeight: '400', clearWeight: true };
		expect(resolveWeightToWrite(facts)).toBe('');
		const attrs = buildConvertBlockAttributes({ partialSelection: true, isNewBlock: true, content: 'x', tagName: 'p', effectiveWeight: '700' });
		expect(attrs.fontWeight).toBe('700');
	});

	it('tolerates missing facts', () => {
		expect(resolveWeightToWrite()).toBe('');
		expect(resolveWeightToWrite({ authorPicked: true })).toBe('');
	});
});

describe('buildConvertBlockAttributes (E-3)', () => {
	const state = {
		selectedFeatures: ['liga'],
		selectedFont: 'Fraunces',
		fontSize: 'responsive',
		fontSizeMin: 16,
		fontSizePreferred: 24,
		fontSizeMax: 32,
		fontWeight: '400',
		letterSpacing: 50,
		lineHeight: 1.8,
	};

	it('gives a new block inherit defaults when only part of the text is selected', () => {
		const attrs = buildConvertBlockAttributes({
			partialSelection: true, isNewBlock: true, content: 'Convert <span>sample</span> words', tagName: 'p', effectiveWeight: '700', state,
		});
		expect(attrs).toEqual({
			content: 'Convert <span>sample</span> words',
			tagName: 'p',
			features: [],
			fontFamily: '',
			fontSize: 'inherit',
			fontWeight: '700',
			letterSpacing: 0,
			lineHeight: 0,
			screenReaderClass: 'screen-reader-text',
		});
		expect(attrs).not.toHaveProperty('fontSizeMin');
	});

	it('only replaces the content of an existing block on a partial selection', () => {
		const attrs = buildConvertBlockAttributes({
			partialSelection: true, isNewBlock: false, content: 'x', existingFeatures: ['dlig'], state,
		});
		expect(attrs).toEqual({ content: 'x', features: ['dlig'] });
	});

	it('carries the modal settings to a new block when the whole block is converted', () => {
		const attrs = buildConvertBlockAttributes({
			partialSelection: false, isNewBlock: true, content: 'Whole text', tagName: 'h2', effectiveWeight: '700', state,
		});
		expect(attrs).toEqual({
			content: 'Whole text',
			tagName: 'h2',
			features: ['liga'],
			fontFamily: 'Fraunces',
			fontSize: 'responsive',
			fontSizeMin: 16,
			fontSizePreferred: 24,
			fontSizeMax: 32,
			fontWeight: '700',
			letterSpacing: 50,
			lineHeight: 1.8,
			screenReaderClass: 'screen-reader-text',
		});
	});

	it('updates an existing block with the modal settings when nothing is selected', () => {
		const attrs = buildConvertBlockAttributes({
			partialSelection: false, isNewBlock: false, content: 'Whole text', state,
		});
		expect(attrs.fontWeight).toBe('400');
		expect(attrs.letterSpacing).toBe(50);
		expect(attrs).not.toHaveProperty('tagName');
	});

	it('falls back to 400 when no weight is known', () => {
		const attrs = buildConvertBlockAttributes({ partialSelection: true, isNewBlock: true, content: '', tagName: 'p', state: {} });
		expect(attrs.fontWeight).toBe('400');
	});
});

// #421: the three slider values go to the block only with a size that uses
// them (Responsive, or Fit to Width from a paragraph style). Otherwise a new
// block keeps block.json's 16/32/64 and an existing block keeps its own.
describe('buildConvertBlockAttributes: size slider values (#421)', () => {
	const SLIDERS = ['fontSizeMin', 'fontSizePreferred', 'fontSizeMax'];
	// The dialog's own slider defaults, which a block with no size used to store
	const dialogState = (fontSize, min = 16, preferred = 24, max = 32) => ({
		selectedFeatures: [], fontSize, fontSizeMin: min, fontSizePreferred: preferred, fontSizeMax: max,
	});
	const convert = (isNewBlock, state) => buildConvertBlockAttributes({
		partialSelection: false, isNewBlock, content: 'Whole text', tagName: 'p', fontSizeUnit: 'rem', state,
	});
	const expectNoSliders = (attrs) => SLIDERS.forEach((key) => expect(attrs).not.toHaveProperty(key));

	it.each([true, false])('stores no slider value with the size inherit (new block: %s)', (isNewBlock) => {
		const attrs = convert(isNewBlock, dialogState('inherit'));
		expect(attrs.fontSize).toBe('inherit');
		expectNoSliders(attrs);
	});

	it.each([
		['an empty size', ''],
		['no size', undefined],
		['null', null],
	])('treats %s as inherit', (label, fontSize) => {
		const attrs = convert(true, dialogState(fontSize));
		expect(attrs.fontSize).toBe('inherit');
		expectNoSliders(attrs);
	});

	it('stores no slider value when the state has none at all', () => {
		expectNoSliders(convert(true, {}));
		expectNoSliders(convert(false, {}));
	});

	it.each([true, false])('stores the dialog values with a responsive size (new block: %s)', (isNewBlock) => {
		expect(convert(isNewBlock, dialogState('responsive', 20, 40, 80))).toMatchObject({
			fontSize: 'responsive', fontSizeMin: 20, fontSizePreferred: 40, fontSizeMax: 80,
		});
	});

	it.each([true, false])('stores the dialog values with Fit to Width, whose fallback clamp uses them (new block: %s)', (isNewBlock) => {
		expect(convert(isNewBlock, dialogState('fit', 18, 36, 72))).toMatchObject({
			fontSize: 'fit', fontSizeMin: 18, fontSizePreferred: 36, fontSizeMax: 72,
		});
	});

	it.each([true, false])('stores the fixed size but no slider value (new block: %s)', (isNewBlock) => {
		const attrs = convert(isNewBlock, dialogState('64', 20, 40, 80));
		expect(attrs.fontSize).toBe('64');
		expectNoSliders(attrs);
	});

	it('keeps the rest of a whole-block conversion as before', () => {
		const attrs = convert(true, Object.assign(dialogState('inherit'), { selectedFeatures: ['dlig'], selectedFont: 'Fraunces', fontWeight: '700', letterSpacing: 20, lineHeight: 1.4 }));
		expect(attrs).toEqual({
			content: 'Whole text',
			tagName: 'p',
			fontSizeUnit: 'rem',
			features: ['dlig'],
			fontFamily: 'Fraunces',
			fontSize: 'inherit',
			fontWeight: '700',
			letterSpacing: 20,
			lineHeight: 1.4,
			screenReaderClass: 'screen-reader-text',
		});
	});
});

describe('resolvePresetFontState (presets, #240)', () => {
	const fontIdMap = {
		1: { family: 'bookmania', fallbacks: 'serif' },
		2: { family: 'gratitude-smooth-script-pro', fallbacks: 'cursive' },
	};

	it('applies the preset font over a font the selection already has', () => {
		const current = { selectedFont: 'bookmania', selectedFontId: 1 };
		expect(resolvePresetFontState({ fontFamily: 'gratitude-smooth-script-pro' }, current, fontIdMap))
			.toEqual({ selectedFont: 'gratitude-smooth-script-pro', selectedFontId: 2, fontVariationSettings: '' });
	});

	it('resolves a known family on plain text to its font ID', () => {
		const current = { selectedFont: '', selectedFontId: 0 };
		expect(resolvePresetFontState({ fontFamily: "'Gratitude-Smooth-Script-Pro', cursive" }, current, fontIdMap))
			.toEqual({ selectedFont: 'gratitude-smooth-script-pro', selectedFontId: 2, fontVariationSettings: '' });
	});

	it('keeps an unknown family as a name with no font ID', () => {
		const current = { selectedFont: 'bookmania', selectedFontId: 1 };
		expect(resolvePresetFontState({ fontFamily: 'Comic Neue' }, current, fontIdMap))
			.toEqual({ selectedFont: 'Comic Neue', selectedFontId: 0, fontVariationSettings: '' });
	});

	it('keeps the selection font when the preset names no font', () => {
		const current = { selectedFont: 'bookmania', selectedFontId: 1 };
		expect(resolvePresetFontState({ features: ['liga'] }, current, fontIdMap))
			.toEqual({ selectedFont: 'bookmania', selectedFontId: 1, fontVariationSettings: '' });
		expect(resolvePresetFontState({ fontFamily: '' }, current, fontIdMap))
			.toEqual({ selectedFont: 'bookmania', selectedFontId: 1, fontVariationSettings: '' });
	});

	it('clears variable font axes when the preset changes the font', () => {
		const current = { selectedFont: 'bookmania', selectedFontId: 1, fontVariationSettings: '"wght" 650' };
		expect(resolvePresetFontState({ fontFamily: 'gratitude-smooth-script-pro' }, current, fontIdMap).fontVariationSettings).toBe('');
	});

	it('keeps variable font axes when the font stays the same', () => {
		const current = { selectedFont: 'bookmania', selectedFontId: 1, fontVariationSettings: '"wght" 650' };
		expect(resolvePresetFontState({ fontFamily: 'bookmania' }, current, fontIdMap).fontVariationSettings).toBe('"wght" 650');
		expect(resolvePresetFontState({ features: ['liga'] }, current, fontIdMap).fontVariationSettings).toBe('"wght" 650');
	});

	it('handles a missing font map and missing current state', () => {
		expect(resolvePresetFontState({ fontFamily: 'bookmania' }, undefined, undefined))
			.toEqual({ selectedFont: 'bookmania', selectedFontId: 0, fontVariationSettings: '' });
		expect(resolvePresetFontState(null, undefined, fontIdMap))
			.toEqual({ selectedFont: '', selectedFontId: 0, fontVariationSettings: '' });
	});
});
