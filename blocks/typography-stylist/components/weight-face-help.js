/**
 * Typography Stylist Block - the Boldguard help text of a weight control
 * (#466), used by the sidebar Font Weight panel and the Quick Feature
 * Toggles, and of a Font Style control (getFontStyleHelp(), the sidebar
 * Font Style panel and the Quick Feature Toggles).
 *
 * A plain function, not a hook: the render functions that call it must not
 * call hooks (__tests__/render-functions-no-hooks.test.js). The inline
 * editor has a copy, getWeightFaceHelp() in
 * assets/js/inline-editor/feature-options.js, because each build calls __()
 * in its own bundle; assets/js/__tests__/weight-face-help.test.js holds the
 * two to the same text. getInheritedWeight() gives the weight the Quick
 * Feature Toggles check for "Inherit from block" (no copy: the inline
 * editor has no such option).
 */

import { __, sprintf } from '@wordpress/i18n';
import { getMissingWeightFallback, isBoldguardEnabled, isMissingItalic } from '../../../assets/js/font-weights.js';

/**
 * The help text of a Font Style control (Boldguard, #466): the sentence on
 * visual style and semantic emphasis; while Boldguard is on, a line that
 * says a font with no italic face shows the upright face, or, when italic
 * or oblique is chosen in a font known to have no italic face, the warning
 * followed by the emphasis sentence only (the visual-style sentence says
 * the font's italic face is used, which the warning contradicts). Copy of
 * getFontStyleHelp() in
 * assets/js/inline-editor/feature-options.js
 * (assets/js/__tests__/boldguard-italic.test.js).
 *
 * @param {number|string} fontId    The font the style applies to.
 * @param {Object}        fontIdMap Font ID -> { hasItalic }.
 * @param {*}             fontStyle The chosen style.
 * @param {Object}        data      typostData (boldguard).
 * @return {string} The text.
 */
export function getFontStyleHelp(fontId, fontIdMap, fontStyle, data) {
	const base = __('Visual style only. This uses the font’s italic face and does not add emphasis. To add semantic emphasis that screen readers can announce, use the editor’s Italic button instead.', 'typography-stylist');
	if (!isBoldguardEnabled(data)) {
		return base;
	}
	const font = fontId && fontIdMap ? fontIdMap[fontId] : null;
	if (font && isMissingItalic(fontStyle, font.hasItalic)) {
		return __('This font has no italic face. The page shows the upright face.', 'typography-stylist') + ' ' + __('To add semantic emphasis that screen readers can announce, use the editor’s Italic button instead.', 'typography-stylist');
	}
	return base + ' ' + __('While Boldguard is on, a font with no italic face shows the upright face.', 'typography-stylist');
}

/**
 * The weight that selected text set to "Inherit from block" renders at, for
 * the Boldguard check of the Quick Feature Toggles (#417).
 *
 * The block's fontWeight when it has one. A block with no weight of its own
 * (fontWeight '': every new block from the inserter, and a block after
 * "Remove all styling") renders at the weight the theme or a paragraph
 * style gives it, so the weight the block renders at is read instead
 * (readRenderedWeight, for example detectBlockComputedWeight() in
 * ../utils.js). Called only when there is no block weight. '' when that is
 * unknown or the reader throws: getWeightFaceHelp() then shows nothing.
 *
 * @param {*}        blockWeight        The block's fontWeight attribute.
 * @param {Function} readRenderedWeight Returns the rendered weight, or ''.
 * @return {string} The weight to check, or ''.
 */
export function getInheritedWeight(blockWeight, readRenderedWeight) {
	if (blockWeight) {
		return String(blockWeight);
	}
	if (typeof readRenderedWeight !== 'function') {
		return '';
	}
	try {
		return String(readRenderedWeight() || '');
	} catch (e) {
		return '';
	}
}

/**
 * The help text for a weight the font has no face for, or ''.
 *
 * '' when Boldguard is off, when there is no font or the font has no list
 * of weights, and when the font has the weight (getMissingWeightFallback()).
 *
 * @param {number|string} fontId    The font the weight applies to.
 * @param {Object}        fontIdMap Font ID -> { availableWeights }.
 * @param {*}             weight    The chosen weight.
 * @param {Object}        data      typostData (boldguard).
 * @return {string} The text, or ''.
 */
export default function getWeightFaceHelp(fontId, fontIdMap, weight, data) {
	if (!isBoldguardEnabled(data) || !fontId || !fontIdMap || !fontIdMap[fontId]) {
		return '';
	}
	const fallback = getMissingWeightFallback(weight, fontIdMap[fontId].availableWeights);
	if (!fallback) {
		return '';
	}
	return sprintf(
		/* translators: 1: the chosen font weight, for example 700; 2: the weight of the font that the page shows instead, for example 400 */
		__('This font has no %1$s weight. The page shows its nearest weight, %2$s.', 'typography-stylist'),
		String(weight).trim(),
		fallback
	);
}
