/**
 * Tests for assets/js/inline-editor/apply-features.js (#357): the span a
 * full rebuild of the inline format writes, and the per-run patch of a
 * mixed selection. The expected strings are the spans the inline editor
 * wrote before #357 moved this code out of block-editor.js, so a change
 * here is a change to saved content.
 */

const {
	isSelectionLost,
	findSelectionFormat,
	resolveRawFeatureSettings,
	featuresToCSS,
	isEmptyFormatState,
	buildFormatAttributes,
	buildPatchFromPending,
	isStyleSpanChange,
	buildStyleSpanAttributes,
	hasPendingChanges,
	findStyleSpanTarget,
	buildFeatureListToggles,
	buildPresetStyleSpanChanges,
	applyPatchToRuns,
} = require('../inline-editor/apply-features.js');

const FORMAT = 'typost/features';

// The popover state with nothing set, as clearFeatures() leaves it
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

const noExtras = { weightToWrite: '', caseValue: '', rawFeatureSettings: '', sizeUnit: 'rem' };

describe('isSelectionLost', () => {
	test('a collapsed live selection with a saved range uses the saved range', () => {
		expect(isSelectionLost({ start: 3, end: 3 }, 6, 15)).toBe(true);
	});

	test('a live range, no saved bounds, or a saved caret do not', () => {
		expect(isSelectionLost({ start: 6, end: 15 }, 6, 15)).toBe(false);
		expect(isSelectionLost({ start: 3, end: 3 }, null, null)).toBe(false);
		expect(isSelectionLost({ start: 3, end: 3 }, 4, 4)).toBe(false);
	});
});

describe('findSelectionFormat', () => {
	const typost = { type: FORMAT, attributes: { 'data-features': 'liga' } };
	const value = { formats: [[], [{ type: 'core/bold' }, typost]] };

	// Core's rule for an expanded selection (getActiveFormats()): a format
	// counts only when every character in the range has it
	const coreActiveFormat = (val, type) => {
		const first = (val.formats[val.start] || []).find((format) => format.type === type);
		for (let i = val.start; first && i < val.end; i++) {
			if (!(val.formats[i] || []).includes(first)) {
				return undefined;
			}
		}
		return first;
	};

	test('reads the saved range as a first open reads it when the selection was lost', () => {
		const getActive = jest.fn(() => 'active');
		expect(findSelectionFormat(Object.assign({ start: 2, end: 2 }, value), true, 1, 2, FORMAT, getActive)).toBe('active');
		expect(getActive).toHaveBeenCalledWith(Object.assign({}, value, { start: 1, end: 2 }), FORMAT);
	});

	// #541: the range's first character decided the format, so an apply over
	// styled and plain text read the span's attributes (raw feature values,
	// the size unit, the style span target, Convert)
	test('a lost range over styled and plain text reads no format; a range inside the span reads it', () => {
		const mixed = { start: 0, end: 0, formats: [[typost], [typost], [], []] };
		expect(findSelectionFormat(mixed, true, 0, 4, FORMAT, coreActiveFormat)).toBeUndefined();
		expect(findSelectionFormat(mixed, true, 0, 2, FORMAT, coreActiveFormat)).toBe(typost);
	});

	test('asks getActiveFormat about the live selection otherwise', () => {
		const getActive = jest.fn(() => 'active');
		expect(findSelectionFormat(value, false, 1, 2, FORMAT, getActive)).toBe('active');
		expect(getActive).toHaveBeenCalledWith(value, FORMAT);
	});
});

describe('resolveRawFeatureSettings', () => {
	const format = { attributes: { 'data-feature-settings': '"salt" 2, "swsh" 0' } };

	test('returns the raw value, pruned by each pending toggle in order', () => {
		const prune = jest.fn((raw, tag) => raw.replace(new RegExp(`, "${tag}" \\d+`), ''));
		const pending = { featureToggles: [{ tag: 'swsh', enabled: true }] };
		expect(resolveRawFeatureSettings(format, pending, { pruneRawFeatureSettings: prune })).toBe('"salt" 2');
		expect(prune).toHaveBeenCalledWith('"salt" 2, "swsh" 0', 'swsh', true);
	});

	test('without the shared helper or pending changes the value is kept', () => {
		expect(resolveRawFeatureSettings(format, { featureToggles: [{ tag: 'swsh', enabled: true }] }, {})).toBe('"salt" 2, "swsh" 0');
		expect(resolveRawFeatureSettings(format, null, { pruneRawFeatureSettings: () => 'x' })).toBe('"salt" 2, "swsh" 0');
		expect(resolveRawFeatureSettings(undefined, null, {})).toBe('');
	});
});

describe('featuresToCSS', () => {
	test('writes each tag on', () => {
		expect(featuresToCSS(['liga', 'dlig'])).toBe('"liga" 1, "dlig" 1');
	});
});

describe('isEmptyFormatState', () => {
	test('the cleared state is empty', () => {
		expect(isEmptyFormatState(emptyState(), noExtras)).toBe(true);
	});

	test.each([
		['a feature', { selectedFeatures: ['liga'] }, {}],
		['a font', { selectedFont: 'Bookmania' }, {}],
		['a size', { fontSize: 'responsive' }, {}],
		['a style', { fontStyle: 'italic' }, {}],
		['letter spacing', { letterSpacing: 10 }, {}],
		['a paragraph style', { paragraphStyleId: 'ps-1' }, {}],
		['a weight to write', {}, { weightToWrite: '700' }],
		['a case', {}, { caseValue: 'uppercase' }],
		['raw feature settings', {}, { rawFeatureSettings: '"salt" 2' }],
	])('%s is not empty', (_label, state, extras) => {
		expect(isEmptyFormatState(emptyState(state), Object.assign({}, noExtras, extras))).toBe(false);
	});
});

describe('buildFormatAttributes', () => {
	test('the full span, declarations in the order the editor has always written them', () => {
		const attributes = buildFormatAttributes(emptyState({
			selectedFeatures: ['dlig'],
			selectedFont: 'bookmania',
			selectedFontId: 1,
			fontStyle: 'italic',
			letterSpacing: 50,
			lineHeight: 1.2,
			fontSize: 'responsive',
			fontSizeMin: 20,
		}), { weightToWrite: '700', caseValue: 'small-caps', rawFeatureSettings: '', sizeUnit: 'rem' });

		expect(attributes).toEqual({
			'data-features': 'dlig',
			'data-font': 'bookmania',
			'data-font-id': '1',
			'data-fontweight': '700',
			'data-fontstyle': 'italic',
			'data-textcase': 'small-caps',
			'data-letterspacing': '50',
			'data-lineheight': '1.2',
			'data-fontsize': 'responsive',
			'data-fontsize-min': '20',
			'data-fontsize-preferred': '24',
			'data-fontsize-max': '32',
			style: 'font-feature-settings: "dlig" 1; font-family: var(--font-1); font-weight: 700; font-style: italic; text-transform: none; font-variant-caps: small-caps; font-synthesis-small-caps: auto; letter-spacing: 0.05em; line-height: 1.2; font-size: clamp(1.25rem, 1.5rem + 0.75vw, 2rem)',
		});
	});

	test('a size the author did not change keeps a px span byte for byte', () => {
		const attributes = buildFormatAttributes(emptyState({ selectedFeatures: ['liga', 'dlig'], fontSize: 'responsive' }), Object.assign({}, noExtras, { sizeUnit: 'px' }));
		expect(attributes.style).toBe('font-feature-settings: "liga" 1, "dlig" 1; font-size: clamp(16px, 1.5rem + 1vw, 32px)');
	});

	test('a fixed size is a length with no slider attributes (#255)', () => {
		const attributes = buildFormatAttributes(emptyState({ fontSize: '64' }), Object.assign({}, noExtras, { sizeUnit: 'px' }));
		expect(attributes['data-fontsize']).toBe('64');
		expect(attributes['data-fontsize-min']).toBeUndefined();
		expect(attributes.style).toBe('font-size: 64px');
	});

	test('raw feature settings lead, toggled tags not in them are appended', () => {
		const attributes = buildFormatAttributes(emptyState({ selectedFeatures: ['salt', 'liga'] }), Object.assign({}, noExtras, { rawFeatureSettings: '"salt" 2' }));
		expect(attributes['data-feature-settings']).toBe('"salt" 2');
		expect(attributes['data-features']).toBe('salt,liga');
		expect(attributes.style).toBe('font-feature-settings: "salt" 2, "liga" 1');
	});

	test('under a paragraph style the data attributes stay and no style is written', () => {
		const attributes = buildFormatAttributes(emptyState({ paragraphStyleId: 'ps-3', selectedFeatures: ['liga'], animationId: 7, letterSpacing: 20 }), Object.assign({}, noExtras, { weightToWrite: '700' }));
		expect(attributes).toEqual({
			'data-style-id': 'ps-3',
			'data-animation-id': '7',
			'data-features': 'liga',
			'data-fontweight': '700',
			'data-letterspacing': '20',
		});
	});

	test('invalid variation settings are dropped, valid ones normalized', () => {
		expect(buildFormatAttributes(emptyState({ fontVariationSettings: '"wght" 700; color:red' }), noExtras)).toEqual({ style: '' });
		expect(buildFormatAttributes(emptyState({ fontVariationSettings: "'wght' 650" }), noExtras)).toEqual({
			'data-font-variation-settings': '"wght" 650',
			style: 'font-variation-settings: "wght" 650',
		});
	});

	test('a font name without an id is written as given', () => {
		expect(buildFormatAttributes(emptyState({ selectedFont: 'Georgia' }), noExtras)).toEqual({
			'data-font': 'Georgia',
			style: 'font-family: Georgia',
		});
	});
});

describe('buildPatchFromPending', () => {
	const pending = (keys, featureToggles = []) => ({ keys: new Set(keys), featureToggles });

	test('a font change sets the font and removes the axes', () => {
		expect(buildPatchFromPending(emptyState({ selectedFont: 'bookmania', selectedFontId: 1 }), pending(['font']), false)).toEqual({
			dataAttrs: { 'data-font': 'bookmania', 'data-font-id': '1', 'data-font-variation-settings': null },
			styleDecls: { 'font-family': 'var(--font-1)', 'font-variation-settings': null },
			featureToggles: [],
		});
	});

	test('a weight clear removes the weight', () => {
		const patch = buildPatchFromPending(emptyState({ fontWeight: '700' }), pending(['fontWeight']), true);
		expect(patch.dataAttrs).toEqual({ 'data-fontweight': null });
		expect(patch.styleDecls).toEqual({ 'font-weight': null });
	});

	test('zero spacing and line height remove theirs; a style and the toggles carry over', () => {
		const toggles = [{ tag: 'liga', enabled: false }];
		const patch = buildPatchFromPending(emptyState({ fontStyle: 'italic' }), pending(['letterSpacing', 'lineHeight', 'fontStyle'], toggles), false);
		expect(patch.dataAttrs).toEqual({ 'data-letterspacing': null, 'data-lineheight': null, 'data-fontstyle': 'italic' });
		expect(patch.styleDecls).toEqual({ 'letter-spacing': null, 'line-height': null, 'font-style': 'italic' });
		expect(patch.featureToggles).toEqual(toggles);
		expect(patch.featureToggles).not.toBe(toggles);
	});

	test('a size of inherit removes every size attribute', () => {
		const patch = buildPatchFromPending(emptyState(), pending(['fontSize']), false);
		expect(patch.dataAttrs).toEqual({ 'data-fontsize': null, 'data-fontsize-min': null, 'data-fontsize-preferred': null, 'data-fontsize-max': null });
		expect(patch.styleDecls).toEqual({ 'font-size': null });
	});
});

describe('a change to text in a style span (#450)', () => {
	const { patchTypostFormatAttributes, parseStyleString, buildStyleString } = require('../../../blocks/typography-stylist/utils.js');
	const shared = { patchTypostFormatAttributes, parseStyleString, buildStyleString };
	const pending = (keys, featureToggles = []) => ({ keys: new Set(keys), featureToggles });
	// The style now: weight 300, letter spacing 100, no features. The span
	// was styled when the style had dlig and letter spacing 50.
	const styles = [{ id: 12, properties: { fontWeight: '300', letterSpacing: 100 } }];
	const oldSpan = { 'data-style-id': '12', 'data-features': 'dlig', 'data-letterspacing': '50', class: 'typost-styled' };

	test('patches only when the span carries the style the popover shows and a change is pending', () => {
		const state = emptyState({ paragraphStyleId: '12' });
		expect(isStyleSpanChange(state, oldSpan, true)).toBe(true);
		expect(isStyleSpanChange(emptyState({ paragraphStyleId: 12 }), oldSpan, true)).toBe(true);
		// A style apply and Detach reset the pending changes: a rebuild
		expect(isStyleSpanChange(state, oldSpan, false)).toBe(false);
		// Another style, Detach (0), no style span, no format
		expect(isStyleSpanChange(emptyState({ paragraphStyleId: 13 }), oldSpan, true)).toBe(false);
		expect(isStyleSpanChange(emptyState(), oldSpan, true)).toBe(false);
		expect(isStyleSpanChange(state, { 'data-features': 'dlig' }, true)).toBe(false);
		expect(isStyleSpanChange(state, null, true)).toBe(false);
	});

	test('a weight writes its declaration and keeps the style; the other keys stay with the style', () => {
		const patch = buildPatchFromPending(emptyState({ fontWeight: '700', paragraphStyleId: 12 }), pending(['fontWeight']), false);
		expect(buildStyleSpanAttributes(oldSpan, patch, styles, shared)).toEqual({
			'data-style-id': '12',
			'data-letterspacing': '100',
			'data-fontweight': '700',
			class: 'typost-styled',
			style: 'font-weight: 700',
		});
	});

	test('a feature toggle starts from the features the style has now, not from the old copy', () => {
		const patch = buildPatchFromPending(emptyState({ paragraphStyleId: 12 }), pending([], [{ tag: 'swsh', enabled: true }]), false);
		const attrs = buildStyleSpanAttributes(oldSpan, patch, styles, shared);
		expect(attrs['data-features']).toBe('swsh');
		expect(attrs.style).toBe('font-feature-settings: "swsh" 1');
		expect(attrs['data-style-id']).toBe('12');
	});

	test('a later change keeps the earlier declaration; Inherit removes only its own', () => {
		const first = buildStyleSpanAttributes(oldSpan, buildPatchFromPending(emptyState({ fontWeight: '700' }), pending(['fontWeight']), false), styles, shared);
		const second = buildStyleSpanAttributes(first, buildPatchFromPending(emptyState({ letterSpacing: 20 }), pending(['letterSpacing']), false), styles, shared);
		expect(second.style).toBe('font-weight: 700; letter-spacing: 0.02em');
		expect(second['data-letterspacing']).toBe('20');
		// The weight select's Inherit sends ''
		const back = buildStyleSpanAttributes(second, buildPatchFromPending(emptyState({ fontWeight: '' }), pending(['fontWeight']), false), styles, shared);
		expect(back.style).toBe('letter-spacing: 0.02em');
		expect(back['data-fontweight']).toBeUndefined();
		expect(back['data-style-id']).toBe('12');
		// Letter spacing back to 0: the span has no style attribute again
		const plain = buildStyleSpanAttributes(back, buildPatchFromPending(emptyState({ letterSpacing: 0 }), pending(['letterSpacing']), false), styles, shared);
		expect(plain.style).toBeUndefined();
		// The data attribute goes too; the readers take the style's value
		expect(plain['data-letterspacing']).toBeUndefined();
		expect(plain['data-style-id']).toBe('12');
	});

	test('features toggled back to the style\'s own set drop their declaration, and keep the others', () => {
		const ligaStyle = [{ id: 12, properties: { features: ['liga'] } }];
		const span = { 'data-style-id': '12', 'data-features': 'liga' };
		const on = buildStyleSpanAttributes(span, buildPatchFromPending(emptyState({ fontWeight: '700' }), pending(['fontWeight'], [{ tag: 'dlig', enabled: true }]), false), ligaStyle, shared);
		expect(on.style).toBe('font-weight: 700; font-feature-settings: "liga" 1, "dlig" 1');
		const off = buildStyleSpanAttributes(on, buildPatchFromPending(emptyState(), pending([], [{ tag: 'dlig', enabled: false }]), false), ligaStyle, shared);
		expect(off.style).toBe('font-weight: 700');
		expect(off['data-features']).toBe('liga');
		// Every feature off, where the style has some: the class must not
		// apply them, so the span declares the browser default
		const none = buildStyleSpanAttributes(span, buildPatchFromPending(emptyState(), pending([], [{ tag: 'liga', enabled: false }]), false), ligaStyle, shared);
		expect(none.style).toBe('font-feature-settings: normal');
		expect(none['data-features']).toBeUndefined();
		// And on again: the style's set, no declaration
		const back = buildStyleSpanAttributes(none, buildPatchFromPending(emptyState(), pending([], [{ tag: 'liga', enabled: true }]), false), ligaStyle, shared);
		expect(back.style).toBeUndefined();
		expect(back['data-features']).toBe('liga');
	});

	test('a span written before #450 (data-fontweight, no style) gets the declaration on the next change', () => {
		const before = { 'data-style-id': '12', 'data-fontweight': '700', class: 'typost-styled' };
		const attrs = buildStyleSpanAttributes(before, buildPatchFromPending(emptyState({ fontWeight: '800' }), pending(['fontWeight']), false), styles, shared);
		expect(attrs['data-fontweight']).toBe('800');
		expect(attrs.style).toBe('font-weight: 800');
	});
});

describe('a preset or an extension\'s features on text in a style span (#468)', () => {
	const { patchTypostFormatAttributes, parseStyleString, buildStyleString, isMixedFormatSelection } = require('../../../blocks/typography-stylist/utils.js');
	const shared = { patchTypostFormatAttributes, parseStyleString, buildStyleString, isMixedFormatSelection };
	// The style now: font 1, weight 300, features swsh and liga
	const styles = [{ id: 12, properties: { fontId: 1, fontWeight: '300', features: ['swsh', 'liga'] } }];
	// A style span with an earlier change: letter spacing 200
	const span = { 'data-style-id': '12', 'data-features': 'swsh,liga', 'data-letterspacing': '200', style: 'letter-spacing: 0.2em', class: 'typost-styled' };
	const toPending = (changes) => ({ keys: new Set(changes.keys), featureToggles: changes.featureToggles });

	describe('findStyleSpanTarget', () => {
		const format = { type: FORMAT, attributes: span };
		const plainFormat = { type: FORMAT, attributes: { 'data-features': 'liga', class: 'typost-styled' } };
		// "Moon garden": "garden" (5-11) is in the style span, "Moon " plain
		const formats = [];
		for (let i = 0; i < 11; i++) {
			formats[i] = i >= 5 ? [format] : undefined;
		}
		const value = (start, end) => ({ formats, start, end });
		const getActiveFormat = (v, type) => ((v.formats[v.start] || []).find((f) => f.type === type));
		const state = (overrides) => Object.assign(emptyState({ paragraphStyleId: 12, savedSelectionStart: null, savedSelectionEnd: null }), overrides);

		test('the span at the selection, when it carries the style the popover shows', () => {
			expect(findStyleSpanTarget(value(5, 11), state(), FORMAT, getActiveFormat, shared)).toBe(span);
			// Part of the span, and a caret in it
			expect(findStyleSpanTarget(value(6, 9), state(), FORMAT, getActiveFormat, shared)).toBe(span);
			expect(findStyleSpanTarget(value(7, 7), state(), FORMAT, getActiveFormat, shared)).toBe(span);
			// The modal took focus: the saved bounds
			expect(findStyleSpanTarget(value(0, 0), state({ savedSelectionStart: 5, savedSelectionEnd: 11 }), FORMAT, getActiveFormat, shared)).toBe(span);
		});

		test('none for a mixed selection, text with no style, another style, or no shared helpers', () => {
			expect(findStyleSpanTarget(value(0, 0), state({ savedSelectionStart: 0, savedSelectionEnd: 11 }), FORMAT, getActiveFormat, shared)).toBeNull();
			// Starts in the span, ends past a second run
			const twoRuns = formats.slice();
			twoRuns[10] = [plainFormat];
			expect(findStyleSpanTarget({ formats: twoRuns, start: 5, end: 11 }, state(), FORMAT, getActiveFormat, shared)).toBeNull();
			expect(findStyleSpanTarget(value(1, 3), state(), FORMAT, getActiveFormat, shared)).toBeNull();
			expect(findStyleSpanTarget(value(5, 11), state({ paragraphStyleId: 13 }), FORMAT, getActiveFormat, shared)).toBeNull();
			expect(findStyleSpanTarget(value(5, 11), state({ paragraphStyleId: 0 }), FORMAT, getActiveFormat, shared)).toBeNull();
			expect(findStyleSpanTarget(value(5, 11), state(), FORMAT, getActiveFormat, {})).toBeNull();
			expect(findStyleSpanTarget(null, state(), FORMAT, getActiveFormat, shared)).toBeNull();
		});
	});

	describe('buildFeatureListToggles', () => {
		test('turns off each feature the span shows that the new list does not have, and turns on the new list', () => {
			expect(buildFeatureListToggles(span, styles, ['dlig', 'liga'])).toEqual([
				{ tag: 'swsh', enabled: false },
				{ tag: 'dlig', enabled: true },
				{ tag: 'liga', enabled: true },
			]);
		});

		test('starts from the features the style has now, and from the modal\'s', () => {
			// An old copy (dlig) of the style's features does not count
			const old = { 'data-style-id': '12', 'data-features': 'dlig' };
			expect(buildFeatureListToggles(old, styles, ['ss01'], ['calt'])).toEqual([
				{ tag: 'swsh', enabled: false },
				{ tag: 'liga', enabled: false },
				{ tag: 'calt', enabled: false },
				{ tag: 'ss01', enabled: true },
			]);
		});

		test('an empty or missing list turns every feature off; no features and an empty list give nothing', () => {
			expect(buildFeatureListToggles(span, styles, [])).toEqual([{ tag: 'swsh', enabled: false }, { tag: 'liga', enabled: false }]);
			expect(buildFeatureListToggles(span, styles, undefined)).toEqual([{ tag: 'swsh', enabled: false }, { tag: 'liga', enabled: false }]);
			expect(buildFeatureListToggles({ 'data-style-id': '12' }, [{ id: 12, properties: {} }], [])).toEqual([]);
		});
	});

	describe('buildPresetStyleSpanChanges', () => {
		const current = emptyState({ paragraphStyleId: 12, selectedFont: 'bookmania', selectedFontId: 1, selectedFeatures: ['swsh', 'liga'] });

		test('a preset with no font: the features only', () => {
			const preset = { id: 'p', features: ['dlig'] };
			const changes = buildPresetStyleSpanChanges(preset, current, { selectedFont: 'bookmania', selectedFontId: 1, fontVariationSettings: '' }, span, styles);
			expect(changes.keys).toEqual([]);
			expect(changes.featureToggles).toEqual([{ tag: 'swsh', enabled: false }, { tag: 'liga', enabled: false }, { tag: 'dlig', enabled: true }]);
		});

		test('a preset with another font records the font; the same font does not', () => {
			const other = buildPresetStyleSpanChanges({ features: [] }, current, { selectedFont: 'quiche', selectedFontId: 5, fontVariationSettings: '' }, span, styles);
			expect(other.keys).toEqual(['font']);
			const same = buildPresetStyleSpanChanges({ features: [] }, current, { selectedFont: 'bookmania', selectedFontId: 1, fontVariationSettings: '' }, span, styles);
			expect(same.keys).toEqual([]);
			// A family with no font ID
			const named = buildPresetStyleSpanChanges({ features: [] }, current, { selectedFont: 'Georgia', selectedFontId: 0, fontVariationSettings: '' }, span, styles);
			expect(named.keys).toEqual(['font']);
		});

		test('the patch writes the preset\'s features and font, keeps the style and the earlier change, and nothing else', () => {
			const preset = { features: ['dlig'] };
			const next = Object.assign({}, current, { selectedFont: 'quiche', selectedFontId: 5, selectedFeatures: ['dlig'] });
			const changes = buildPresetStyleSpanChanges(preset, current, next, span, styles);
			const attrs = buildStyleSpanAttributes(span, buildPatchFromPending(next, toPending(changes), false), styles, shared);
			expect(attrs).toEqual({
				'data-style-id': '12',
				'data-features': 'dlig',
				'data-letterspacing': '200',
				'data-font': 'quiche',
				'data-font-id': '5',
				class: 'typost-styled',
				style: 'letter-spacing: 0.2em; font-family: var(--font-5); font-feature-settings: "dlig" 1',
			});
		});

		test('the style\'s own features give the features back to the style; no features turn them off', () => {
			const same = buildPresetStyleSpanChanges({ features: ['liga', 'swsh'] }, current, current, span, styles);
			expect(buildStyleSpanAttributes(span, buildPatchFromPending(current, toPending(same), false), styles, shared).style).toBe('letter-spacing: 0.2em');
			const none = buildPresetStyleSpanChanges({ features: [] }, current, current, span, styles);
			const attrs = buildStyleSpanAttributes(span, buildPatchFromPending(current, toPending(none), false), styles, shared);
			expect(attrs.style).toBe('letter-spacing: 0.2em; font-feature-settings: normal');
			expect(attrs['data-features']).toBeUndefined();
		});
	});

	test('an animation ID is a change on the span: set, or removed with 0', () => {
		const pending = (keys) => ({ keys: new Set(keys), featureToggles: [] });
		const on = buildStyleSpanAttributes(span, buildPatchFromPending(emptyState({ animationId: 7 }), pending(['animationId']), false), styles, shared);
		expect(on['data-animation-id']).toBe('7');
		expect(on.style).toBe('letter-spacing: 0.2em');
		expect(on['data-style-id']).toBe('12');
		const off = buildStyleSpanAttributes(on, buildPatchFromPending(emptyState({ animationId: 0 }), pending(['animationId']), false), styles, shared);
		expect(off['data-animation-id']).toBeUndefined();
		expect(off.style).toBe('letter-spacing: 0.2em');
	});

	test('hasPendingChanges', () => {
		expect(hasPendingChanges({ keys: new Set(), featureToggles: [] })).toBe(false);
		expect(hasPendingChanges({ keys: new Set(['font']), featureToggles: [] })).toBe(true);
		expect(hasPendingChanges({ keys: new Set(), featureToggles: [{ tag: 'a', enabled: true }] })).toBe(true);
		expect(hasPendingChanges(null)).toBe(false);
	});
});

describe('the patch of a mixed selection and of a style span sanitizes each value, as the span builder does (#532)', () => {
	const { patchTypostFormatAttributes, parseStyleString, buildStyleString } = require('../../../blocks/typography-stylist/utils.js');
	const shared = { patchTypostFormatAttributes, parseStyleString, buildStyleString };
	const pending = (keys, featureToggles = []) => ({ keys: new Set(keys), featureToggles });
	const KEYS = ['font', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight'];
	// What an apply event can put in the dialog state (buildApplyEventState()
	// copies each value as it comes)
	const unsafe = emptyState({ selectedFont: 'Bookmania', selectedFontId: '5;color:red', fontWeight: '700;color:red', fontStyle: 'italic;color:red', letterSpacing: 'wide', lineHeight: -1 });
	const unsafeToggles = [{ tag: 'ss01"', enabled: true }, { tag: '";', enabled: true }];
	const styles = [{ id: 12, properties: { fontWeight: '300' } }];

	// The declarations of a style string, as "property: value"
	const declarationsOf = (style) => String(style || '').split(';').map((d) => d.trim()).filter(Boolean);

	test('the patch', () => {
		expect(buildPatchFromPending(unsafe, pending(KEYS, unsafeToggles), false)).toEqual({
			dataAttrs: {
				'data-font': 'Bookmania',
				'data-font-id': '5',
				'data-font-variation-settings': null,
				'data-fontweight': '700color:red',
				'data-fontstyle': 'italiccolor:red',
				'data-letterspacing': null,
				'data-lineheight': null,
			},
			styleDecls: {
				'font-family': 'var(--font-5)',
				'font-variation-settings': null,
				'font-weight': '700color:red',
				'font-style': 'italiccolor:red',
				'letter-spacing': null,
				'line-height': null,
			},
			featureToggles: [{ tag: 'ss01', enabled: true }],
		});
	});

	test('a run of a mixed selection gets no declaration that ends early and no stray quote', () => {
		const calls = [];
		const richText = {
			applyFormat: (value, format) => { calls.push(format.attributes); return value; },
			removeFormat: (value) => value,
		};
		const runs = [
			{ start: 0, end: 4, attributes: { 'data-features': 'liga', class: 'typost-styled', style: 'font-feature-settings: "liga" 1' } },
			{ start: 4, end: 9, attributes: { 'data-letterspacing': '50', class: 'typost-styled', style: 'letter-spacing: 0.05em' } },
		];
		applyPatchToRuns('v', runs, buildPatchFromPending(unsafe, pending(KEYS, unsafeToggles), false), shared, richText, FORMAT);
		expect(calls[0].style).toBe('font-feature-settings: "liga" 1, "ss01" 1; font-family: var(--font-5); font-weight: 700color:red; font-style: italiccolor:red');
		expect(calls[0]['data-features']).toBe('liga,ss01');
		expect(calls[1].style).toBe('font-family: var(--font-5); font-weight: 700color:red; font-style: italiccolor:red; font-feature-settings: "ss01" 1');
		expect(calls[1]['data-letterspacing']).toBeUndefined();
		// A ';' in a value would add a declaration
		expect(declarationsOf(calls[0].style)).toHaveLength(4);
		expect(declarationsOf(calls[1].style)).toHaveLength(4);
	});

	test('a style span gets the same patch, and keeps its style', () => {
		const span = { 'data-style-id': '12', class: 'typost-styled' };
		const attrs = buildStyleSpanAttributes(span, buildPatchFromPending(Object.assign({}, unsafe, { paragraphStyleId: 12 }), pending(KEYS, unsafeToggles), false), styles, shared);
		expect(attrs['data-style-id']).toBe('12');
		expect(attrs.style).toBe('font-family: var(--font-5); font-weight: 700color:red; font-style: italiccolor:red; font-feature-settings: "ss01" 1');
		expect(attrs['data-fontweight']).toBe('700color:red');
		expect(attrs['data-lineheight']).toBeUndefined();
	});

	test('a weight that sanitizes to nothing removes the weight, as Inherit does', () => {
		const patch = buildPatchFromPending(emptyState({ fontWeight: '";' }), pending(['fontWeight']), false);
		expect(patch.dataAttrs).toEqual({ 'data-fontweight': '' });
		expect(patch.styleDecls).toEqual({ 'font-weight': '' });
		const span = { 'data-style-id': '12', 'data-fontweight': '700', class: 'typost-styled', style: 'font-weight: 700' };
		const attrs = buildStyleSpanAttributes(span, patch, styles, shared);
		expect(attrs.style).toBeUndefined();
		expect(attrs['data-fontweight']).toBeUndefined();
	});

	test('a font ID that is not a positive number is no ID: the family name, or no font', () => {
		[-3, 'abc', '0', NaN].forEach((id) => {
			expect(buildPatchFromPending(emptyState({ selectedFontId: id }), pending(['font']), false)).toEqual({
				dataAttrs: { 'data-font': null, 'data-font-id': null, 'data-font-variation-settings': null },
				styleDecls: { 'font-family': null, 'font-variation-settings': null },
				featureToggles: [],
			});
		});
		const patch = buildPatchFromPending(emptyState({ selectedFont: 'Evil;Font<b>"', selectedFontId: -3 }), pending(['font']), false);
		// data-font is not CSS: it keeps the name as the state holds it
		expect(patch.dataAttrs).toEqual({ 'data-font': 'Evil;Font<b>"', 'data-font-id': null, 'data-font-variation-settings': null });
		expect(patch.styleDecls['font-family']).toBe('EvilFontb');
		// A family name that sanitizes to nothing is no font
		expect(buildPatchFromPending(emptyState({ selectedFont: '";' }), pending(['font']), false).styleDecls['font-family']).toBe(null);
		// Also when the quotes pair up and the name inside is empty
		expect(buildPatchFromPending(emptyState({ selectedFont: '";"' }), pending(['font']), false).styleDecls['font-family']).toBe(null);
	});

	test('a negative or non-numeric line height and a non-numeric letter spacing remove theirs', () => {
		[-1, -0.5, '-2', 'tall', '', null, undefined, NaN, '0'].forEach((value) => {
			const patch = buildPatchFromPending(emptyState({ lineHeight: value }), pending(['lineHeight']), false);
			expect(patch.dataAttrs).toEqual({ 'data-lineheight': null });
			expect(patch.styleDecls).toEqual({ 'line-height': null });
		});
		['wide', '', null, undefined, NaN, '0'].forEach((value) => {
			const patch = buildPatchFromPending(emptyState({ letterSpacing: value }), pending(['letterSpacing']), false);
			expect(patch.dataAttrs).toEqual({ 'data-letterspacing': null });
			expect(patch.styleDecls).toEqual({ 'letter-spacing': null });
		});
	});
});

describe('the patch of a mixed selection and of a style span is the same as before #532 for every value a control gives', () => {
	const fs = require('fs');
	const path = require('path');
	const pending = (keys, featureToggles = []) => ({ keys: new Set(keys), featureToggles });
	const FEATURE_TAGS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'includes', 'available-features.php'), 'utf8')
		.match(/'id' => '[^']*'/g)
		.map((line) => line.slice("'id' => '".length, -1));

	test('each feature tag of the feature list, turned on and off', () => {
		expect(FEATURE_TAGS).toContain('liga');
		const toggles = [];
		FEATURE_TAGS.forEach((tag) => toggles.push({ tag: tag, enabled: true }, { tag: tag, enabled: false }));
		expect(buildPatchFromPending(emptyState(), pending([], toggles), false).featureToggles).toEqual(toggles);
	});

	test('each weight, and Inherit', () => {
		['100', '200', '300', '400', '500', '600', '700', '800', '900', '350', '1000', '1', ''].forEach((weight) => {
			const patch = buildPatchFromPending(emptyState({ fontWeight: weight }), pending(['fontWeight']), false);
			expect(patch.dataAttrs).toEqual({ 'data-fontweight': weight });
			expect(patch.styleDecls).toEqual({ 'font-weight': weight });
		});
	});

	test('each font style', () => {
		['normal', 'italic', 'oblique'].forEach((fontStyle) => {
			const patch = buildPatchFromPending(emptyState({ fontStyle: fontStyle }), pending(['fontStyle']), false);
			expect(patch.dataAttrs).toEqual({ 'data-fontstyle': fontStyle });
			expect(patch.styleDecls).toEqual({ 'font-style': fontStyle });
		});
		expect(buildPatchFromPending(emptyState({ fontStyle: '' }), pending(['fontStyle']), false).styleDecls).toEqual({ 'font-style': null });
	});

	test('each letter spacing of the slider (-200 to 200)', () => {
		for (let spacing = -200; spacing <= 200; spacing++) {
			const patch = buildPatchFromPending(emptyState({ letterSpacing: spacing }), pending(['letterSpacing']), false);
			expect(patch.dataAttrs).toEqual({ 'data-letterspacing': spacing !== 0 ? String(spacing) : null });
			expect(patch.styleDecls).toEqual({ 'letter-spacing': spacing !== 0 ? `${spacing / 1000}em` : null });
		}
	});

	test('each line height of the slider (0.5 to 3), with the float noise of a sum, and 0 (the reset)', () => {
		const values = [0];
		for (let tenth = 5; tenth <= 30; tenth++) {
			values.push(tenth / 10, parseFloat((tenth / 10).toFixed(1)), 0.5 + (tenth - 5) * 0.1);
		}
		values.push(1.25, 1.333, 2.999);
		values.forEach((lineHeight) => {
			const patch = buildPatchFromPending(emptyState({ lineHeight: lineHeight }), pending(['lineHeight']), false);
			expect(patch.dataAttrs).toEqual({ 'data-lineheight': lineHeight !== 0 ? String(lineHeight) : null });
			expect(patch.styleDecls).toEqual({ 'line-height': lineHeight !== 0 ? String(lineHeight) : null });
		});
	});

	test('each font ID, as a number and as a string, and no font', () => {
		for (let id = 1; id <= 300; id++) {
			[id, String(id)].forEach((value) => {
				expect(buildPatchFromPending(emptyState({ selectedFont: 'Bookmania', selectedFontId: value }), pending(['font']), false)).toEqual({
					dataAttrs: { 'data-font': 'Bookmania', 'data-font-id': String(id), 'data-font-variation-settings': null },
					styleDecls: { 'font-family': `var(--font-${id})`, 'font-variation-settings': null },
					featureToggles: [],
				});
			});
		}
		expect(buildPatchFromPending(emptyState(), pending(['font']), false).styleDecls).toEqual({ 'font-family': null, 'font-variation-settings': null });
	});

	// The one change for a value a control gives (#532): the Glyphs Panel
	// writes a WordPress Font Library family into data-font with no font ID.
	// kses drops a double-quoted family before WordPress 7.0.1, so a name is
	// quoted only when it needs quotes, and then with single quotes.
	// data-font keeps the name as read.
	test('a family list with no font ID quotes only a name that needs quotes, with single quotes', () => {
		[
			['"Press Start 2P"', '\'Press Start 2P\''],
			['"Inter", system-ui, sans-serif', 'Inter, system-ui, sans-serif'],
			['system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif', 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, Noto Sans, sans-serif'],
			['\'Single Quoted\', "serif"', 'Single Quoted, \'serif\''],
			['"A Family\'s Name"', '"A Family\'s Name"'],
			['Georgia', 'Georgia'],
		].forEach(([family, css]) => {
			const patch = buildPatchFromPending(emptyState({ selectedFont: family }), pending(['font']), false);
			expect(patch.dataAttrs).toEqual({ 'data-font': family, 'data-font-id': null, 'data-font-variation-settings': null });
			expect(patch.styleDecls).toEqual({ 'font-family': css, 'font-variation-settings': null });
		});
	});
});

describe('applyPatchToRuns', () => {
	test('patches each run, and removes the format where the patch leaves nothing', () => {
		const calls = [];
		const richText = {
			applyFormat: (value, format, start, end) => { calls.push(['apply', format.attributes.n, start, end]); return value + 'a'; },
			removeFormat: (value, type, start, end) => { calls.push(['remove', type, start, end]); return value + 'r'; },
		};
		const runs = [
			{ start: 0, end: 4, attributes: { n: 1 } },
			{ start: 4, end: 9, attributes: { n: 2 } },
			{ start: 9, end: 10, attributes: null },
		];
		const shared = { patchTypostFormatAttributes: (attrs) => (attrs && attrs.n === 1 ? { n: 'p1' } : null) };
		expect(applyPatchToRuns('v', runs, {}, shared, richText, FORMAT)).toBe('var');
		expect(calls).toEqual([['apply', 'p1', 0, 4], ['remove', FORMAT, 4, 9]]);
	});

	test('a run in a style span is patched as a style span (#450): a feature the style has, turned off, stays off', () => {
		const { patchTypostFormatAttributes, parseStyleString, buildStyleString } = require('../../../blocks/typography-stylist/utils.js');
		const shared = { patchTypostFormatAttributes, parseStyleString, buildStyleString };
		const calls = [];
		const richText = {
			applyFormat: (value, format, start, end) => { calls.push(['apply', format.attributes, start, end]); return value; },
			removeFormat: (value, type, start, end) => { calls.push(['remove', start, end]); return value; },
		};
		const ligaStyle = [{ id: 12, properties: { features: ['liga'] } }];
		const runs = [
			{ start: 0, end: 4, attributes: { 'data-style-id': '12', 'data-features': 'liga', class: 'typost-styled' } },
			{ start: 4, end: 9, attributes: { 'data-features': 'liga', class: 'typost-styled', style: 'font-feature-settings: "liga" 1' } },
		];
		const patch = buildPatchFromPending(emptyState(), { keys: new Set(), featureToggles: [{ tag: 'liga', enabled: false }] }, false);
		applyPatchToRuns('v', runs, patch, shared, richText, FORMAT, ligaStyle);
		// The style span declares the browser default, so the class's liga
		// no longer applies; it keeps its style
		expect(calls[0][0]).toBe('apply');
		expect(calls[0][1]['data-style-id']).toBe('12');
		expect(calls[0][1].style).toBe('font-feature-settings: normal');
		// The plain run has nothing left and loses the format, as before
		expect(calls[1]).toEqual(['remove', 4, 9]);
	});
});
