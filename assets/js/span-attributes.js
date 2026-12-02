/**
 * The attributes and the style of a `typost-styled` span, built from the
 * dialog state of the inline editor (#472).
 *
 * One builder for two writers that used to be twins:
 * - the inline editor's apply (buildFormatAttributes() in
 *   inline-editor/apply-features.js), which passes INLINE_SPAN_OPTIONS;
 * - a partial "Convert to Typography Stylist Block"
 *   (buildConvertSpanParts() in inline-editor/convert-to-block.js), which
 *   passes CONVERT_SPAN_OPTIONS.
 *
 * Each place where the two wrote a different span is an option, so each
 * caller keeps the bytes it wrote before #472. The four differences that
 * #472 names: the family name in data-font (writeFontName), the paragraph
 * style case (paragraphStyle), the order of the case declarations
 * (caseAfterSize) and the sanitizing. The sanitizing is one option per
 * value (sanitizeFeatureTags, sanitizeRawFeatureSettings, parseFontId,
 * sanitizeFontFamily, sanitizeWeight, sanitizeFontStyle,
 * parseLetterSpacing, parseLineHeight, positiveLineHeightOnly,
 * sizeSliderDefaults). One more: the animation ID (writeAnimationId).
 * assets/js/__tests__/span-builder-twins.test.js pins each option and the
 * exact output of both callers (fixtures/span-builders.json).
 *
 * A CommonJS module in assets/js/, so both editor builds can load it (see
 * docs/twins.md, "How to add a twin"). It requires only modules that the
 * block's build loads too.
 *
 * @since 2.4.0
 */

var textCase = require('./text-case.js');
var fontSizeUnits = require('./font-size-units.js');
var fontVariationSettings = require('./font-variation-settings.js');
var sanitize = require('./inline-editor/sanitize.js');

/**
 * The options of the inline editor's apply: no value is sanitized but the
 * axes, the family name is in data-font, a paragraph style skips the CSS,
 * the animation ID is written, and the case declarations follow the font
 * style.
 *
 * @type {Object}
 */
var INLINE_SPAN_OPTIONS = {
	writeFontName: true,
	paragraphStyle: true,
	writeAnimationId: true,
	caseAfterSize: false,
	sanitizeFeatureTags: false,
	sanitizeRawFeatureSettings: false,
	parseFontId: false,
	sanitizeFontFamily: false,
	sanitizeWeight: false,
	sanitizeFontStyle: false,
	parseLetterSpacing: false,
	parseLineHeight: false,
	positiveLineHeightOnly: false,
	sizeSliderDefaults: false
};

/**
 * The options of a partial Convert to block: the attributes the block's
 * Quick Feature Toggles write (no data-font, no animation ID), no
 * paragraph style case, each value sanitized, and the case declarations
 * after the size.
 *
 * @type {Object}
 */
var CONVERT_SPAN_OPTIONS = {
	writeFontName: false,
	paragraphStyle: false,
	writeAnimationId: false,
	caseAfterSize: true,
	sanitizeFeatureTags: true,
	sanitizeRawFeatureSettings: true,
	parseFontId: true,
	sanitizeFontFamily: true,
	sanitizeWeight: true,
	sanitizeFontStyle: true,
	parseLetterSpacing: true,
	parseLineHeight: true,
	positiveLineHeightOnly: true,
	sizeSliderDefaults: true
};

/**
 * Convert a list of feature tags to a font-feature-settings value.
 *
 * @param {string[]} features Feature tags
 * @return {string} '"tag" 1, …'
 */
function featuresToCSS(features) {
	return features.map(function (f) {
		return '"' + f + '" 1';
	}).join(', ');
}

/**
 * Build the attributes and the style of a span.
 *
 * The attributes are in the order of the declarations: the paragraph style
 * ID and the animation ID first, then the features, the font, the weight,
 * the font style, the case (here, or after the size with caseAfterSize),
 * the letter spacing, the line height, the size and the axes.
 *
 * @param {Object} state   Dialog state (selectedFeatures, selectedFont,
 *                         selectedFontId, fontSize, fontSizeMin,
 *                         fontSizePreferred, fontSizeMax, fontStyle,
 *                         fakeSmallCaps, letterSpacing, lineHeight,
 *                         paragraphStyleId, animationId, fontVariationSettings)
 * @param {Object} input   { weight, textCase, rawFeatureSettings, sizeUnit }:
 *                         the weight the span gets ('' for none), the case
 *                         value, the raw feature value of the selection
 *                         ("salt" 2, or ''), and the unit of the size
 * @param {Object} options INLINE_SPAN_OPTIONS, CONVERT_SPAN_OPTIONS, or a
 *                         map with the same keys (a missing key is false)
 * @return {{attributes: Object, styleString: string, styleActive: boolean, sizeAttributes: ?Object, caseAttributes: Object}}
 *         styleActive is true when a paragraph style renders the span: the
 *         style string is then '' and the caller writes no style
 */
function buildSpanAttributes(state, input, options) {
	var o = options || {};
	var s = state;
	var attributes = {};
	var declarations = [];

	// A paragraph style renders the span with its class: the data
	// attributes stay (font detection reads them), the declarations do not.
	// Any ID but the number 0 counts, as the inline editor read it before.
	var styleActive = !!o.paragraphStyle && !!(s.paragraphStyleId && s.paragraphStyleId !== 0);
	var declare = function (property, value) {
		if (!styleActive) {
			declarations.push(property + ': ' + value);
		}
	};

	if (styleActive) {
		attributes['data-style-id'] = String(s.paragraphStyleId);
	}

	// Animation config reference (Animations extension): the extension's
	// render_block transform reads it on the frontend
	if (o.writeAnimationId && s.animationId) {
		attributes['data-animation-id'] = String(s.animationId);
	}

	// Features. Raw feature settings (indexed alternates) lead; a toggled
	// tag the raw value does not name is appended with 1. A tag that
	// sanitizes to nothing is dropped.
	var features = o.sanitizeFeatureTags
		? (s.selectedFeatures || []).map(function (f) {
			return sanitize.sanitizeCSSValue(f);
		}).filter(function (f) {
			return f;
		})
		: s.selectedFeatures;
	// The raw value keeps its quotes; a ';' or an angle bracket could add a
	// declaration or end the markup
	var raw = o.sanitizeRawFeatureSettings
		? (input.rawFeatureSettings ? String(input.rawFeatureSettings).replace(/[;<>]/g, '').trim() : '')
		: input.rawFeatureSettings;
	if (raw || features.length > 0) {
		var cssValue;
		if (raw) {
			attributes['data-feature-settings'] = raw;
			var extraTags = features.filter(function (tag) {
				return raw.indexOf('"' + tag + '"') === -1;
			});
			cssValue = raw + (extraTags.length > 0 ? ', ' + featuresToCSS(extraTags) : '');
		} else {
			cssValue = featuresToCSS(features);
		}
		if (features.length > 0) {
			attributes['data-features'] = features.join(',');
		}
		declare('font-feature-settings', cssValue);
	}

	// Font family: the CSS variable of the font ID (drives the @font-face
	// detection), else the family name. With parseFontId, an ID that is
	// not a positive number is no ID.
	var fontId = o.parseFontId ? (parseInt(s.selectedFontId, 10) || 0) : s.selectedFontId;
	var hasFontId = o.parseFontId ? fontId > 0 : !!fontId;
	if (hasFontId) {
		if (o.writeFontName) {
			attributes['data-font'] = s.selectedFont;
		}
		attributes['data-font-id'] = String(fontId);
		declare('font-family', 'var(--font-' + fontId + ')');
	} else if (s.selectedFont) {
		if (o.writeFontName) {
			attributes['data-font'] = s.selectedFont;
		}
		declare('font-family', o.sanitizeFontFamily ? sanitize.sanitizeFontFamily(s.selectedFont) : s.selectedFont);
	}

	// Font weight: only the weight the caller resolved (QA E-2). Tested
	// before it is sanitized.
	if (input.weight) {
		var weight = o.sanitizeWeight ? sanitize.sanitizeCSSValue(input.weight) : input.weight;
		attributes['data-fontweight'] = weight;
		declare('font-weight', weight);
	}

	// Font style (visual italic; semantic emphasis stays <em>)
	var fontStyle = o.sanitizeFontStyle ? sanitize.sanitizeCSSValue(s.fontStyle) : s.fontStyle;
	if (fontStyle) {
		attributes['data-fontstyle'] = fontStyle;
		declare('font-style', fontStyle);
	}

	// Case (#214): how the letters look; the text keeps its case
	var caseAttributes = textCase.buildInlineCaseAttributes(input.textCase, s.fakeSmallCaps);
	var writeCase = function () {
		Object.assign(attributes, caseAttributes);
		textCase.caseDeclarations(input.textCase, s.fakeSmallCaps).forEach(function (pair) {
			declare(pair[0], pair[1]);
		});
	};
	if (!o.caseAfterSize) {
		writeCase();
	}

	// Letter spacing, in thousandths of an em as the controls store it.
	// With parseLetterSpacing, a value that is not a number is no spacing.
	var letterSpacing = o.parseLetterSpacing ? (parseFloat(s.letterSpacing) || 0) : s.letterSpacing;
	if (letterSpacing !== 0) {
		attributes['data-letterspacing'] = letterSpacing.toString();
		declare('letter-spacing', (letterSpacing / 1000) + 'em');
	}

	// Line height
	var lineHeight = o.parseLineHeight ? (parseFloat(s.lineHeight) || 0) : s.lineHeight;
	if (o.positiveLineHeightOnly ? lineHeight > 0 : lineHeight !== 0) {
		attributes['data-lineheight'] = lineHeight.toString();
		declare('line-height', lineHeight);
	}

	// Font size. 'fit' (from a fit-mode paragraph style) has no inline
	// meaning: the span writes its fallback clamp as responsive. A fixed
	// size (64, from a paragraph style) is a length in the span's unit, not
	// a clamp() of the sliders (#255). With sizeSliderDefaults, a slider
	// value that is not a number (or 0) is 16, 24 or 32.
	var minPx = o.sizeSliderDefaults ? (parseFloat(s.fontSizeMin) || 16) : s.fontSizeMin;
	var prefPx = o.sizeSliderDefaults ? (parseFloat(s.fontSizePreferred) || 24) : s.fontSizePreferred;
	var maxPx = o.sizeSliderDefaults ? (parseFloat(s.fontSizeMax) || 32) : s.fontSizeMax;
	var sizeValue = fontSizeUnits.buildInlineFontSizeValue(s.fontSize, minPx, prefPx, maxPx, input.sizeUnit);
	// data-fontsize lets both editors read the size back (#255)
	var sizeAttributes = sizeValue ? fontSizeUnits.buildInlineFontSizeAttributes(s.fontSize, minPx, prefPx, maxPx) : null;
	if (sizeValue) {
		Object.assign(attributes, sizeAttributes);
		declare('font-size', sizeValue);
	}

	if (o.caseAfterSize) {
		writeCase();
	}

	// Variable font axes: '' for a value that is not a valid list of axes
	var safeFontVariationSettings = s.fontVariationSettings ? fontVariationSettings.sanitizeFontVariationSettings(s.fontVariationSettings) : '';
	if (safeFontVariationSettings) {
		attributes['data-font-variation-settings'] = safeFontVariationSettings;
		declare('font-variation-settings', safeFontVariationSettings);
	}

	return {
		attributes: attributes,
		styleString: declarations.join('; '),
		styleActive: styleActive,
		sizeAttributes: sizeAttributes,
		caseAttributes: caseAttributes
	};
}

module.exports = {
	INLINE_SPAN_OPTIONS: INLINE_SPAN_OPTIONS,
	CONVERT_SPAN_OPTIONS: CONVERT_SPAN_OPTIONS,
	featuresToCSS: featuresToCSS,
	buildSpanAttributes: buildSpanAttributes
};
