/**
 * Typography Stylist Block - a core block made from this block gets no
 * font size slug from it (#423).
 *
 * The block's `to` transforms (index.js) build a core Heading or Paragraph
 * with the text (and the level) only. WordPress then runs its
 * `blocks.switchToBlockType.transformedBlock` filters on the result, and
 * core/font-size/addTransforms copies the source's `fontSize` attribute to a
 * destination that supports a font size (transformStyles() in
 * packages/block-editor/src/hooks/utils.js; read in WordPress 7.1.5). In a
 * core block `fontSize` is the slug of a theme font size, written as the
 * class `has-<slug>-font-size`. This block's `fontSize` is not a slug
 * ('inherit', 'responsive', 'fit' or a number such as '48'), so the copy
 * gave the core block a class that no theme size has, kept in its saved
 * markup.
 *
 * This filter runs after WordPress's (priority 20) and removes the copied
 * value. It removes `fontSize` only when it is the source's own value, so a
 * font size that another filter sets is kept. The size does not go to the
 * core block in another form: the block's other settings (font, weight,
 * letter spacing) do not go either.
 *
 * WordPress passes the filters the `blocks` argument of switchToBlockType()
 * as it was given: an array from the block switcher, but a single block
 * object from code that passes one. Both are read here, and the source of
 * each result is found as core's transformStyles() finds it.
 */

const SOURCE_BLOCK = 'typost/block';

/**
 * Filter callback for `blocks.switchToBlockType.transformedBlock`.
 *
 * @param {Object}       result  The transformed block
 * @param {Object|Array} source  The source block or blocks
 * @param {number}       index   Index of result in results
 * @param {Array}        results Every transformed block
 * @return {Object} The block, without a font size copied from this block
 */
export function dropCopiedFontSize(result, source, index, results) {
	if (!result || !result.attributes || result.name === SOURCE_BLOCK) {
		return result;
	}
	if (!Object.prototype.hasOwnProperty.call(result.attributes, 'fontSize')) {
		return result;
	}
	const sources = Array.isArray(source) ? source : [source];
	// The source of this result, as core's transformStyles() picks it: the
	// block at the same index when several blocks became several blocks,
	// else the first.
	const from = Array.isArray(results) && results.length > 1 && sources.length > 1
		? sources[index]
		: sources[0];
	if (!from || from.name !== SOURCE_BLOCK || !from.attributes) {
		return result;
	}
	if (result.attributes.fontSize !== from.attributes.fontSize) {
		return result;
	}
	const { fontSize, ...attributes } = result.attributes;
	return { ...result, attributes };
}

export default dropCopiedFontSize;
