/**
 * Paragraph style references
 *
 * Content names a paragraph style by a reference: `typost-ps-{ref}` in a
 * class, or `data-style-id="{ref}"` on a span. A style answers to its ID, to
 * the legacy ID it had before the IDs were numbers (`ps_1709…`), and since
 * 2.5.0 (#203) to the references of the deleted styles it replaces. The
 * server sends those as the style's `aliases`.
 *
 * Shared by the inline editor (assets/js/block-editor.js, bundled with
 * browserify) and the Typography Stylist block (blocks/typography-stylist/,
 * bundled with wp-scripts). Code that compares a reference in content with a
 * style must use these functions, never `style.id === ref`.
 *
 * Twins: style_refs_of() in paragraph-styles.php, styleRefs() and
 * findStyleByRef() in ps-utils.js, styleAnswersTo() in editor-font-kits.js
 * (docs/twins.md, row 66).
 *
 * @since 2.5.0
 */

/**
 * Every reference a style answers to: its ID, its legacy ID, then the
 * references of the deleted styles it replaces.
 *
 * @param {?Object} style Stored style ({id, legacyId?, aliases?})
 * @return {string[]} References, empty for no style
 */
function styleRefs(style) {
	if (!style || style.id === undefined || style.id === null) {
		return [];
	}
	var refs = [String(style.id)];
	if (style.legacyId) {
		refs.push(String(style.legacyId));
	}
	return refs.concat((Array.isArray(style.aliases) ? style.aliases : []).map(String));
}

/**
 * The style that a reference names.
 *
 * A style's own ID or legacy ID wins over another style's alias: the server
 * keeps the two apart, but a list that was loaded before the style was
 * deleted in another window can hold both.
 *
 * @param {Array}         styles Stored styles (typostData.paragraphStyles)
 * @param {number|string} ref    Reference, as in data-style-id
 * @return {Object|null} The style, or null
 */
function findStyleByRef(styles, ref) {
	if (!Array.isArray(styles) || ref === undefined || ref === null || ref === '') {
		return null;
	}
	var key = String(ref);
	var byAlias = null;
	for (var i = 0; i < styles.length; i++) {
		var index = styleRefs(styles[i]).indexOf(key);
		if (index === -1) {
			continue;
		}
		if (index === 0 || String(styles[i].legacyId) === key) {
			return styles[i];
		}
		byAlias = byAlias || styles[i];
	}
	return byAlias;
}

/**
 * The ID of the style that a reference names, for the editor state that
 * extensions read. A reference that names no known style comes back
 * unchanged.
 *
 * @param {Array}         styles Stored styles
 * @param {number|string} ref    Reference; 0 or '' for no style
 * @return {number|string} Style ID, or the reference
 */
function resolveStyleId(styles, ref) {
	var style = findStyleByRef(styles, ref);
	return style ? style.id : ref;
}

module.exports = {
	styleRefs: styleRefs,
	findStyleByRef: findStyleByRef,
	resolveStyleId: resolveStyleId
};
