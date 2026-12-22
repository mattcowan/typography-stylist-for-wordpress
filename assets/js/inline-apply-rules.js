/**
 * Inline editor apply rules
 *
 * Pure decisions behind the inline editor's apply and convert paths, kept
 * free of wp.* globals so the unit tests exercise the real logic. The inline
 * editor (assets/js/block-editor.js) requires this module through the
 * browserify build; the block's utils.js keeps its own copy of the size-range
 * check for the usual separate-build-pipeline reason.
 *
 * Two of these rules exist because of QA findings in the 2026-09 sweep:
 *
 * - E-2: toggling one OpenType feature wrote `font-weight: 400` onto the
 *   span, so a heading the theme renders at 700 visibly lightened. A weight
 *   is written only when the selection already carries one or the author
 *   picked one in this popover session — never the modal's display default.
 * - E-3: "Convert to Typography Stylist Block" with a partial selection
 *   copied the selection's size, letter spacing and line height onto the
 *   whole block. With a partial selection those properties stay on the span
 *   and the block takes inherit defaults.
 *
 * @package Typography_Stylist
 * @since 2.3.0
 */

var normalizeTextCase = require('./text-case.js').normalizeTextCase;
var isSmallCapsCase = require('./text-case.js').isSmallCapsCase;
var buildEmptySourceBlockAttributes = require('./theme-look.js').buildEmptySourceBlockAttributes;
var NEW_BLOCK_SCREEN_READER_CLASS = require('./theme-look.js').NEW_BLOCK_SCREEN_READER_CLASS;

/**
 * Whether three responsive sizes are in order (min ≤ preferred ≤ max).
 *
 * Both editors use this one function: blocks/typography-stylist/utils.js
 * exports it again under the same name (#393). Only reports; never adjusts
 * the values (the CSS clamp() is still written as typed, so the author sees
 * the warning instead of a silent correction).
 *
 * @param {number|string} min       Minimum (mobile) size in px.
 * @param {number|string} preferred Preferred (tablet) size in px.
 * @param {number|string} max       Maximum (desktop) size in px.
 * @return {boolean} True when the sizes are in non-decreasing order.
 */
function isValidFontSizeRange(min, preferred, max) {
	var a = Number(min);
	var b = Number(preferred);
	var c = Number(max);
	if (isNaN(a) || isNaN(b) || isNaN(c)) {
		return true;
	}
	return a <= b && b <= c;
}

/**
 * The weight to write onto the span, or '' for none.
 *
 * Precedence: a weight already stored on the selection (kept as is), then
 * the modal's weight when the author picked it in this popover session.
 * Anything else — the display default, or the weight inherited from the
 * theme that the select shows for information — is not written, so a
 * feature toggle on a bold heading leaves the heading's weight alone.
 *
 * @param {object}  facts                Inputs.
 * @param {string}  facts.explicitWeight `data-fontweight` on the selection, or ''.
 * @param {boolean} facts.authorPicked   Whether setFontWeight() ran this session.
 * @param {string}  facts.stateWeight    The modal's current weight value.
 * @param {boolean} [facts.clearWeight]  An extension asked for the weight to be
 *                                       removed: nothing is written even when
 *                                       the span stores one.
 * @return {string} Weight to write, or '' to write none.
 */
function resolveWeightToWrite(facts) {
	var f = facts || {};
	if (f.clearWeight) {
		return '';
	}
	// A pick in this session wins over what the span already stores —
	// otherwise changing the weight of already-weighted text would be a
	// no-op that the select still displays as done (review of E-2).
	if (f.authorPicked && f.stateWeight) {
		return String(f.stateWeight);
	}
	if (f.explicitWeight) {
		return String(f.explicitWeight);
	}
	return '';
}

/**
 * How a typost-apply-block-properties event changes the weight flags of the
 * inline editor, or null to leave them as they are.
 *
 * A truthy fontWeight counts as picked, so it is written; a falsy one is an
 * explicit clear (PR #194 review); an absent key changes nothing. A payload
 * that replaces the format wholesale (a paragraph style, an animation, a
 * features list) leaves the flags alone: under a style its class renders
 * the weight. Detach (paragraphStyleId 0) is the exception, although it
 * replaces the format too: it hands back the weight the text showed under
 * the style, and without the pick the span lost that weight (#278).
 *
 * @since 2.3.3
 * @param {object} detail The event detail.
 * @return {{authorPicked: boolean, clearWeight: boolean}|null} New flags, or null.
 */
function resolveApplyWeightChoice(detail) {
	var props = detail && detail.properties ? detail.properties : {};
	if (props.fontWeight === undefined) {
		return null;
	}
	var isDetach = detail.paragraphStyleId !== undefined && !(parseInt(detail.paragraphStyleId, 10) > 0);
	var wholesale = detail.paragraphStyleId !== undefined || detail.animationId !== undefined || props.features !== undefined;
	if (wholesale && !isDetach) {
		return null;
	}
	return { authorPicked: !!props.fontWeight, clearWeight: !props.fontWeight };
}

/**
 * Attributes for the block a conversion creates or updates.
 *
 * With a partial selection the span carries every typography property the
 * author set, so the block itself takes inherit defaults; only the rendered
 * weight travels (a core heading is bold because of theme CSS, and the block
 * would otherwise render at its '400' default). With the whole block (or
 * nothing) selected the modal's settings become the block's settings, as
 * before, except the three slider values, which go to the block only with a
 * responsive or fit size (#421): otherwise a new block keeps the block's
 * defaults and an existing block its own values. Updating an existing
 * Typography Stylist block from a partial selection changes its content
 * only. A new block stores the screen reader class that WordPress hides
 * (NEW_BLOCK_SCREEN_READER_CLASS in theme-look.js, #583); an existing block
 * keeps its own.
 *
 * @param {object}  args                  Inputs.
 * @param {boolean} args.partialSelection True when a range of text is selected.
 * @param {boolean} args.isNewBlock       True when a typost/block is being created.
 * @param {string}  args.content          Block content HTML to store.
 * @param {string}  args.tagName          Tag for a new block (h2, p, ...).
 * @param {string}  args.effectiveWeight  Weight for the block: on a partial
 *                                        conversion the weight the block itself
 *                                        renders at (the pick stays on the span);
 *                                        otherwise getEffectiveFontWeight().
 * @param {object}  args.state            Modal state (selectedFeatures, selectedFont,
 *                                        fontSize, fontSizeMin/Preferred/Max,
 *                                        fontWeight, letterSpacing, lineHeight,
 *                                        textCase, fakeSmallCaps). A new block
 *                                        gets a case only when one is set
 *                                        (#214), and fakeSmallCaps only as
 *                                        false with a small caps value; an
 *                                        existing block takes both.
 * @param {Array}   args.existingFeatures Features already on an existing block.
 * @param {string}  args.fontSizeUnit     Size unit for a new block: the site's
 *                                        new-content unit (#248). Ignored for an
 *                                        existing block, which keeps its own.
 * @param {boolean} args.emptySource      True when the block being converted has
 *                                        no text (isEmptyBlockContent() in
 *                                        theme-look.js). A new block then gets
 *                                        its tag, the size unit, the screen
 *                                        reader class (#583) and the theme's
 *                                        look, and nothing from the modal or the
 *                                        source (#412), with or without a
 *                                        selection. Ignored for an existing block.
 * @return {object} Attributes for createBlock() or updateBlockAttributes().
 */
function buildConvertBlockAttributes(args) {
	var a = args || {};
	var state = a.state || {};

	if (a.emptySource && a.isNewBlock) {
		return buildEmptySourceBlockAttributes(a.tagName, a.fontSizeUnit);
	}

	var attrs = { content: a.content };

	if (a.partialSelection) {
		if (a.isNewBlock) {
			attrs.tagName = a.tagName;
			setNewBlockFontSizeUnit(attrs, a.fontSizeUnit);
			attrs.screenReaderClass = NEW_BLOCK_SCREEN_READER_CLASS;
			attrs.features = [];
			attrs.fontFamily = '';
			attrs.fontSize = 'inherit';
			attrs.fontWeight = a.effectiveWeight || '400';
			attrs.letterSpacing = 0;
			attrs.lineHeight = 0;
		} else {
			// Existing block: keep every block-level setting it already has
			attrs.features = a.existingFeatures || [];
		}
		return attrs;
	}

	attrs.features = state.selectedFeatures || [];
	attrs.fontFamily = state.selectedFont || '';
	attrs.fontSize = state.fontSize || 'inherit';
	// The three slider values only with a size that uses them (#421). With
	// inherit or a fixed size the dialog's own defaults (16/24/32) would
	// replace the block's 16/32/64 on a new block, and the author's values
	// on an existing one, unseen until the size became Responsive.
	if (sizeUsesSliderValues(attrs.fontSize)) {
		attrs.fontSizeMin = state.fontSizeMin;
		attrs.fontSizePreferred = state.fontSizePreferred;
		attrs.fontSizeMax = state.fontSizeMax;
	}
	attrs.fontWeight = a.isNewBlock ? (a.effectiveWeight || state.fontWeight || '400') : (state.fontWeight || '400');
	attrs.letterSpacing = state.letterSpacing || 0;
	attrs.lineHeight = state.lineHeight || 0;
	// Case (#214). fakeSmallCaps is false only when it is off for a small
	// caps value, as paragraph styles store it. A new block gets the case
	// only when one is set and fakeSmallCaps only when false (the defaults
	// are '' and true). An existing block takes both from the modal, like
	// every other property here, so an old "off" cannot stay behind.
	var textCase = normalizeTextCase(state.textCase);
	var fakeSmallCaps = !(isSmallCapsCase(textCase) && state.fakeSmallCaps === false);
	if (!a.isNewBlock) {
		attrs.textCase = textCase;
		attrs.fakeSmallCaps = fakeSmallCaps;
	} else if (textCase) {
		attrs.textCase = textCase;
		if (!fakeSmallCaps) {
			attrs.fakeSmallCaps = false;
		}
	}
	if (a.isNewBlock) {
		attrs.tagName = a.tagName;
		setNewBlockFontSizeUnit(attrs, a.fontSizeUnit);
		attrs.screenReaderClass = NEW_BLOCK_SCREEN_READER_CLASS;
	}
	return attrs;
}

/**
 * Whether a block font size uses the three slider values (#421).
 *
 * The block's save() builds a clamp() from fontSizeMin, fontSizePreferred
 * and fontSizeMax for 'responsive', and for 'fit' (its fallback size). An
 * inherit size writes no size and a fixed size ('64') writes a length, so
 * the slider values mean nothing there.
 *
 * @param {*} size Block font size value.
 * @return {boolean} True for 'responsive' and 'fit'.
 */
function sizeUsesSliderValues(size) {
	return size === 'responsive' || size === 'fit';
}

/**
 * Store the site's new-content size unit on a block being created (#248).
 *
 * block.json's fontSizeUnit default ('rem') also decides how saved blocks
 * parse, so it cannot follow the setting: a new block stores its unit
 * explicitly. An existing block keeps its own unit, so it is never set
 * there. 'rem' equals the default and is not serialized.
 *
 * @param {Object} attrs Block attributes being built (mutated)
 * @param {string} [unit] 'px' or 'rem'; anything else leaves the default
 */
function setNewBlockFontSizeUnit(attrs, unit) {
	if (unit === 'px' || unit === 'rem') {
		attrs.fontSizeUnit = unit;
	}
}

var resolveFontIdFromFamily = require('./font-options.js').resolveFontIdFromFamily;

/**
 * The font state a preset leaves in the inline modal.
 *
 * A preset that names a font sets both the family and the font ID, so the
 * apply path (which prefers the ID) writes the preset font. A preset with no
 * font keeps the selection font. Variable font axes belong to one font, so they
 * are cleared when the preset changes the font and kept when it does not.
 *
 * @param {Object|null} preset    Preset ({ fontFamily?, features, ... }).
 * @param {Object}      current   Current { selectedFont, selectedFontId, fontVariationSettings }.
 * @param {Object}      fontIdMap Map of font_id -> { family, ... } from buildFontOptions().
 * @return {{selectedFont: string, selectedFontId: number, fontVariationSettings: string}} Font state to set.
 */
function resolvePresetFontState(preset, current, fontIdMap) {
	var state = current || {};
	var keep = {
		selectedFont: state.selectedFont || '',
		selectedFontId: state.selectedFontId || 0,
		fontVariationSettings: state.fontVariationSettings || ''
	};
	var family = preset && preset.fontFamily ? String(preset.fontFamily) : '';
	if (!family) {
		return keep;
	}
	var fontId = resolveFontIdFromFamily(family, fontIdMap);
	var next = fontId && fontIdMap[fontId]
		? { selectedFont: fontIdMap[fontId].family, selectedFontId: fontId }
		: { selectedFont: family, selectedFontId: 0 };
	var sameFont = next.selectedFontId
		? next.selectedFontId === keep.selectedFontId
		: !keep.selectedFontId && next.selectedFont === keep.selectedFont;
	next.fontVariationSettings = sameFont ? keep.fontVariationSettings : '';
	return next;
}

var findStyleById = require('./font-size-units.js').findStyleById;

/**
 * The font weight a paragraph style gives the text under its data-style-id.
 *
 * A style span carries no weight of its own: the style's CSS rule sets it.
 * Without this, code that looks for a weight at the selection skipped the
 * style span and reported the block's weight, so a glyph inserted there
 * came out at the block's weight instead of the style's (#254).
 *
 * Reads the weight as the Paragraph Styles CSS generators write it (PHP
 * normalize_font_weight(), buildStyleCssBlock() in ps-utils.js): a number
 * by PHP is_numeric() rules from 1 to 1000, as a whole number ('1e3' is
 * 1000, a hex string is none), or normal / bold / lighter / bolder in
 * lowercase (#387). normal and bold are reported as 400 and 700; lighter
 * and bolder stay keywords, because they depend on the parent.
 *
 * @param {Array}         styles  Stored styles (typostData.paragraphStyles).
 * @param {number|string} styleId The span's data-style-id.
 * @return {string} The weight, or '' when the style is unknown or sets none.
 */
function resolveParagraphStyleFontWeight(styles, styleId) {
	if (styleId === undefined || styleId === null || styleId === '' || String(styleId) === '0') {
		return '';
	}
	var style = findStyleById(styles, styleId);
	var weight = style && style.properties ? style.properties.fontWeight : '';
	if (!weight || weight === '0') {
		return '';
	}
	var keywords = { normal: '400', bold: '700', lighter: 'lighter', bolder: 'bolder' };
	if (typeof weight === 'string' && Object.prototype.hasOwnProperty.call(keywords, weight)) {
		return keywords[weight];
	}
	// PHP is_numeric(): phpIsNumeric() in ps-utils.js, which this build cannot load
	var numeric = typeof weight === 'number'
		? isFinite(weight)
		: typeof weight === 'string' && /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(weight);
	if (numeric && Number(weight) >= 1 && Number(weight) <= 1000) {
		return String(Math.trunc(parseFloat(weight)));
	}
	return '';
}

/**
 * Which weight of one span renders: its own, or its paragraph style's.
 *
 * A style span can keep a data-fontweight with no inline font-weight: a
 * style apply keeps the weight the text had (review of #254), and before
 * #450 a weight picked under a style was written that way too. No CSS
 * reads data-fontweight, so on a span with a data-style-id that attribute
 * renders nothing: the style's weight shows, or, when the style sets none
 * (or was deleted), the weight around the span. A data-fontweight therefore
 * counts as stored only when the span has no data-style-id, or its own
 * style attribute declares font-weight (that declaration beats the class;
 * the inline editor writes it for a weight the author picks, #450).
 *
 * Read paths only. The apply path keeps the raw data-fontweight.
 *
 * @param {Object}  span            The span's attributes.
 * @param {string}  span.dataWeight Its data-fontweight.
 * @param {string}  span.styleAttr  Its style attribute.
 * @param {*}       span.styleId    Its data-style-id.
 * @param {Array}   styles          Stored styles (typostData.paragraphStyles).
 * @return {{stored: string, styleWeight: string}} The stored weight, or the
 *         style weight that renders instead; '' for the one that does not
 *         apply. Both '' means this span decides nothing: look further out.
 */
function resolveSpanStoredFontWeight(span, styles) {
	var attrs = span || {};
	var styleId = attrs.styleId;
	var hasStyle = styleId !== undefined && styleId !== null && styleId !== '' && String(styleId) !== '0';
	var declares = /(^|;)\s*font-weight\s*:/i.test(String(attrs.styleAttr || ''));
	var stored = attrs.dataWeight && (!hasStyle || declares) ? String(attrs.dataWeight) : '';
	return { stored: stored, styleWeight: stored ? '' : resolveParagraphStyleFontWeight(styles, styleId) };
}

/**
 * The weight set on the selection, for persisting consumers (#278).
 *
 * A weight the author picked in this popover session comes first: the pick
 * reaches the span only after the debounced apply, so until then the span
 * still stores the old weight (PR #280 review). This matches
 * resolveWeightToWrite(), where a pick also wins over the stored weight.
 * Then the weight stored on the span, then its paragraph style's weight.
 *
 * A pending clear (an apply event with an empty fontWeight) removes the
 * span's weight, so neither the pick nor the stored weight counts: the
 * handler sets the popover weight to '400' for a clear, and the span still
 * stores the old weight until the apply runs (PR #280 review). The style's
 * weight still counts, because its class keeps rendering it.
 *
 * @since 2.3.3
 * @param {Object}  facts              Inputs.
 * @param {boolean} facts.cleared      Whether a weight clear is pending (not yet applied).
 * @param {string}  facts.stored       The span's stored weight (resolveSpanStoredFontWeight), or ''.
 * @param {boolean} facts.picked       Whether a weight change is pending this session.
 * @param {string}  facts.pickedWeight The popover's weight value.
 * @param {string}  facts.styleWeight  The paragraph style's weight, or ''.
 * @return {string} Weight, or '' when the selection inherits its weight.
 */
function resolveSetFontWeight(facts) {
	var f = facts || {};
	if (f.cleared) {
		return f.styleWeight ? String(f.styleWeight) : '';
	}
	if (f.picked && f.pickedWeight) {
		return String(f.pickedWeight);
	}
	return f.stored ? String(f.stored) : (f.styleWeight ? String(f.styleWeight) : '');
}

/**
 * The font set on one span: its own, or its paragraph style's (#278).
 *
 * The font twin of resolveSpanStoredFontWeight(). Under a paragraph style
 * the apply path writes no inline font-family unless the author picks a
 * font for the text (#450), so the style's class renders the font: a span
 * that took a style without a font has no data-font-id, and keeps none
 * when Update Style later gives the style one, and a span
 * whose style changed its font keeps the old data-font-id. Reading
 * data-font-id alone made the Paragraph Styles badge show "(modified)"
 * there, and Detach dropped the style's font (review of #278). A
 * data-font-id therefore counts only when the span has no data-style-id,
 * or its own style attribute declares font-family.
 *
 * @since 2.3.3
 * @param {Object} span            The span's attributes.
 * @param {string} span.dataFontId Its data-font-id.
 * @param {string} span.styleAttr  Its style attribute.
 * @param {*}      span.styleId    Its data-style-id.
 * @param {Array}  styles          Stored styles (typostData.paragraphStyles).
 * @return {number} Font ID, or 0 when neither the span nor its style sets one.
 */
function resolveSpanExplicitFontId(span, styles) {
	var attrs = span || {};
	var styleId = attrs.styleId;
	var own = parseInt(attrs.dataFontId, 10) || 0;
	var hasStyle = styleId !== undefined && styleId !== null && styleId !== '' && String(styleId) !== '0';
	if (!hasStyle || /(^|;)\s*font-family\s*:/i.test(String(attrs.styleAttr || ''))) {
		return own;
	}
	var style = findStyleById(styles, styleId);
	return (style && style.properties && parseInt(style.properties.fontId, 10)) || 0;
}

var buildInlineCaseAttributes = require('./text-case.js').buildInlineCaseAttributes;
var CASE_DATA_ATTRIBUTES = require('./text-case.js').CASE_DATA_ATTRIBUTES;
var CASE_CSS_PROPERTIES = require('./text-case.js').CASE_CSS_PROPERTIES;
var buildInlineFontSizeAttributes = require('./font-size-units.js').buildInlineFontSizeAttributes;
var sanitizeFontVariationSettings = require('./font-variation-settings.js').sanitizeFontVariationSettings;

/**
 * Each group of a style span's data attributes, with the CSS properties
 * whose inline declaration makes the group the text's own (#450) and the
 * data attributes a style apply writes for the style's value.
 *
 * The weight is not here: resolveSpanStoredFontWeight() reads it, and the
 * raw data-fontweight stays for getExplicitFontWeight(). Raw
 * data-feature-settings (glyph alternates) is glyph-level and stays too.
 */
var STYLE_SPAN_GROUPS = [
	{
		css: ['font-family'],
		attrs: ['data-font', 'data-font-id'],
		fromStyle: function (props) {
			var id = parseInt(props.fontId, 10) || 0;
			return id ? { 'data-font-id': String(id) } : {};
		}
	},
	{
		css: ['font-style'],
		attrs: ['data-fontstyle'],
		fromStyle: function (props) {
			return props.fontStyle ? { 'data-fontstyle': String(props.fontStyle) } : {};
		}
	},
	{
		css: ['font-feature-settings'],
		attrs: ['data-features'],
		fromStyle: function (props) {
			return Array.isArray(props.features) && props.features.length ? { 'data-features': props.features.join(',') } : {};
		}
	},
	{
		css: CASE_CSS_PROPERTIES,
		attrs: CASE_DATA_ATTRIBUTES,
		fromStyle: function (props) {
			return buildInlineCaseAttributes(props.textCase, props.fakeSmallCaps);
		}
	},
	{
		css: ['letter-spacing'],
		attrs: ['data-letterspacing'],
		fromStyle: function (props) {
			var spacing = Number(props.letterSpacing) || 0;
			return spacing ? { 'data-letterspacing': String(spacing) } : {};
		}
	},
	{
		css: ['line-height'],
		attrs: ['data-lineheight'],
		fromStyle: function (props) {
			var lineHeight = Number(props.lineHeight) || 0;
			return lineHeight ? { 'data-lineheight': String(lineHeight) } : {};
		}
	},
	{
		css: ['font-size'],
		attrs: ['data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max'],
		fromStyle: function (props) {
			// A fluid size needs its three sizes, as in the CSS generators
			var fluid = props.fontSize === 'responsive' || props.fontSize === 'fit';
			if (fluid && !(isFinite(parseFloat(props.fontSizeMin)) && isFinite(parseFloat(props.fontSizePreferred)) && isFinite(parseFloat(props.fontSizeMax)))) {
				return {};
			}
			return buildInlineFontSizeAttributes(props.fontSize, props.fontSizeMin, props.fontSizePreferred, props.fontSizeMax) || {};
		}
	},
	{
		css: ['font-variation-settings'],
		attrs: ['data-font-variation-settings'],
		fromStyle: function (props) {
			var settings = sanitizeFontVariationSettings(props.fontVariationSettings || '');
			return settings ? { 'data-font-variation-settings': settings } : {};
		}
	}
];

/**
 * The attributes of a style span as the text renders them, for the inline
 * editor's readers (#450).
 *
 * A style apply writes copies of the style's values into the span's data
 * attributes, and no inline style. After Update Style those copies are old,
 * but the style's class renders the new values. So under a data-style-id a
 * group of data attributes counts as the text's own only when the span's
 * style attribute declares the matching CSS property: that declaration
 * beats the class. Every other group is replaced with what a style apply
 * writes for the style's current value (nothing, when the style does not
 * set it). The same rule as resolveSpanStoredFontWeight() for the weight
 * and as resolveSelectionStyleState() in the block's Quick Feature Toggles.
 *
 * Read paths only: the apply path patches the span's raw attributes. A
 * span with no data-style-id, or whose style is unknown (deleted), is
 * returned as it is.
 *
 * @param {Object} attrs  The span's format attributes.
 * @param {Array}  styles Stored styles (typostData.paragraphStyles).
 * @return {Object} Attributes (a copy when anything changed).
 */
function resolveStyleSpanAttributes(attrs, styles) {
	var a = attrs || {};
	var styleId = a['data-style-id'];
	if (styleId === undefined || styleId === null || styleId === '' || String(styleId) === '0') {
		return a;
	}
	var style = findStyleById(styles, styleId);
	if (!style || !style.properties) {
		return a;
	}
	var styleAttr = String(a.style || '');
	var out = {};
	Object.keys(a).forEach(function (key) {
		out[key] = a[key];
	});
	STYLE_SPAN_GROUPS.forEach(function (group) {
		var declared = group.css.some(function (property) {
			return new RegExp('(^|;)\\s*' + property + '\\s*:', 'i').test(styleAttr);
		});
		if (declared) {
			return;
		}
		group.attrs.forEach(function (name) {
			delete out[name];
		});
		var fromStyle = group.fromStyle(style.properties);
		Object.keys(fromStyle).forEach(function (name) {
			out[name] = fromStyle[name];
		});
	});
	return out;
}

module.exports = {
	isValidFontSizeRange: isValidFontSizeRange,
	resolveWeightToWrite: resolveWeightToWrite,
	resolveApplyWeightChoice: resolveApplyWeightChoice,
	buildConvertBlockAttributes: buildConvertBlockAttributes,
	resolvePresetFontState: resolvePresetFontState,
	resolveParagraphStyleFontWeight: resolveParagraphStyleFontWeight,
	resolveSpanStoredFontWeight: resolveSpanStoredFontWeight,
	resolveSpanExplicitFontId: resolveSpanExplicitFontId,
	resolveStyleSpanAttributes: resolveStyleSpanAttributes,
	resolveSetFontWeight: resolveSetFontWeight
};
