/**
 * A paragraph style with no weight on a Typography Stylist block (#614).
 *
 * The apply payload (normalizeApplyProperties()) gave such a style
 * fontWeight '400', and the block stored it. Under the style class the text
 * showed the theme's weight (a bold heading stayed bold) while the sidebar
 * said "400 (Normal)", and Detach then wrote font-weight: 400, so the
 * heading became regular in the editor and on the frontend. Now the payload
 * gives '' (no weight of its own, as a new block has since #417), and the
 * comparisons read '' as "no weight" and 400 as a weight.
 *
 * Blocks saved before the change hold '400' (the block.json default, so the
 * block comment has no fontWeight). save() under a style class writes only
 * the keys in overrideKeys, which is stored, so their markup cannot change;
 * the derived re-sync gives them '' in the editor (not persistent), so the
 * sidebar and Detach are right for them too. The tests below hold both.
 */

import { renderToString } from '@wordpress/element';
import { renderHook } from '@testing-library/react';

jest.mock('@wordpress/block-editor');

import save from '../save';
import blockJson from '../block.json';
import useApplyBlockProperties, { toQftWeight } from '../hooks/use-apply-block-properties';
import { stylePropertyOverrides, resolveOverrideKeysPatch, resolveDerivedStyleSync, resolveStyleSyncUpdate, buildStyleOverrideReset } from '../utils';

const psUtils = require('../../../paragraph-styles/assets/js/lib/ps-utils.js');
const { buildApplyEventState } = require('../../../assets/js/inline-editor/extension-bridge.js');
const { resolveApplyWeightChoice } = require('../../../assets/js/inline-apply-rules.js');

const DEFAULTS = {};
Object.keys(blockJson.attributes).forEach((key) => {
	if (blockJson.attributes[key].default !== undefined) {
		DEFAULTS[key] = JSON.parse(JSON.stringify(blockJson.attributes[key].default));
	}
});

// A style with no weight, as the test site's reproduction made it
const NO_WEIGHT = { id: 61, name: 'No weight', properties: { letterSpacing: 20 } };
const BOLD = { id: 62, name: 'Bold', properties: { fontWeight: '700', letterSpacing: 20 } };
const STYLES = [NO_WEIGHT, BOLD];

const block = (attrs) => Object.assign({}, DEFAULTS, { content: 'Moonlit garden party' }, attrs);
// The serializer WordPress uses for save() (getSaveContent())
const html = (attrs) => renderToString(save({ attributes: attrs }));

// The block's state as its provider reports it for the sidebar panel
// (qft-state.js: the block attribute is the explicit weight)
const blockState = (attrs) => ({
	explicitFontId: attrs.fontId || 0,
	explicitFontWeight: String(attrs.fontWeight || ''),
	explicitFontStyle: attrs.fontStyle || '',
	fontSize: attrs.fontSize,
	letterSpacing: attrs.letterSpacing,
	lineHeight: attrs.lineHeight,
	features: attrs.features,
	fontVariationSettings: attrs.fontVariationSettings,
	initialHang: attrs.initialHang,
	textCase: attrs.textCase,
	fakeSmallCaps: attrs.fakeSmallCaps
});

// Render the block's side of the apply event for one selected block, send
// one event, and give back the attribute change and the QFT weight
function sendEvent(current, detail) {
	const calls = { attributes: [], qftWeight: [] };
	const { result, unmount } = renderHook(() => useApplyBlockProperties({
		setAttributes: (attrs) => calls.attributes.push(attrs),
		setInlineFontFamily: () => {},
		setInlineFontWeight: (value) => calls.qftWeight.push(value),
		setInlineLetterSpacing: () => {},
		setInlineLineHeight: () => {},
		setInlineFontSize: () => {},
		setInlineFontSizeMin: () => {},
		setInlineFontSizePreferred: () => {},
		setInlineFontSizeMax: () => {},
		applyParagraphStyleRef: { current: null },
		applyFontVariationSettingsRef: { current: null }
	}));
	result.current.current = {
		fontIdMap: {},
		fontWeight: current.fontWeight,
		getClosestWeight: (weight) => weight,
		clientId: 'block-1',
		isPopoverOpen: false,
		selectedBlockClientId: 'block-1',
		styleClass: current.styleClass,
		textAlign: '',
		fontSize: current.fontSize,
		blockSizeAttrs: {}
	};
	document.dispatchEvent(new CustomEvent('typost-apply-block-properties', { detail }));
	unmount();
	expect(calls.attributes).toHaveLength(1);
	return calls;
}

// What Edit's setAttributes stores: the change with its override list
function applyChange(current, patch) {
	return Object.assign({}, current, resolveOverrideKeysPatch(current, patch, STYLES));
}

beforeEach(() => {
	window.typostData = { paragraphStyles: STYLES };
});

afterEach(() => {
	delete window.typostData;
});

describe('applying a style with no weight (#614)', () => {
	test('the payload has no weight', () => {
		expect(psUtils.normalizeApplyProperties(NO_WEIGHT.properties).fontWeight).toBe('');
		expect(psUtils.buildApplyEventDetail(NO_WEIGHT, 'inspector').properties.fontWeight).toBe('');
	});

	test.each([[''], ['400'], ['700']])('the block keeps no weight of its own (block weight %p before)', (before) => {
		const current = block({ fontWeight: before });
		const calls = sendEvent(current, psUtils.buildApplyEventDetail(NO_WEIGHT, 'inspector'));
		expect(calls.attributes[0].fontWeight).toBe('');
		expect(calls.attributes[0].styleClass).toBe('typost-ps-61');
		// The QFT's "no weight" is 'inherit': its select has no '' option
		expect(calls.qftWeight).toEqual(['inherit']);

		const applied = applyChange(current, calls.attributes[0]);
		expect(applied.fontWeight).toBe('');
		expect(applied.overrideKeys).toEqual([]);
		// Not an override, nothing to re-sync, and no "(modified)" badge
		expect(stylePropertyOverrides(applied, NO_WEIGHT.properties)).toEqual({});
		expect(resolveDerivedStyleSync(applied, NO_WEIGHT, psUtils.normalizeApplyProperties(NO_WEIGHT.properties), {})).toBeNull();
		expect(psUtils.isStyleModified(blockState(applied), NO_WEIGHT.properties)).toBe(false);
		// The class renders the style: no inline weight
		expect(html(applied)).not.toContain('font-weight');
	});

	test('Detach keeps the theme\'s weight: no weight is sent, the block keeps \'\', save() writes none', () => {
		const applied = block({ fontWeight: '', styleClass: 'typost-ps-61', letterSpacing: 20 });
		const detachProperties = psUtils.buildPropertiesFromState(blockState(applied));
		expect(detachProperties).not.toHaveProperty('fontWeight');
		const calls = sendEvent(applied, psUtils.buildApplyEventDetail(null, 'inspector', detachProperties));
		expect(calls.attributes[0]).not.toHaveProperty('fontWeight');
		expect(calls.attributes[0].styleClass).toBe('');
		const detached = applyChange(applied, calls.attributes[0]);
		expect(detached.fontWeight).toBe('');
		const markup = html(detached);
		expect(markup).toContain('letter-spacing:0.02em');
		expect(markup).not.toContain('font-weight');
	});

	test('a reset of the weight to the style gives no weight', () => {
		const overridden = block({ fontWeight: '700', styleClass: 'typost-ps-61', overrideKeys: ['fontWeight'] });
		expect(buildStyleOverrideReset(overridden, 'fontWeight', psUtils.normalizeApplyProperties(NO_WEIGHT.properties), {}))
			.toEqual({ fontWeight: '', overrideKeys: [] });
	});
});

describe('a style with a weight applies that weight, as before', () => {
	test('700 reaches the block and the QFT, and is not an override', () => {
		const current = block({ fontWeight: '' });
		const calls = sendEvent(current, psUtils.buildApplyEventDetail(BOLD, 'inspector'));
		expect(calls.attributes[0].fontWeight).toBe('700');
		expect(calls.qftWeight).toEqual(['700']);
		const applied = applyChange(current, calls.attributes[0]);
		expect(stylePropertyOverrides(applied, BOLD.properties)).toEqual({});
		expect(psUtils.isStyleModified(blockState(applied), BOLD.properties)).toBe(false);
	});
});

describe('a block saved before #614 under a style with no weight', () => {
	// What the base code stored on the test site (style id changed): the
	// apply gave '400', the block.json default, so the comment has no
	// fontWeight and the visual copy has no inline weight
	const OLD = block({ letterSpacing: 20, styleClass: 'typost-ps-61' });
	const OLD_MARKUP = '<div class="wp-block-typost"><h2 class="visually-hidden">Moonlit garden party</h2><h2 class="typost-styled typost-ps-61" aria-hidden="true" data-style-id="61">Moonlit garden party</h2></div>';
	const props = psUtils.normalizeApplyProperties(NO_WEIGHT.properties);

	test('save() writes the stored markup byte for byte', () => {
		expect(OLD.fontWeight).toBe('400');
		expect(html(OLD)).toBe(OLD_MARKUP);
	});

	test('the derived re-sync gives it no weight, and save() still writes the same bytes', () => {
		const update = resolveDerivedStyleSync(OLD, NO_WEIGHT, props, {});
		expect(update).toEqual({ fontWeight: '' });
		expect(html(Object.assign({}, OLD, update))).toBe(OLD_MARKUP);
	});

	test('its 400 is not an override: another edit does not list the weight', () => {
		expect(resolveOverrideKeysPatch(OLD, { letterSpacing: 40 }, STYLES)).toEqual({ letterSpacing: 40, overrideKeys: ['letterSpacing'] });
		const edited = applyChange(OLD, { letterSpacing: 20 });
		expect(edited.overrideKeys).toEqual([]);
		expect(html(edited)).toBe(OLD_MARKUP);
	});

	test('after Update Style elsewhere it follows the style to no weight', () => {
		const update = resolveStyleSyncUpdate(OLD, NO_WEIGHT, props, {}, false);
		expect(update.fontWeight).toBe('');
		expect(update).not.toHaveProperty('overrideKeys');
	});

	test('after the re-sync, Detach keeps the theme\'s weight', () => {
		const synced = Object.assign({}, OLD, resolveDerivedStyleSync(OLD, NO_WEIGHT, props, {}));
		expect(psUtils.buildPropertiesFromState(blockState(synced))).not.toHaveProperty('fontWeight');
	});
});

describe('a weight the author picks on top of a style with no weight wins', () => {
	const applied = block({ fontWeight: '', styleClass: 'typost-ps-61', letterSpacing: 20 });

	test.each([['400'], ['300'], ['700']])('%s is an override: save() writes it and the badge shows "(modified)"', (weight) => {
		const picked = applyChange(applied, { fontWeight: weight });
		expect(picked.overrideKeys).toEqual(['fontWeight']);
		expect(html(picked)).toContain(`font-weight:${weight}`);
		expect(psUtils.isStyleModified(blockState(picked), NO_WEIGHT.properties)).toBe(true);
	});

	test('Theme default is not an override', () => {
		const picked = applyChange(Object.assign({}, applied, { fontWeight: '700', overrideKeys: ['fontWeight'] }), { fontWeight: '' });
		expect(picked.overrideKeys).toEqual([]);
		expect(html(picked)).not.toContain('font-weight');
	});
});

describe('the "(modified)" badge reads \'\' as no weight', () => {
	test('explicit weights: \'\' equals no weight, 400 does not', () => {
		expect(psUtils.isStyleModified({ explicitFontWeight: '' }, {})).toBe(false);
		expect(psUtils.isStyleModified({ explicitFontWeight: '400' }, {})).toBe(true);
		expect(psUtils.isStyleModified({ explicitFontWeight: '' }, { fontWeight: '400' })).toBe(true);
		expect(psUtils.isStyleModified({ explicitFontWeight: '400' }, { fontWeight: '400' })).toBe(false);
	});

	test('a provider without explicitFontWeight reports \'400\' for none, so unset still counts as 400 there', () => {
		expect(psUtils.isStyleModified({ fontWeight: '400' }, {})).toBe(false);
		expect(psUtils.isStyleModified({}, { fontWeight: '400' })).toBe(false);
		expect(psUtils.isStyleModified({ fontWeight: '700' }, {})).toBe(true);
	});
});

describe('the inline editor writes the same spans as before', () => {
	// The inline editor takes '' as '400' for its popover state, as it took
	// '400', and a style apply leaves its weight flags alone either way
	const state = { selectedFontId: 0, selectedFont: '', fontWeight: '700', fontStyle: '', textCase: '', fakeSmallCaps: true, fontSize: 'inherit', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32, letterSpacing: 0, lineHeight: 0, selectedFeatures: [], paragraphStyleId: 0, animationId: 0, fontVariationSettings: '' };
	const now = psUtils.buildApplyEventDetail(NO_WEIGHT, 'inline');
	const before = Object.assign({}, now, { properties: Object.assign({}, now.properties, { fontWeight: '400' }) });

	test('the same popover state and weight flags for \'\' and \'400\'', () => {
		expect(now.properties.fontWeight).toBe('');
		const family = () => '';
		expect(buildApplyEventState(now, now.properties, state, family)).toEqual(buildApplyEventState(before, before.properties, state, family));
		expect(resolveApplyWeightChoice(now)).toBeNull();
		expect(resolveApplyWeightChoice(before)).toBeNull();
	});
});

describe('toQftWeight', () => {
	test('no weight is the QFT\'s inherit; a weight stays', () => {
		expect(toQftWeight('')).toBe('inherit');
		expect(toQftWeight(undefined)).toBe('inherit');
		expect(toQftWeight('700')).toBe('700');
		expect(toQftWeight('inherit')).toBe('inherit');
	});
});
