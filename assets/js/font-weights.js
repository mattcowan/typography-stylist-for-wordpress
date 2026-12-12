/**
 * Font weight helpers
 *
 * Shared by the inline editor (assets/js/block-editor.js, bundled with
 * browserify) and the Typography Stylist block (blocks/typography-stylist/,
 * bundled with wp-scripts; utils.js re-exports it). Until #357 the inline
 * editor kept its own copy as a class method.
 *
 * The weight option lists are not shared: the inline editor's labels are
 * translated, the block's ALL_WEIGHT_OPTIONS in utils.js are not.
 *
 * @since 2.4.0
 */

const { isFlagEnabled } = require('./inline-editor/sanitize.js');

/**
 * Whether Boldguard is on (#466), from typostData.
 *
 * PHP sends a real boolean (wp_localize_script() turns it into "1" or "").
 * The option is on by default, so a key that is not there (editor data
 * cached before the option existed) reads as on. Every other value is read
 * with isFlagEnabled(), so "0" and "false" are off.
 *
 * @param {Object} data typostData
 * @return {boolean} Whether Boldguard is on
 */
function isBoldguardEnabled(data) {
	if (!data || data.boldguard === undefined) return true;
	return isFlagEnabled(data.boldguard);
}

/**
 * Get the closest available weight to the given weight.
 * Used when switching fonts and the current weight isn't available.
 *
 * @param {string} currentWeight    The current weight value (e.g., '400').
 * @param {Array}  availableWeights Array of available weight strings (e.g., ['200', '700']).
 * @return {string} The closest available weight.
 */
function getClosestWeight(currentWeight, availableWeights) {
	if (!availableWeights || availableWeights.length === 0) return currentWeight;
	if (availableWeights.includes(currentWeight)) return currentWeight;

	const current = parseInt(currentWeight, 10);
	let closest = availableWeights[0];
	let minDiff = Math.abs(current - parseInt(closest, 10));

	for (const w of availableWeights) {
		const diff = Math.abs(current - parseInt(w, 10));
		if (diff < minDiff) {
			minDiff = diff;
			closest = w;
		}
	}
	return closest;
}

/**
 * A numeric weight string ('100' … '900') from a computed font-weight value,
 * or '' when there is none. Keywords map as detectBlockComputedWeight() in
 * utils.js maps them.
 *
 * @param {*} weight A computed font-weight ('700', 'bold', 700)
 * @return {string} The weight, or ''
 */
function normalizeRenderedWeight(weight) {
	if (weight === null || weight === undefined) return '';
	const value = String(weight).trim().toLowerCase();
	const keywords = { normal: '400', bold: '700', bolder: '700', lighter: '300' };
	if (keywords[value]) return keywords[value];
	return /^\d+$/.test(value) ? value : '';
}

/**
 * A weight for the editor state: the value itself when CSS font-weight
 * takes it, '' when it does not.
 *
 * Extensions read the weights of the typost_current_editor_state filter as
 * font-weight values (HOOKS.md). They come from block attributes and from
 * the data-fontweight of spans in the content, which can hold any text, so
 * both state providers (buildQftEditorState() in the block's qft-state.js,
 * createStateProviderFilter() in inline-editor/extension-bridge.js) report
 * them through this check. A browser ignores a font-weight it does not take,
 * so '' also matches what the text renders at.
 *
 * Valid: a number from 1 to 1000 (decimals too, as in CSS Fonts 4), or
 * normal, bold, bolder or lighter, in any case and with white space around
 * it. A valid value is returned as it is, with its type. undefined, null
 * and '' are returned as they are, so a state with no weight does not
 * change.
 *
 * @since 2.4.1
 * @param {*} weight A weight from a block attribute, a span or a style
 * @return {*} The weight, or ''
 */
function keepValidFontWeight(weight) {
	if (weight === undefined || weight === null || weight === '') return weight;
	if (typeof weight !== 'string' && typeof weight !== 'number') return '';
	const value = String(weight).trim().toLowerCase();
	if (/^(normal|bold|bolder|lighter)$/.test(value)) return weight;
	if (/^\d+(\.\d+)?$/.test(value)) {
		const number = parseFloat(value);
		if (number >= 1 && number <= 1000) return weight;
	}
	return '';
}

/**
 * The block weight after the author picks a font (#411 review).
 *
 * A block with no weight of its own (fontWeight '', after "Remove all
 * styling" or a conversion from an empty block) renders at the weight the
 * theme, a paragraph style or a parent gives it. getClosestWeight('', …)
 * cannot place '' (parseInt gives NaN) and returned the font's lightest
 * weight, so a theme-bold heading turned light. Here '' is placed at the
 * weight it renders at:
 *
 * - the font has that weight: '' stays, and the theme still decides;
 * - it does not: the closest weight the font has is written;
 * - the rendered weight is not known: '' stays. A guess would change the
 *   look; with '' the browser picks the nearest face of the font itself.
 *
 * Any other weight gets exactly what the pickers wrote before:
 * getClosestWeight(), and the only weight of a font with one weight.
 *
 * @param {string} currentWeight    The block's fontWeight
 * @param {Array}  availableWeights The new font's weights ([] or none: no change)
 * @param {*}      renderedWeight   The weight the block renders at now (computed)
 * @return {string} The fontWeight to store
 */
function resolveFontPickWeight(currentWeight, availableWeights, renderedWeight) {
	if (!availableWeights || availableWeights.length === 0) return currentWeight;
	if (currentWeight !== '') {
		if (availableWeights.length === 1) return availableWeights[0];
		return getClosestWeight(currentWeight, availableWeights);
	}
	const rendered = normalizeRenderedWeight(renderedWeight);
	if (!rendered || availableWeights.includes(rendered)) return '';
	return getClosestWeight(rendered, availableWeights);
}

/**
 * The face the browser uses for a weight the font has no face for
 * (Boldguard, #466).
 *
 * The weight controls warn when the chosen weight has no real face in the
 * chosen font, and name the weight the page shows instead. The answer is
 * '' (no warning) when:
 *
 * - the font has no list of weights ([] or none): the plugin cannot know;
 * - the weight is not a weight: '', 'inherit', 'bolder', 'lighter', null,
 *   text that is not a number;
 * - the font has the weight. A weight between hundreds is read as its
 *   nearest hundred (100 to 900), as derive_available_weights_from_faces()
 *   reads a face, and a variable font's range is stored as every hundred
 *   inside it, so a weight inside the range has a face.
 *
 * Otherwise it is the weight the browser picks, by the CSS Fonts 4 matching
 * rules (not only the closest number): for a weight above 500, heavier
 * faces first; below 400, lighter faces first; from 400 to 500, faces up
 * to 500 first, then lighter, then heavier.
 *
 * @param {*}     weight           The chosen weight ('700', 700, 'bold')
 * @param {Array} availableWeights The font's weights (['400', '700'])
 * @return {string} The weight the page shows, as the list writes it, or ''
 */
function getMissingWeightFallback(weight, availableWeights) {
	if (!Array.isArray(availableWeights) || availableWeights.length === 0) return '';
	if (typeof weight !== 'string' && typeof weight !== 'number') return '';
	const text = String(weight).trim().toLowerCase();
	const keywords = { normal: 400, bold: 700 };
	let desired;
	// Own keys only: 'constructor' and the like are on Object.prototype
	if (Object.prototype.hasOwnProperty.call(keywords, text)) {
		desired = keywords[text];
	} else if (/^\d+(\.\d+)?$/.test(text)) {
		desired = Math.min(1000, Math.max(1, parseFloat(text)));
	} else {
		return '';
	}

	const faces = [];
	availableWeights.forEach(function (entry) {
		const entryText = String(entry).trim();
		if (/^\d+(\.\d+)?$/.test(entryText)) faces.push({ value: parseFloat(entryText), label: String(entry) });
	});
	if (faces.length === 0) return '';

	const snapped = Math.min(900, Math.max(100, Math.round(desired / 100) * 100));
	if (faces.some(function (face) { return face.value === snapped; })) return '';

	const heavier = faces.filter(function (face) { return face.value >= desired; })
		.sort(function (a, b) { return a.value - b.value; });
	const lighter = faces.filter(function (face) { return face.value < desired; })
		.sort(function (a, b) { return b.value - a.value; });
	let order;
	if (desired > 500) {
		order = heavier.concat(lighter);
	} else if (desired < 400) {
		order = lighter.concat(heavier);
	} else {
		const upTo500 = heavier.filter(function (face) { return face.value <= 500; });
		const above500 = heavier.filter(function (face) { return face.value > 500; });
		order = upTo500.concat(lighter, above500);
	}
	return order[0].label;
}

/**
 * Whether the chosen font style asks for an italic face that the font is
 * known not to have (Boldguard, #466). Italic and oblique both count: with
 * no italic face, both show the upright face once font-synthesis-style is
 * none. Only a font known to have no italic face (hasItalic === false)
 * counts; unknown (null) gives no warning.
 *
 * @param {*}        fontStyle The chosen style ('italic', 'oblique', 'oblique 10deg')
 * @param {?boolean} hasItalic fontIdMap's hasItalic for the font
 * @return {boolean} Whether to warn
 */
function isMissingItalic(fontStyle, hasItalic) {
	if (hasItalic !== false || typeof fontStyle !== 'string') return false;
	return /^(italic|oblique)\b/.test(fontStyle.trim().toLowerCase());
}

module.exports = {
	getClosestWeight: getClosestWeight,
	isMissingItalic: isMissingItalic,
	getMissingWeightFallback: getMissingWeightFallback,
	isBoldguardEnabled: isBoldguardEnabled,
	keepValidFontWeight: keepValidFontWeight,
	normalizeRenderedWeight: normalizeRenderedWeight,
	resolveFontPickWeight: resolveFontPickWeight
};
