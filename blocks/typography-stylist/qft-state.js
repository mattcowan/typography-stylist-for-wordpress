/**
 * Typography Stylist Block - the Quick Feature Toggles state: the range an
 * insert or an apply uses, the weights of the selected text, and the editor
 * state that the typost_current_editor_state filter answers with.
 *
 * The state reports only weights that CSS font-weight takes (2.4.1, see
 * keepValidFontWeight() in assets/js/font-weights.js).
 *
 * Moved out of utils.js (part of #381). utils.js re-exports every name, so
 * callers still import them from utils.js. The paragraph style and hang
 * helpers below still live in utils.js: the import is circular until #381
 * moves them too, which is safe because this module runs nothing when it
 * loads.
 */

import { normalizeTextCase } from '../../assets/js/text-case.js';
import { keepValidFontWeight } from '../../assets/js/font-weights.js';
import { normalizeHang, findCoveringParagraphStyleId, findParagraphStyleByClass, resolveSelectionStyleState } from './utils';

/**
 * Resolve the target text range for content insertion in the Typography Stylist
 * block (Quick Feature Toggles context).
 *
 * Priority order:
 * 1. capturedSelection — offsets captured before the QFT modal stole focus
 * 2. Block editor selection — when it belongs to this block
 * 3. End of content — degraded fallback (append)
 *
 * Offsets are clamped to [0, textLength] and normalized so start <= end.
 *
 * @param {Object|null} capturedSelection - {start, end} captured at modal open, or null
 * @param {Object|null} selectionStart - Block editor selection start {clientId, offset}
 * @param {Object|null} selectionEnd - Block editor selection end {clientId, offset}
 * @param {string} clientId - This block's client ID
 * @param {number} textLength - Plain text length of the block content
 * @return {{start: number, end: number}} Insertion range
 */
export function resolveQftInsertionRange(capturedSelection, selectionStart, selectionEnd, clientId, textLength) {
	const clamp = (n) => Math.max(0, Math.min(typeof n === 'number' && isFinite(n) ? n : 0, textLength));

	let start = null;
	let end = null;

	if (capturedSelection && Number.isFinite(capturedSelection.start) && Number.isFinite(capturedSelection.end)) {
		start = capturedSelection.start;
		end = capturedSelection.end;
	} else if (
		selectionStart && selectionEnd &&
		selectionStart.clientId === clientId &&
		selectionEnd.clientId === clientId
	) {
		start = selectionStart.offset || 0;
		end = selectionEnd.offset || 0;
	} else {
		start = textLength;
		end = textLength;
	}

	start = clamp(start);
	end = clamp(end);
	if (start > end) {
		const tmp = start;
		start = end;
		end = tmp;
	}

	return { start, end };
}

/**
 * Resolve the target text range for APPLYING styling in the Typography
 * Stylist block's Quick Feature Toggles.
 *
 * Deliberately a sibling of resolveQftInsertionRange, not a generalization:
 * insertion prefers the captured selection and degrades to append; applying
 * prefers the LIVE selection (the author may have re-selected while the
 * popover is open) and degrades to null (block-level/no-op is then the
 * caller's explicit decision, never an accident of lost focus).
 *
 * Priority order:
 * 1. Live block-editor selection in this block with an expanded range
 * 2. capturedSelection — offsets captured when the QFT popover opened,
 *    surviving the focus loss that collapses the live selection
 * 3. Live collapsed selection (caret) in this block — preserves the
 *    caret-based update-in-place behaviors
 * 4. null — no usable selection information
 *
 * @since 2.2.0
 * @param {Object|null} selectionStart - Block editor selection start {clientId, offset}
 * @param {Object|null} selectionEnd - Block editor selection end {clientId, offset}
 * @param {string} clientId - This block's client ID
 * @param {Object|null} capturedSelection - {start, end} captured at popover open, or null
 * @return {{start: number, end: number}|null} Apply range, or null
 */
export function resolveQftApplyRange(selectionStart, selectionEnd, clientId, capturedSelection) {
	const liveInBlock = selectionStart && selectionEnd &&
		selectionStart.clientId === clientId &&
		selectionEnd.clientId === clientId;
	const liveStart = liveInBlock ? (selectionStart.offset || 0) : null;
	const liveEnd = liveInBlock ? (selectionEnd.offset || 0) : null;

	if (liveInBlock && liveStart !== liveEnd) {
		return liveStart <= liveEnd
			? { start: liveStart, end: liveEnd }
			: { start: liveEnd, end: liveStart };
	}

	if (capturedSelection &&
		Number.isFinite(capturedSelection.start) && Number.isFinite(capturedSelection.end) &&
		capturedSelection.start !== capturedSelection.end) {
		return capturedSelection.start <= capturedSelection.end
			? { start: capturedSelection.start, end: capturedSelection.end }
			: { start: capturedSelection.end, end: capturedSelection.start };
	}

	if (liveInBlock) {
		return { start: liveStart, end: liveEnd };
	}

	return null;
}

/**
 * Resolve an expanded selection range inside this block from the block
 * editor's selectionStart/selectionEnd.
 *
 * Both ends must belong to this block: a selection that starts here and ends
 * in a sibling block is not a range this block may act on. A collapsed caret
 * returns null — callers that want the caret use resolveQftApplyRange().
 * Reversed offsets (selecting right-to-left) are normalized.
 *
 * @since 2.3.0
 * @param {Object|null} selectionStart - Block editor selection start {clientId, offset}
 * @param {Object|null} selectionEnd - Block editor selection end {clientId, offset}
 * @param {string} clientId - This block's client ID
 * @return {{start: number, end: number}|null} Normalized range, or null when there is no selection in this block
 */
export function resolveBlockSelectionRange(selectionStart, selectionEnd, clientId) {
	if (!selectionStart || !selectionEnd) {
		return null;
	}
	if (selectionStart.clientId !== clientId || selectionEnd.clientId !== clientId) {
		return null;
	}
	const start = selectionStart.offset || 0;
	const end = selectionEnd.offset || 0;
	if (start === end) {
		return null;
	}
	return start < end ? { start, end } : { start: end, end: start };
}

/**
 * The two weights the block reports for the selected text (#254).
 *
 * - rendered: the weight the text shows at. A paragraph style span closer
 *   to the selection than any rendering weight span sets it with its CSS
 *   class — unless the text is in a <strong>/<b> inside that style span,
 *   which renders bold ('700', the keyword convention). Then a stored
 *   weight, then semantic bold (<strong>/<b>, detected by the caller only
 *   when neither is set).
 * - stored: a data-fontweight on the selected text that renders (see
 *   resolveSpanStoredFontWeight). A weight from a style, <strong>, the block
 *   or the theme is inherited, not stored, so consumers that write a span
 *   into the selection do not copy it.
 *
 * @since 2.3.2
 * @param {Object|null} inlineStyles parseInlineStylesAtCursor() result
 * @param {string|null} strongBold   detectStrongBoldAtRange() result
 * @return {{rendered: (string|null), stored: (string|null)}} Weights, null when none
 */
export function resolveSelectionFontWeights(inlineStyles, strongBold) {
	const styleWeight = (inlineStyles && inlineStyles.styleFontWeight) || null;
	const stored = styleWeight ? null : ((inlineStyles && inlineStyles.storedFontWeight) || null);
	const styleRendered = styleWeight && inlineStyles.boldInsideStyleSpan ? '700' : styleWeight;
	return {
		rendered: styleRendered || stored || strongBold || null,
		stored
	};
}

/**
 * Build the shared editor-state object that the `typost_current_editor_state`
 * filter answers with for the 'qft' editor.
 *
 * Extracted so the state provider and the extension toolbar buttons (which
 * hand extensions a state snapshot directly, without going through the
 * filter) can never drift apart.
 *
 * @since 2.3.0
 * @param {Object} s - Raw block state (the qftStateRef payload in edit.js)
 * @return {Object} Editor state for extensions
 */
export function buildQftEditorState(s) {
	const source = s || {};
	// Prefer the font of the inline span at the cursor (stored as a string
	// data-font-id) over the block-level font, so consumers like the Glyphs
	// panel reflect the actually-selected font. With neither set, fall back to
	// the font the block inherits from the theme — text with no plugin font is
	// still rendering in something, and reporting 0 leaves consumers to guess.
	const explicitFontId = source.inlineFontId
		? parseInt(source.inlineFontId, 10)
		: (source.fontId || 0);
	const activeFontId = explicitFontId || source.inheritedFontId || 0;
	// An expanded range the Quick Feature Toggles apply to (#303)
	const range = source.selectionRange;
	const hasSelection = !!(range && range.end > range.start);
	const styles = source.paragraphStyles ||
		(typeof window !== 'undefined' && window.typostData ? window.typostData.paragraphStyles : null);
	// The style that renders the block: the class of a deleted style gives
	// the id of the style that replaces it (#203). With no such style, the
	// number in the class.
	const styleIdMatch = source.styleClass ? String(source.styleClass).match(/typost-ps-(\d+)/) : null;
	const blockStyle = findParagraphStyleByClass(source.styleClass, styles) || { id: styleIdMatch ? styleIdMatch[1] : 0 };
	let selectionStyleId = parseInt(source.selectionStyleId, 10) || 0;
	if (source.selectionStyleId === undefined && hasSelection) {
		selectionStyleId = findCoveringParagraphStyleId(source.content, range.start, range.end, styles);
	}
	// Every weight goes through keepValidFontWeight() (font-weights.js):
	// extensions read them as font-weight values, and an attribute or a
	// span's data-fontweight can hold any text. A span weight that is not
	// valid gives the block weight below, which the text renders at, because
	// the browser ignores the span's.
	const blockWeight = keepValidFontWeight(source.fontWeight);
	const renderedWeight = keepValidFontWeight(source.selectionRenderedFontWeight);
	const storedWeight = keepValidFontWeight(source.selectionStoredFontWeight);
	const styleWeight = keepValidFontWeight(source.selectionStyleFontWeight);
	const selection = hasSelection ? resolveSelectionStyleState(source.content, range.start, range.end, styles) : null;
	if (selection) {
		['fontWeight', 'explicitFontWeight'].forEach((key) => {
			if (Object.prototype.hasOwnProperty.call(selection, key)) {
				selection[key] = keepValidFontWeight(selection[key]);
			}
		});
	}

	return {
		editorType: 'qft',
		fontId: activeFontId,
		// Only a font set on the text: the span's or the block's, never the
		// theme's (#278). Persisting consumers (paragraph style capture/diff,
		// Detach) read this one, so they do not write the theme's font into
		// content or styles.
		explicitFontId,
		// Effective style at the selection wins over the block attribute
		fontStyle: source.inlineFontStyle || source.fontStyle || '',
		// Explicit only — a data-fontstyle span or the block attribute, never
		// the <em>/<i> derivation that fontStyle folds in. Persisting consumers
		// (paragraph style capture/diff) read this: semantic emphasis renders
		// italic on its own and a style's CSS could neither reproduce it
		// elsewhere nor reset it, so it must not be captured as if chosen.
		explicitFontStyle: source.inlineExplicitFontStyle || source.fontStyle || '',
		// Likewise the weight: the selection may sit inside a span that sets
		// one (or inside a nested span inheriting it from an ancestor, which
		// parseInlineStylesAtCursor resolves). Reporting the block attribute
		// there tells consumers the wrong weight — the Glyphs panel drew its
		// cells in it and inserted glyphs at it, so a glyph placed in a bold
		// run came out lighter than the text around it. A paragraph style on
		// the selected text counts too (#254).
		fontWeight: renderedWeight || blockWeight,
		// The weight set on the text: the paragraph style span's, a stored
		// span weight, else the block attribute. Never <strong> bold, which
		// renders on its own like <em> italic (#278). Persisting consumers
		// read this one.
		explicitFontWeight: String(styleWeight || storedWeight || blockWeight || ''),
		// The weight stored on the selected text itself (a data-fontweight
		// span not overridden by a closer paragraph style), '' when the text
		// inherits its weight from a style, <strong>, the block or the theme.
		// Consumers that write a span into the selection (the Glyphs panel)
		// write only this one: an inherited weight written inline would
		// override the style's class and stay behind when the style or the
		// block weight changes later (#254).
		selectionFontWeight: storedWeight ? String(storedWeight) : '',
		fontSize: source.fontSize,
		fontSizeMin: source.fontSizeMin,
		fontSizePreferred: source.fontSizePreferred,
		fontSizeMax: source.fontSizeMax,
		fitMaxSize: source.fitMaxSize || 0,
		letterSpacing: source.letterSpacing,
		lineHeight: source.lineHeight,
		features: source.features,
		paragraphStyleId: parseInt(blockStyle.id, 10) || 0,
		// Style on the selected text itself (a data-style-id span), as
		// opposed to the block-level style above. Consumers that apply to a
		// selection (the toolbar style browser, the Quick Feature Toggles'
		// Paragraph Style panel) read this one, so they do not report the
		// block's style as "active" for text that carries none.
		selectionParagraphStyleId: selectionStyleId,
		// Text is selected in this block (#303). The Paragraph Style panel
		// in the Quick Feature Toggles then works on the selection: it
		// captures and diffs `selection` (the values set on the selected
		// text, resolveSelectionStyleState) and applies with applyTo
		// 'selection'. The other keys keep their meaning.
		hasSelection,
		selection,
		// The block's own font, weight and font style, for the panels that
		// work on the whole block. The explicit keys above take them from
		// the selected text first, so the Inspector's panel showed
		// "(modified)" for a selected word with its own weight, and its
		// Save stored that weight for the whole block.
		block: {
			explicitFontId: source.fontId || 0,
			explicitFontWeight: String(blockWeight || ''),
			explicitFontStyle: source.fontStyle || ''
		},
		fontVariationSettings: source.fontVariationSettings || '',
		// Hanging initial (#242), block-level only: ::first-letter cannot
		// reach an inline span, so the inline editor never reports this key
		// and the Paragraph Styles diff skips it when absent.
		initialHang: normalizeHang(source.initialHang),
		// Case (#214): the block attribute. The case of the selected text
		// (#309) is in `selection`, which the Paragraph Style panel reads
		// when text is selected; the panels for the whole block read this.
		textCase: normalizeTextCase(source.textCase),
		fakeSmallCaps: source.fakeSmallCaps !== false,
		layeredConfigId: source.layeredConfigId || 0,
		animationConfigId: source.animationConfigId || 0,
		content: source.content || '',
		tagName: source.tagName || 'h2'
	};
}
