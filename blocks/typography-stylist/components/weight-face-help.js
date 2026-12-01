/**
 * Typography Stylist Block - the Boldguard help text of a weight control
 * (#466), used by the sidebar Font Weight panel and the Quick Feature
 * Toggles.
 *
 * A plain function, not a hook: the render functions that call it must not
 * call hooks (__tests__/render-functions-no-hooks.test.js). The inline
 * editor has a copy, getWeightFaceHelp() in
 * assets/js/inline-editor/feature-options.js, because each build calls __()
 * in its own bundle; assets/js/__tests__/weight-face-help.test.js holds the
 * two to the same text.
 */

import { __, sprintf } from '@wordpress/i18n';
import { getMissingWeightFallback, isBoldguardEnabled } from '../../../assets/js/font-weights.js';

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
