/**
 * Font size units (#233)
 *
 * Pure helpers that write a px size, as authors enter it, in the unit the
 * content uses. New content writes rem (the px value divided by 16), so it
 * follows the reader's default font size setting; content saved before rem
 * existed keeps px and renders exactly as before.
 *
 * Shared by the inline editor (assets/js/block-editor.js, bundled with
 * browserify) and the Typography Stylist block (blocks/typography-stylist/,
 * bundled with wp-scripts). Jest tests import this module directly.
 *
 * The Paragraph Styles CSS generators (paragraph-styles.php and its JS twin
 * in ps-utils.js) apply the same px ÷ 16 conversion and the same six-decimal
 * rounding, so a style and a block with the same size write the same value.
 *
 * @since 2.3.2
 */

var FONT_SIZE_UNIT_PX = 'px';
var FONT_SIZE_UNIT_REM = 'rem';

// Viewport breakpoints for responsive font sizing, as in save.js
var RESPONSIVE_FONT_MIN_VIEWPORT = 320;
var RESPONSIVE_FONT_MAX_VIEWPORT = 1920;

/**
 * The unit a block or style writes its sizes in.
 *
 * Only an explicit 'rem' writes rem. A missing unit is px: the block's
 * deprecations set 'px' on blocks saved before the attribute existed, and
 * paragraph styles saved before it have no unit at all, so "missing"
 * always means older content that must render as it did.
 *
 * @param {*} unit Stored unit (block attribute or style property)
 * @return {string} 'rem' or 'px'
 */
function resolveFontSizeUnit(unit) {
	return unit === FONT_SIZE_UNIT_REM ? FONT_SIZE_UNIT_REM : FONT_SIZE_UNIT_PX;
}

/**
 * The unit new content writes its sizes in (#248).
 *
 * rem by default (#233). The Options setting "Write new font sizes in px"
 * (option typost_new_font_sizes_px, localized as typostData.newFontSizeUnit)
 * switches new content to px for themes that change the root font size
 * (html { font-size: 62.5% } would render 1.5rem at 15px). Only new content
 * follows it: a block stores its unit when it is inserted, a style stores
 * it when it is saved, and a span's declaration carries it, so content
 * saved under either setting keeps its unit when the setting changes.
 *
 * @param {Object} [data] Editor data; defaults to window.typostData
 * @return {string} 'rem' or 'px'
 */
function getNewFontSizeUnit(data) {
	var source = data;
	if (source === undefined && typeof window !== 'undefined') {
		source = window.typostData;
	}
	return source && source.newFontSizeUnit === FONT_SIZE_UNIT_PX ? FONT_SIZE_UNIT_PX : FONT_SIZE_UNIT_REM;
}

/**
 * The inserter variation that makes a new block store the site's unit (#248).
 *
 * block.json's fontSizeUnit default ('rem') also decides how saved blocks
 * parse: a block saved under the rem setting stores no unit, so the default
 * cannot follow the setting without breaking it. A new block must store the
 * unit when it is inserted instead. Core's inserter replaces a block's own
 * item with its isDefault variation and inserts it with the variation's
 * attributes (getInserterItems / getItemFromVariation in
 * @wordpress/block-editor), so the inserter, the slash inserter and drag
 * from the inserter all create the block with fontSizeUnit 'px'. Title,
 * icon and description are left out, so the item keeps the block's own.
 *
 * Nothing is registered for rem: the block's default already is rem.
 *
 * @param {string} unit The new-content unit (getNewFontSizeUnit)
 * @return {Object|null} Variation for registerBlockVariation(), or null
 */
function buildNewBlockUnitVariation(unit) {
	if (unit !== FONT_SIZE_UNIT_PX) {
		return null;
	}
	return {
		name: 'typost-new-font-size-unit',
		isDefault: true,
		scope: ['inserter'],
		attributes: { fontSizeUnit: FONT_SIZE_UNIT_PX }
	};
}

/**
 * Convert a px size to rem, rounded to six decimals.
 *
 * Whole and one- or two-decimal px values divide by 16 exactly, so the
 * rounding only matters for longer input. The decimal point is shifted
 * textually, as normalizeHang() does, so a half step rounds up the way
 * PHP's round() does in the paragraph style generator.
 *
 * Below 0.0001rem gives 0, as Typost_Paragraph_Styles::px_to_rem() does:
 * PHP prints smaller floats in exponent form (1.0E-5) and String() does so
 * below 1e-6, which the textual shift cannot read.
 *
 * @param {number|string} px Size in px
 * @return {number} Size in rem, 0 for non-numeric or tiny input
 */
function pxToRem(px) {
	var rem = Number(px) / 16;
	if (!isFinite(rem) || Math.abs(rem) < 0.0001) {
		return 0;
	}
	return Number(Math.round(Number(rem + 'e6')) + 'e-6');
}

/**
 * Write one px size as a CSS length in the given unit.
 *
 * @param {number|string} px   Size in px
 * @param {string}        unit 'px' or 'rem' (see resolveFontSizeUnit)
 * @return {string} '24px' or '1.5rem'
 */
function formatFontSizeLength(px, unit) {
	if (resolveFontSizeUnit(unit) === FONT_SIZE_UNIT_REM) {
		return pxToRem(px) + 'rem';
	}
	return px + 'px';
}

/**
 * The vw slope of a responsive size, limited so the size doubles with zoom
 * (#234).
 *
 * The responsive size is clamp(min, pref + slope, max): the preferred size
 * plus a vw term. Browser zoom narrows the viewport in CSS px, so the vw
 * term shrinks as the zoom goes up. At zoom z in a window W px wide the
 * reader sees z × size(W / z). WCAG 1.4.4 asks for 200% text size, and for
 * fluid type that is read as 2× by 500% zoom (the browser maximum; no size
 * that grows with the viewport doubles at 200%). Because the preferred size
 * is a rem constant, z × size(W / z) only grows with z, so checking 500% is
 * enough.
 *
 * With a = pref, m = min, M = max (px) and slope b (px per px of window):
 * 5 × size(W / 5) >= 2 × size(W) holds for every window up to 1920px
 * when M <= max(4a, 2.5m), whatever the slope. Otherwise it holds exactly
 * when the size never reaches M in a 1920px window and
 * b × 1920 <= max(4a, 2.5m) - a. So the size can reach max(4a, 2.5m) in a
 * 1920px window and still double: that is `reach`. The bound comes from
 * size(W / 5) >= max(m, a + bW / 5); a brute-force test over windows and
 * zoom levels holds it to the real clamp().
 *
 * `limited` means the slope from the author's values, (M - m) / 1600 px
 * per px, is steeper than that bound. New content (rem) writes the bound
 * instead, rounded down to four decimals so it never overshoots; the size
 * then grows more slowly and reaches `reach`, not M, in a 1920px window.
 * Content saved before (px) keeps its slope, so there `limited` means the
 * size does not double.
 *
 * Mirrored in PHP by Typost_Paragraph_Styles::responsive_zoom_vw() and in
 * ps-utils.js (responsiveZoomVw). Keep all three identical.
 *
 * @param {number} fontSizeMin       Mobile size (px)
 * @param {number} fontSizePreferred Preferred size (px)
 * @param {number} fontSizeMax       Desktop size (px)
 * @return {{vw: number, limitedVw: number, limited: boolean, reach: number}}
 *   vw: the author's slope in vw (unrounded); limitedVw: the slope new
 *   content writes; reach: the largest size that still doubles (px)
 */
function getResponsiveZoomLimit(fontSizeMin, fontSizePreferred, fontSizeMax) {
	var min = Number(fontSizeMin);
	var pref = Number(fontSizePreferred);
	var max = Number(fontSizeMax);
	var vw = ((max - min) / (RESPONSIVE_FONT_MAX_VIEWPORT - RESPONSIVE_FONT_MIN_VIEWPORT)) * 100;
	var reach = Math.max(4 * pref, 2.5 * min);
	var result = { vw: vw, limitedVw: vw, limited: false, reach: reach };
	// Out-of-order or flat sizes clamp to a constant, which always doubles
	if (!(vw > 0) || !(pref >= 0) || !(max > reach)) {
		return result;
	}
	// The epsilon keeps an exact bound (2.5) from flooring to 2.4999
	var bound = Math.floor((((reach - pref) * 100) / RESPONSIVE_FONT_MAX_VIEWPORT) * 10000 + 1e-7) / 10000;
	if (bound >= vw) {
		return result;
	}
	result.limitedVw = bound;
	result.limited = true;
	return result;
}

/**
 * Build the responsive clamp() font-size expression.
 *
 * The px form must reproduce the legacy inline expression byte-for-byte,
 * including float artifacts like 1.8124999999999998vw, because blocks and
 * spans saved before rem existed must keep validating. A byte-identity
 * test locks it in.
 *
 * The rem form is new content, so it is free to round: the vw term is
 * rounded to four decimals, as the paragraph style generators do.
 * 16 / 32 / 64 gives clamp(1rem, 2rem + 3vw, 4rem). Its slope is limited
 * so the size doubles by 500% zoom (#234, getResponsiveZoomLimit()):
 * 16 / 16 / 120 gives clamp(1rem, 1rem + 2.5vw, 7.5rem).
 *
 * @param {number} fontSizeMin       Mobile size (px, at 320px viewport)
 * @param {number} fontSizePreferred Preferred size (px, drives the rem base)
 * @param {number} fontSizeMax       Desktop size (px, at 1920px viewport)
 * @param {string} [unit='px']       'px' or 'rem' (see resolveFontSizeUnit)
 * @return {string} clamp() expression
 */
function buildResponsiveClamp(fontSizeMin, fontSizePreferred, fontSizeMax, unit) {
	if (resolveFontSizeUnit(unit) === FONT_SIZE_UNIT_REM) {
		var zoom = getResponsiveZoomLimit(fontSizeMin, fontSizePreferred, fontSizeMax);
		var vwTerm = zoom.limited ? zoom.limitedVw : Math.round(zoom.vw * 10000) / 10000;
		return 'clamp(' + pxToRem(fontSizeMin) + 'rem, ' + pxToRem(fontSizePreferred) + 'rem + ' +
			vwTerm + 'vw, ' + pxToRem(fontSizeMax) + 'rem)';
	}
	var vw = ((fontSizeMax - fontSizeMin) / (RESPONSIVE_FONT_MAX_VIEWPORT - RESPONSIVE_FONT_MIN_VIEWPORT)) * 100;
	return 'clamp(' + fontSizeMin + 'px, ' + (fontSizePreferred / 16) + 'rem + ' + vw + 'vw, ' + fontSizeMax + 'px)';
}

/**
 * The px value of a fixed font size, or null (#255).
 *
 * A fixed size reaches the editors from a paragraph style (a bare number
 * such as 64) or from a style saved in the inline editor ('64px'). Every
 * other value ('responsive', 'fit', 'inherit', another unit) is not fixed.
 *
 * @param {*} size Font size value (data-fontsize or editor state)
 * @return {string|null} The px value as written ('64', '12.5'), or null
 */
function parseFixedFontSize(size) {
	if (size === undefined || size === null) {
		return null;
	}
	var match = String(size).match(/^(\d+(?:\.\d+)?)(?:px)?$/);
	return match && Number(match[1]) > 0 ? match[1] : null;
}

/**
 * The size slider defaults of the inline editor (px): its initial state and
 * its reset (block-editor.js), the apply bridge (buildApplyEventState()),
 * and a partial Convert to block. A slider value that is not a positive
 * number takes its default in a span (#553).
 *
 * @type {{min: number, preferred: number, max: number}}
 */
var INLINE_FONT_SIZE_SLIDER_DEFAULTS = { min: 16, preferred: 24, max: 32 };

// A positive decimal number, with no sign, exponent or spaces, as a
// paragraph style stores a fixed size (sanitize_properties())
var POSITIVE_DECIMAL = /^\d*\.?\d+$/;

/**
 * Whether a size is one that an inline span can have (#553): 'responsive',
 * 'fit', or a positive decimal number, bare or in px (64, '64', '12.5',
 * '64px'). Every other value writes no size, as 'inherit' does: an apply
 * event puts its size into the dialog state as it comes, and '64;color:red'
 * wrote a ';' into data-fontsize. Each size that a control gives passes:
 * the size select gives 'inherit' and 'responsive', a paragraph style gives
 * 'fit' and a fixed size, and a span read back gives what it holds.
 *
 * @param {*} size Font size value (editor state)
 * @return {boolean} Whether the size is written
 */
function isInlineFontSize(size) {
	if (typeof size !== 'string' && typeof size !== 'number') {
		return false;
	}
	var text = String(size);
	if (text === 'responsive' || text === 'fit') {
		return true;
	}
	var number = text.replace(/px$/, '');
	return POSITIVE_DECIMAL.test(number) && Number(number) > 0;
}

/**
 * A size slider value as a span writes it (#553): the value as it is when
 * it is a positive decimal number (24, '24', 28.5), else the default. A
 * slider value such as '1;x' wrote clamp(0rem, 1.5rem + NaNvw, 2rem), and
 * in px a ';' into the clamp.
 *
 * @param {*}      value    Slider value (px)
 * @param {number} fallback Default (INLINE_FONT_SIZE_SLIDER_DEFAULTS)
 * @return {number|string} The value, or the default
 */
function sanitizeFontSizeSlider(value, fallback) {
	if ((typeof value === 'number' || typeof value === 'string') && POSITIVE_DECIMAL.test(String(value)) && Number(value) > 0) {
		return value;
	}
	return fallback;
}

/**
 * The CSS font-size value the inline editor writes for a span (#255).
 *
 * A fixed size is written as a length in the given unit (64 gives 4rem or
 * 64px). Any other size that is not 'inherit' is written as the responsive
 * clamp() of the three slider values: 'responsive', and 'fit' from a
 * fit-mode paragraph style, which has no inline meaning. Before #255 the
 * inline editor wrote the clamp for a fixed size too, so a 64 from a style
 * showed at the sliders' 32px.
 *
 * A size that is not one a span can have (isInlineFontSize()) gives null,
 * as 'inherit' does, and a slider value that is not a positive number is
 * its default (sanitizeFontSizeSlider(), #553).
 *
 * @param {*}      size              Font size value (editor state)
 * @param {number} fontSizeMin       Mobile size (px)
 * @param {number} fontSizePreferred Preferred size (px)
 * @param {number} fontSizeMax       Desktop size (px)
 * @param {string} [unit='px']       'px' or 'rem' (see resolveFontSizeUnit)
 * @return {string|null} The value, or null for 'inherit' or no size
 */
function buildInlineFontSizeValue(size, fontSizeMin, fontSizePreferred, fontSizeMax, unit) {
	if (!isInlineFontSize(size)) {
		return null;
	}
	var fixedPx = parseFixedFontSize(size);
	if (fixedPx !== null) {
		return formatFontSizeLength(fixedPx, unit);
	}
	return buildResponsiveClamp(
		sanitizeFontSizeSlider(fontSizeMin, INLINE_FONT_SIZE_SLIDER_DEFAULTS.min),
		sanitizeFontSizeSlider(fontSizePreferred, INLINE_FONT_SIZE_SLIDER_DEFAULTS.preferred),
		sanitizeFontSizeSlider(fontSizeMax, INLINE_FONT_SIZE_SLIDER_DEFAULTS.max),
		unit
	);
}

/**
 * The data attributes the inline editor writes for a span's size (#255).
 *
 * The twin of buildInlineFontSizeValue(): data-fontsize records the size, so
 * both editors can read it back (parseInlineStylesAtCursor, getActiveFontSize)
 * and attribute preservation keeps it. Only a size that is not fixed
 * carries the three slider values; a fixed size is a length and has none.
 * 'fit' is recorded as 'responsive', because the span writes the style's
 * fallback clamp. A size or a slider value is sanitized as in
 * buildInlineFontSizeValue() (#553), so the attributes and the value agree.
 *
 * @param {*}      size              Font size value (editor state)
 * @param {number} fontSizeMin       Mobile size (px)
 * @param {number} fontSizePreferred Preferred size (px)
 * @param {number} fontSizeMax       Desktop size (px)
 * @return {Object|null} Attribute map, or null for 'inherit' or no size
 */
function buildInlineFontSizeAttributes(size, fontSizeMin, fontSizePreferred, fontSizeMax) {
	if (!isInlineFontSize(size)) {
		return null;
	}
	var attrs = { 'data-fontsize': size === 'fit' ? 'responsive' : String(size) };
	if (parseFixedFontSize(size) === null) {
		attrs['data-fontsize-min'] = String(sanitizeFontSizeSlider(fontSizeMin, INLINE_FONT_SIZE_SLIDER_DEFAULTS.min));
		attrs['data-fontsize-preferred'] = String(sanitizeFontSizeSlider(fontSizePreferred, INLINE_FONT_SIZE_SLIDER_DEFAULTS.preferred));
		attrs['data-fontsize-max'] = String(sanitizeFontSizeSlider(fontSizeMax, INLINE_FONT_SIZE_SLIDER_DEFAULTS.max));
	}
	return attrs;
}

/**
 * The zoom notice to show beside responsive size controls (#234), or null.
 *
 * - 'slower': new content (rem) whose slope was limited. The size doubles
 *   with zoom, but reaches `reach` instead of the Large size in a 1920px
 *   window. `minPreferred` is the smallest Intermediate size that lets it
 *   reach the Large size.
 * - 'fails': content saved before (px) whose size does not double by 500%
 *   zoom. Lowering Large to `reach` or raising Intermediate to
 *   `minPreferred` fixes it.
 *
 * @param {number} fontSizeMin       Mobile size (px)
 * @param {number} fontSizePreferred Preferred size (px)
 * @param {number} fontSizeMax       Desktop size (px)
 * @param {string} [unit='px']       'px' or 'rem'
 * @return {{kind: string, reach: number, max: number, minPreferred: number}|null}
 */
function getResponsiveZoomNotice(fontSizeMin, fontSizePreferred, fontSizeMax, unit) {
	var zoom = getResponsiveZoomLimit(fontSizeMin, fontSizePreferred, fontSizeMax);
	if (!zoom.limited) {
		return null;
	}
	return {
		kind: resolveFontSizeUnit(unit) === FONT_SIZE_UNIT_REM ? 'slower' : 'fails',
		reach: Math.floor(zoom.reach),
		max: Number(fontSizeMax),
		minPreferred: Math.ceil(Number(fontSizeMax) / 4)
	};
}

/**
 * The unit for sizes that a paragraph style rendered until now.
 *
 * Used when the style lets go of the text: Detach, or clearing the class of
 * a deleted style. Until then the text showed the style's size in the
 * style's unit, so it keeps that unit and renders the same. A block or span
 * under a style writes no size of its own, so its own unit tells nothing:
 * a block saved before #233 passes the current save and gets the 'rem'
 * default. A style that is not found (deleted) gives px, which is what the
 * text wrote before #233.
 *
 * @param {Object|null} style Stored style ({id, properties}), or null
 * @return {string} 'rem' or 'px'
 */
function resolveStyleFontSizeUnit(style) {
	if (!style) {
		return FONT_SIZE_UNIT_PX;
	}
	return resolveFontSizeUnit(style.properties && style.properties.fontSizeUnit);
}

/**
 * Find a paragraph style by numeric or legacy id.
 *
 * @param {Array}         styles Stored styles (typostData.paragraphStyles)
 * @param {number|string} id     Style id, as in data-style-id
 * @return {Object|null} The style, or null
 */
function findStyleById(styles, id) {
	if (!Array.isArray(styles) || id === undefined || id === null || id === '') {
		return null;
	}
	var ref = String(id);
	for (var i = 0; i < styles.length; i++) {
		var style = styles[i];
		if (style && (String(style.id) === ref || (style.legacyId && String(style.legacyId) === ref))) {
			return style;
		}
	}
	return null;
}

/**
 * The unit an editor writes when it rebuilds the size of an existing span.
 *
 * The inline editor rebuilds a span's whole style on every apply, also when
 * only a feature changed. A size the author did not touch must keep its
 * unit, or toggling one feature turns an older px span into rem (and, on a
 * partial selection, splits a word into a rem part and a px part).
 *
 * - The author changed the size in this session: the new-content unit.
 * - The span already declares a font-size: that declaration's unit.
 * - The span is under a paragraph style (Detach): the style's unit.
 * - Otherwise: the new-content unit (a new size).
 *
 * The new-content unit is rem unless the site writes new sizes in px
 * (#248, getNewFontSizeUnit).
 *
 * @param {Object}  args
 * @param {boolean} args.sizeChanged The author changed the size
 * @param {string}  [args.spanStyle] The span's current style attribute
 * @param {*}       [args.styleId]   The span's data-style-id
 * @param {Array}   [args.styles]    Stored paragraph styles
 * @param {string}  [args.newUnit]   Unit for new sizes. Omitted: the site's
 *   new-content unit (getNewFontSizeUnit), so a caller that forgets it
 *   cannot write rem on a px site. Given: only the exact string 'px' is px,
 *   the same rule as getNewFontSizeUnit.
 * @return {string} 'rem' or 'px'
 */
function resolveSpanFontSizeUnit(args) {
	var options = args || {};
	var newUnit = options.newUnit === undefined
		? getNewFontSizeUnit()
		: (options.newUnit === FONT_SIZE_UNIT_PX ? FONT_SIZE_UNIT_PX : FONT_SIZE_UNIT_REM);
	if (options.sizeChanged) {
		return newUnit;
	}
	var declaration = String(options.spanStyle || '').match(/(?:^|;)\s*font-size\s*:\s*([^;]*)/i);
	if (declaration && declaration[1].trim()) {
		return /\dpx\b/i.test(declaration[1]) ? FONT_SIZE_UNIT_PX : FONT_SIZE_UNIT_REM;
	}
	if (options.styleId !== undefined && options.styleId !== null && options.styleId !== '' && String(options.styleId) !== '0') {
		return resolveStyleFontSizeUnit(findStyleById(options.styles, options.styleId));
	}
	return newUnit;
}

module.exports = {
	FONT_SIZE_UNIT_PX: FONT_SIZE_UNIT_PX,
	FONT_SIZE_UNIT_REM: FONT_SIZE_UNIT_REM,
	resolveFontSizeUnit: resolveFontSizeUnit,
	getNewFontSizeUnit: getNewFontSizeUnit,
	buildNewBlockUnitVariation: buildNewBlockUnitVariation,
	pxToRem: pxToRem,
	formatFontSizeLength: formatFontSizeLength,
	buildResponsiveClamp: buildResponsiveClamp,
	parseFixedFontSize: parseFixedFontSize,
	INLINE_FONT_SIZE_SLIDER_DEFAULTS: INLINE_FONT_SIZE_SLIDER_DEFAULTS,
	isInlineFontSize: isInlineFontSize,
	sanitizeFontSizeSlider: sanitizeFontSizeSlider,
	buildInlineFontSizeValue: buildInlineFontSizeValue,
	buildInlineFontSizeAttributes: buildInlineFontSizeAttributes,
	getResponsiveZoomLimit: getResponsiveZoomLimit,
	getResponsiveZoomNotice: getResponsiveZoomNotice,
	resolveStyleFontSizeUnit: resolveStyleFontSizeUnit,
	findStyleById: findStyleById,
	resolveSpanFontSizeUnit: resolveSpanFontSizeUnit
};
