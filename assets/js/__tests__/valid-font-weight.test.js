/**
 * keepValidFontWeight() in assets/js/font-weights.js, and the inline
 * editor's state provider, which reports weights through it.
 *
 * Extensions read the weights of the editor state as CSS font-weight values
 * (HOOKS.md, typost_current_editor_state). A weight comes from a block
 * attribute or from the data-fontweight of a span in the content, so the
 * state reports a value only when font-weight takes it.
 */

const { keepValidFontWeight } = require('../font-weights.js');
const { createStateProviderFilter } = require('../inline-editor/extension-bridge.js');

describe('keepValidFontWeight', () => {
	test('a number from 1 to 1000 is kept as it is, with its type', () => {
		expect(keepValidFontWeight('400')).toBe('400');
		expect(keepValidFontWeight('1')).toBe('1');
		expect(keepValidFontWeight('1000')).toBe('1000');
		expect(keepValidFontWeight('450')).toBe('450');
		expect(keepValidFontWeight('350.5')).toBe('350.5');
		expect(keepValidFontWeight(700)).toBe(700);
		expect(keepValidFontWeight(' 700 ')).toBe(' 700 ');
	});

	test('the font-weight keywords are kept, in any case', () => {
		expect(keepValidFontWeight('normal')).toBe('normal');
		expect(keepValidFontWeight('bold')).toBe('bold');
		expect(keepValidFontWeight('bolder')).toBe('bolder');
		expect(keepValidFontWeight('lighter')).toBe('lighter');
		expect(keepValidFontWeight('Bold')).toBe('Bold');
	});

	test('a state with no weight keeps its empty value', () => {
		expect(keepValidFontWeight(undefined)).toBe(undefined);
		expect(keepValidFontWeight(null)).toBe(null);
		expect(keepValidFontWeight('')).toBe('');
	});

	test('any other value gives an empty weight', () => {
		expect(keepValidFontWeight('heavy')).toBe('');
		expect(keepValidFontWeight('0')).toBe('');
		expect(keepValidFontWeight('1001')).toBe('');
		expect(keepValidFontWeight('-400')).toBe('');
		expect(keepValidFontWeight('700px')).toBe('');
		expect(keepValidFontWeight('bold italic')).toBe('');
		expect(keepValidFontWeight('400; color: red')).toBe('');
		expect(keepValidFontWeight(NaN)).toBe('');
		expect(keepValidFontWeight({})).toBe('');
	});
});

describe('the inline state provider reports valid weights only', () => {
	function instance(weights) {
		return {
			state: { selectedFontId: 3, textCase: '', fakeSmallCaps: true, selectedFeatures: [] },
			getInheritedFontId: () => 0,
			getExplicitFontId: () => 3,
			getEffectiveFontWeight: () => weights.effective,
			getSetFontWeight: () => weights.set,
			getStoredFontWeight: () => weights.stored,
			getRenderedFontStyle: () => '',
			getExplicitFontStyle: () => '',
		};
	}

	test('valid weights pass through unchanged', () => {
		const state = createStateProviderFilter(instance({ effective: '700', set: '600', stored: '600' }))({}, 'inline');
		expect(state).toMatchObject({ fontWeight: '700', explicitFontWeight: '600', selectionFontWeight: '600' });
	});

	test('a weight that font-weight does not take is reported as empty', () => {
		const state = createStateProviderFilter(instance({ effective: '400; color: red', set: 'heavy', stored: '700px' }))({}, 'inline');
		expect(state).toMatchObject({ fontWeight: '', explicitFontWeight: '', selectionFontWeight: '' });
	});
});
