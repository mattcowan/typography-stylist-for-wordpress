/**
 * Content that names a deleted paragraph style, which another style
 * replaces (#203): the block reports and renders the replacement, and
 * nothing rewrites the content. The rule itself (styleRefs(),
 * findStyleByRef()) is tested in paragraph-styles/__tests__/style-refs.test.js.
 */

import { findParagraphStyleByClass, isOrphanStyleClass, findCoveringParagraphStyleId, detachParagraphStyleFromSelection, buildQftEditorState } from '../utils';
import createParagraphStyleActions from '../qft/paragraph-style-actions';
import createModalActions from '../qft/modal-actions';
import { resolveSpanFontSizeUnit } from '../../../assets/js/font-size-units.js';

// Not installed (the editor provides it as wp.richText); the toolbar launch reads only the selected text
jest.mock('@wordpress/rich-text', () => ({ create: () => ({}), slice: () => ({}), getTextContent: () => 'styled' }), { virtual: true });

const styles = [
	{ id: 4, name: 'New', aliases: ['3', 'ps_1709000000_9'], properties: { fontId: 40, fontWeight: '600', fontSize: '32', fontSizeUnit: 'rem' } },
	{ id: 9, name: 'Migrated', legacyId: 'ps_1709312345_123', properties: { fontId: 2, fontWeight: '300' } },
];
const html = 'Some <span class="typost-styled" data-style-id="3">styled</span> text';

describe('the class of a deleted style', () => {
	test('finds the replacement, so the block does not clear it as an orphan', () => {
		['typost-ps-3', 'typost-ps-ps_1709000000_9'].forEach((styleClass) => {
			expect(findParagraphStyleByClass(styleClass, styles).name).toBe('New');
			expect(isOrphanStyleClass(styleClass, styles)).toBe(false);
		});
		// Deleted with no replacement: an orphan, as before
		expect(findParagraphStyleByClass('typost-ps-5', styles)).toBeNull();
		expect(isOrphanStyleClass('typost-ps-5', styles)).toBe(true);
	});

	test('the editor state reports the replacement', () => {
		expect(buildQftEditorState({ styleClass: 'typost-ps-3', paragraphStyles: styles }).paragraphStyleId).toBe(4);
		expect(buildQftEditorState({ styleClass: 'typost-ps-ps_1709000000_9', paragraphStyles: styles }).paragraphStyleId).toBe(4);
		expect(buildQftEditorState({ styleClass: 'typost-ps-ps_1709312345_123', paragraphStyles: styles }).paragraphStyleId).toBe(9);
	});

	test('a class that names no known style reports its number, as before', () => {
		expect(buildQftEditorState({ styleClass: 'typost-ps-5', paragraphStyles: styles }).paragraphStyleId).toBe(5);
		expect(buildQftEditorState({ styleClass: 'typost-ps-3' }).paragraphStyleId).toBe(3);
		expect(buildQftEditorState({ styleClass: 'my-class', paragraphStyles: styles }).paragraphStyleId).toBe(0);
		expect(buildQftEditorState({ paragraphStyles: styles }).paragraphStyleId).toBe(0);
	});
});

describe('a span of a deleted style', () => {
	test('is covered by the replacement', () => {
		expect(findCoveringParagraphStyleId(html, 5, 11, styles)).toBe(4);
		expect(findCoveringParagraphStyleId(html.replace('"3"', '"ps_1709000000_9"'), 5, 11, styles)).toBe(4);
		// No list, or no such style: the number on the span
		expect(findCoveringParagraphStyleId(html, 5, 11)).toBe(3);
		expect(findCoveringParagraphStyleId(html.replace('"3"', '"5"'), 5, 11, styles)).toBe(5);
	});

	test('the editor state reports the replacement for the selection', () => {
		const state = buildQftEditorState({ content: html, selectionRange: { start: 5, end: 11 }, paragraphStyles: styles });
		expect(state.selectionParagraphStyleId).toBe(4);
	});

	test('a toolbar button of the block gets the replacement as the style of the selection', () => {
		window.typostData = { paragraphStyles: styles };
		const onClick = jest.fn();
		createModalActions({
			clientId: 'a',
			content: html,
			selectionStart: { clientId: 'a', attributeKey: 'content', offset: 5 },
			selectionEnd: { clientId: 'a', attributeKey: 'content', offset: 11 },
			qftStateRef: { current: { content: html } },
			setCapturedSelection: jest.fn(),
		}).handleExtensionToolbarClick({ onClick });
		delete window.typostData;
		const context = onClick.mock.calls[0][0];
		expect(context.capturedSelection).toMatchObject({ start: 5, end: 11 });
		expect(context.state.selectionParagraphStyleId).toBe(4);
	});

	test('Detach writes the values of the replacement, which the text showed', () => {
		const result = detachParagraphStyleFromSelection(html, 5, 11, styles);
		expect(result.success).toBe(true);
		expect(result.content).toContain('data-font-id="40"');
		expect(result.content).not.toContain('data-style-id');
	});

	test('picking the replacement on it writes nothing: the text already shows it', () => {
		window.typostData = { paragraphStyles: styles };
		const setAttributes = jest.fn();
		const { applyInlineParagraphStyle } = createParagraphStyleActions({
			capturedSelection: { start: 5, end: 11, text: 'styled', length: 6 },
			content: html,
			originalContentRef: { current: null },
			resolvedApplyRange: { start: 5, end: 11 },
			setAttributes,
		});
		expect(applyInlineParagraphStyle(4)).toBe(true);
		expect(setAttributes).not.toHaveBeenCalled();
		// Another style is written
		expect(applyInlineParagraphStyle(9)).toBe(true);
		expect(setAttributes.mock.calls[0][0].content).toContain('data-style-id="9"');
		delete window.typostData;
	});

	test('a span that leaves the style takes the size unit of the replacement', () => {
		expect(resolveSpanFontSizeUnit({ sizeChanged: false, styleId: '3', styles })).toBe('rem');
		// A deleted style with no replacement: px, as before
		expect(resolveSpanFontSizeUnit({ sizeChanged: false, styleId: '5', styles })).toBe('px');
	});
});
