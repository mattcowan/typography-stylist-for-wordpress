/**
 * qft-state.js: the Quick Feature Toggles state helpers, moved out of
 * utils.js (part of #381). utils.js re-exports them, so its callers do not
 * change. The behavior of each helper is tested in the files that test it
 * through utils.js (toolbar-extensions, explicit-font-state,
 * selection-font-weight, selection-style-state, resolveQftApplyRange,
 * resolveQftInsertionRange); this file tests the module and the weights.
 */

import * as qftState from '../qft-state';
import * as utils from '../utils';
import { buildQftEditorState } from '../qft-state';

describe('qft-state.js', () => {
	test('utils.js exports the same functions', () => {
		const names = ['resolveQftInsertionRange', 'resolveQftApplyRange', 'resolveBlockSelectionRange', 'resolveSelectionFontWeights', 'buildQftEditorState'];
		names.forEach((name) => {
			expect(typeof qftState[name]).toBe('function');
			expect(utils[name]).toBe(qftState[name]);
		});
	});
});

describe('buildQftEditorState reports valid weights only', () => {
	test('valid weights pass through unchanged', () => {
		const state = buildQftEditorState({ fontWeight: '600', selectionRenderedFontWeight: '700', selectionStoredFontWeight: '700' });
		expect(state.fontWeight).toBe('700');
		expect(state.explicitFontWeight).toBe('700');
		expect(state.selectionFontWeight).toBe('700');
		expect(state.block.explicitFontWeight).toBe('600');
	});

	test('a block weight that font-weight does not take is reported as empty', () => {
		const state = buildQftEditorState({ fontWeight: '400; color: red' });
		expect(state.fontWeight).toBe('');
		expect(state.explicitFontWeight).toBe('');
		expect(state.selectionFontWeight).toBe('');
		expect(state.block.explicitFontWeight).toBe('');
	});

	test('a span weight that font-weight does not take gives the block weight, which the text renders at', () => {
		const state = buildQftEditorState({ fontWeight: '300', selectionRenderedFontWeight: 'heavy', selectionStoredFontWeight: 'heavy', selectionStyleFontWeight: null });
		expect(state.fontWeight).toBe('300');
		expect(state.explicitFontWeight).toBe('300');
		expect(state.selectionFontWeight).toBe('');
	});

	test('a paragraph style weight that font-weight does not take is not reported', () => {
		const state = buildQftEditorState({ fontWeight: '300', selectionStyleFontWeight: '700px' });
		expect(state.explicitFontWeight).toBe('300');
	});

	test('the selected text reports only a valid weight', () => {
		const content = '<span class="typost-styled" data-fontweight="heavy" style="font-weight: heavy">Bold</span> text';
		const state = buildQftEditorState({ fontWeight: '400', content, selectionRange: { start: 0, end: 4 }, paragraphStyles: [] });
		expect(state.hasSelection).toBe(true);
		expect(state.selection.fontWeight).toBe('');
		expect(state.selection.explicitFontWeight).toBe('');

		const valid = buildQftEditorState({ fontWeight: '400', content: content.replace(/heavy/g, '800'), selectionRange: { start: 0, end: 4 }, paragraphStyles: [] });
		expect(valid.selection.fontWeight).toBe('800');
	});

	test('a block with no weight keeps its empty weight (#417)', () => {
		const state = buildQftEditorState({ fontWeight: '' });
		expect(state.fontWeight).toBe('');
		expect(state.explicitFontWeight).toBe('');
		expect(state.block.explicitFontWeight).toBe('');
	});
});
