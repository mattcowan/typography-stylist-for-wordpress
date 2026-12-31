/**
 * Paragraph Styles utilities (pure logic)
 *
 * Shared by the editor script (loaded in the browser as a dependency,
 * exposed on window.typostPSUtils) and Jest tests (CommonJS export) —
 * same UMD-lite pattern as the Glyphs Panel and Variable Fonts lib files.
 */
(function () {
	'use strict';

	var TEXT_DOMAIN = 'typost-paragraph-styles';

	/**
	 * The font style a paragraph style may persist for this editor state.
	 *
	 * state.fontStyle is the RENDERED style and includes italic derived from
	 * semantic <em>/<i> emphasis (for previews and the Glyphs panel's face
	 * pick). A style must never capture that: em renders italic on its own,
	 * so the style's CSS could neither reproduce it elsewhere nor reset it —
	 * em's element rule outranks an inherited font-style — and the capture
	 * would also make the "(modified)" badge lie whenever the caret sits in
	 * emphasis. Both core editors therefore report explicitFontStyle (span
	 * data-fontstyle / popover choice / block attribute only); fall back to
	 * fontStyle solely for providers that predate the key.
	 */
	function persistableFontStyle(state) {
		if (state.explicitFontStyle !== undefined) {
			return state.explicitFontStyle || '';
		}
		return state.fontStyle || '';
	}

	/**
	 * The font a paragraph style may persist for this editor state (#278).
	 *
	 * state.fontId is the RENDERED font: for text with no font of its own,
	 * both core editors report the font the theme gives it, so the Glyphs
	 * panel browses the font the author sees. A style must never capture
	 * that: Detach would write the theme's font onto the span, where it stays
	 * when the theme changes, and the "(modified)" badge would show on every
	 * style without a font. Both core editors report explicitFontId (a span
	 * data-font-id, the popover's pick, or the block attribute); fall back to
	 * fontId solely for providers that predate the key.
	 */
	function persistableFontId(state) {
		if (state.explicitFontId !== undefined) {
			return state.explicitFontId || 0;
		}
		return state.fontId || state.selectedFontId || 0;
	}

	/**
	 * The font weight a paragraph style may persist for this editor state
	 * (#278). Same reason as persistableFontId(): state.fontWeight is the
	 * RENDERED weight (a theme-bold heading, <strong>), explicitFontWeight is
	 * the weight set on the text, '' when it inherits its weight.
	 */
	function persistableFontWeight(state) {
		if (state.explicitFontWeight !== undefined) {
			return state.explicitFontWeight ? String(state.explicitFontWeight) : '';
		}
		return state.fontWeight || state.selectedFontWeight || '';
	}

	/**
	 * Translate a string, falling back to the original.
	 *
	 * Looked up lazily rather than captured at load: this file is also
	 * required directly by Jest, where no `wp` global exists.
	 */
	function translate(text) {
		if (typeof wp !== 'undefined' && wp.i18n && wp.i18n.__) {
			return wp.i18n.__(text, TEXT_DOMAIN);
		}
		return text;
	}

	/**
	 * Named __ so WP-CLI make-pot extracts the literals passed to it; it
	 * delegates to translate() so Jest still works without a wp global.
	 *
	 * @param {string} text Source string. The domain argument at each call
	 *                      site is read only by make-pot.
	 * @return {string} Translated string.
	 */
	function __(text) {
		return translate(text);
	}

	/**
	 * Fill %s / %1$s placeholders in a (translated) string.
	 *
	 * Uses wp.i18n.sprintf when available so translators get the usual
	 * argument-reordering support; the fallback covers the same two forms so
	 * tests and non-WordPress consumers produce identical output.
	 */
	function format(template, args) {
		if (typeof wp !== 'undefined' && wp.i18n && wp.i18n.sprintf) {
			return wp.i18n.sprintf.apply(null, [template].concat(args));
		}
		var index = 0;
		return template.replace(/%(\d+\$)?s/g, function (match, position) {
			if (position) {
				return String(args[parseInt(position, 10) - 1]);
			}
			return String(args[index++]);
		});
	}

	/**
	 * Resolve a font name from a font ID against a fonts array
	 * (shape of window.typostData.fonts). Returns null when not found
	 * so the caller can substitute a translated "Default" label.
	 *
	 * Styles store the canonical numeric font id, which lives on `font_id` in
	 * the localized font entries — `id` there is the string kit/project slug.
	 * Matching `font_id` first is what makes the lookup work at all; the `id`
	 * comparison stays for entry shapes that carry only that.
	 */
	function findFontName(fontId, fonts) {
		if (!fontId || !fonts) return null;
		var wanted = String(fontId);
		for (var i = 0; i < fonts.length; i++) {
			var entry = fonts[i];
			if (!entry) continue;
			if (entry.font_id !== undefined && String(entry.font_id) === wanted) {
				return entry.name;
			}
			if (entry.id !== undefined && String(entry.id) === wanted) {
				return entry.name;
			}
		}
		return null;
	}

	/**
	 * Line-height is stored to three decimals (see roundLineHeight); half a
	 * unit in the last place is the largest difference that is still "equal".
	 */
	var LINE_HEIGHT_TOLERANCE = 0.0005;

	/**
	 * Round a line-height to three decimals for storage.
	 *
	 * The editor slider steps by 0.1, so three decimals lose nothing, and a
	 * fixed precision keeps float noise (1.6000000000000001) out of the
	 * stored style and out of the CSS it generates.
	 */
	function roundLineHeight(value) {
		var n = parseFloat(value);
		if (!isFinite(n)) return 0;
		// Exponent notation instead of `n * 1000`: the multiplication turns
		// an exact half-step such as 1.0005 into 1000.4999…, which
		// Math.round takes down to 1.0 while PHP's round() (which pre-rounds
		// the representation) gives 1.001 — a disagreement larger than the
		// compare tolerance. Shifting the decimal point textually rounds the
		// value the author actually typed, matching PHP.
		return Number(Math.round(Number(n + 'e3')) + 'e-3');
	}

	// Largest hanging-initial value, in em. Mirrors INITIAL_HANG_MAX in core
	// utils.js and HANG_MAX in paragraph-styles.php.
	var INITIAL_HANG_MAX = 1;

	/**
	 * Normalize a hanging-initial value (#242): 0 when off or invalid,
	 * otherwise capped at INITIAL_HANG_MAX and rounded to three decimals.
	 * Mirrors normalizeHang() in core utils.js and the PHP sanitizer, so the
	 * stored value and both CSS generators agree.
	 */
	function normalizeHang(value) {
		// Accept what PHP is_numeric() accepts: Number() alone would read
		// '0x1A' as 26 and true as 1, and the CSS would no longer match PHP's.
		if (typeof value === 'string' ? !/^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(value) : typeof value !== 'number') return 0;
		var n = Number(value);
		// Below 0.0005 rounds to 0; String() would also print it as '1e-7'
		if (!isFinite(n) || n < 0.0005) return 0;
		return Number(Math.round(Number(Math.min(n, INITIAL_HANG_MAX) + 'e3')) + 'e-3');
	}

	// Case values a style can store (#214); absent = Default (theme case).
	// Mirrors TEXT_CASE_VALUES in core utils.js and in paragraph-styles.php.
	var TEXT_CASE_VALUES = ['none', 'uppercase', 'lowercase', 'capitalize', 'small-caps', 'all-small-caps'];

	/** '' for Default or an unknown value, otherwise the case value. */
	function normalizeTextCase(value) {
		return typeof value === 'string' && TEXT_CASE_VALUES.indexOf(value) !== -1 ? value : '';
	}

	// Alignment values a style can store (#207); absent = Default. Start and
	// end follow the text direction. Mirrors ALIGNMENT_VALUES in PHP.
	var ALIGNMENT_VALUES = ['start', 'center', 'end', 'justify'];

	// Last line alignment of justified text; absent = start, the browser's
	// default. Mirrors ALIGN_LAST_VALUES in PHP.
	var ALIGN_LAST_VALUES = ['center', 'end', 'justify'];

	// Line breaking, written as text-wrap; absent = normal. Mirrors
	// TEXT_WRAP_VALUES in PHP.
	var TEXT_WRAP_VALUES = ['balance', 'pretty'];

	// A block that sets its own alignment keeps it, and a fit-to-width block
	// never takes it (see ALIGNMENT_GUARD in PHP)
	var ALIGNMENT_GUARD = ':not([style^="text-align:"], [style*=";text-align:"], [style*="; text-align:"], [class*="has-text-align-"], .typost-fit)';

	// A fit-to-width block never takes a style's indents (see INDENT_GUARD in
	// PHP); spacing stays unguarded
	var INDENT_GUARD = ':not(.typost-fit)';

	/** '' for Default or an unknown value, otherwise the alignment. */
	function normalizeAlignment(value) {
		return typeof value === 'string' && ALIGNMENT_VALUES.indexOf(value) !== -1 ? value : '';
	}

	/** The last line alignment as stored: only with justify, '' = start. */
	function normalizeAlignLast(alignment, value) {
		return normalizeAlignment(alignment) === 'justify' && typeof value === 'string' && ALIGN_LAST_VALUES.indexOf(value) !== -1 ? value : '';
	}

	/** '' for normal or an unknown value, otherwise the line breaking value. */
	function normalizeTextWrap(value) {
		return typeof value === 'string' && TEXT_WRAP_VALUES.indexOf(value) !== -1 ? value : '';
	}

	// Hyphenation (#208). The three letter limits of hyphenate-limit-chars
	// in the order CSS writes them, each 0 (= auto, the browser's own) or
	// 1..HYPHENATE_LIMIT_MAX. Mirror HYPHENATE_LIMIT_KEYS /
	// HYPHENATE_LIMIT_MAX / HYPHENATE_CHARACTER_MAX in PHP.
	var HYPHENATE_LIMIT_KEYS = ['hyphenateLimitWord', 'hyphenateLimitBefore', 'hyphenateLimitAfter'];
	var HYPHENATE_LIMIT_MAX = 20;
	var HYPHENATE_CHARACTER_MAX = 4;

	/** 'auto' when the style hyphenates, else '' (off: the browser's manual). */
	function normalizeHyphens(value) {
		return value === 'auto' ? 'auto' : '';
	}

	/** A letter limit as stored: an integer 1..HYPHENATE_LIMIT_MAX, or 0 for auto. */
	function normalizeHyphenateLimit(value) {
		// PHP is_numeric(): a number or a numeric string, never a boolean
		if (typeof value === 'string' ? !/^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(value) : typeof value !== 'number') return 0;
		var n = Number(value);
		if (!(n >= 1)) return 0;
		return Math.min(Math.floor(n), HYPHENATE_LIMIT_MAX);
	}

	/**
	 * The hyphen character as stored, or '' for the browser's default:
	 * trimmed, 1..HYPHENATE_CHARACTER_MAX code points, and none of the
	 * characters that could end the CSS string or the <style> element
	 * (quotes, backslash, angle brackets, braces, semicolon, control and
	 * line separator characters). Twin of PHP normalize_hyphenate_character().
	 */
	function normalizeHyphenateCharacter(value) {
		if (typeof value !== 'string') return '';
		var v = value.trim();
		if (!v || /["'\\<>{};\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(v)) return '';
		var count = 0;
		for (var i = 0; i < v.length; i++) {
			var code = v.charCodeAt(i);
			// A lone surrogate is not valid UTF-8 (PHP rejects it)
			if (code >= 0xd800 && code <= 0xdbff) {
				var next = v.charCodeAt(i + 1);
				if (!(next >= 0xdc00 && next <= 0xdfff)) return '';
				i++;
			} else if (code >= 0xdc00 && code <= 0xdfff) {
				return '';
			}
			count++;
		}
		return count <= HYPHENATE_CHARACTER_MAX ? v : '';
	}

	/**
	 * The hyphenation group (#208) as stored: {} when off, else hyphens
	 * 'auto' plus each limit above 0 and the character when set. The limits
	 * and the character are stored only with hyphenation on.
	 */
	function hyphenationProperties(source) {
		var p = source || {};
		if (!normalizeHyphens(p.hyphens)) return {};
		var out = { hyphens: 'auto' };
		HYPHENATE_LIMIT_KEYS.forEach(function (key) {
			var n = normalizeHyphenateLimit(p[key]);
			if (n) out[key] = n;
		});
		var character = normalizeHyphenateCharacter(p.hyphenateCharacter);
		if (character) out.hyphenateCharacter = character;
		return out;
	}

	/**
	 * The CSS declarations of a style's hyphenation (#208), as [property,
	 * value] pairs in the order both generators write them. Twin of PHP
	 * hyphenation_declarations().
	 */
	function hyphenationDeclarations(props) {
		var h = hyphenationProperties(props);
		if (!h.hyphens) return [];
		// The -webkit- forms for Safari before 17
		var out = [['-webkit-hyphens', 'auto'], ['hyphens', 'auto']];
		var limits = HYPHENATE_LIMIT_KEYS.map(function (key) { return h[key] || 0; });
		if (limits[0] || limits[1] || limits[2]) {
			out.push(['hyphenate-limit-chars', limits.map(function (n) { return n ? String(n) : 'auto'; }).join(' ')]);
		}
		if (h.hyphenateCharacter) {
			out.push(['-webkit-hyphenate-character', '"' + h.hyphenateCharacter + '"']);
			out.push(['hyphenate-character', '"' + h.hyphenateCharacter + '"']);
		}
		return out;
	}

	// Widest text outline in px (#215). Mirrors TEXT_STROKE_MAX in PHP.
	var TEXT_STROKE_MAX = 20;

	// A stored palette color (#215): core's `var:preset|color|{slug}` plus
	// the color it had when saved (the CSS fallback). Mirrors
	// PALETTE_COLOR_PATTERN in PHP.
	var PALETTE_COLOR_PATTERN = /^var:preset\|color\|([a-z0-9-]{1,100})(?:\|(#[0-9a-f]{6}(?:[0-9a-f]{2})?))?$/;

	/** A hex color as #rrggbb or #rrggbbaa, or '' (twin of PHP normalize_hex_color()). */
	function normalizeHexColor(value) {
		if (typeof value !== 'string') return '';
		var m = value.trim().toLowerCase().match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
		if (!m) return '';
		var hex = m[1];
		if (hex.length <= 4) {
			hex = hex.split('').map(function (digit) { return digit + digit; }).join('');
		}
		return '#' + hex;
	}

	/**
	 * A color as a style stores it (#215), or '' for none or an invalid
	 * value: `#rrggbb[aa]`, `var:preset|color|{slug}[|#rrggbb[aa]]`, or
	 * `transparent` where allowed. Twin of PHP normalize_color().
	 *
	 * @param {*}       value
	 * @param {boolean} [allowTransparent]
	 * @return {string}
	 */
	function normalizeColor(value, allowTransparent) {
		if (typeof value !== 'string') return '';
		var v = value.trim().toLowerCase();
		if (v === 'transparent') return allowTransparent ? 'transparent' : '';
		var m = v.match(PALETTE_COLOR_PATTERN);
		if (m) return 'var:preset|color|' + m[1] + (m[2] ? '|' + m[2] : '');
		return normalizeHexColor(v);
	}

	/**
	 * The stored form of a palette color (#215): the slug and, when the
	 * palette color is a hex color, that color as the CSS fallback.
	 *
	 * @param {string} slug  Kebab-case palette slug.
	 * @param {string} color The palette's color value.
	 * @return {string} '' for an invalid slug.
	 */
	function buildPaletteColor(slug, color) {
		var s = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
		if (!/^[a-z0-9-]{1,100}$/.test(s)) return '';
		var hex = normalizeHexColor(color);
		return 'var:preset|color|' + s + (hex ? '|' + hex : '');
	}

	/** The palette slug of a stored color, '' for a custom color (#215). */
	function paletteColorSlug(value) {
		var m = normalizeColor(value).match(PALETTE_COLOR_PATTERN);
		return m ? m[1] : '';
	}

	/** The fallback a stored palette color carries, '' when none (#215). */
	function paletteColorFallback(value) {
		var m = normalizeColor(value).match(PALETTE_COLOR_PATTERN);
		return m && m[2] ? m[2] : '';
	}

	/**
	 * A stored color as a CSS value (#215): a palette color reads the
	 * theme's preset variable, with the saved color as its fallback. Twin
	 * of PHP color_css_value().
	 */
	function colorCssValue(value, allowTransparent) {
		var color = normalizeColor(value, allowTransparent);
		var m = color.match(PALETTE_COLOR_PATTERN);
		if (m) return 'var(--wp--preset--color--' + m[1] + (m[2] ? ', ' + m[2] : '') + ')';
		return color;
	}

	/**
	 * An outline width in px (#215): 0 when off or invalid, else capped at
	 * TEXT_STROKE_MAX and rounded to two decimals. Same number rules as
	 * normalizeHang(); twin of PHP normalize_stroke_width().
	 */
	function normalizeStrokeWidth(value) {
		if (typeof value === 'string' ? !/^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(value) : typeof value !== 'number') return 0;
		var n = Number(value);
		if (!isFinite(n) || n < 0.005) return 0;
		return Number(Math.round(Number(Math.min(n, TEXT_STROKE_MAX) + 'e2')) + 'e-2');
	}

	/**
	 * The outline declarations of a style (#215). Twin of PHP
	 * stroke_declarations(), which explains them.
	 *
	 * @param {Object} props Resolved properties.
	 * @return {string[]}
	 */
	function strokeDeclarations(props) {
		var width = normalizeStrokeWidth(props.textStrokeWidth);
		if (width <= 0) return [];
		var rules = ['-webkit-text-stroke-width: calc(' + phpFloatStr(width) + 'px * (1 - var(--typost-plain-outline, 0)))'];
		var color = strokeColorCssValue(props);
		if (color) rules.push('-webkit-text-stroke-color: ' + color);
		if (props.textStrokePosition === 'behind') rules.push('paint-order: stroke fill');
		return rules;
	}

	/**
	 * The outline color of a style as a CSS value, '' for none (#215). On
	 * outline-only text, a palette outline with no fallback that shows uses
	 * the system text color when the theme lacks the preset. Twin of PHP
	 * stroke_color_css_value(), which explains it.
	 */
	function strokeColorCssValue(props) {
		var color = normalizeColor(props.textStrokeColor);
		if (normalizeColor(props.textColor, true) === 'transparent') {
			var m = color.match(PALETTE_COLOR_PATTERN);
			if (m && (!m[2] || isFullyTransparentColor(m[2]))) {
				return 'var(--wp--preset--color--' + m[1] + ', CanvasText)';
			}
		}
		return colorCssValue(color);
	}

	/** Whether a normalized hex color has zero alpha (twin of PHP is_fully_transparent_color()). */
	function isFullyTransparentColor(color) {
		return /^#[0-9a-f]{6}00$/.test(color);
	}

	/**
	 * Whether a style's outline can show text that has a transparent fill
	 * (#215): a width and a color of its own that is not fully transparent.
	 * Twin of PHP has_outline_partner(), which explains it.
	 *
	 * @param {Object} props Properties.
	 * @return {boolean}
	 */
	function hasOutlinePartner(props) {
		var p = props || {};
		if (normalizeStrokeWidth(p.textStrokeWidth) <= 0) return false;
		var color = normalizeColor(p.textStrokeColor);
		return !!color && !isFullyTransparentColor(color);
	}

	/**
	 * The text color of a style as a CSS value, '' for none (#215). A
	 * transparent fill needs an outline that shows, and reads the plain
	 * typography switch. Twin of PHP text_color_css_value(), which explains
	 * it.
	 */
	function textColorCssValue(props) {
		var color = colorCssValue(props.textColor, true);
		if (color === 'transparent') {
			return hasOutlinePartner(props) ? 'var(--typost-plain-fill, transparent)' : '';
		}
		return color;
	}

	/**
	 * The surface of a style browser sample (#215), the twin of the admin
	 * card's admin_preview_surface_css(): the sample carries the style's
	 * real class, so a white text color or an outline would otherwise sit
	 * on the modal's own background. Only for a style with a color or an
	 * outline, and only when the theme has both colors. The theme text
	 * color applies only when the style's class writes no color of its own,
	 * as an inline style would beat the class.
	 *
	 * @param {Object} properties  Resolved style properties.
	 * @param {Object} themeColors {background, text}, '' when unknown.
	 * @return {?Object} Inline style, or null for none.
	 */
	function buildStyleSampleSurface(properties, themeColors) {
		var props = properties || {};
		var theme = themeColors || {};
		var ownColor = textColorCssValue(props);
		if ((!ownColor && normalizeStrokeWidth(props.textStrokeWidth) <= 0) || !theme.background || !theme.text) {
			return null;
		}
		var surface = { backgroundColor: String(theme.background), padding: '4px 8px' };
		if (!ownColor) surface.color = String(theme.text);
		return surface;
	}

	/** The visual element of a Typography Stylist block with its own text color (twin of PHP block_color_selector()). */
	function blockColorSelector(ref) {
		var cls = '.typost-ps-' + ref;
		return '.wp-block-typost.has-text-color > .typost-styled' + cls + cls + cls + cls + cls;
	}

	/**
	 * A style's alignment (#207) as a block alignment value, for Detach
	 * (PR #329 review): the block keeps the alignment it showed under the
	 * style. Start and End follow the text direction. Twin of
	 * styleAlignmentToTextAlign() in the block's utils.js (a parity test
	 * holds them together).
	 *
	 * @param {string}  alignment The style's alignment.
	 * @param {boolean} isRtl     Right-to-left text.
	 * @return {string} 'left', 'center', 'right', 'justify', or '' for none.
	 */
	function alignmentToBlockAlign(alignment, isRtl) {
		switch (normalizeAlignment(alignment)) {
			case 'center':
			case 'justify':
				return normalizeAlignment(alignment);
			case 'start':
				return isRtl ? 'right' : 'left';
			case 'end':
				return isRtl ? 'left' : 'right';
			default:
				return '';
		}
	}

	/**
	 * The attribute change that keeps a style's alignment on a core
	 * Paragraph or Heading block when the style is detached (PR #329
	 * review), or null for none.
	 *
	 * Core stores the text alignment three ways by block and version:
	 * `style.typography.textAlign` (the typography support, WordPress 7.x),
	 * a `textAlign` attribute (Heading before it), or an `align` attribute
	 * (Paragraph before it). `align` is the text alignment only on a block
	 * type without `supports.align`: with it, `align` is the block alignment
	 * (wide, full), which the WordPress 7.1 Heading has. A block that
	 * already has a text alignment keeps it. Core has no rule for
	 * `has-text-align-justify`, so Justify is not kept on core blocks.
	 *
	 * @param {Object}  blockType The registered block type (attributes, supports).
	 * @param {Object}  attrs     The block's attributes.
	 * @param {string}  alignment The detached style's alignment.
	 * @param {boolean} isRtl     Right-to-left text.
	 * @return {?Object} Attributes to set.
	 */
	function buildCoreBlockAlignUpdate(blockType, attrs, alignment, isRtl) {
		var value = alignmentToBlockAlign(alignment, isRtl);
		if (!value || value === 'justify' || !blockType) return null;
		var a = attrs || {};
		var defs = blockType.attributes || {};
		var style = a.style && typeof a.style === 'object' ? a.style : {};
		var typography = style.typography && typeof style.typography === 'object' ? style.typography : {};
		var supports = blockType.supports || {};
		if (supports.typography && supports.typography.textAlign) {
			if (typography.textAlign) return null;
			return { style: Object.assign({}, style, { typography: Object.assign({}, typography, { textAlign: value }) }) };
		}
		if (hasOwn(defs, 'textAlign')) {
			return a.textAlign ? null : { textAlign: value };
		}
		if (hasOwn(defs, 'align') && !supports.align) {
			return a.align ? null : { align: value };
		}
		return null;
	}

	/** Core's kebab form of a palette slug: `accent1` is `accent-1` in class and variable names. */
	function paletteSlugToKebab(slug) {
		return String(slug)
			.replace(/([a-z])([A-Z])/g, '$1-$2')
			.replace(/([a-zA-Z])(\d)/g, '$1-$2')
			.replace(/(\d)([a-zA-Z])/g, '$1-$2')
			.replace(/[\s_]+/g, '-')
			.toLowerCase();
	}

	/**
	 * The font-size value a style's CSS writes, '' for none: a fixed size,
	 * or the responsive clamp (fit styles write the same fallback clamp, see
	 * the PHP twin for why). Styles saved after #233 write rem; a style
	 * without the key writes px exactly as before. buildStyleCssBlock()
	 * writes this value, and Detach (#363) multiplies em values by it.
	 * A fixed size is read as PHP is_fixed_font_size() reads it (#387): a
	 * number by PHP is_numeric() rules (not hex), above 0, up to
	 * FONT_SIZE_MAX.
	 *
	 * @param {Object} props A style's properties.
	 * @return {string}
	 */
	function styleFontSizeCss(props) {
		var p = props && typeof props === 'object' ? props : {};
		var useRem = p.fontSizeUnit === 'rem';
		if (phpIsNumeric(p.fontSize) && Number(p.fontSize) > 0 && Number(p.fontSize) <= FONT_SIZE_MAX) {
			return useRem ? phpFloatStr(pxToRem(p.fontSize)) + 'rem' : phpInt(p.fontSize) + 'px';
		}
		if ((p.fontSize === 'responsive' || p.fontSize === 'fit') &&
			p.fontSizeMin !== undefined && p.fontSizePreferred !== undefined && p.fontSizeMax !== undefined) {
			var min = phpInt(p.fontSizeMin);
			var pref = phpInt(p.fontSizePreferred);
			var max = phpInt(p.fontSizeMax);
			if (useRem) {
				return 'clamp(' + phpFloatStr(pxToRem(min)) + 'rem, ' + phpFloatStr(pxToRem(pref)) + 'rem + ' +
					responsiveZoomVw(min, pref, max) + 'vw, ' + phpFloatStr(pxToRem(max)) + 'rem)';
			}
			var vw = ((max - min) / (RESPONSIVE_FONT_MAX_VIEWPORT - RESPONSIVE_FONT_MIN_VIEWPORT)) * 100;
			return 'clamp(' + min + 'px, ' + round4(pref / 16) + 'rem + ' + round4(vw) + 'vw, ' + max + 'px)';
		}
		return '';
	}

	/**
	 * Whether a core block has a font size of its own: an inline size, or
	 * the slug of a theme size.
	 *
	 * A core block that was made from a Typography Stylist block before
	 * 2.4.0 can still hold that block's size ('inherit', 'responsive',
	 * 'fit' or a number) in `fontSize` (#423, drop-copied-font-size.js).
	 * Its class has no CSS, so the style's size showed. A theme can name a
	 * size "48", so such a value counts when the editor knows that slug.
	 *
	 * @param {Object} attrs The block's attributes.
	 * @return {boolean}
	 */
	function coreBlockHasOwnSize(attrs) {
		var a = attrs && typeof attrs === 'object' ? attrs : {};
		var style = a.style && typeof a.style === 'object' ? a.style : {};
		if (style.typography && typeof style.typography === 'object' && style.typography.fontSize) return true;
		if (!a.fontSize) return false;
		if (!/^(inherit|responsive|fit|\d*\.?\d+)$/.test(String(a.fontSize))) return true;
		var data = typeof window !== 'undefined' && window.wp && window.wp.data;
		var store = data && data.select && data.select('core/block-editor');
		var settings = (store && store.getSettings && store.getSettings()) || {};
		var slug = paletteSlugToKebab(a.fontSize);
		return !!(findFontSizePreset(settings.__experimentalFeatures || {}, slug) ||
			findFontSizePreset({ typography: { fontSizes: settings.fontSizes } }, slug));
	}

	/**
	 * The size a core block's text has after Detach, for its em values
	 * (#363): 'keep' when it does not change — the style sets no size, or
	 * the block's own size setting already beat it (a preset class with
	 * !important, or an inline size) — so em values stay in em; else the
	 * style's size as its CSS writes it, since Detach removes it and the
	 * block falls back to the theme's.
	 *
	 * @param {Object} properties The detached style's resolved properties.
	 * @param {Object} attrs      The core block's attributes.
	 * @return {string} 'keep' or a CSS font-size value.
	 */
	function coreDetachEmBasis(properties, attrs) {
		if (coreBlockHasOwnSize(attrs)) return 'keep';
		return styleFontSizeCss(properties) || 'keep';
	}

	/**
	 * An em basis for Detach, parsed (#363, #364): {keep: true}, a fixed
	 * length {amount, unit} (px or rem, above 0), an expression
	 * {expression} (clamp(), min(), max(), calc() or var()), or null when
	 * the value gives no basis.
	 *
	 * @param {*} value 'keep', or a CSS font-size value.
	 * @return {?Object}
	 */
	function parseEmBasis(value) {
		var basis = typeof value === 'string' ? value.trim() : '';
		if (basis === 'keep') return { keep: true };
		var length = /^(\d*\.?\d+)(px|rem)$/.exec(basis);
		if (length) return Number(length[1]) > 0 ? { amount: Number(length[1]), unit: length[2] } : null;
		return /^(clamp|min|max|calc|var)\(.+\)$/.test(basis) ? { expression: basis } : null;
	}

	/**
	 * Which settings of a style a core block sets for itself (#638). The
	 * block's own value already showed over the style's: it is an inline
	 * style, a preset class with !important, or (the alignment) it turns the
	 * style's guarded rule off. So Detach does not change it, and the notice
	 * must not name it.
	 *
	 * Core writes nothing for an empty value or a number 0 (the string '0'
	 * is a value), so then the style's value showed. A value that a style
	 * cannot hold (a preset size, a weight of 350) counts here, which is why
	 * this does not read readCoreBlockTypography().
	 *
	 * @param {Object} attrs The block's attributes.
	 * @return {Object} Style key => true. `textCase` is the block's
	 *   text-transform only: it does not replace a style's small caps.
	 */
	function coreBlockOwnSettings(attrs) {
		var a = attrs && typeof attrs === 'object' ? attrs : {};
		var style = a.style && typeof a.style === 'object' ? a.style : {};
		var t = style.typography && typeof style.typography === 'object' ? style.typography : {};
		// `align` holds a text alignment on an older Paragraph, and a block
		// width (wide, full) on others: see buildCoreBlockAlignUpdate()
		var alignIsText = ['left', 'center', 'right', 'justify'].indexOf(a.align) !== -1;
		return {
			fontId: !!(a.fontFamily || t.fontFamily),
			fontWeight: !!t.fontWeight,
			fontStyle: !!t.fontStyle,
			fontSize: coreBlockHasOwnSize(a),
			letterSpacing: !!t.letterSpacing,
			lineHeight: !!t.lineHeight,
			textCase: !!t.textTransform,
			alignment: !!(t.textAlign || a.textAlign || alignIsText),
		};
	}

	/**
	 * What a whole block keeps of a style's own values when it is detached
	 * (#346). The values a block setting can hold go to that setting: text
	 * color, margin top and bottom, padding left and right, and (#348) a
	 * positive first line indent in core's Text indent
	 * (style.typography.textIndent) when the block can hold one
	 * (canKeepTextIndent()). A setting the block already has wins. The rest
	 * are reported, so the author knows what went.
	 *
	 * The first line indent is kept only where it showed: with "only after a
	 * paragraph with the same style", the block was indented only when it
	 * followed a block with the style (followsSameStyle, see
	 * blockCarriesStyle()), and otherwise nothing is written or reported.
	 * Text indent is inline on one block, so it indents the block wherever
	 * it is. A hanging (negative) indent is still reported: Text indent has
	 * no matching padding.
	 *
	 * A style's indents are logical and block padding is physical, so the
	 * text direction picks the side. An em value keeps its size through
	 * emBasis (#363), the size the style's em values resolved against:
	 * 'keep' leaves it in em (a core block whose size does not change), a
	 * fixed length multiplies it in that unit (1.5em at 1.25rem is 1.875rem),
	 * and an expression gives calc(N * expression), so a responsive size
	 * matches at every screen width (followsTextSize: core's sidebar shows
	 * such a value as empty, and the notice says so). With no usable basis
	 * it becomes px at the size the text renders at now (fontSizePx,
	 * emConverted), which matches only at the editor's width: a core block
	 * loses the style's size, and a Typography Stylist block's indent moves
	 * from the text element to the wrapper, whose size is another.
	 *
	 * A Typography Stylist block whose text keeps the theme's size (#364:
	 * no size of its own after Detach and none from the style) has two more
	 * ways. Its Line indent reaches the text through --typost-text-indent,
	 * so an em value resolves against the text's own size on every theme
	 * (textIndentInEm): the first line indent stays in em. Its padding stays
	 * on the wrapper, so it needs the theme's size as a value: themeEmBasis,
	 * the size theme.json gives the text, which the caller has checked in the
	 * canvas (readThemeTextSizeBasis()), multiplies the indents as emBasis
	 * does. Without it the indents become px as above.
	 * That block's margins stay in em (keepMarginEm): the style wrote them on
	 * the wrapper too, so the same value gives the same result on every
	 * theme, where a px value measured in the editor might not. A color that
	 * is fully transparent is never kept: the outline that shows such text
	 * has no block setting, and the text would vanish.
	 *
	 * @param {Object} properties The detached style's resolved properties.
	 * @param {Object} attrs      The block's attributes.
	 * @param {Object} [options]
	 * @param {boolean} [options.isRtl]      Right-to-left text.
	 * @param {Array}   [options.palette]    The theme palette, [{slug, color}].
	 * @param {number}  [options.fontSizePx] The rendered font size.
	 * @param {boolean} [options.isFit]      A fit to width block: the style's indents never applied.
	 * @param {boolean} [options.coreBlock]  A core block, which holds no copy of the style's type settings.
	 * @param {boolean} [options.keepMarginEm] The style's margins are on the element the block's margins go to.
	 * @param {boolean} [options.hasGrepRules] The style has GREP rules, which are on its record, not in its properties.
	 * @param {boolean} [options.hasNestedRules] The style has nested rules (#195), also on its record.
	 * @param {boolean} [options.textIndent] The block can hold a Text indent that core renders (#348).
	 * @param {boolean} [options.followsSameStyle] The block before it carries the same style (#348).
	 * @param {string}  [options.emBasis] 'keep', or the CSS font-size the em values resolved against (#363).
	 * @param {boolean} [options.textIndentInEm] The block's Text indent resolves em against the text's own size (#364).
	 * @param {string}  [options.themeEmBasis] The theme's size for the text, checked in the canvas: the indents' basis when emBasis gives none (#364).
	 * @return {{attributes: Object, removed: string[], emConverted: boolean, followsTextSize: boolean}}
	 */
	function buildDetachBlockSettings(properties, attrs, options) {
		var props = properties && typeof properties === 'object' ? properties : {};
		var a = attrs && typeof attrs === 'object' ? attrs : {};
		var opts = options || {};
		var isFit = !!opts.isFit || props.fontSize === 'fit';
		var fontSizePx = typeof opts.fontSizePx === 'number' && isFinite(opts.fontSizePx) && opts.fontSizePx > 0 ? opts.fontSizePx : 0;
		var style = a.style && typeof a.style === 'object' ? a.style : {};
		var attributes = {};
		var removed = [];
		var emConverted = false;
		var followsTextSize = false;
		var nextStyle = null;

		function write(group, side, value) {
			nextStyle = nextStyle || Object.assign({}, style);
			if (!side) {
				nextStyle.color = Object.assign({}, nextStyle.color, { text: value });
				return;
			}
			nextStyle.spacing = Object.assign({}, nextStyle.spacing);
			nextStyle.spacing[group] = Object.assign({}, nextStyle.spacing[group]);
			nextStyle.spacing[group][side] = value;
		}

		// Text color
		var ownColor = style.color && typeof style.color === 'object' ? style.color : {};
		var color = normalizeColor(props.textColor, true);
		if (color && !a.textColor && !ownColor.text) {
			var slug = paletteColorSlug(color);
			if (color === 'transparent') {
				if (hasOutlinePartner(props)) removed.push('textColor');
			} else if (slug) {
				var entry = (Array.isArray(opts.palette) ? opts.palette : []).filter(function (candidate) {
					return candidate && paletteSlugToKebab(candidate.slug) === slug;
				})[0];
				var fallback = paletteColorFallback(color);
				if (entry && !isFullyTransparentColor(normalizeHexColor(entry.color))) {
					attributes.textColor = entry.slug;
				} else if (!entry && fallback && !isFullyTransparentColor(fallback)) {
					write('color', '', fallback);
				} else {
					removed.push('textColor');
				}
			} else if (isFullyTransparentColor(color)) {
				removed.push('textColor');
			} else {
				write('color', '', color);
			}
		}

		// The size the em values resolved against (#363): 'keep', a fixed
		// length, an expression (clamp(), min(), calc(), var()), or none
		var basis = parseEmBasis(opts.emBasis);
		// #364: with none, and no size from the style either, the text keeps
		// the theme's size. The first line indent then stays in em where the
		// block's Text indent resolves em against the text, and the indents
		// take the theme's size when the caller found one ('keep' is no size)
		var themeText = !basis && !styleFontSizeCss(props);
		var themeBasis = themeText ? parseEmBasis(opts.themeEmBasis) : null;
		var indentBasis = basis || (themeBasis && !themeBasis.keep ? themeBasis : null);
		var firstLineBasis = basis || (themeText && opts.textIndentInEm ? { keep: true } : null);

		// Rounds by textual exponent shift; a product String() writes in
		// exponent form (1e-7) would give NaN that way, and is 0 at this
		// precision anyway (PR #368 review)
		function round(x, digits) {
			var rounded = Number(Math.round(Number(x + 'e' + digits)) + 'e-' + digits);
			return isFinite(rounded) ? rounded : Number(x.toFixed(digits));
		}

		// An em value at the size it resolved against (a parsed basis); px at
		// the rendered size when that size is not known
		function emToPx(value, size) {
			if (!/em$/.test(value) || /rem$/.test(value)) return value;
			var n = parseFloat(value);
			if (size && size.keep) return value;
			if (size && size.unit) {
				return String(round(n * size.amount, size.unit === 'rem' ? 4 : 3)) + size.unit;
			}
			if (size && size.expression) {
				followsTextSize = true;
				return 'calc(' + String(n) + ' * ' + size.expression + ')';
			}
			if (!fontSizePx) return value;
			emConverted = true;
			return String(round(n * fontSizePx, 3)) + 'px';
		}

		// Space before and after, and the indents
		var spacing = style.spacing && typeof style.spacing === 'object' ? style.spacing : {};
		function keepLength(group, side, value) {
			if (!value) return;
			var current = spacing[group];
			if (current !== undefined && current !== null && (typeof current !== 'object' || current[side] !== undefined)) return;
			if (group === 'margin') {
				write(group, side, opts.keepMarginEm ? value : emToPx(value, basis));
				return;
			}
			write(group, side, emToPx(value, indentBasis));
		}
		keepLength('margin', 'top', normalizeLength(props.spaceBefore));
		keepLength('margin', 'bottom', normalizeLength(props.spaceAfter));
		if (!isFit) {
			keepLength('padding', opts.isRtl ? 'right' : 'left', normalizeLength(props.indentStart));
			keepLength('padding', opts.isRtl ? 'left' : 'right', normalizeLength(props.indentEnd));
		}

		// The first line indent (#348): a positive one goes to core's Text
		// indent where the block can hold it, and only where it showed. With
		// "only after a paragraph with the same style", the block was indented
		// only when it followed a block with that style; otherwise nothing
		// visible is lost, so nothing is written or named.
		var firstLine = isFit ? '' : normalizeLength(props.firstLineIndent, true);
		var afterSame = firstLine !== '' && indentAfterSameApplies(props);
		var keepsFirstLine = firstLine !== '' && firstLine.charAt(0) !== '-' && !!opts.textIndent;
		if (keepsFirstLine && (!afterSame || opts.followsSameStyle)) {
			var typography = style.typography && typeof style.typography === 'object' ? style.typography : {};
			var ownIndent = typography.textIndent;
			// A Text indent the block has (the string '0' too) already showed
			// over the style's. Core writes nothing for a falsy value (a number
			// 0), so then the style's indent showed (PR #368 review)
			if (!ownIndent) {
				nextStyle = nextStyle || Object.assign({}, style);
				nextStyle.typography = Object.assign({}, nextStyle.typography, { textIndent: emToPx(firstLine, firstLineBasis) });
			}
		}

		// Settings that a core block has of its own did not come from the
		// style, so they are not named (#638)
		var own = opts.coreBlock ? coreBlockOwnSettings(a) : {};

		// No block setting holds these
		if (normalizeStrokeWidth(props.textStrokeWidth) > 0) removed.push('textStrokeWidth');
		if (firstLine && !keepsFirstLine) {
			removed.push('firstLineIndent');
			if (afterSame) removed.push('indentAfterSame');
		}
		if (props.fontSize !== 'fit') {
			if (phpInt(props.wordSpacing)) removed.push('wordSpacing');
			if (normalizeTextWrap(props.textWrap)) removed.push('textWrap');
			if (normalizeHyphens(props.hyphens)) removed.push('hyphens');
			if (opts.coreBlock && !own.alignment && normalizeAlignment(props.alignment) === 'justify') removed.push('alignment');
			if (!own.alignment && normalizeAlignLast(props.alignment, props.alignLast)) removed.push('alignLast');
		}
		// The GREP rules go with the class; text in a fit block never matched
		if (opts.hasGrepRules && !isFit) removed.push('grepRules');
		// So do the nested rules (#195), which skip fit text too
		if (opts.hasNestedRules && !isFit) removed.push('nestedRules');

		// A Typography Stylist block keeps these as its working copy; a core
		// block has only the class
		if (opts.coreBlock) {
			if (phpInt(props.fontId) > 0 && !own.fontId) removed.push('fontId');
			if (props.fontWeight && !own.fontWeight) removed.push('fontWeight');
			if (props.fontStyle && !own.fontStyle) removed.push('fontStyle');
			if (props.fontSize && props.fontSize !== 'inherit' && !own.fontSize) removed.push('fontSize');
			if (phpInt(props.letterSpacing) && !own.letterSpacing) removed.push('letterSpacing');
			if (props.lineHeight && !own.lineHeight) removed.push('lineHeight');
			if (Array.isArray(props.features) && props.features.length) removed.push('features');
			if (props.fontVariationSettings) removed.push('fontVariationSettings');
			if (normalizeHang(props.initialHang) > 0) removed.push('initialHang');
			// The block's own case is text-transform; a style's small caps are
			// font-variant-caps, which showed with it and are lost
			if (props.textCase && (!own.textCase || isSmallCapsCase(normalizeTextCase(props.textCase)))) removed.push('textCase');
		}

		if (nextStyle) attributes.style = nextStyle;
		return { attributes: attributes, removed: removed, emConverted: emConverted, followsTextSize: followsTextSize };
	}

	/**
	 * The editor's color palette as [{slug, color}], [] outside the block
	 * editor. Every origin, because a style can use a site, theme or default
	 * color, and core sets settings.colors to only one of them
	 * (custom ?? theme ?? default). The default origin only when the theme
	 * keeps it: with defaultPalette false core prints no CSS for those colors,
	 * so a kept slug would show nothing.
	 */
	function readEditorPalette() {
		var data = typeof window !== 'undefined' && window.wp && window.wp.data;
		var store = data && data.select && data.select('core/block-editor');
		var settings = store && store.getSettings ? store.getSettings() : null;
		if (!settings) return [];
		var color = settings.__experimentalFeatures && settings.__experimentalFeatures.color;
		var palette = color && color.palette;
		if (palette) {
			return [].concat(palette.custom || [], palette.theme || [], color.defaultPalette === false ? [] : (palette.default || []));
		}
		return Array.isArray(settings.colors) ? settings.colors : [];
	}

	/**
	 * The font size a block's text renders at now, in px, or null when the
	 * block is not rendered (#346): the canvas iframe's copy first, since
	 * the editor page has no blocks when the canvas is an iframe.
	 *
	 * @param {string} clientId
	 * @return {?number}
	 */
	function measureBlockFontSize(clientId) {
		if (!clientId || typeof document === 'undefined') return null;
		var canvas = document.querySelector('iframe[name="editor-canvas"]');
		var docs = [canvas && canvas.contentDocument, document];
		for (var i = 0; i < docs.length; i++) {
			var block = docs[i] && docs[i].querySelector('[data-block="' + clientId + '"]');
			if (block) {
				var el = block.querySelector('.typost-block-content') || block;
				var size = parseFloat(docs[i].defaultView.getComputedStyle(el).fontSize);
				return isFinite(size) && size > 0 ? size : null;
			}
		}
		return null;
	}

	/**
	 * The font size theme.json gives a text element, as the CSS core's
	 * global styles write for it, or '' (#364). A heading takes
	 * styles.elements.h1…h6, else styles.elements.heading; a paragraph the
	 * root styles.typography (body text). A preset reference
	 * (var:preset|font-size|x-large, or the var() form the core data store
	 * returns) becomes its custom property, as core's style engine writes it,
	 * or the preset's own length when its CSS value is a plain px or rem
	 * length (a preset that is not fluid). With fluid typography on, a plain
	 * size is the clamp() core computes for it (fluidFontSizeValue()). A size
	 * in % is left out: on the wrapper's padding it would be a share of the
	 * width.
	 *
	 * This reads what theme.json and the Site Editor's user styles set, not
	 * a theme's own CSS: the caller checks the value in the canvas.
	 *
	 * @param {?Object}   styles       The global styles' styles tree (readGlobalStylesTree()).
	 * @param {?Object}   features     The editor's __experimentalFeatures.
	 * @param {string}    tagName      The text element's tag (h1…h6, p).
	 * @param {?Function} computeFluid Core's fluid size function, if any.
	 * @return {string}
	 */
	function themeTextSizeCss(styles, features, tagName, computeFluid) {
		var st = styles && typeof styles === 'object' ? styles : {};
		var elements = st.elements && typeof st.elements === 'object' ? st.elements : {};
		var tag = String(tagName || '').toLowerCase();
		function sizeOf(node) {
			var typography = node && typeof node === 'object' ? node.typography : null;
			return typography && typeof typography === 'object' ? typography.fontSize : null;
		}
		var size = null;
		if (/^h[1-6]$/.test(tag)) {
			size = sizeOf(elements[tag]) || sizeOf(elements.heading);
		} else if (tag === 'p') {
			size = sizeOf(st);
		}
		if (typeof size !== 'string' || !size.trim() || size.indexOf('%') !== -1) return '';
		size = size.trim();
		var settings = features && typeof features === 'object' ? features : {};
		if (size.indexOf('var:') === 0) {
			// Core's getCSSValueFromRawStyle()
			size = 'var(--wp--' + size.slice(4).split('|').map(paletteSlugToKebab).join('--') + ')';
		}
		var preset = /^var\(--wp--preset--font-size--([a-z0-9-]+)\)$/.exec(size);
		if (preset) {
			// A preset whose CSS value is a plain length (not fluid) gives that
			// length, so Detach writes a value the sidebar shows; a fluid one
			// stays the custom property
			var entry = findFontSizePreset(settings, preset[1]);
			var value = entry ? fluidFontSizeValue(String(entry.size || '').trim(), entry.fluid, settings, computeFluid) : '';
			return /^\d*\.?\d+(px|rem)$/.test(value) ? value : size;
		}
		return fluidFontSizeValue(size, undefined, settings, computeFluid);
	}

	/**
	 * A font size preset from the editor's settings by slug (#364): the
	 * site's own (custom) first, then the theme's, then core's defaults, the
	 * order in which the later origin's custom property wins.
	 *
	 * @param {Object} settings The editor's __experimentalFeatures.
	 * @param {string} slug     The preset slug, kebab-cased.
	 * @return {?Object} {slug, size, fluid}
	 */
	function findFontSizePreset(settings, slug) {
		var typography = settings.typography && typeof settings.typography === 'object' ? settings.typography : {};
		var sizes = typography.fontSizes;
		var lists = Array.isArray(sizes) ? [sizes] : (sizes && typeof sizes === 'object' ? [sizes.custom, sizes.theme, sizes.default] : []);
		for (var i = 0; i < lists.length; i++) {
			var list = Array.isArray(lists[i]) ? lists[i] : [];
			for (var j = 0; j < list.length; j++) {
				if (list[j] && typeof list[j].slug === 'string' && paletteSlugToKebab(list[j].slug) === slug) return list[j];
			}
		}
		return null;
	}

	/**
	 * The CSS core's global styles write for a font size (#364): core's
	 * getTypographyFontSizeValue({size, fluid}, settings). With fluid
	 * typography on (for the site or for a preset), a size core can scale is
	 * the clamp() that computeFluid (wp.blockEditor.getComputedFluidTypographyValue)
	 * gives; a preset with fluid false, a value core cannot scale (clamp(),
	 * var()) and no computeFluid keep the size.
	 *
	 * @param {string}    size         The size.
	 * @param {*}         presetFluid  The preset's fluid setting, undefined for a styles value.
	 * @param {Object}    settings     The editor's __experimentalFeatures.
	 * @param {?Function} computeFluid Core's fluid size function, if any.
	 * @return {string}
	 */
	function fluidFontSizeValue(size, presetFluid, settings, computeFluid) {
		if (!size || size === '0' || presetFluid === false || typeof computeFluid !== 'function') return size;
		var fluidOn = function (fluid) {
			return fluid === true || (!!fluid && typeof fluid === 'object' && Object.keys(fluid).length > 0);
		};
		var typography = settings.typography && typeof settings.typography === 'object' ? settings.typography : {};
		if (!fluidOn(typography.fluid) && !fluidOn(presetFluid)) return size;
		// Core's getFluidTypographyOptionsFromSettings(): with fluid on for
		// the site, the layout's wide size is the default maximum viewport,
		// when core's getTypographyValueAndUnit() reads it: a string or a
		// number, which isFinite() (coercing, as core calls it) turns into px,
		// then digits with rem, px or em, nothing trimmed. Passed on as it is,
		// and only when it is truthy, as core tests it: the number 0 gives
		// no wide size (the string '0' does)
		var wideSize = settings.layout && settings.layout.wideSize;
		var wideOk = (typeof wideSize === 'string' || typeof wideSize === 'number') &&
			/^(\d*\.?\d+)(rem|px|em)$/.test(isFinite(wideSize) ? wideSize + 'px' : String(wideSize));
		var siteOptions = typography.fluid;
		if (fluidOn(typography.fluid) && wideOk && wideSize) {
			siteOptions = Object.assign({ maxViewportWidth: wideSize }, typeof typography.fluid === 'object' ? typography.fluid : {});
		}
		var options = siteOptions && typeof siteOptions === 'object' ? siteOptions : {};
		var own = presetFluid && typeof presetFluid === 'object' ? presetFluid : {};
		var computed = null;
		try {
			computed = computeFluid({
				minimumFontSize: own.min,
				maximumFontSize: own.max,
				fontSize: size,
				minimumFontSizeLimit: options.minFontSize,
				maximumViewportWidth: options.maxViewportWidth,
				minimumViewportWidth: options.minViewportWidth,
			});
		} catch (e) {
			computed = null;
		}
		return typeof computed === 'string' && computed ? computed : size;
	}

	/** Merge two global styles trees, the second over the first (plain objects only). */
	function mergeStyleTrees(base, over) {
		var isObject = function (value) {
			return !!value && typeof value === 'object' && !Array.isArray(value);
		};
		if (!isObject(over)) return isObject(base) ? base : null;
		if (!isObject(base)) return over;
		var merged = Object.assign({}, base);
		Object.keys(over).forEach(function (key) {
			merged[key] = isObject(base[key]) && isObject(over[key]) ? mergeStyleTrees(base[key], over[key]) : over[key];
		});
		return merged;
	}

	/**
	 * The global styles' styles tree in the editor, or null (#364): the
	 * block editor's __experimentalStyles where an editor sets it, else the
	 * theme's base global styles from the core data store with the Site
	 * Editor's user styles merged over them, as core merges them for the
	 * page. WordPress 7.1's post editor has no __experimentalStyles (checked
	 * on 7.1.3: core's block-editor.php and dist scripts never set it there),
	 * and its editor loads both records. A record not loaded yet reads as
	 * missing, so Detach then keeps px.
	 *
	 * @param {Object} wp       window.wp.
	 * @param {Object} settings The block editor settings.
	 * @return {?Object}
	 */
	function readGlobalStylesTree(wp, settings) {
		if (settings.__experimentalStyles && typeof settings.__experimentalStyles === 'object') {
			return settings.__experimentalStyles;
		}
		var base = null;
		var user = null;
		// Everything that touches the store is inside the try: the two
		// selectors are experimental, and a failure here must leave Detach
		// with px, never stop it
		try {
			var core = wp.data.select('core');
			if (!core) return null;
			var theme = core.__experimentalGetCurrentThemeBaseGlobalStyles ? core.__experimentalGetCurrentThemeBaseGlobalStyles() : null;
			base = theme && theme.styles;
			var id = core.__experimentalGetCurrentGlobalStylesId ? core.__experimentalGetCurrentGlobalStylesId() : null;
			var record = id && core.getEditedEntityRecord ? core.getEditedEntityRecord('root', 'globalStyles', id) : null;
			user = record && record.styles;
		} catch (e) {
			return null;
		}
		return mergeStyleTrees(base, user);
	}

	/**
	 * The theme.json size of a Typography Stylist block's text, when the
	 * canvas proves it is the size the text renders at, else '' (#364).
	 * Detach multiplies the padding by it, so the padding follows the text
	 * size on the published page. The proof: a hidden probe in the block's
	 * wrapper takes padding-left: calc(1 * size), and it must come out at the
	 * text's measured size (within 0.1px). The probe uses padding on an
	 * element with the wrapper's font size, which is how the kept padding
	 * resolves. It fails when the theme sets the size in its own CSS (the
	 * theme.json value is then another), when the browser rejects the value,
	 * and when the block is not rendered. One width only: a theme CSS size
	 * that equals the theme.json size at the canvas width but not at others
	 * passes (not handled).
	 *
	 * @param {string} clientId
	 * @return {string} The CSS size, or ''.
	 */
	function readThemeTextSizeBasis(clientId) {
		var wp = typeof window !== 'undefined' ? window.wp : null;
		var store = wp && wp.data && wp.data.select && wp.data.select('core/block-editor');
		var settings = store && store.getSettings ? store.getSettings() : null;
		if (!clientId || !settings || typeof document === 'undefined') return '';
		var tree = readGlobalStylesTree(wp, settings);
		if (!tree) return '';
		var canvas = document.querySelector('iframe[name="editor-canvas"]');
		var docs = [canvas && canvas.contentDocument, document];
		for (var i = 0; i < docs.length; i++) {
			var block = docs[i] && docs[i].querySelector('[data-block="' + clientId + '"]');
			var text = block && block.querySelector('.typost-block-content');
			if (!block) continue;
			if (!text) return '';
			var view = docs[i].defaultView;
			var size = themeTextSizeCss(
				tree,
				settings.__experimentalFeatures,
				text.tagName,
				wp.blockEditor && wp.blockEditor.getComputedFluidTypographyValue
			);
			var measured = parseFloat(view.getComputedStyle(text).fontSize);
			if (!size || !(measured > 0)) return '';
			var probe = docs[i].createElement('div');
			probe.setAttribute('aria-hidden', 'true');
			probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;overflow:hidden;margin:0;border:0;padding:0;font-size:inherit;';
			probe.style.paddingLeft = 'calc(1 * ' + size + ')';
			// The browser rejected the value
			if (!probe.style.paddingLeft) return '';
			block.appendChild(probe);
			var px;
			try {
				px = parseFloat(view.getComputedStyle(probe).paddingLeft);
			} finally {
				block.removeChild(probe);
			}
			return isFinite(px) && Math.abs(px - measured) <= 0.1 ? size : '';
		}
		return '';
	}

	/**
	 * Whether Detach can keep a first line indent in a block's Text indent
	 * (#348): the block type has core's typography.textIndent support, core
	 * renders it, and the theme shows the control.
	 *
	 * - Support: core Paragraph has it from WordPress 7.0, core Heading has
	 *   none. The Typography Stylist block declares it on every version, so
	 *   the support alone does not prove that core renders it.
	 * - Core renders it: its style map (wp.blocks.__EXPERIMENTAL_STYLE_PROPERTY)
	 *   lists textIndent from WordPress 7.0, the release that added the
	 *   output in block-supports/typography.php. Before that the value would
	 *   be saved and shown nowhere.
	 * - The theme setting typography.textIndent false hides the sidebar
	 *   control (useHasTextIndentControl() reads it), while a stored value
	 *   still renders, so the author could neither see nor change it. A
	 *   block-level setting wins over the global one; any other value
	 *   ('subsequent', 'all', unset) shows the control.
	 *
	 * @param {?Object} blockType     The registered block type.
	 * @param {?Object} styleProperty Core's style property map.
	 * @param {?Object} features      The editor's __experimentalFeatures.
	 * @param {string}  blockName     The block name, for block-level settings.
	 * @return {boolean}
	 */
	function canKeepTextIndent(blockType, styleProperty, features, blockName) {
		var supports = blockType && blockType.supports;
		if (!supports || !supports.typography || !supports.typography.textIndent) return false;
		if (!styleProperty || !styleProperty.textIndent) return false;
		var f = features || {};
		var own = f.blocks && f.blocks[blockName] && f.blocks[blockName].typography;
		var setting = own && own.textIndent !== undefined ? own.textIndent : (f.typography && f.typography.textIndent);
		return setting !== false;
	}

	/**
	 * Whether a block carries a paragraph style the way the style's "only
	 * after a paragraph with the same style" rule sees it (#348). The rule is
	 * `:is(W, S) + S` with S the style's class on a .typost-styled element
	 * and W a .wp-block-typost wrapper with S as a child
	 * (paragraphLayoutCss()), so the block before counts when it is:
	 *
	 * - a Typography Stylist block whose styleClass is the style (its visual
	 *   copy always carries typost-styled; a fit block counts, since W has no
	 *   fit guard);
	 * - any other block whose className carries typost-styled and the style
	 *   (core Paragraph and Heading, #219).
	 *
	 * The numeric id and the legacy id both count, as in the CSS.
	 *
	 * @param {?{name: string, attributes: Object}} block The block before.
	 * @param {?Object} style The style ({id, legacyId}).
	 * @return {boolean}
	 */
	function blockCarriesStyle(block, style) {
		if (!block || !style) return false;
		var attrs = block.attributes || {};
		var tokens;
		if (block.name === 'typost/block') {
			tokens = classTokens(attrs.styleClass);
		} else {
			tokens = classTokens(attrs.className);
			if (tokens.indexOf('typost-styled') === -1) return false;
		}
		var refs = [String(style.id)];
		if (style.legacyId) refs.push(String(style.legacyId));
		return refs.some(function (ref) {
			return tokens.indexOf('typost-ps-' + ref) !== -1;
		});
	}

	/**
	 * canKeepTextIndent() for a block name, from the editor (#348). False
	 * outside the block editor.
	 *
	 * @param {string} blockName
	 * @return {boolean}
	 */
	function readTextIndentSupport(blockName) {
		var wp = typeof window !== 'undefined' ? window.wp : null;
		if (!wp || !wp.blocks || !wp.blocks.getBlockType) return false;
		var store = wp.data && wp.data.select && wp.data.select('core/block-editor');
		var settings = store && store.getSettings ? store.getSettings() : null;
		return canKeepTextIndent(
			wp.blocks.getBlockType(blockName),
			wp.blocks.__EXPERIMENTAL_STYLE_PROPERTY,
			settings && settings.__experimentalFeatures,
			blockName
		);
	}

	/**
	 * The block before a block in the same parent, as {name, attributes}, or
	 * null (#348). The editor's block order stands for the published page:
	 * adjacent blocks are adjacent elements there, except where a block
	 * renders nothing.
	 *
	 * @param {string} clientId
	 * @return {?{name: string, attributes: Object}}
	 */
	function readPreviousBlock(clientId) {
		var wp = typeof window !== 'undefined' ? window.wp : null;
		var store = wp && wp.data && wp.data.select && wp.data.select('core/block-editor');
		if (!clientId || !store || !store.getPreviousBlockClientId) return null;
		var previous = store.getPreviousBlockClientId(clientId);
		if (!previous) return null;
		return { name: store.getBlockName(previous), attributes: store.getBlockAttributes(previous) || {} };
	}

	/**
	 * The alignment declarations of a style (#207), for its guarded rule.
	 * Twin of PHP alignment_declarations(): text-align-last only with
	 * justify, and a centered or end-aligned style with a hang turns the
	 * hang off.
	 *
	 * @param {Object} props Resolved properties.
	 * @param {number} hang  The style's normalized hang.
	 * @return {string[]}
	 */
	function alignmentDeclarations(props, hang) {
		var alignment = normalizeAlignment(props.alignment);
		if (!alignment) return [];
		var rules = ['text-align: ' + alignment];
		var last = normalizeAlignLast(alignment, props.alignLast);
		if (last) {
			rules.push('text-align-last: ' + last);
		}
		if (hang > 0 && (alignment === 'center' || alignment === 'end')) {
			rules.push('--typost-hang-on: 0');
		}
		return rules;
	}

	// Units an indent or spacing value (#199) can use, with the largest value
	// each accepts. Mirrors LENGTH_MAX in PHP.
	var LENGTH_MAX = { px: 1000, em: 50 };

	// Indents and paragraph spacing (#199) that are plain lengths, zero or
	// more: left and right indent (logical start and end) and space before
	// and after. The first line indent can be negative and is a Based On
	// group with indentAfterSame. Mirrors SPACING_PROPERTIES in PHP.
	var SPACING_PROPERTIES = ['indentStart', 'indentEnd', 'spaceBefore', 'spaceAfter'];

	/**
	 * An indent or spacing value (#199) in its stored form, such as '1.5em'
	 * or '24px'; '' for zero, anything without a px/em unit, and a negative
	 * value unless allowNegative (the first line indent). Capped at
	 * LENGTH_MAX and rounded to three decimals the way normalizeHang()
	 * rounds, so it prints like PHP normalize_length().
	 *
	 * @param {*}       value         Raw value.
	 * @param {boolean} allowNegative Accept a negative value.
	 * @return {string}
	 */
	function normalizeLength(value, allowNegative) {
		if (typeof value !== 'string') return '';
		var m = /^\s*(-?)(\d+(?:\.\d*)?|\.\d+)\s*(px|em)\s*$/i.exec(value);
		if (!m) return '';
		var unit = m[3].toLowerCase();
		var n = Math.min(Number(m[2]), LENGTH_MAX[unit]);
		// Below 0.0005 rounds to 0; String() would also print it as '1e-7'
		if (!isFinite(n) || n < 0.0005) return '';
		var negative = m[1] === '-';
		if (negative && !allowNegative) return '';
		return (negative ? '-' : '') + String(Number(Math.round(Number(n + 'e3')) + 'e-3')) + unit;
	}

	/**
	 * Whether a style's first line indent applies only after a paragraph
	 * with the same style (#199): only with a positive indent, since a
	 * hanging indent shapes every paragraph. Twin of PHP
	 * indent_after_same_applies().
	 */
	function indentAfterSameApplies(props) {
		var first = normalizeLength((props || {}).firstLineIndent, true);
		return first !== '' && first.charAt(0) !== '-' && props.indentAfterSame === true;
	}

	/**
	 * The indent and paragraph spacing rules of a style (#199). Twin of PHP
	 * paragraph_layout_css(), which explains each rule; the shared fixture
	 * paragraph-layout-css.json holds both to the same text.
	 *
	 * @param {Object}   props Resolved properties.
	 * @param {number}   hang  The style's normalized hang.
	 * @param {string[]} ids   The style's id, then its legacy id if any.
	 * @return {string} CSS rule blocks separated by a blank line, or ''.
	 */
	function paragraphLayoutCss(props, hang, ids) {
		var isFit = props.fontSize === 'fit';
		var start = isFit ? '' : normalizeLength(props.indentStart);
		var end = isFit ? '' : normalizeLength(props.indentEnd);
		var first = isFit ? '' : normalizeLength(props.firstLineIndent, true);
		var after = first !== '' && indentAfterSameApplies(props);
		var before = normalizeLength(props.spaceBefore);
		var afterSpace = normalizeLength(props.spaceAfter);

		var hanging = first !== '' && first.charAt(0) === '-' ? first.slice(1) : '';
		var padStart = start && hanging ? 'calc(' + start + ' + ' + hanging + ')' : (start || hanging);

		var indents = [];
		if (padStart || end) {
			indents.push('box-sizing: border-box');
		}
		if (padStart) {
			indents.push('padding-inline-start: ' + padStart);
		}
		if (end) {
			indents.push('padding-inline-end: ' + end);
		}
		var indentRules = [];
		if (first) {
			indentRules.push('text-indent: ' + first);
			if (hang > 0) {
				indentRules.push('--typost-hang-on: 0');
			}
		}
		if (!after) {
			indents = indents.concat(indentRules);
		}
		var margins = [];
		if (before) {
			margins.push('margin-block-start: ' + before);
		}
		if (afterSpace) {
			margins.push('margin-block-end: ' + afterSpace);
		}

		if (!indents.length && !margins.length && !after) return '';

		var main = [];
		var block = [];
		var wrapper = [];
		var inner = [];
		var previous = [];
		ids.forEach(function (ref) {
			var cls = '.typost-ps-' + ref;
			var s = '.typost-styled' + cls + cls + cls + cls + cls;
			var w = '.wp-block-typost:has(> ' + s + ')';
			main.push(cls, s);
			block.push(s);
			wrapper.push(w);
			inner.push('.wp-block-typost > ' + s);
			previous.push(w, s);
		});
		// Either class of the style can come before either class, so the one
		// :is() lists every form
		var next = [];
		block.forEach(function (s) {
			next.push(':is(' + previous.join(', ') + ') + ' + s + INDENT_GUARD);
			next.push(':is(' + previous.join(', ') + ') + .wp-block-typost > ' + s + INDENT_GUARD);
		});

		function rule(selectors, declarations) {
			return selectors.join(',\n') + ' {\n    ' + declarations.join(';\n    ') + ';\n}';
		}
		var blocks = [];
		if (indents.length) {
			blocks.push(rule(main.map(function (part) {
				return part + INDENT_GUARD;
			}), indents));
		}
		if (margins.length) {
			blocks.push(rule(main, margins));
			blocks.push(rule(wrapper, margins));
			var zero = [];
			if (before) zero.push('margin-block-start: 0');
			if (afterSpace) zero.push('margin-block-end: 0');
			blocks.push(rule(inner, zero));
		}
		if (after) {
			blocks.push(rule(next, indentRules));
		}
		return blocks.join('\n\n');
	}

	/** True for the case values that use font-variant-caps. */
	function isSmallCapsCase(value) {
		var c = normalizeTextCase(value);
		return c === 'small-caps' || c === 'all-small-caps';
	}

	/**
	 * CSS declarations for a case setting (#214), as [property, value]
	 * pairs. Twin of caseDeclarations() in core utils.js and of
	 * case_declarations() in PHP (see there for why every value sets both
	 * text-transform and font-variant-caps). Order matters: it is part of
	 * the byte-identical style CSS.
	 */
	function caseDeclarations(textCase, fakeSmallCaps) {
		var c = normalizeTextCase(textCase);
		if (!c) return [];
		if (isSmallCapsCase(c)) {
			return [
				['text-transform', 'none'],
				['font-variant-caps', c],
				['font-synthesis-small-caps', fakeSmallCaps === false ? 'none' : 'auto'],
			];
		}
		return [
			['text-transform', c],
			['font-variant-caps', 'normal'],
		];
	}

	/**
	 * The fake small caps choice as stored: false only when it is off for a
	 * small caps value; true otherwise (it has no effect on other values).
	 */
	function effectiveFakeSmallCaps(textCase, fakeSmallCaps) {
		return !(isSmallCapsCase(textCase) && fakeSmallCaps === false);
	}

	/**
	 * Compare current editor state against a stored style's properties.
	 * Returns true if any property differs.
	 */
	function isStyleModified(state, styleProps) {
		if (!state || !styleProps) return false;

		// Compare fontId. Set on the text only, never the theme's (#278)
		var stateFontId = persistableFontId(state);
		var styleFontId = styleProps.fontId || 0;
		if (String(stateFontId) !== String(styleFontId)) return true;

		// Compare fontWeight. Set on the text only (#278). '' is no weight of
		// its own, the same as a style without a weight, and 400 is a weight
		// (#614): under a style with no weight, text set to 400 renders 400
		// (an inline declaration beats the class), not the theme's weight. A
		// provider that does not report explicitFontWeight reports the
		// rendered weight, '400' for none, so for it unset still counts as 400.
		var unsetWeight = state.explicitFontWeight === undefined ? '400' : '';
		var stateWeight = persistableFontWeight(state) || unsetWeight;
		var styleWeight = styleProps.fontWeight || unsetWeight;
		if (stateWeight !== styleWeight) return true;

		// Compare fontStyle ('' = inherit; 'normal' is a distinct forced-upright
		// choice). Explicit only — <em>-derived italic must not flag "(modified)"
		if (persistableFontStyle(state) !== (styleProps.fontStyle || '')) return true;

		// Compare fontSize
		var stateFontSize = state.fontSize || 'inherit';
		var styleFontSize = styleProps.fontSize || 'inherit';
		if (stateFontSize !== styleFontSize) return true;

		// Compare responsive/fit font size values (fit stores the same
		// min/pref/max trio as its no-container-query fallback clamp)
		if (stateFontSize === 'responsive' || stateFontSize === 'fit') {
			if ((state.fontSizeMin || 16) !== (styleProps.fontSizeMin || 16)) return true;
			if ((state.fontSizePreferred || 24) !== (styleProps.fontSizePreferred || 24)) return true;
			if ((state.fontSizeMax || 32) !== (styleProps.fontSizeMax || 32)) return true;
		}

		// Compare fit max-size cap (0 = uncapped)
		if (stateFontSize === 'fit') {
			if ((state.fitMaxSize || 0) !== (styleProps.fitMaxSize || 0)) return true;
		}

		// Compare letterSpacing as the whole number a style stores, as
		// propertyValuesEqual() does (#398): '40' from an extension is 40, and
		// none is 0. stylePropertyOverrides() in utils.js has the same rule.
		if (phpInt(state.letterSpacing) !== phpInt(styleProps.letterSpacing)) return true;

		// Compare lineHeight with a tolerance: the stored value has been
		// through PHP floatval and JSON (1.6 came back as
		// 1.6000000000000001 once, QA finding PS-8), and a strict compare
		// would flag "(modified)" forever on a style nobody touched.
		if (Math.abs((state.lineHeight || 0) - (styleProps.lineHeight || 0)) > LINE_HEIGHT_TOLERANCE) return true;

		// Compare features
		var stateFeatures = (state.features || state.selectedFeatures || []).slice().sort();
		var styleFeatures = (styleProps.features || []).slice().sort();
		if (stateFeatures.length !== styleFeatures.length) return true;
		for (var i = 0; i < stateFeatures.length; i++) {
			if (stateFeatures[i] !== styleFeatures[i]) return true;
		}

		// Compare fontVariationSettings
		if ((state.fontVariationSettings || '') !== (styleProps.fontVariationSettings || '')) return true;

		// Compare the hanging initial (#242) only when the editor reports it.
		// It is block-level (::first-letter cannot reach an inline span), so
		// the inline editor never sends the key — comparing there would pin
		// "(modified)" on every use of a style that has a hang.
		if (state.initialHang !== undefined && normalizeHang(state.initialHang) !== normalizeHang(styleProps.initialHang)) return true;

		// Case (#214). Both core editors report it (a span stores its own
		// case since the inline editor got a Case control); an editor that
		// does not send the key is not compared.
		if (state.textCase !== undefined) {
			if (normalizeTextCase(state.textCase) !== normalizeTextCase(styleProps.textCase)) return true;
			if (effectiveFakeSmallCaps(state.textCase, state.fakeSmallCaps) !== effectiveFakeSmallCaps(styleProps.textCase, styleProps.fakeSmallCaps)) return true;
		}

		// Alignment, word spacing and line breaking (#207): only the admin
		// Edit form reports them (the editors have no control for them), so
		// an editor's badge never compares them.
		if (state.alignment !== undefined) {
			if (normalizeAlignment(state.alignment) !== normalizeAlignment(styleProps.alignment)) return true;
			if (normalizeAlignLast(state.alignment, state.alignLast) !== normalizeAlignLast(styleProps.alignment, styleProps.alignLast)) return true;
		}
		if (state.wordSpacing !== undefined && phpInt(state.wordSpacing) !== phpInt(styleProps.wordSpacing)) return true;
		if (state.textWrap !== undefined && normalizeTextWrap(state.textWrap) !== normalizeTextWrap(styleProps.textWrap)) return true;
		// Hyphenation (#208): the same rule, compared as a group
		if (state.hyphens !== undefined && groupSignature('hyphens', state) !== groupSignature('hyphens', styleProps)) return true;

		// Indents and paragraph spacing (#199): the same rule, only the admin
		// Edit form reports them
		for (var s = 0; s < SPACING_PROPERTIES.length; s++) {
			var spacingKey = SPACING_PROPERTIES[s];
			if (state[spacingKey] !== undefined && normalizeLength(state[spacingKey]) !== normalizeLength(styleProps[spacingKey])) return true;
		}
		if (state.firstLineIndent !== undefined) {
			if (normalizeLength(state.firstLineIndent, true) !== normalizeLength(styleProps.firstLineIndent, true)) return true;
			if (indentAfterSameApplies(state) !== indentAfterSameApplies(styleProps)) return true;
		}
		// Text color and outline (#215): style-only like #207, so only the
		// admin Edit form reports them
		if (state.textColor !== undefined && comparableColor(state.textColor, true) !== comparableColor(styleProps.textColor, true)) return true;
		if (state.textStrokeWidth !== undefined && groupSignature('textStrokeWidth', state) !== groupSignature('textStrokeWidth', styleProps)) return true;

		return false;
	}

	/**
	 * The size unit new styles write: 'px' only when the site asks for it
	 * (typostData.newFontSizeUnit, #248), else 'rem' (#233).
	 */
	function resolveNewStyleUnit(unit) {
		return unit === 'px' ? 'px' : 'rem';
	}

	/**
	 * Build properties object from current editor state.
	 *
	 * @param {Object} state     Editor state from typost_current_editor_state.
	 * @param {string} [newUnit] The site's unit for new sizes ('rem' default).
	 */
	function buildPropertiesFromState(state, newUnit) {
		var properties = {};
		if (!state) return properties;
		// Set on the text only: an inherited font or weight is not stored,
		// so Detach and Save do not write the theme's (#278)
		var fontId = persistableFontId(state);
		if (fontId) {
			properties.fontId = fontId;
		}
		var fontWeight = persistableFontWeight(state);
		if (fontWeight) {
			properties.fontWeight = fontWeight;
		}
		// '' means inherit (not stored); 'normal' is a real forced-upright
		// choice. Explicit only — never <em>-derived italic (see persistableFontStyle)
		var fontStyle = persistableFontStyle(state);
		if (fontStyle) {
			properties.fontStyle = fontStyle;
		}
		if (state.fontSize && state.fontSize !== 'inherit') {
			properties.fontSize = state.fontSize;
			// A style saved now is new content: its sizes are written in the
			// site's new-content unit, rem (#233) unless the Options setting
			// asks for px (#248). Not taken from the editor, because a
			// block's unit only keeps its own saved markup unchanged. Update
			// Style keeps the unit of a style that already has a size
			// (buildPropertiesForStyleSave).
			properties.fontSizeUnit = resolveNewStyleUnit(newUnit);
		}
		// Fit mode: the max-size cap is part of the fit look. Always stored
		// (0 = uncapped) so applying a fit style is deterministic.
		if (state.fontSize === 'fit') {
			properties.fitMaxSize = state.fitMaxSize || 0;
		}
		// The min/preferred/max trio only means something in responsive and
		// fit modes (fit stores it as its fallback clamp). Every editor state
		// carries the trio at its defaults, so storing it unconditionally
		// gave every fixed-size and inherit style three junk numbers that
		// "Update Style" then spread to older styles (QA finding PS-3).
		if (state.fontSize === 'responsive' || state.fontSize === 'fit') {
			if (state.fontSizeMin) {
				properties.fontSizeMin = state.fontSizeMin;
			}
			if (state.fontSizePreferred) {
				properties.fontSizePreferred = state.fontSizePreferred;
			}
			if (state.fontSizeMax) {
				properties.fontSizeMax = state.fontSizeMax;
			}
		}
		if (state.letterSpacing) {
			properties.letterSpacing = state.letterSpacing;
		}
		if (state.lineHeight) {
			properties.lineHeight = roundLineHeight(state.lineHeight);
		}
		if (state.features && state.features.length > 0) {
			properties.features = state.features;
		} else if (state.selectedFeatures && state.selectedFeatures.length > 0) {
			properties.features = state.selectedFeatures;
		}
		if (state.fontVariationSettings) {
			properties.fontVariationSettings = state.fontVariationSettings;
		}
		// 0 = no hang, never stored (absent and 0 render the same)
		if (normalizeHang(state.initialHang) > 0) {
			properties.initialHang = normalizeHang(state.initialHang);
		}
		// Default case is never stored; fakeSmallCaps only when it is off
		// for a small caps value (absent = allowed)
		var textCase = normalizeTextCase(state.textCase);
		if (textCase) {
			properties.textCase = textCase;
			if (!effectiveFakeSmallCaps(textCase, state.fakeSmallCaps)) {
				properties.fakeSmallCaps = false;
			}
		}
		// Alignment (#207): Default is never stored, the last line only for
		// justified text and never as start
		var alignment = normalizeAlignment(state.alignment);
		if (alignment) {
			properties.alignment = alignment;
			var alignLast = normalizeAlignLast(alignment, state.alignLast);
			if (alignLast) {
				properties.alignLast = alignLast;
			}
		}
		if (state.wordSpacing && phpInt(state.wordSpacing)) {
			properties.wordSpacing = phpInt(state.wordSpacing);
		}
		var textWrap = normalizeTextWrap(state.textWrap);
		if (textWrap) {
			properties.textWrap = textWrap;
		}
		// Hyphenation (#208): off is never stored, the limits and the
		// character only with it on
		Object.assign(properties, hyphenationProperties(state));
		// Indents and paragraph spacing (#199): none is never stored, and
		// "only after the same style" only as true with a positive indent
		copyLayoutProperties(properties, state);
		// Text color and outline (#215): none is never stored; the outline's
		// color and position only with a width, the position only as behind
		var textColor = normalizeColor(state.textColor, true);
		if (textColor) {
			properties.textColor = textColor;
		}
		Object.assign(properties, strokeProperties(state));
		return properties;
	}

	/** The outline group as stored (#215), {} for no outline. */
	function strokeProperties(source) {
		var out = {};
		var width = normalizeStrokeWidth(source && source.textStrokeWidth);
		if (width > 0) {
			out.textStrokeWidth = width;
			var color = normalizeColor(source.textStrokeColor);
			if (color) out.textStrokeColor = color;
			if (source.textStrokePosition === 'behind') out.textStrokePosition = 'behind';
		}
		return out;
	}

	/**
	 * Copy a style's indents and paragraph spacing (#199) into properties,
	 * in their stored form: SPACING_PROPERTIES and the first line indent
	 * group. Keys that are none are left out.
	 *
	 * @param {Object} properties Properties to add to.
	 * @param {Object} source     State or stored properties.
	 * @param {Object} [only]     Copy only these keys (a map of key → true).
	 */
	function copyLayoutProperties(properties, source, only) {
		var src = source || {};
		SPACING_PROPERTIES.forEach(function (key) {
			if (only && !only[key]) return;
			var length = normalizeLength(src[key]);
			if (length) {
				properties[key] = length;
			}
		});
		if (only && !only.firstLineIndent) return;
		var first = normalizeLength(src.firstLineIndent, true);
		if (first) {
			properties.firstLineIndent = first;
			if (indentAfterSameApplies(src)) {
				properties.indentAfterSame = true;
			}
		}
	}

	/**
	 * Properties to store when an editor saves over an existing style
	 * (Update Style) or saves a variant of it (Save as New).
	 *
	 * Some properties are block-level only, and the inline editor does not
	 * report them in its state: initialHang (#242) works through
	 * ::first-letter, which cannot reach an inline span. The REST update
	 * replaces the whole properties object, so building from the inline
	 * state alone deleted the style's hang from every block that used it
	 * (PR review). A key the editor does not report is carried from the
	 * base style; a key it reports, including 0, is the editor's value.
	 * textCase / fakeSmallCaps (#214) follow the same rule for an editor
	 * (an extension's) that does not report them; both core editors do.
	 * alignment / alignLast, wordSpacing and textWrap (#207) too: no editor
	 * reports them, only the admin Edit form. So do the indents and
	 * paragraph spacing (#199); the first line indent carries with its
	 * "only after the same style" option.
	 *
	 * Size unit (#233, #248): Update Style (isUpdate) keeps the unit of a
	 * style that already writes a size, so its CSS does not change unit
	 * under content that already uses it: px for a style saved before rem
	 * existed (a size and no fontSizeUnit) or under the px setting, rem for
	 * one saved as rem — whatever the site setting is now. A style that had
	 * no size wrote none, so a size added to it is new and takes the site's
	 * new-content unit. Save as New is a new style and always takes it.
	 *
	 * @param {Object}  state          Editor state from typost_current_editor_state.
	 * @param {Object}  baseProperties The active style's stored properties.
	 * @param {boolean} [isUpdate]     True for Update Style, false for Save as New.
	 * @param {string}  [newUnit]      The site's unit for new sizes ('rem' default).
	 * @return {Object} Properties for the REST request.
	 */
	function buildPropertiesForStyleSave(state, baseProperties, isUpdate, newUnit) {
		var properties = buildPropertiesFromState(state, newUnit);
		var base = baseProperties || {};
		if ((!state || state.initialHang === undefined) && normalizeHang(base.initialHang) > 0) {
			properties.initialHang = normalizeHang(base.initialHang);
		}
		if ((!state || state.textCase === undefined) && normalizeTextCase(base.textCase)) {
			properties.textCase = normalizeTextCase(base.textCase);
			if (!effectiveFakeSmallCaps(base.textCase, base.fakeSmallCaps)) {
				properties.fakeSmallCaps = false;
			}
		}
		// Alignment, word spacing and line breaking (#207) have no editor
		// control, so the editors never report them and Update Style / Save
		// as New keep the style's own
		if ((!state || state.alignment === undefined) && normalizeAlignment(base.alignment)) {
			properties.alignment = normalizeAlignment(base.alignment);
			if (normalizeAlignLast(base.alignment, base.alignLast)) {
				properties.alignLast = normalizeAlignLast(base.alignment, base.alignLast);
			}
		}
		if ((!state || state.wordSpacing === undefined) && phpInt(base.wordSpacing)) {
			properties.wordSpacing = phpInt(base.wordSpacing);
		}
		if ((!state || state.textWrap === undefined) && normalizeTextWrap(base.textWrap)) {
			properties.textWrap = normalizeTextWrap(base.textWrap);
		}
		// Hyphenation (#208): no editor control either
		if (!state || state.hyphens === undefined) {
			Object.assign(properties, hyphenationProperties(base));
		}
		// Indents and paragraph spacing (#199): no editor control either, so
		// the ones the state does not report come from the style. Without
		// this an Update Style in either editor deleted them from every
		// block that uses the style (#199 review).
		var unreported = {};
		SPACING_PROPERTIES.concat(['firstLineIndent']).forEach(function (key) {
			if (!state || state[key] === undefined) unreported[key] = true;
		});
		copyLayoutProperties(properties, base, unreported);
		// Text color and outline (#215): no editor control either
		if ((!state || state.textColor === undefined) && normalizeColor(base.textColor, true)) {
			properties.textColor = normalizeColor(base.textColor, true);
		}
		if (!state || state.textStrokeWidth === undefined) {
			Object.assign(properties, strokeProperties(base));
		}
		// Same test as the CSS generators: only these write a size ('0' does not)
		var baseHasSize = base.fontSize === 'responsive' || base.fontSize === 'fit' ||
			(base.fontSize !== undefined && base.fontSize !== null && base.fontSize !== '' && isFinite(base.fontSize) && Number(base.fontSize) > 0);
		if (isUpdate && properties.fontSizeUnit && baseHasSize) {
			properties.fontSizeUnit = base.fontSizeUnit === 'rem' ? 'rem' : 'px';
		}
		return properties;
	}

	// ---------------------------------------------------------------------
	// Based On (#200)
	// ---------------------------------------------------------------------

	// Most styles a Based On chain may hold, the style itself included.
	// Mirrors MAX_BASED_ON_LEVELS in paragraph-styles.php.
	var MAX_BASED_ON_LEVELS = 10;

	// Property groups that inherit as a whole, keyed by the lead key that
	// marks a style as setting the group. Mirrors BASED_ON_GROUPS in PHP.
	var BASED_ON_GROUPS = {
		fontSize: ['fontSize', 'fontSizeUnit', 'fontSizeMin', 'fontSizePreferred', 'fontSizeMax', 'fitMaxSize'],
		textCase: ['textCase', 'fakeSmallCaps'],
		alignment: ['alignment', 'alignLast'],
		firstLineIndent: ['firstLineIndent', 'indentAfterSame'],
		textStrokeWidth: ['textStrokeWidth', 'textStrokeColor', 'textStrokePosition'],
		hyphens: ['hyphens', 'hyphenateLimitWord', 'hyphenateLimitBefore', 'hyphenateLimitAfter', 'hyphenateCharacter'],
	};

	// The value that unsets a group: fontSize 'inherit', textStrokeWidth 0
	// (#215), '' for the others. Twin of PHP group_empty_value().
	function groupEmptyValue(lead) {
		if (lead === 'fontSize') return 'inherit';
		return lead === 'textStrokeWidth' ? 0 : '';
	}

	// The value a style based on another stores to unset a property its
	// parent sets. The groups use fontSize 'inherit', textCase '',
	// alignment '', firstLineIndent '' and hyphens ''.
	// Mirrors EMPTY_PROPERTY_VALUES in PHP.
	var EMPTY_PROPERTY_VALUES = {
		fontId: 0,
		fontWeight: '',
		fontStyle: '',
		letterSpacing: 0,
		lineHeight: 0,
		features: [],
		fontVariationSettings: '',
		initialHang: 0,
		wordSpacing: 0,
		textWrap: '',
		indentStart: '',
		indentEnd: '',
		spaceBefore: '',
		spaceAfter: '',
		textColor: '',
	};

	function hasOwn(obj, key) {
		return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
	}

	function isGroupKey(key) {
		return Object.keys(BASED_ON_GROUPS).some(function (lead) {
			return BASED_ON_GROUPS[lead].indexOf(key) !== -1;
		});
	}

	/** What a style stores itself: ownProperties in the client shape (resolveStyleList), else properties. */
	function ownPropertiesOf(style) {
		if (!style) return {};
		var own = style.ownProperties !== undefined ? style.ownProperties : style.properties;
		return own && typeof own === 'object' ? own : {};
	}

	/**
	 * Lay a child's own properties over its parent's resolved ones. Twin of
	 * PHP merge_properties(): the size and the case inherit as groups, every
	 * other key one by one.
	 *
	 * @param {Object} base Parent's resolved properties.
	 * @param {Object} own  Child's own properties.
	 * @return {Object}
	 */
	function mergeStyleProperties(base, own) {
		var out = Object.assign({}, base || {});
		if (!own || typeof own !== 'object') return out;
		Object.keys(BASED_ON_GROUPS).forEach(function (lead) {
			if (!hasOwn(own, lead)) return;
			BASED_ON_GROUPS[lead].forEach(function (key) {
				delete out[key];
				if (hasOwn(own, key)) {
					out[key] = own[key];
				}
			});
		});
		Object.keys(own).forEach(function (key) {
			if (!isGroupKey(key)) {
				out[key] = own[key];
			}
		});
		return out;
	}

	/**
	 * Drop the empty values that unset an inherited property, once resolved.
	 * Twin of PHP compact_properties(): fontSize 'inherit' drops the size
	 * group, an unknown or empty textCase the case group, and any other key
	 * goes when PHP empty() (an empty features list included).
	 *
	 * @param {Object} props
	 * @return {Object}
	 */
	function compactStyleProperties(props) {
		var out = Object.assign({}, props || {});
		if (hasOwn(out, 'fontSize') && (out.fontSize === null || out.fontSize === undefined || out.fontSize === '' || out.fontSize === 'inherit')) {
			BASED_ON_GROUPS.fontSize.forEach(function (key) { delete out[key]; });
		}
		if (hasOwn(out, 'textCase') && TEXT_CASE_VALUES.indexOf(out.textCase) === -1) {
			BASED_ON_GROUPS.textCase.forEach(function (key) { delete out[key]; });
		}
		if (hasOwn(out, 'alignment') && ALIGNMENT_VALUES.indexOf(out.alignment) === -1) {
			BASED_ON_GROUPS.alignment.forEach(function (key) { delete out[key]; });
		}
		if (hasOwn(out, 'firstLineIndent') && normalizeLength(out.firstLineIndent, true) === '') {
			BASED_ON_GROUPS.firstLineIndent.forEach(function (key) { delete out[key]; });
		}
		if (hasOwn(out, 'textStrokeWidth') && normalizeStrokeWidth(out.textStrokeWidth) <= 0) {
			BASED_ON_GROUPS.textStrokeWidth.forEach(function (key) { delete out[key]; });
		}
		if (hasOwn(out, 'hyphens') && !normalizeHyphens(out.hyphens)) {
			BASED_ON_GROUPS.hyphens.forEach(function (key) { delete out[key]; });
		}
		Object.keys(out).forEach(function (key) {
			var value = out[key];
			if (!isGroupKey(key) && (phpFalsy(value) || (Array.isArray(value) && value.length === 0))) {
				delete out[key];
			}
		});
		return out;
	}

	/**
	 * A style's properties resolved through its Based On chain (#200). Twin
	 * of PHP resolve_properties(): a style without basedOn returns what it
	 * stores, untouched; otherwise the chain (at most MAX_BASED_ON_LEVELS
	 * styles, stopping at a missing parent or a loop) is merged from the
	 * root down and compacted.
	 *
	 * Takes styles in either shape: stored, or the client shape where
	 * ownProperties holds what each style stores.
	 *
	 * @param {Object} style  Style.
	 * @param {Array}  styles Every style.
	 * @return {Object} Resolved properties.
	 */
	function resolveStyleProperties(style, styles) {
		var own = ownPropertiesOf(style);
		if (!style || !style.basedOn) return own;
		var byId = {};
		(Array.isArray(styles) ? styles : []).forEach(function (candidate) {
			if (candidate && candidate.id !== undefined && isFinite(candidate.id)) {
				byId[parseInt(candidate.id, 10)] = candidate;
			}
		});
		var chain = [style];
		var visited = {};
		visited[parseInt(style.id, 10) || 0] = true;
		var current = style;
		while (current.basedOn && chain.length < MAX_BASED_ON_LEVELS) {
			var parentId = parseInt(current.basedOn, 10);
			if (!byId[parentId] || visited[parentId]) break;
			visited[parentId] = true;
			current = byId[parentId];
			chain.push(current);
		}
		var resolved = {};
		for (var i = chain.length - 1; i >= 0; i--) {
			resolved = mergeStyleProperties(resolved, ownPropertiesOf(chain[i]));
		}
		return compactStyleProperties(resolved);
	}

	/**
	 * Every style in the client shape: `properties` resolved, plus
	 * `ownProperties` (what the style stores) for a style based on another.
	 * Twin of PHP prepare_style_for_client(). Idempotent, so the editor runs
	 * it over its list after every save: a change to a parent changes the
	 * resolved properties of every style based on it.
	 *
	 * @param {Array} styles Styles, stored or client shape.
	 * @return {Array}
	 */
	function resolveStyleList(styles) {
		var list = Array.isArray(styles) ? styles : [];
		return list.map(function (style) {
			if (!style || !style.basedOn) return style;
			return Object.assign({}, style, {
				ownProperties: ownPropertiesOf(style),
				properties: resolveStyleProperties(style, list),
			});
		});
	}

	// PHP (string) cast for the scalar values styles hold
	function phpString(value) {
		if (value === null || value === undefined || value === false) return '';
		if (value === true) return '1';
		if (typeof value === 'object') return '';
		return String(value);
	}

	/**
	 * A stored color in the form two styles compare by (#215): a palette
	 * color by its slug only. Twin of PHP comparable_color(), which explains
	 * it.
	 */
	function comparableColor(value, allowTransparent) {
		var color = normalizeColor(value, allowTransparent);
		var m = color.match(PALETTE_COLOR_PATTERN);
		return m ? 'var:preset|color|' + m[1] : color;
	}

	/**
	 * A comparable form of a group, as the CSS generators read it. Twin of
	 * PHP group_signature().
	 */
	function groupSignature(lead, props) {
		var p = props || {};
		if (lead === 'firstLineIndent') {
			var first = normalizeLength(p.firstLineIndent, true);
			return first ? first + '|' + (indentAfterSameApplies(p) ? '1' : '0') : 'none';
		}
		if (lead === 'textStrokeWidth') {
			var w = normalizeStrokeWidth(p.textStrokeWidth);
			return w > 0 ? phpFloatStr(w) + '|' + comparableColor(p.textStrokeColor) + '|' + (p.textStrokePosition === 'behind' ? 'behind' : '') : 'none';
		}
		if (lead === 'hyphens') {
			var h = hyphenationProperties(p);
			if (!h.hyphens) return 'none';
			return 'auto|' + HYPHENATE_LIMIT_KEYS.map(function (key) { return String(h[key] || 0); }).join('|') + '|' + (h.hyphenateCharacter || '');
		}
		if (lead === 'alignment') {
			var a = normalizeAlignment(p.alignment);
			return a ? a + '|' + normalizeAlignLast(a, p.alignLast) : 'none';
		}
		if (lead === 'textCase') {
			var c = TEXT_CASE_VALUES.indexOf(p.textCase) !== -1 ? p.textCase : '';
			return c + '|' + (effectiveFakeSmallCaps(c, p.fakeSmallCaps) ? '1' : '0');
		}
		var size = hasOwn(p, 'fontSize') ? phpString(p.fontSize) : '';
		if (size === '' || size === 'inherit') return 'none';
		var parts = [size, p.fontSizeUnit === 'rem' ? 'rem' : 'px'];
		if (size === 'responsive' || size === 'fit') {
			['fontSizeMin', 'fontSizePreferred', 'fontSizeMax'].forEach(function (key) {
				parts.push(p[key] !== undefined && p[key] !== null ? String(phpInt(p[key])) : '');
			});
		}
		if (size === 'fit') {
			parts.push(p.fitMaxSize !== undefined && p.fitMaxSize !== null ? String(phpInt(p.fitMaxSize)) : '0');
		}
		return parts.join('|');
	}

	/**
	 * Whether a non-group property has the same value in two property sets,
	 * absent counting as empty. Twin of PHP property_values_equal().
	 */
	function propertyValuesEqual(key, a, b) {
		var va = hasOwn(a, key) ? a[key] : null;
		var vb = hasOwn(b, key) ? b[key] : null;
		switch (key) {
			case 'fontId':
				return Math.abs(phpInt(va)) === Math.abs(phpInt(vb));
			case 'letterSpacing':
			case 'wordSpacing':
				return phpInt(va) === phpInt(vb);
			case 'lineHeight':
				return Math.abs((parseFloat(va) || 0) - (parseFloat(vb) || 0)) <= LINE_HEIGHT_TOLERANCE;
			case 'initialHang':
				return normalizeHang(va) === normalizeHang(vb);
			case 'indentStart':
			case 'indentEnd':
			case 'spaceBefore':
			case 'spaceAfter':
				return normalizeLength(va) === normalizeLength(vb);
			case 'textColor':
				return comparableColor(va, true) === comparableColor(vb, true);
			case 'features':
				var fa = (Array.isArray(va) ? va : []).map(String).sort();
				var fb = (Array.isArray(vb) ? vb : []).map(String).sort();
				return fa.join(',') === fb.join(',') && fa.length === fb.length;
			default:
				return phpString(va) === phpString(vb);
		}
	}

	/**
	 * The own properties to store for a style based on another (#200).
	 *
	 * `full` is the whole look the editor saves; the result keeps only what
	 * differs from the parent's resolved properties. A value equal to the
	 * parent's becomes inherited, so a later change to the parent reaches
	 * the style (the editors save their whole state, so keeping such values
	 * as overrides would cut every property off from the parent on the first
	 * Update Style). A property the parent sets and `full` does not is
	 * stored as its empty value (EMPTY_PROPERTY_VALUES, fontSize 'inherit',
	 * textCase '', alignment ''), so the style keeps not setting it.
	 *
	 * Twin of PHP compute_overrides() (the server's first-parent rebase);
	 * both read the `overrides` cases of the shared fixture.
	 *
	 * @param {Object} full   Properties as buildPropertiesForStyleSave() builds them.
	 * @param {Object} parent The parent's resolved properties.
	 * @return {Object}
	 */
	function computeStyleOverrides(full, parent) {
		var f = full || {};
		var p = parent || {};
		var out = {};
		Object.keys(BASED_ON_GROUPS).forEach(function (lead) {
			var mine = groupSignature(lead, f);
			if (mine === groupSignature(lead, p)) return;
			if (mine === 'none' || (lead === 'textCase' && !normalizeTextCase(f.textCase))) {
				out[lead] = groupEmptyValue(lead);
				return;
			}
			BASED_ON_GROUPS[lead].forEach(function (key) {
				if (hasOwn(f, key)) {
					out[key] = f[key];
				}
			});
		});
		var keys = {};
		Object.keys(f).concat(Object.keys(p)).forEach(function (key) {
			if (!isGroupKey(key)) keys[key] = true;
		});
		Object.keys(keys).forEach(function (key) {
			if (propertyValuesEqual(key, f, p)) return;
			if (hasOwn(f, key)) {
				out[key] = f[key];
			} else if (hasOwn(EMPTY_PROPERTY_VALUES, key)) {
				var empty = EMPTY_PROPERTY_VALUES[key];
				out[key] = Array.isArray(empty) ? [] : empty;
			}
		});
		return out;
	}

	/**
	 * Ids of the styles based on a style, directly or through others. Twin
	 * of PHP descendant_ids(); the admin form leaves them out of its Based
	 * On choices, because choosing one would make a loop.
	 *
	 * @param {Array}         styles  Every style.
	 * @param {number|string} styleId Style id.
	 * @return {number[]}
	 */
	function getStyleDescendantIds(styles, styleId) {
		var children = {};
		(Array.isArray(styles) ? styles : []).forEach(function (style) {
			if (style && style.basedOn && style.id !== undefined) {
				var parent = parseInt(style.basedOn, 10);
				(children[parent] = children[parent] || []).push(parseInt(style.id, 10));
			}
		});
		var root = parseInt(styleId, 10);
		var found = [];
		var seen = {};
		var queue = [root];
		while (queue.length) {
			(children[queue.shift()] || []).forEach(function (child) {
				if (!seen[child] && child !== root) {
					seen[child] = true;
					found.push(child);
					queue.push(child);
				}
			});
		}
		return found;
	}

	/**
	 * The properties Update Style sends for a style (#200): the editor's
	 * look (buildPropertiesForStyleSave()) for a style without a parent, and
	 * only the overrides (computeStyleOverrides()) for a style based on
	 * another. A missing parent sends the whole look.
	 *
	 * @param {Object} state     Editor state.
	 * @param {Object} style     The active style (client shape: resolved properties).
	 * @param {Array}  styles    Every style.
	 * @param {string} [newUnit] The site's unit for new sizes.
	 * @return {Object}
	 */
	function buildStyleUpdateProperties(state, style, styles, newUnit) {
		var full = buildPropertiesForStyleSave(state, style ? style.properties : null, true, newUnit);
		if (!style || !style.basedOn) return full;
		var parent = null;
		(Array.isArray(styles) ? styles : []).forEach(function (candidate) {
			if (candidate && String(candidate.id) === String(style.basedOn)) parent = candidate;
		});
		if (!parent) return full;
		return computeStyleOverrides(full, resolveStyleProperties(parent, styles));
	}

	// ---------------------------------------------------------------------
	// Update Style from the editor, and the lock on style changes (#452)
	// ---------------------------------------------------------------------

	/**
	 * Whether a localized flag is on. "0", "false" and "" are off, so a flag
	 * that reached JavaScript as a string (an uncast '0' from PHP) does not
	 * turn on by accident. ES5 twin of isFlagEnabled() in
	 * assets/js/inline-editor/sanitize.js, which this file cannot require.
	 *
	 * @param {*} value
	 * @return {boolean}
	 */
	function isFlagEnabled(value) {
		if (value === undefined || value === null || value === false) {
			return false;
		}
		if (typeof value === 'string') {
			var normalized = value.trim().toLowerCase();
			return normalized !== '' && normalized !== '0' && normalized !== 'false';
		}
		return !!value;
	}

	/**
	 * The server's message from a failed apiFetch() request, for the panel's
	 * error text: a 429 says "Too many requests…", the lock's 403 names the
	 * lock. Fallback when the request failed with no message (no network,
	 * a response that is not JSON).
	 *
	 * @param {*}      error    The rejection value of apiFetch().
	 * @param {string} fallback Text to use when there is no message.
	 * @return {string}
	 */
	function styleRequestErrorText(error, fallback) {
		var message = error && typeof error.message === 'string' ? error.message.trim() : '';
		return message || fallback;
	}

	// ---------------------------------------------------------------------
	// Edit mode of the Paragraph Style panels (#467)
	// ---------------------------------------------------------------------

	// The ways an edit mode ends. Only these keep the block as it is; every
	// other end puts the block back as it was when the mode started.
	var EDIT_MODE_KEEPS = { saved: true, 'style-changed': true, 'block-removed': true };

	// Attributes that belong to the text of a fit to width block: they go
	// back only with the text they were measured on
	var EDIT_MODE_TEXT_KEYS = ['content', 'fitLineSizes', 'fitWordSizes', 'fitLineHangs'];

	/**
	 * A block's attributes as the edit mode keeps them: a shallow copy, so a
	 * later change in the store does not change the snapshot. The values are
	 * kept as they are (content can be RichTextData, which is immutable).
	 *
	 * @param {Object} attributes Block attributes from the store.
	 * @return {Object|null}
	 */
	function buildEditModeSnapshot(attributes) {
		if (!attributes || typeof attributes !== 'object') return null;
		return Object.assign({}, attributes);
	}

	// The text of a content value without its markup, to see if the author
	// typed while the mode was on. A RichTextData value converts to its HTML.
	function editModePlainText(content) {
		if (content === undefined || content === null) return '';
		return String(content).replace(/<[^>]*>/g, '');
	}

	// Two attribute values are the same: equal primitives, the same HTML for
	// content, or the same JSON for arrays and objects (features, style)
	function editModeValuesEqual(a, b) {
		if (a === b) return true;
		if (a === undefined || b === undefined || a === null || b === null) return false;
		if (typeof a !== 'object' && typeof b !== 'object') return false;
		if (typeof a.toHTMLString === 'function' || typeof b.toHTMLString === 'function') {
			return String(a) === String(b);
		}
		try {
			return JSON.stringify(a) === JSON.stringify(b);
		} catch (e) {
			return false;
		}
	}

	/**
	 * The attribute change that puts a block back as it was when the edit
	 * mode started (#467): every attribute whose value changed takes the
	 * snapshot's value, and an attribute added since is removed (undefined).
	 *
	 * The content goes back only when its text is the same as at the start:
	 * the controls change only the markup (spans), and in the block sidebar
	 * the author can type in the block while the mode is on. Typed text stays,
	 * and with it the fit line sizes measured on it.
	 *
	 * @param {Object} snapshot buildEditModeSnapshot() result.
	 * @param {Object} current  The block's attributes now.
	 * @return {Object|null} The change for updateBlockAttributes(), or null
	 *                       when there is nothing to change.
	 */
	function buildEditModeRestore(snapshot, current) {
		if (!snapshot || !current || typeof snapshot !== 'object' || typeof current !== 'object') return null;
		var keepText = editModePlainText(snapshot.content) !== editModePlainText(current.content);
		var patch = {};
		var changed = false;
		Object.keys(snapshot).forEach(function (key) {
			if (keepText && EDIT_MODE_TEXT_KEYS.indexOf(key) !== -1) return;
			if (!editModeValuesEqual(snapshot[key], current[key])) {
				patch[key] = snapshot[key];
				changed = true;
			}
		});
		Object.keys(current).forEach(function (key) {
			if (Object.prototype.hasOwnProperty.call(snapshot, key) || current[key] === undefined) return;
			if (keepText && EDIT_MODE_TEXT_KEYS.indexOf(key) !== -1) return;
			patch[key] = undefined;
			changed = true;
		});
		return changed ? patch : null;
	}

	/**
	 * Whether an end of the edit mode puts the block back as it was.
	 *
	 * @param {string} reason 'saved', 'cancel', 'escape', 'closed',
	 *                        'deselected', 'style-changed', 'block-removed', …
	 * @return {boolean}
	 */
	function editModeEndRestores(reason) {
		return !EDIT_MODE_KEEPS[reason];
	}

	/**
	 * Whether the store says that the edit mode must end, and why.
	 *
	 * - 'block-removed': the block is gone (nothing to put back).
	 * - 'deselected': another block, or none, is selected.
	 * - 'style-changed': a whole-block mode, and the block no longer carries
	 *   the style (Remove all styling, the toolbar's style browser). The
	 *   author's later action wins, so nothing is put back. A mode on
	 *   selected text cannot see its span's style here, so it does not
	 *   check: the inline editor's panel ends its mode itself (#635).
	 *
	 * @param {Object} mode  The mode (see createStyleEditRegistry()).
	 * @param {Object} store {selectedClientId, attributes} (attributes of the
	 *                       mode's block, null when it is gone).
	 * @return {string} The reason, or '' to keep the mode.
	 */
	function resolveEditModeEnd(mode, store) {
		if (!mode) return '';
		var s = store || {};
		if (!s.attributes) return 'block-removed';
		if (s.selectedClientId !== mode.clientId) return 'deselected';
		if (mode.blockScope) {
			var styleClass = typeof s.attributes.styleClass === 'string' ? s.attributes.styleClass : '';
			var match = styleClass.match(/(?:^|\s)typost-ps-([A-Za-z0-9_-]+)(?:\s|$)/);
			if (!match || String(match[1]) !== String(mode.styleId)) return 'style-changed';
		}
		return '';
	}

	/**
	 * The one edit mode of the editor (#467) and the panels that show it.
	 *
	 * A mode is {clientId, styleId, styleName, source, applyTo, blockScope,
	 * snapshot}. Only one exists at a time: selecting another block ends it,
	 * so the block sidebar and the Quick Feature Toggles of one block always
	 * show the same mode. start() refuses a second mode; end() is safe to
	 * call when no mode is on, so a listener that fires twice ends it once.
	 * Listeners hear every start and end, with the reason of the end.
	 *
	 * The panels register while they are mounted, so a mode whose panel has
	 * gone (its dialog closed) can be found: hasSourcePanel().
	 *
	 * @return {Object}
	 */
	function createStyleEditRegistry() {
		var mode = null;
		var listeners = [];
		var panels = [];
		var panelSeq = 0;

		// Every listener hears the event, also after one that throws; the
		// first error is thrown again once all have run, so it still shows
		function notify(event) {
			var failed = null;
			listeners.slice().forEach(function (listener) {
				try {
					listener(event);
				} catch (error) {
					if (!failed) failed = { error: error };
				}
			});
			if (failed) throw failed.error;
		}

		return {
			get: function () {
				return mode;
			},
			/**
			 * @param {Object} next The mode.
			 * @return {boolean} Whether it started.
			 */
			start: function (next) {
				if (mode || !next || !next.clientId) return false;
				mode = next;
				notify({ type: 'start', mode: mode });
				return true;
			},
			/**
			 * @param {string} reason Why it ends.
			 * @return {Object|null} The mode that ended, or null for none.
			 */
			end: function (reason) {
				if (!mode) return null;
				var ended = mode;
				mode = null;
				notify({ type: 'end', mode: ended, reason: reason || '' });
				return ended;
			},
			subscribe: function (listener) {
				listeners.push(listener);
				return function () {
					var index = listeners.indexOf(listener);
					if (index !== -1) listeners.splice(index, 1);
				};
			},
			/**
			 * @param {string} clientId The panel's block.
			 * @param {string} source   'inspector' | 'qft' | 'inline'.
			 * @return {number} The token for unmountPanel().
			 */
			mountPanel: function (clientId, source) {
				panelSeq += 1;
				panels.push({ token: panelSeq, clientId: clientId || '', source: source || '' });
				return panelSeq;
			},
			unmountPanel: function (token) {
				panels = panels.filter(function (panel) {
					return panel.token !== token;
				});
			},
			// A panel of the mode's own editor shows it: false when the
			// dialog or the sidebar the mode started in has gone
			hasSourcePanel: function () {
				if (!mode) return false;
				return panels.some(function (panel) {
					return panel.clientId === mode.clientId && panel.source === mode.source;
				});
			},
		};
	}

	/**
	 * End the edit mode (#467), in the order that keeps the editor usable
	 * when a step fails.
	 *
	 * 1. effects.release(): remove the mode's listeners and unlock saving.
	 *    First, so a panel listener that throws in step 2 cannot leave the
	 *    post locked until a reload.
	 * 2. registry.end(reason): the panels hear the end.
	 * 3. effects.dispatch(mode, restores, reason): the
	 *    typost-paragraph-style-edit-mode event, before the restore, so the
	 *    editors drop their pending changes.
	 * 4. effects.restore(mode): put the block back, unless the reason keeps
	 *    it (editModeEndRestores()).
	 *
	 * Steps 3 and 4 run also when an earlier step throws; the error is then
	 * thrown again.
	 *
	 * onlyMode ends the mode only when it is still that mode: a save that
	 * comes back after its mode ended (Escape while the request ran) must
	 * not end a newer mode on another block.
	 *
	 * @param {Object}      registry createStyleEditRegistry() result.
	 * @param {string}      reason   Why it ends.
	 * @param {Object|null} onlyMode End only this mode (null: the current one).
	 * @param {Object}      effects  {release, dispatch, restore}, each optional.
	 * @return {Object|null} The mode that ended, or null.
	 */
	function runEditModeEnd(registry, reason, onlyMode, effects) {
		var mode = registry && typeof registry.get === 'function' ? registry.get() : null;
		if (!mode || (onlyMode && onlyMode !== mode)) return null;
		var fx = effects || {};
		var restores = editModeEndRestores(reason);
		try {
			// The mode ends also when the release throws: a mode left in the
			// registry would refuse every later "Edit Style"
			try {
				if (typeof fx.release === 'function') fx.release();
			} finally {
				registry.end(reason);
			}
		} finally {
			try {
				if (typeof fx.dispatch === 'function') fx.dispatch(mode, restores, reason);
			} finally {
				if (restores && typeof fx.restore === 'function') fx.restore(mode);
			}
		}
		return mode;
	}

	/**
	 * What the Paragraph Style panel shows while a style is active (#467).
	 *
	 * Out of the mode: "Edit Style" (not with the lock), "Save as New Style…"
	 * while the text differs from its style, Detach, and "Browse styles…" in
	 * the inline editor. "Update Style…" is part of the mode now. In the mode:
	 * the banner, "Save Style…" and "Cancel"; the confirmation of the save
	 * takes their place while it is open. Browse, Detach and Save as New are
	 * hidden: another style in the middle of an edit is a different edit.
	 *
	 * @param {Object} args {editing, confirming, locked, modified, editorSource}
	 * @return {Object} Flags for each part.
	 */
	function resolveStylePanelView(args) {
		var a = args || {};
		var editing = !!a.editing && !a.locked;
		var actions = !(editing && a.confirming);
		return {
			banner: editing,
			confirm: editing && !!a.confirming,
			edit: !editing && !a.locked,
			saveStyle: editing && actions,
			cancelEdit: editing && actions,
			browse: !editing && a.editorSource === 'inline',
			saveAsNew: !editing && !a.locked && !!a.modified,
			detach: !editing,
			lockNote: !!a.locked && !!a.modified,
			// The first change hint of the dialogs points to "Edit Style";
			// in the mode the author is already there
			hint: !editing && !a.locked && a.editorSource !== 'inspector',
		};
	}

	/**
	 * Which empty state the style browser shows, if any (#470).
	 *
	 * With no styles saved, a user who can change styles is told to save
	 * one; a locked user (the #452 lock is on and the user has no
	 * manage_options) has no button for that and is told to ask an
	 * administrator. "Select the text first" and "No styles match" do not
	 * depend on the lock.
	 *
	 * @param {Object} args {needsSelection, styleCount, matchCount, locked}
	 * @return {string} 'needs-selection', 'no-styles-locked', 'no-styles',
	 *                  'no-match', or '' when there is a list to show.
	 */
	function resolveBrowserEmptyState(args) {
		var a = args || {};
		if (a.needsSelection) return 'needs-selection';
		if (!(Number(a.styleCount) > 0)) return a.locked ? 'no-styles-locked' : 'no-styles';
		if (!(Number(a.matchCount) > 0)) return 'no-match';
		return '';
	}

	/**
	 * The detail of the typost-paragraph-style-edit-mode event: a mode
	 * started (active) or ended, and whether the block is about to be put
	 * back as it was (restored). The end event is sent before the restore,
	 * so an editor can drop the changes it has not applied yet.
	 *
	 * @param {Object}  mode     The mode.
	 * @param {boolean} active   True at the start.
	 * @param {boolean} restored The block is put back (an end only).
	 * @param {string}  [reason] Why it ended.
	 * @return {Object}
	 */
	function buildEditModeEventDetail(mode, active, restored, reason) {
		var m = mode || {};
		return {
			clientId: m.clientId || '',
			styleId: m.styleId || 0,
			source: m.source || '',
			active: !!active,
			restored: !active && !!restored,
			reason: active ? '' : (reason || ''),
		};
	}

	// The settings of a core Paragraph or Heading block that "Update Style"
	// copies into the block's style (#452), in the order the panel lists them
	var CORE_BLOCK_STYLE_KEYS = ['fontWeight', 'fontStyle', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase'];

	/**
	 * The typography a core Paragraph or Heading block sets itself, in the
	 * form of an editor state, for "Update Style" from the core block panel
	 * (#452).
	 *
	 * Copied: font weight, italic, line height, letter spacing, case
	 * (textTransform) and a fixed font size in px or rem. Not copied, and
	 * reported in `skipped`: the font family (a theme preset, not a font of
	 * this plugin), a size from the theme's size list or any other size (a
	 * preset can be fluid, and clamp(), em or % sizes are not fixed), a
	 * letter spacing or line height that cannot be converted, and a case
	 * that a style cannot store (not in TEXT_CASE_VALUES). A rem size is
	 * converted at 16px, the same rule the plugin writes rem with (#233).
	 * Letter spacing in px or rem needs the block's rendered font size.
	 * With fluid typography on (theme.json settings.typography.fluid), core
	 * renders a custom px or rem size as a clamp() too, so it is not fixed
	 * and stays on the block.
	 *
	 * @param {Object}  attributes                The block's attributes.
	 * @param {Object}  [options]
	 * @param {number}  [options.fontSizePx]      The block's rendered font size in px.
	 * @param {boolean} [options.fluidTypography] The site has fluid typography on (isFluidTypography()).
	 * @return {{state: Object, keys: string[], skipped: string[]}} state: the
	 *   editor-state values (explicitFontWeight, explicitFontStyle, fontSize,
	 *   lineHeight, letterSpacing, textCase); keys: the style keys they set,
	 *   in CORE_BLOCK_STYLE_KEYS order; skipped: the block settings that stay
	 *   on the block ('fontFamily', 'fontSize', 'letterSpacing', 'lineHeight',
	 *   'fontWeight', 'fontStyle', 'textCase').
	 */
	function readCoreBlockTypography(attributes, options) {
		var a = attributes && typeof attributes === 'object' ? attributes : {};
		var opts = options || {};
		var style = a.style && typeof a.style === 'object' ? a.style : {};
		var t = style.typography && typeof style.typography === 'object' ? style.typography : {};
		var fontSizePx = typeof opts.fontSizePx === 'number' && isFinite(opts.fontSizePx) && opts.fontSizePx > 0 ? opts.fontSizePx : 0;
		var state = {};
		var found = {};
		var skipped = [];
		function has(value) {
			return value !== undefined && value !== null && value !== '';
		}
		function skip(key) {
			if (skipped.indexOf(key) === -1) skipped.push(key);
		}

		if (has(a.fontFamily) || has(t.fontFamily)) {
			skip('fontFamily');
		}

		if (has(t.fontWeight)) {
			var weight = String(t.fontWeight).trim().toLowerCase();
			weight = weight === 'bold' ? '700' : (weight === 'normal' ? '400' : weight);
			if (/^[1-9]00$/.test(weight)) {
				state.explicitFontWeight = weight;
				found.fontWeight = true;
			} else {
				skip('fontWeight');
			}
		}

		if (has(t.fontStyle)) {
			var fontStyle = String(t.fontStyle).trim().toLowerCase();
			if (fontStyle === 'italic' || fontStyle === 'normal' || fontStyle === 'oblique') {
				state.explicitFontStyle = fontStyle;
				found.fontStyle = true;
			} else {
				skip('fontStyle');
			}
		}

		if (has(a.fontSize) || (has(t.fontSize) && opts.fluidTypography)) {
			// A size from the theme's list can be fluid, and with fluid
			// typography on a custom size is fluid too
			skip('fontSize');
		} else if (has(t.fontSize)) {
			var size = String(t.fontSize).trim().match(/^(\d*\.?\d+)(px|rem)$/i);
			var px = size ? parseFloat(size[1]) * (size[2].toLowerCase() === 'rem' ? 16 : 1) : 0;
			if (px > 0 && isFinite(px)) {
				state.fontSize = String(Number(Math.round(Number(px + 'e2')) + 'e-2'));
				found.fontSize = true;
			} else {
				skip('fontSize');
			}
		}

		if (has(t.lineHeight)) {
			var lineHeight = String(t.lineHeight).trim();
			if (/^\d*\.?\d+$/.test(lineHeight) && parseFloat(lineHeight) > 0) {
				state.lineHeight = roundLineHeight(lineHeight);
				found.lineHeight = true;
			} else {
				skip('lineHeight');
			}
		}

		if (has(t.letterSpacing)) {
			var spacing = String(t.letterSpacing).trim().match(/^(-?\d*\.?\d+)(px|em|rem)$/i);
			var thousandths = null;
			if (spacing) {
				var amount = parseFloat(spacing[1]);
				var unit = spacing[2].toLowerCase();
				if (unit === 'em') {
					thousandths = amount * 1000;
				} else if (fontSizePx) {
					thousandths = (unit === 'rem' ? amount * 16 : amount) / fontSizePx * 1000;
				}
			} else if (/^0+(\.0+)?$/.test(String(t.letterSpacing).trim())) {
				thousandths = 0;
			}
			if (thousandths !== null && isFinite(thousandths)) {
				state.letterSpacing = Math.round(thousandths);
				found.letterSpacing = true;
			} else {
				skip('letterSpacing');
			}
		}

		if (has(t.textTransform)) {
			var textCase = normalizeTextCase(String(t.textTransform).trim().toLowerCase());
			if (textCase) {
				state.textCase = textCase;
				found.textCase = true;
			} else {
				skip('textCase');
			}
		}

		return {
			state: state,
			keys: CORE_BLOCK_STYLE_KEYS.filter(function (key) { return !!found[key]; }),
			skipped: skipped,
		};
	}

	/**
	 * Whether the site has fluid typography on, from the block editor
	 * settings (#452): theme.json settings.typography.fluid is true or an
	 * object of options. Absent, false or an editor without the key (before
	 * the setting existed) is off.
	 *
	 * @param {Object} settings getSettings() of core/block-editor.
	 * @return {boolean}
	 */
	function isFluidTypography(settings) {
		var features = settings && settings.__experimentalFeatures;
		var typography = features && features.typography;
		var fluid = typography ? typography.fluid : undefined;
		return fluid === true || (!!fluid && typeof fluid === 'object');
	}

	/**
	 * The keys of readCoreBlockTypography() whose value differs from the
	 * style's: what "Update Style" would change in the style (#452). An own
	 * setting equal to the style's changes nothing, so the panel does not
	 * offer the update for it. A style with no weight shows the theme's
	 * weight, so an own weight of 400 differs from it (#614).
	 *
	 * @param {{state: Object, keys: string[]}} read       readCoreBlockTypography().
	 * @param {Object}                          styleProps The style's resolved properties.
	 * @return {string[]}
	 */
	function coreBlockStyleDifferences(read, styleProps) {
		var p = styleProps || {};
		var s = (read && read.state) || {};
		return ((read && read.keys) || []).filter(function (key) {
			switch (key) {
				case 'fontWeight':
					return s.explicitFontWeight !== String(p.fontWeight || '');
				case 'fontStyle':
					return s.explicitFontStyle !== (p.fontStyle || '');
				case 'fontSize':
					return !(isFinite(p.fontSize) && Number(p.fontSize) === Number(s.fontSize));
				case 'lineHeight':
					return Math.abs(s.lineHeight - (Number(p.lineHeight) || 0)) > LINE_HEIGHT_TOLERANCE;
				case 'letterSpacing':
					return s.letterSpacing !== phpInt(p.letterSpacing);
				case 'textCase':
					return s.textCase !== normalizeTextCase(p.textCase);
			}
			return false;
		});
	}

	/**
	 * The editor state "Update Style" sends for a core block (#452): the
	 * style's own look, with the block's copied settings on top. Keys an
	 * editor does not report (hang, case when the block sets none, and the
	 * settings only the settings tab has) are left out, so
	 * buildPropertiesForStyleSave() keeps the style's values for them.
	 *
	 * @param {Object} styleProps The style's resolved properties.
	 * @param {Object} blockState readCoreBlockTypography().state.
	 * @return {Object} Editor state for buildStyleUpdateProperties().
	 */
	function buildCoreBlockStyleState(styleProps, blockState) {
		var p = styleProps || {};
		var state = {
			explicitFontId: parseInt(p.fontId, 10) || 0,
			explicitFontWeight: p.fontWeight ? String(p.fontWeight) : '',
			explicitFontStyle: p.fontStyle || '',
			fontSize: p.fontSize || 'inherit',
			fitMaxSize: p.fitMaxSize || 0,
			letterSpacing: Number(p.letterSpacing) || 0,
			lineHeight: Number(p.lineHeight) || 0,
			features: Array.isArray(p.features) ? p.features.slice() : [],
			fontVariationSettings: p.fontVariationSettings || '',
		};
		['fontSizeMin', 'fontSizePreferred', 'fontSizeMax'].forEach(function (key) {
			if (p[key] !== undefined) state[key] = p[key];
		});
		var own = blockState || {};
		// A fixed size from the block replaces a responsive or fit size:
		// buildPropertiesFromState() stores the min/preferred/max values and
		// fitMaxSize only for those modes
		Object.keys(own).forEach(function (key) {
			state[key] = own[key];
		});
		return state;
	}

	/**
	 * The attribute update that removes the copied settings from a core block
	 * after "Update Style" (#452), so the block follows its style again. Only
	 * the keys in `keys` go; the block's other settings stay. Null when there
	 * is nothing to remove.
	 *
	 * With `sent` (the block's style.typography when the author confirmed),
	 * a setting goes only while it still has the value that was sent: one
	 * the author changed while the request ran is their new edit and stays.
	 *
	 * With `savedStyle`, nothing goes from a block that no longer uses that
	 * style (#629): the author detached it or picked another style while the
	 * request ran, so the block's own settings are what the text shows. The
	 * block's class can name the style by its id or its legacy id.
	 *
	 * @param {Object}   attributes   The block's attributes now.
	 * @param {string[]} keys         readCoreBlockTypography().keys.
	 * @param {Object}   [sent]       style.typography as it was read for the request.
	 * @param {Object}   [savedStyle] The style that was saved ({id, legacyId}).
	 * @return {?Object} { style } for updateBlockAttributes().
	 */
	function buildCoreBlockClearUpdate(attributes, keys, sent, savedStyle) {
		var a = attributes && typeof attributes === 'object' ? attributes : {};
		if (savedStyle && !findStyleByRef([savedStyle], getCoreBlockStyleRef(a.className))) return null;
		var style = a.style && typeof a.style === 'object' ? a.style : null;
		if (!style || !style.typography || !Array.isArray(keys) || !keys.length) return null;
		var names = {
			fontWeight: 'fontWeight',
			fontStyle: 'fontStyle',
			fontSize: 'fontSize',
			lineHeight: 'lineHeight',
			letterSpacing: 'letterSpacing',
			textCase: 'textTransform',
		};
		var typography = Object.assign({}, style.typography);
		var changed = false;
		keys.forEach(function (key) {
			var name = names[key];
			if (name && Object.prototype.hasOwnProperty.call(typography, name)) {
				if (sent && typeof sent === 'object' && String(sent[name]) !== String(typography[name])) {
					return;
				}
				delete typography[name];
				changed = true;
			}
		});
		if (!changed) return null;
		var next = Object.assign({}, style);
		if (Object.keys(typography).length) {
			next.typography = typography;
		} else {
			delete next.typography;
		}
		return { style: Object.keys(next).length ? next : undefined };
	}

	/**
	 * Normalize a stored style's properties for the apply event.
	 *
	 * Core's typost-apply-block-properties handlers only update properties
	 * that are present in the payload, so a style that omits a key (no
	 * features, default weight, …) would leave the editor's current value
	 * in place and the applied result would be a merge instead of the
	 * style. Filling explicit defaults for every style-owned key makes
	 * application deterministic: the text ends up looking like the style.
	 *
	 * Deliberately NOT normalized (never introduced when absent):
	 * - fontSizeMin/Preferred/Max — only meaningful with the style's own
	 *   fontSize mode; defaults would clobber the block's tuned responsive
	 *   values while rendering identically.
	 * - fitMaxSize — style-owned since fit became a first-class style
	 *   property (fit styles always store it, so it rides in via properties);
	 *   not defaulted when absent for the same reason as min/pref/max.
	 * - fontSizeUnit (#233) — style-only: it decides the unit of the style's
	 *   own CSS rule. It rides along in the payload when stored, but neither
	 *   editor's apply handler reads it: a block keeps its own unit, which
	 *   only matters once the block has no styleClass.
	 * - Extension-owned keys (layeredConfigId, animationConfigId).
	 * - alignment, alignLast, wordSpacing, textWrap (#207) — style-only:
	 *   neither editor has a control or an attribute for them, so they
	 *   render only through the style's class and have nothing to reset.
	 *   (The block's own textAlign attribute is separate and overrides the
	 *   style's alignment.)
	 * - indentStart, indentEnd, firstLineIndent, indentAfterSame,
	 *   spaceBefore, spaceAfter (#199) — style-only for the same reason.
	 *   (The block's own spacing settings are separate and override the
	 *   style's spacing.)
	 * - textColor, textStrokeWidth, textStrokeColor, textStrokePosition
	 *   (#215) — style-only for the same reason. The block's own text color
	 *   (the color support) overrides the style's color through CSS.
	 * - hyphens, hyphenateLimitWord/Before/After, hyphenateCharacter (#208)
	 *   — style-only for the same reason.
	 *
	 * initialHang IS normalized (to 0): a style without a hang must remove a
	 * lingering hang on apply. The inline editor ignores the key, because a
	 * hang has no effect on an inline span.
	 *
	 * textCase IS normalized (to '' = Default) and fakeSmallCaps (to true),
	 * for the same reason (#214). Both editors apply them: the block sets
	 * its attributes, and the inline editor stores them on the span
	 * (data-textcase) while the style's class renders the case, so Detach
	 * keeps it.
	 *
	 * fontStyle IS normalized (to '' = inherit): styles express italic as a
	 * first-class property now, so a style saved without one must reset a
	 * lingering italic on apply — the applied result has to look like the
	 * style. (An earlier revision excluded it because styles could not
	 * express italic at all; that carve-out was the bug that silently
	 * dropped italic from saved styles.)
	 *
	 * fontWeight IS normalized, to '' (no weight of its own, #614): a style
	 * without a weight shows the theme's weight. It was '400', which the
	 * Typography Stylist block stored: the class showed the theme's weight
	 * (a bold heading stayed bold) while the sidebar said 400, and Detach
	 * then wrote font-weight: 400. The block stores '' (save() writes no
	 * font-weight for it, #412); the inline editor takes '' as '400' for its
	 * popover state, as it took '400' (buildApplyEventState()), so the spans
	 * it writes do not change.
	 */
	function normalizeApplyProperties(properties) {
		var normalized = {
			fontId: 0,
			fontWeight: '',
			fontStyle: '',
			fontSize: 'inherit',
			letterSpacing: 0,
			lineHeight: 0,
			features: [],
			fontVariationSettings: '',
			initialHang: 0,
			textCase: '',
			fakeSmallCaps: true,
		};
		if (!properties) return normalized;
		for (var key in properties) {
			if (Object.prototype.hasOwnProperty.call(properties, key)) {
				normalized[key] = properties[key];
			}
		}
		return normalized;
	}

	/**
	 * Build the detail payload for the typost-apply-block-properties
	 * CustomEvent that applies (or detaches, when style is null) a
	 * paragraph style in a given editor.
	 *
	 * Applying a style sends normalized properties (see
	 * normalizeApplyProperties). Detaching sends the given properties
	 * as-is — it intentionally re-applies the current editor state as
	 * inline styling, so there is no stale state to reset.
	 *
	 * savedFromSelection marks a style the panel has just saved from the
	 * selected text (Save, Save as New). The host then skips its "replaces
	 * that styling" question when the selection has one set of values: the
	 * style was built from them (#303).
	 */
	function buildApplyEventDetail(style, editorSource, detachProperties, applyTo, savedFromSelection) {
		var source = editorSource === 'inspector' ? 'inspector' : editorSource;
		// 'selection' asks the host to wrap the selected text rather than
		// restyle the whole block. Only set when the caller knows a selection
		// was captured; anything else stays block-level, which is what a
		// paragraph style normally means.
		var scope = applyTo === 'selection' ? { applyTo: 'selection' } : {};
		if (style && savedFromSelection) {
			scope.savedFromSelection = true;
		}

		if (!style) {
			return Object.assign({
				properties: detachProperties || {},
				paragraphStyleId: 0,
				styleClass: '',
				source: source,
			}, scope);
		}
		return Object.assign({
			properties: normalizeApplyProperties(style.properties),
			paragraphStyleId: style.id,
			styleClass: 'typost-ps-' + style.id,
			source: source,
		}, scope);
	}

	/**
	 * Build the inline style + size label for one row of the style browser.
	 *
	 * The row also carries the style's own CSS class, which supplies family,
	 * weight, letter-spacing, OpenType features and variation settings. Only
	 * the size is overridden here: a 64px display style would otherwise make
	 * the list unreadable. The override maps the real size into a 12–40px band
	 * so relative order still reads — a display style still looks bigger than a
	 * body style — while every row stays a sensible height. line-height is
	 * neutralised for the same reason.
	 *
	 * @param {Object} properties Stored style properties.
	 * @param {Object} bounds     Optional {min, max} preview size band.
	 * @return {{style: Object, sizeLabel: string}} Inline style and a label for the true size.
	 */
	function buildStylePreviewStyle(properties, bounds) {
		var props = properties || {};
		var min = (bounds && bounds.min) || 12;
		var max = (bounds && bounds.max) || 40;
		var fontSize = props.fontSize;
		var sizeLabel = '';
		var realSize = null;

		if (fontSize === 'responsive') {
			// Represent the fluid range by its preferred (mid) size
			realSize = parseFloat(props.fontSizePreferred) || parseFloat(props.fontSizeMax) || null;
			sizeLabel = format(
				/* translators: 1: smallest font size, 2: largest font size. */ __('Fluid %1$s–%2$s', 'typost-paragraph-styles'),
				[props.fontSizeMin || '?', props.fontSizeMax || '?']
			);
		} else if (fontSize === 'fit') {
			// Fit sizes are measured per line at render time; the cap is the
			// only number the style itself knows.
			realSize = parseFloat(props.fitMaxSize) || null;
			sizeLabel = props.fitMaxSize
				? format(/* translators: %s: maximum font size in pixels. */ __('Fit ≤ %spx', 'typost-paragraph-styles'), [props.fitMaxSize])
				: __('Fit', 'typost-paragraph-styles');
		} else if (fontSize && fontSize !== 'inherit') {
			realSize = parseFloat(fontSize);
			sizeLabel = isNaN(realSize) ? '' : format(/* translators: %s: font size in pixels */ __('%spx', 'typost-paragraph-styles'), [realSize]);
		}

		var previewSize;
		if (realSize === null || isNaN(realSize)) {
			previewSize = Math.round((min + max) / 2);
		} else {
			previewSize = Math.min(max, Math.max(min, realSize));
		}

		var style = {
			fontSize: previewSize + 'px',
			lineHeight: 1.25,
		};
		// Indents and paragraph spacing (#199) reach the row through the
		// plain class, and would only push a one-line sample around the list.
		// The settings tab card keeps them.
		var layout = {};
		copyLayoutProperties(layout, props);
		if (Object.keys(layout).length) {
			style.paddingInlineStart = 0;
			style.paddingInlineEnd = 0;
			style.textIndent = 0;
			style.marginBlockStart = 0;
			style.marginBlockEnd = 0;
		}
		return {
			style: style,
			sizeLabel: sizeLabel,
		};
	}

	// Mirror core's responsive viewport constants (px). generate_style_css()
	// in paragraph-styles.php uses the same pair; keep all four in sync.
	var RESPONSIVE_FONT_MIN_VIEWPORT = 320;
	var RESPONSIVE_FONT_MAX_VIEWPORT = 1920;

	// PHP round($x, 4) equivalent, so clamp() maths prints identically
	function round4(x) {
		return Math.round(x * 10000) / 10000;
	}

	// PHP intval() equivalent, verified against PHP 8.4: the leading numeric
	// portion is parsed, exponents included — intval('1e3px') is 1000 where
	// parseInt says 1 and Number says NaN. parseFloat matches that prefix scan
	// for every case in scratch harness intval-parity.php ('50px'→50,
	// '12abc'→12, '.5px'→0, '0x1A'→0, 'abc'→0).
	function phpInt(x) {
		var n = parseFloat(x);
		return isFinite(n) ? Math.trunc(n) : 0;
	}

	// PHP empty() for the scalar values styles hold: 0, 0.0, '', '0', null,
	// false are empty. The '0' string is the JS-truthy trap.
	function phpFalsy(v) {
		return !v || v === '0';
	}

	// PHP is_numeric() (#387): a finite number, or a decimal string with an
	// optional sign, fraction and exponent, and leading or trailing
	// whitespace (PHP 8; PHP 7.4 rejects trailing whitespace). isFinite()
	// and Number() also take hex ('0x1A' is 26), binary, octal, '' and
	// booleans, which PHP does not.
	function phpIsNumeric(v) {
		if (typeof v === 'number') return isFinite(v);
		return typeof v === 'string' && /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(v);
	}

	// Largest fixed font size (px) and letter spacing (thousandths of an em,
	// either way) a style stores or writes (#387). FONT_SIZE_MAX and
	// LETTER_SPACING_MAX in paragraph-styles.php; keep them the same.
	var FONT_SIZE_MAX = 1000000;
	var LETTER_SPACING_MAX = 10000;

	/**
	 * Whether sanitize_properties() in paragraph-styles.php stores this
	 * fontSize as a fixed size (#387): a positive decimal number (digits and
	 * at most one point; no sign, exponent, hex or spaces) up to
	 * FONT_SIZE_MAX. The same test as the PHP one; the Edit form checks the
	 * size it sends with it (#542).
	 *
	 * @param {*} value
	 * @return {boolean}
	 */
	function isStorableFixedSize(value) {
		var s = value === null || value === undefined ? '' : String(value);
		return /^\d*\.?\d+$/.test(s) && Number(s) > 0 && Number(s) <= FONT_SIZE_MAX;
	}

	// PHP float-to-string equivalent: PHP prints floats at precision=14
	// significant digits, JS at up to 17 — trim to match.
	function phpFloatStr(x) {
		var n = parseFloat(x);
		if (!isFinite(n)) return '0';
		return String(Number(n.toPrecision(14)));
	}

	// px ÷ 16, rounded to six decimals: the twin of PHP px_to_rem() and of
	// pxToRem() in core's assets/js/font-size-units.js (#233), which this
	// module cannot require (no build step). Keep all three identical.
	function pxToRem(px) {
		var rem = Number(px) / 16;
		if (!isFinite(rem) || Math.abs(rem) < 0.0001) {
			return 0;
		}
		return Number(Math.round(Number(rem + 'e6')) + 'e-6');
	}

	/**
	 * The vw term of a rem style's responsive clamp (#234): the author's
	 * slope, limited so the size doubles by 500% browser zoom. Twin of
	 * getResponsiveZoomLimit() in core's assets/js/font-size-units.js (which
	 * explains the bound) and of PHP responsive_zoom_vw(). Keep all three
	 * identical.
	 *
	 * @param {number} min  Mobile size (px)
	 * @param {number} pref Preferred size (px)
	 * @param {number} max  Desktop size (px)
	 * @return {number} vw coefficient, four decimals
	 */
	function responsiveZoomVw(min, pref, max) {
		var vw = ((max - min) / (RESPONSIVE_FONT_MAX_VIEWPORT - RESPONSIVE_FONT_MIN_VIEWPORT)) * 100;
		var reach = Math.max(4 * pref, 2.5 * min);
		if (vw > 0 && pref >= 0 && max > reach) {
			var bound = Math.floor((((reach - pref) * 100) / RESPONSIVE_FONT_MAX_VIEWPORT) * 10000 + 1e-7) / 10000;
			if (bound < vw) {
				return bound;
			}
		}
		return round4(vw);
	}

	/**
	 * The selector list for one style id (numeric or legacy string).
	 *
	 * @param {number|string} id Style id.
	 * @return {string} Comma+newline separated selectors.
	 */
	function selectorSet(id) {
		var cls = '.typost-ps-' + id;
		return cls + ',\n' +
			'.typost-styled' + cls + cls + cls + cls + cls + ',\n' +
			'.typost-styled[data-style-id="' + id + '"][data-style-id][data-style-id][data-style-id][data-style-id]';
	}

	/**
	 * Whether Boldguard is on (#466) for buildStyleCssBlock().
	 *
	 * A boolean argument decides. Without one, the editor's typostData
	 * does: a key that is not there (editor data cached before the option
	 * existed) reads as on, the option's default; "", "0" and "false" are
	 * off. With no typostData (the settings page, Jest), it is off: the
	 * settings page takes its style CSS from the server.
	 *
	 * @param {boolean=} boldguard The caller's value.
	 * @return {boolean} Whether to write the declarations.
	 */
	function boldguardFlag(boldguard) {
		if (typeof boldguard === 'boolean') return boldguard;
		var data = typeof typostData !== 'undefined' ? typostData : null;
		if (!data) return false;
		if (data.boldguard === undefined) return true;
		return isFlagEnabled(data.boldguard);
	}

	/**
	 * Build the CSS rule block for one stored style — the JS twin of PHP
	 * generate_style_css() in paragraph-styles.php.
	 *
	 * Exists so the editor can inject CSS for styles created or updated
	 * in-session: the server prints style CSS only at page load, so without
	 * this a freshly saved style has no rules in the editor document and the
	 * styled text falls back to theme defaults until reload. Output must stay
	 * byte-identical to the PHP for the same (sanitized) properties — when
	 * one side changes, change the other.
	 *
	 * Values are re-validated here with the same whitelists/regexes as the
	 * PHP even though the store is REST-sanitized, because this runs on
	 * whatever typostData.paragraphStyles holds.
	 *
	 * With Boldguard on (#466), a main rule ends with font-synthesis-weight
	 * and font-synthesis-style set to none, as in PHP.
	 *
	 * @param {Object}   style     Stored style ({id, legacyId?, properties}).
	 * @param {boolean=} boldguard Whether Boldguard is on; when omitted, read
	 *                             from typostData (boldguardFlag()).
	 * @return {string} CSS rule block, or '' when nothing to emit.
	 */
	function buildStyleCssBlock(style, boldguard) {
		if (!style || !style.id || !style.properties) return '';
		var props = style.properties;
		var rules = [];

		// PHP guards with !empty then absint()s whatever is left, so a junk
		// fontId still emits (var(--font-0), a harmless undefined variable)
		// and a negative one is abs()ed — match, or injected CSS diverges
		// from what the server prints on the next load.
		if (!phpFalsy(props.fontId)) {
			rules.push('font-family: var(--font-' + Math.abs(phpInt(props.fontId)) + ')');
		}

		// PHP normalize_font_weight(): is_numeric(), so a hex string or a
		// boolean writes nothing, as in PHP (#387)
		if (!phpFalsy(props.fontWeight)) {
			var weight = props.fontWeight;
			if (phpIsNumeric(weight) && Number(weight) >= 1 && Number(weight) <= 1000) {
				rules.push('font-weight: ' + phpInt(weight));
			} else if (typeof weight === 'string' && ['normal', 'bold', 'lighter', 'bolder'].indexOf(weight) !== -1) {
				rules.push('font-weight: ' + weight);
			}
		}

		if (props.fontStyle && ['normal', 'italic', 'oblique'].indexOf(String(props.fontStyle)) !== -1) {
			rules.push('font-style: ' + props.fontStyle);
		}

		if (props.features && props.features.length) {
			var tags = [];
			for (var i = 0; i < props.features.length; i++) {
				if (/^[a-z0-9_-]+$/i.test(String(props.features[i]))) {
					tags.push('"' + props.features[i] + '" 1');
				}
			}
			if (tags.length) {
				rules.push('font-feature-settings: ' + tags.join(', '));
			}
		}

		// !empty is PHP's only guard here: any non-empty value emits, so
		// '50px' renders 0.05em and even garbage renders 0em — which matters,
		// because an explicit 0 resets inherited spacing where absence would not
		if (!phpFalsy(props.letterSpacing)) {
			// The custom property copy is what a fit-to-width line reads, so
			// it resolves the em value at its own size (#458, PHP twin).
			// Held to LETTER_SPACING_MAX, as in PHP (#387).
			var letterSpacing = (Math.max(-LETTER_SPACING_MAX, Math.min(LETTER_SPACING_MAX, phpInt(props.letterSpacing))) / 1000) + 'em';
			rules.push('letter-spacing: ' + letterSpacing);
			rules.push('--typost-fit-letter-spacing: ' + letterSpacing);
		}

		if (!phpFalsy(props.lineHeight)) {
			rules.push('line-height: ' + phpFloatStr(props.lineHeight));
		}

		if (props.fontVariationSettings) {
			var pairs = String(props.fontVariationSettings).split(',');
			var cleanPairs = [];
			for (var j = 0; j < pairs.length; j++) {
				var m = pairs[j].trim().match(/^"([a-zA-Z]{4})"\s+(-?\d+(?:\.\d+)?)$/);
				if (m) {
					cleanPairs.push('"' + m[1] + '" ' + phpFloatStr(m[2]));
				}
			}
			if (cleanPairs.length) {
				rules.push('font-variation-settings: ' + cleanPairs.join(', '));
			}
		}

		var sizeCss = styleFontSizeCss(props);
		if (sizeCss) {
			rules.push('font-size: ' + sizeCss);
		}

		// Hanging initial (#242): a custom property that core's block
		// style.css reads in its ::first-letter rule. Same clamp and rounding
		// as the PHP twin.
		var hang = normalizeHang(props.initialHang);
		if (hang > 0) {
			rules.push('--typost-hang: ' + phpFloatStr(hang));
		}

		// Case (#214). Same declarations and order as the PHP twin.
		var caseRules = caseDeclarations(props.textCase, props.fakeSmallCaps);
		for (var k = 0; k < caseRules.length; k++) {
			rules.push(caseRules[k][0] + ': ' + caseRules[k][1]);
		}

		// Alignment, word spacing and line breaking (#207), never for fit
		// to width. Same rules and order as the PHP twin.
		var alignRules = [];
		if (props.fontSize !== 'fit') {
			if (!phpFalsy(props.wordSpacing)) {
				rules.push('word-spacing: ' + (phpInt(props.wordSpacing) / 1000) + 'em');
			}
			if (normalizeTextWrap(props.textWrap)) {
				// text-wrap-mode: inherit keeps a nowrap context (see PHP)
				rules.push('text-wrap: ' + props.textWrap);
				rules.push('text-wrap-mode: inherit');
			}
			// Hyphenation (#208). Same declarations and order as the PHP twin.
			hyphenationDeclarations(props).forEach(function (pair) {
				rules.push(pair[0] + ': ' + pair[1]);
			});
			alignRules = alignmentDeclarations(props, hang);
		}

		// Text color and outline (#215), for fit to width too (PHP twin)
		var textColor = textColorCssValue(props);
		if (textColor) {
			rules.push('color: ' + textColor);
		}
		rules = rules.concat(strokeDeclarations(props));

		// Boldguard (#466): the longhands end a main rule (PHP twin; the
		// shorthand would reset the case's font-synthesis-small-caps)
		if (rules.length && boldguardFlag(boldguard)) {
			rules.push('font-synthesis-weight: none');
			rules.push('font-synthesis-style: none');
		}

		// Indents and paragraph spacing (#199): rules of their own, never on
		// the inline-span selector (see the PHP twin)
		var id = parseInt(style.id, 10);
		var hasLegacy = style.legacyId && /^[A-Za-z0-9_-]+$/.test(String(style.legacyId));
		var layoutCss = paragraphLayoutCss(props, hang, hasLegacy ? [String(id), String(style.legacyId)] : [String(id)]);

		if (!rules.length && !alignRules.length && !layoutCss) return '';

		// Same three selectors as generate_style_css() in PHP, byte for byte:
		// a plain `.typost-ps-N` for previews, then the block-level and
		// inline-span forms boosted to (0,6,0) so theme heading rules (often
		// (0,1,1), up to (0,3,4) on the frontend and (0,5,2) in the editor where
		// WordPress prefixes them with .editor-styles-wrapper) cannot override
		// the style.
		var selector = selectorSet(id);
		if (hasLegacy) {
			selector += ',\n' + selectorSet(String(style.legacyId));
		}

		var css = rules.length ? selector + ' {\n    ' + rules.join(';\n    ') + ';\n}' : '';
		// Guarded so a block with its own alignment keeps it (PHP twin)
		if (alignRules.length) {
			var guarded = selector.split(',\n').map(function (part) {
				return part + ALIGNMENT_GUARD;
			}).join(',\n');
			css += (css ? '\n\n' : '') + guarded + ' {\n    ' + alignRules.join(';\n    ') + ';\n}';
		}
		if (layoutCss) {
			css += (css ? '\n\n' : '') + layoutCss;
		}
		// A Typography Stylist block's own text color wins (PHP twin)
		if (textColor) {
			var blockSelectors = [blockColorSelector(id)];
			if (style.legacyId && /^[A-Za-z0-9_-]+$/.test(String(style.legacyId))) {
				blockSelectors.push(blockColorSelector(String(style.legacyId)));
			}
			css += '\n\n' + blockSelectors.join(',\n') + ' {\n    color: inherit;\n}';
			// Outline-only text in forced colors: Firefox would paint nothing (PHP twin)
			if (textColor.indexOf('transparent') !== -1) {
				css += '\n\n@media (forced-colors: active) {\n' + selector + ' {\n    color: CanvasText;\n    -webkit-text-stroke-color: CanvasText;\n}\n}';
			}
		}
		if (hang > 0) {
			css += coreBlockHangCss(id);
		}
		// Bold and emphasis on styled text (#450, PHP twin)
		var emphasis = emphasisCss(props, hasLegacy ? [String(id), String(style.legacyId)] : [String(id)]);
		if (emphasis) {
			css += '\n\n' + emphasis;
		}
		return css;
	}

	/**
	 * The inline-span selector of a style, (0,6,0), as the style rule
	 * writes it. Twin of PHP span_selector().
	 *
	 * @param {string} ref Style id or legacy id.
	 * @return {string} Selector.
	 */
	function spanSelector(ref) {
		return '.typost-styled[data-style-id="' + ref + '"][data-style-id][data-style-id][data-style-id][data-style-id]';
	}

	/**
	 * The weight of bold text in a style (#450), or 0 when the style needs
	 * no bold rule: max(700, bolder(W)), with the CSS Fonts bolder table.
	 * Under 550 gives 700, 550 to 899 gives 900, 900 or more keeps the
	 * weight. Twin of PHP bold_weight(), which explains why. normal is 400
	 * and bold is 700; lighter and bolder are relative to an unknown parent
	 * and give no rule. A number is what PHP is_numeric() accepts
	 * (phpIsNumeric()), so a value PHP gives no rule (a hex string, a
	 * boolean) gives none here, and no main-rule weight either (#387).
	 *
	 * @param {Object} props Resolved properties.
	 * @return {number} Weight, 0 for none.
	 */
	function boldWeight(props) {
		if (phpFalsy(props.fontWeight)) return 0;
		var weight = props.fontWeight;
		if (phpIsNumeric(weight) && Number(weight) >= 1 && Number(weight) <= 1000) {
			weight = phpInt(weight);
		} else if (String(weight) === 'normal') {
			weight = 400;
		} else if (String(weight) === 'bold') {
			weight = 700;
		} else {
			return 0;
		}
		if (weight < 550) return 700;
		return weight < 900 ? 900 : weight;
	}

	/**
	 * The bold and emphasis rules of a style (#450). Twin of PHP
	 * emphasis_css(), which explains each selector: bold text inside the
	 * style (a block or a span with no weight of its own), and a style
	 * span anywhere inside bold text, take boldWeight(); a style span
	 * inside em or i is italic again under a style that sets
	 * font-style: normal. [style*="font-weight"] is a substring test, not
	 * an exact property match (see the PHP docblock).
	 *
	 * @param {Object}   props Resolved properties.
	 * @param {string[]} refs  The style's id, then its legacy id.
	 * @return {string} CSS, '' for none.
	 */
	function emphasisCss(props, refs) {
		var css = [];
		var weight = boldWeight(props);
		var selectors;
		if (weight > 0) {
			selectors = [];
			refs.forEach(function (ref) {
				var cls = '.typost-ps-' + ref;
				var block = '.typost-styled' + cls + cls + cls + cls + cls;
				var span = spanSelector(ref) + '[data-style-id]';
				selectors.push(block + ':not([style*="font-weight"]) :is(strong, b):not(' + block + ' [style*="font-weight"] *)');
				selectors.push(span + ':not([style*="font-weight"]) :is(strong, b):not(' + span + ' [style*="font-weight"] *)');
				selectors.push(':is(strong, b) ' + spanSelector(ref));
			});
			css.push(selectors.join(',\n') + ' {\n    font-weight: ' + weight + ';\n}');
		}
		// The same test as the main rule's font-style
		if (props.fontStyle && String(props.fontStyle) === 'normal') {
			selectors = refs.map(function (ref) {
				return ':is(em, i) ' + spanSelector(ref);
			});
			css.push(selectors.join(',\n') + ' {\n    font-style: italic;\n}');
		}
		return css.join('\n\n');
	}

	/**
	 * The First Letter Hang rules for a style on core blocks (#219) — the
	 * JS twin of PHP core_block_hang_css(); see there for each rule's reason.
	 * Emitted only for a style with a hang.
	 *
	 * @param {number} id Style id.
	 * @return {string} CSS, starting with a blank line.
	 */
	function coreBlockHangCss(id) {
		var cls = '.typost-styled.typost-ps-' + id;
		var amount = 'calc(var(--typost-hang, 0) * var(--typost-hang-on, 1) * -1em)';
		var plain = 'calc(var(--typost-hang, 0) * var(--typost-hang-on, 1) * (1 - var(--typost-plain, 0)) * -1em)';
		var tags = ':is(p, h1, h2, h3, h4, h5, h6)';
		var off = ' {\n    --typost-hang-on: 0;\n}';
		var on = ' {\n    --typost-hang-on: 1;\n}';
		var rtl = ':is([style*="direction: rtl"], [style*="direction:rtl"])';
		var ltr = ':is([style*="direction: ltr"], [style*="direction:ltr"])';
		return '\n\n' + cls + tags + ':not(.wp-block-typost *, .has-drop-cap, .block-editor-rich-text__editable, [style*="text-indent"])::first-letter {\n    margin-inline-start: ' + plain + ';\n}' +
			'\n\n' + cls + '.block-editor-rich-text__editable' + tags + ':not(.wp-block-typost *, .has-drop-cap, [style*="text-indent"]) {\n    text-indent: ' + amount + ';\n}' +
			'\n\n' + cls + '.has-text-align-center' + off +
			'\n\n' + cls + '.has-text-align-right:dir(ltr)' + off +
			'\n\n' + cls + '.has-text-align-left:dir(rtl)' + off +
			// A block's own direction is an inline declaration in the editor,
			// which :dir() does not see; it decides the end edge there
			'\n\n' + cls + '.has-text-align-right' + ltr + off +
			'\n\n' + cls + '.has-text-align-left' + rtl + off +
			'\n\n' + cls + '.has-text-align-right' + rtl + on +
			'\n\n' + cls + '.has-text-align-left' + ltr + on;
	}

	/**
	 * Which style the toolbar browser should mark as active.
	 *
	 * With text selected the browser applies to that text, so the pressed row
	 * (and the Detach button) must describe the selection's own style — the
	 * span's data-style-id, or none — not the block's. Marking the block's
	 * style while saying "Applies to the selected text" offered to detach a
	 * style the selection did not carry (QA finding: browser scope mismatch).
	 *
	 * @param {Object}  state        Editor state from the toolbar click context.
	 * @param {boolean} hasSelection Whether a text selection was captured.
	 * @return {number} Style id, 0 for none.
	 */
	function resolveBrowserActiveStyleId(state, hasSelection) {
		var s = state || {};
		if (hasSelection) {
			return parseInt(s.selectionParagraphStyleId, 10) || 0;
		}
		return parseInt(s.paragraphStyleId, 10) || 0;
	}

	/**
	 * What the Paragraph Style panel works on (#303).
	 *
	 * Every other control in the Quick Feature Toggles styles the selected
	 * text, so with text selected their panel does too: it captures and
	 * diffs the values set on the selection (state.selection), shows the
	 * style on the selection, and applies with applyTo 'selection'. With
	 * only a caret it stays block-level. The Inspector's panel is always
	 * block-level, and the inline editor's host applies to its own saved
	 * selection, so neither needs the flag.
	 *
	 * Block-level in the Typography Stylist block ('qft' with a caret,
	 * 'inspector') reads the block's own font, weight and font style
	 * (state.block), not the selected text's, which the shared explicit keys
	 * report first.
	 *
	 * @param {string} editorSource 'qft' | 'inspector' | 'inline'
	 * @param {Object} state        Editor state from typost_current_editor_state
	 * @return {{applyTo: (string|undefined), state: Object, activeStyleId: number}}
	 *   applyTo for buildApplyEventDetail, the state to capture and diff,
	 *   and the style to show as active (0 for none)
	 */
	function resolvePanelScope(editorSource, state) {
		var s = state || {};
		var onSelection = editorSource === 'qft' && !!s.hasSelection;
		var blockState = s;
		if ((editorSource === 'qft' || editorSource === 'inspector') && s.block) {
			blockState = Object.assign({}, s, s.block);
		}
		return {
			applyTo: onSelection ? 'selection' : undefined,
			// Never the block's values with text selected: an empty
			// selection state captures nothing, which is what the text sets
			state: onSelection ? (s.selection || {}) : blockState,
			activeStyleId: resolveBrowserActiveStyleId(s, onSelection),
		};
	}

	/**
	 * Whether the text still has the look that a new style was saved from
	 * (#635). The request takes a moment, and "Clear" can take the look off
	 * the text meanwhile; the new style is then not applied.
	 *
	 * The look is there while the style that the text had is still on it, and
	 * one of the settings that the save took is still set, with any value: a
	 * change by the author does not stop the style. Text that had no values
	 * has nothing to lose, so its look counts as there. The panel asks after
	 * each change while the request runs, so it sees a "Clear" also when the
	 * author then sets one of the values again.
	 *
	 * @param {Object} before resolvePanelScope() result at the save.
	 * @param {Object} after  resolvePanelScope() result now.
	 * @return {boolean}
	 */
	function keepsSavedLook(before, after) {
		var b = before || {};
		var a = after || {};
		if (b.activeStyleId && b.activeStyleId !== a.activeStyleId) return false;
		var saved = buildPropertiesFromState(b.state);
		var current = buildPropertiesFromState(a.state);
		var keys = Object.keys(saved);
		if (!keys.length) return true;
		return keys.some(function (key) {
			if (BASED_ON_GROUPS[key]) {
				return current[key] !== undefined;
			}
			// A group's other keys mean nothing without its first
			return !isGroupKey(key) && current[key] !== undefined;
		});
	}

	// -------------------------------------------------------------------------
	// Styles on core blocks (#219)
	// -------------------------------------------------------------------------

	/**
	 * Core blocks that take a paragraph style as a whole. The style goes in
	 * the block's className as `typost-styled typost-ps-N`, which the block
	 * serializes into both the comment and the root element's class, so the
	 * block stays valid and the generator's block-level selector matches it.
	 */
	var CORE_STYLE_BLOCKS = ['core/paragraph', 'core/heading'];

	var STYLE_CLASS_PATTERN = /^typost-ps-([A-Za-z0-9_-]+)$/;

	/**
	 * @param {string} blockName Block type name
	 * @return {boolean} Whether a style can be applied to the whole block
	 */
	function isCoreStyleBlock(blockName) {
		return CORE_STYLE_BLOCKS.indexOf(blockName) !== -1;
	}

	function classTokens(className) {
		return typeof className === 'string' ? className.split(/\s+/).filter(Boolean) : [];
	}

	/**
	 * Every class except the ones a paragraph style owns. Other classes
	 * (a theme's is-style-outline, the author's own) stay in their order.
	 * A bare `typost-styled` with no `typost-ps-*` is removed too: the two
	 * classes are one pair that belongs to the style, so a block never
	 * keeps half of it.
	 */
	function withoutStyleClasses(className) {
		return classTokens(className).filter(function (token) {
			return token !== 'typost-styled' && !STYLE_CLASS_PATTERN.test(token);
		});
	}

	/**
	 * The style reference in a core block's className.
	 *
	 * @param {string} className The block's className attribute
	 * @return {string} The id (or legacy id) after `typost-ps-`, '' for none
	 */
	function getCoreBlockStyleRef(className) {
		var tokens = classTokens(className);
		for (var i = 0; i < tokens.length; i++) {
			var match = STYLE_CLASS_PATTERN.exec(tokens[i]);
			if (match) {
				return match[1];
			}
		}
		return '';
	}

	/**
	 * The className with a style applied. Replaces any style the block
	 * already had, so a block carries at most one.
	 *
	 * @param {string}        className The block's className attribute
	 * @param {number|string} styleId   Style id
	 * @return {string} New className
	 */
	function applyStyleToClassName(className, styleId) {
		var id = String(styleId === undefined || styleId === null ? '' : styleId);
		var tokens = withoutStyleClasses(className);
		if (/^[A-Za-z0-9_-]+$/.test(id)) {
			tokens.push('typost-styled', 'typost-ps-' + id);
		}
		return tokens.join(' ');
	}

	/**
	 * The className with the style removed (Detach).
	 *
	 * @param {string} className The block's className attribute
	 * @return {string|undefined} New className, undefined when no class is
	 *   left, so the attribute is dropped instead of saved as ""
	 */
	function removeStyleFromClassName(className) {
		var tokens = withoutStyleClasses(className);
		return tokens.length ? tokens.join(' ') : undefined;
	}

	/**
	 * The stored style a reference names: by id, or by the legacy
	 * `ps_…` id that migrated content can still carry.
	 *
	 * @param {Array}         styles Stored styles
	 * @param {string|number} ref    Style reference
	 * @return {Object|null} The style, or null when none matches
	 */
	function findStyleByRef(styles, ref) {
		var key = String(ref === undefined || ref === null ? '' : ref);
		if (!key) return null;
		var list = styles || [];
		for (var i = 0; i < list.length; i++) {
			var style = list[i];
			if (style && (String(style.id) === key || (style.legacyId && String(style.legacyId) === key))) {
				return style;
			}
		}
		return null;
	}

	/**
	 * Where a browser opened from a block toolbar applies.
	 *
	 * - The inline editor's toolbar (source 'inline') with text selected:
	 *   the selection, through the inline route (a data-style-id span).
	 * - The same toolbar with only a caret, in a core Paragraph or Heading:
	 *   the whole block, through its className ('core-block').
	 * - The same toolbar with only a caret in any other block: nothing to
	 *   apply to (needsSelection). Those blocks take a style on selected
	 *   text only, and a collapsed range would style nothing.
	 * - The Typography Stylist block's toolbar: block-level through the
	 *   'inspector' route, or the selection when one was captured.
	 * A caller that names its editorSource (the panels) keeps it.
	 *
	 * @param {Object} context Toolbar click context (see HOOKS.md)
	 * @param {Object} block   The selected block ({clientId, name}), or null
	 * @return {Object} {editorSource, hasSelection, clientId, needsSelection}
	 */
	function resolveBrowserLaunch(context, block) {
		var ctx = context || {};
		if (ctx.editorSource) {
			return {
				editorSource: ctx.editorSource,
				hasSelection: !!ctx.hasSelection,
				clientId: ctx.clientId || null,
				needsSelection: false,
			};
		}
		if (ctx.source === 'inline') {
			var start = ctx.savedSelectionStart;
			var end = ctx.savedSelectionEnd;
			var selected = typeof start === 'number' && typeof end === 'number' && start !== end;
			if (!selected && block && isCoreStyleBlock(block.name)) {
				return { editorSource: 'core-block', hasSelection: false, clientId: block.clientId || null, needsSelection: false };
			}
			return { editorSource: 'inline', hasSelection: true, clientId: null, needsSelection: !selected };
		}
		var captured = ctx.capturedSelection;
		var hasSelection = ctx.hasSelection !== undefined
			? !!ctx.hasSelection
			: !!(captured && captured.start !== captured.end);
		return { editorSource: 'inspector', hasSelection: hasSelection, clientId: null, needsSelection: false };
	}

	/**
	 * Rows the style browser shows before "Show more". At the 300-style
	 * stress test the list was 30,000 px tall; bytes were never the problem,
	 * a list that long is.
	 */
	var BROWSER_PAGE_SIZE = 24;

	/**
	 * Filter styles for the browser's search field: a case-insensitive
	 * substring match on the style name or its font name.
	 *
	 * @param {Array}    styles     Stored styles
	 * @param {string}   query      Search text
	 * @param {Function} fontNameOf Optional: style → font name
	 * @return {Array} Matching styles, all of them for an empty query
	 */
	function filterParagraphStyles(styles, query, fontNameOf) {
		var list = styles || [];
		var q = String(query || '').trim().toLowerCase();
		if (!q) {
			return list.slice();
		}
		return list.filter(function (style) {
			if (!style) return false;
			var name = String(style.name || '').toLowerCase();
			if (name.indexOf(q) !== -1) {
				return true;
			}
			var font = fontNameOf ? String(fontNameOf(style) || '').toLowerCase() : '';
			return font.indexOf(q) !== -1;
		});
	}

	/**
	 * Whether a Paragraph Style picker value means "no style".
	 *
	 * Empty string, null, undefined and false qualify. A numeric 0 does not:
	 * no style has id 0, but swallowing it would hide the mistake.
	 *
	 * @param {*} value
	 * @return {boolean}
	 */
	function isEmptyStylePickerValue(value) {
		return value === '' || value === null || value === undefined || value === false;
	}

	/**
	 * Normalize a value coming back from the Paragraph Style picker.
	 *
	 * ComboboxControl hands back null when it clears itself. The panel's
	 * handler treats the empty string as "no style".
	 *
	 * @param {*} value Raw value from the control
	 * @return {string} The style id as a string, or '' for none
	 */
	function normalizeStylePickerValue(value) {
		return isEmptyStylePickerValue(value) ? '' : String(value);
	}

	/**
	 * Props for the searchable form of the Paragraph Style picker (#453): a
	 * ComboboxControl, which matches the typed text anywhere in the option
	 * label. A label is "Name — Font (weight)", so the style name and the
	 * font name are both searchable with core's own filter. A native select
	 * only jumps to a label that starts with the typed letters.
	 *
	 * `config.options` is the list the select shows: a leading "no style" row
	 * (value '') and one row per style. The combobox does not list that row.
	 * Nothing is picked until a style is chosen, and its placeholder says so.
	 *
	 * The list does not open on focus (expandOnFocus: false). Open on focus,
	 * NVDA in Firefox read the result count and the highlighted row and never
	 * the field's name; now the list opens on typing or a click (#453, SR-2).
	 * The prop is in WordPress 6.6+; an older core ignores it.
	 * allowReset stays off: the panel leaves this picker for the style badge
	 * as soon as a style applies, so there is nothing to reset.
	 *
	 * This file and assets/js/font-picker.js (buildComboboxProps()) make the
	 * same choices for two pickers; the panel script cannot require that
	 * module (docs/twins.md).
	 *
	 * @param {Object}   config
	 * @param {string}   config.label                 Accessible name ("Paragraph Style")
	 * @param {boolean}  [config.hideLabelFromVision] True where a heading above already shows the name
	 * @param {string}   [config.value]               Selected style id, '' for none
	 * @param {Array}    config.options               {label, value} rows, the "no style" row first
	 * @param {string}   [config.placeholder]         Text of the empty field
	 * @param {Function} config.onChange              Receives the style id as a string, '' for none
	 * @return {Object} Props for wp.components.ComboboxControl
	 */
	function buildStyleComboboxProps(config) {
		config = config || {};
		var rows = (config.options || []).filter(function (option) {
			return option && option.value !== '';
		});
		return {
			label: config.label,
			hideLabelFromVision: !!config.hideLabelFromVision,
			// null, not '': ComboboxControl looks the current row up by strict
			// equality and shows the placeholder only for null
			value: isEmptyStylePickerValue(config.value) ? null : String(config.value),
			options: rows,
			placeholder: config.placeholder,
			allowReset: false,
			expandOnFocus: false,
			onChange: function (value) {
				config.onChange(normalizeStylePickerValue(value));
			},
			__nextHasNoMarginBottom: true,
		};
	}

	/**
	 * Props for the SelectControl fallback of the Paragraph Style picker: the
	 * panel's select as it was before #453. Used where
	 * wp.components.ComboboxControl does not exist.
	 *
	 * @param {Object} config Same shape as buildStyleComboboxProps()
	 * @return {Object} Props for wp.components.SelectControl
	 */
	function buildStyleSelectProps(config) {
		config = config || {};
		return {
			label: config.label,
			hideLabelFromVision: !!config.hideLabelFromVision,
			value: isEmptyStylePickerValue(config.value) ? '' : String(config.value),
			options: config.options || [],
			onChange: function (value) {
				config.onChange(normalizeStylePickerValue(value));
			},
			__nextHasNoMarginBottom: true,
		};
	}

	/**
	 * Selector of ComboboxControl's suggestions list.
	 */
	var SUGGESTIONS_LIST_SELECTOR = 'ul[role="listbox"]';

	/**
	 * Take the combobox's suggestions list out of the Tab order (QA finding
	 * SR-5). The list is a scroll container, browsers put scrollable
	 * elements in the Tab order, and NVDA reads the bare list as "list" and
	 * nothing else. The arrow keys operate the list from the field. Core
	 * renders the list without a tabindex.
	 *
	 * ES5 twin of removeSuggestionsListFromTabOrder() in
	 * assets/js/font-picker.js (docs/twins.md).
	 *
	 * @param {Element|null} root Wrapper element around the control
	 * @return {number} How many lists were changed
	 */
	function removeSuggestionsListFromTabOrder(root) {
		if (!root || !root.querySelectorAll) {
			return 0;
		}
		var lists = root.querySelectorAll(SUGGESTIONS_LIST_SELECTOR);
		var changed = 0;
		for (var i = 0; i < lists.length; i++) {
			if (lists[i].getAttribute('tabindex') !== '-1') {
				lists[i].setAttribute('tabindex', '-1');
				changed++;
			}
		}
		return changed;
	}

	/**
	 * Keep every suggestions list inside a wrapper out of the Tab order, now
	 * and when core adds one (it renders the list only while the field is
	 * open). ES5 twin of watchSuggestionsList() in assets/js/font-picker.js.
	 *
	 * @param {Element|null} root Wrapper element around the control
	 * @return {Function} Stops watching
	 */
	function watchSuggestionsList(root) {
		removeSuggestionsListFromTabOrder(root);
		if (!root || typeof MutationObserver === 'undefined') {
			return function () {};
		}
		var observer = new MutationObserver(function () {
			removeSuggestionsListFromTabOrder(root);
		});
		observer.observe(root, { childList: true, subtree: true });
		return function () {
			observer.disconnect();
		};
	}

	/**
	 * Whether the picker's suggestions list is open and highlights no row.
	 * Core marks the highlighted row with `aria-selected="true"`; an open
	 * list without one is empty or hides the style that Enter would apply.
	 * ES5 twin of hasNoHighlightedRow() in assets/js/font-picker.js.
	 *
	 * @param {Element|null} root Wrapper element around the control
	 * @return {boolean} True only for an open list with no highlighted option
	 */
	function hasNoHighlightedRow(root) {
		if (!root || !root.querySelector) {
			return false;
		}
		var list = root.querySelector(SUGGESTIONS_LIST_SELECTOR);
		return !!list && !list.querySelector('[role="option"][aria-selected="true"]');
	}

	/**
	 * Stop Enter from picking a style the list does not show. Core's
	 * ComboboxControl applies its old highlighted row when the typed text
	 * matches nothing, and in 5.8 also when a new search shows other rows
	 * (5.8 never resets the selection on a new search). While the open list
	 * highlights no row, this capture listener prevents Enter and stops its
	 * propagation: core's key handler skips a prevented event from
	 * WordPress 6.4, but in 5.8 it does not check `defaultPrevented`, so only
	 * the stopped propagation keeps the event from core there. ES5 twin of
	 * guardEnterWithoutMatches() in assets/js/font-picker.js, which has the
	 * full reasoning.
	 *
	 * @param {Element|null} root Wrapper element around the control
	 * @return {Function} Stops the guard
	 */
	function guardEnterWithoutMatches(root) {
		if (!root || !root.addEventListener) {
			return function () {};
		}
		var onKeyDown = function (event) {
			if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) {
				return;
			}
			if (!event.target || event.target.tagName !== 'INPUT') {
				return;
			}
			if (hasNoHighlightedRow(root)) {
				event.preventDefault();
				event.stopPropagation();
			}
		};
		root.addEventListener('keydown', onKeyDown, true);
		return function () {
			root.removeEventListener('keydown', onKeyDown, true);
		};
	}

	/**
	 * Selector of the frame of core's Modal (the same class from WordPress
	 * 6.2 to 7.2).
	 */
	var MODAL_FRAME_SELECTOR = '.components-modal__frame';

	/**
	 * Whether a key event is an Escape in the picker's field while its list
	 * is closed, outside an IME composition. Core's field is the
	 * `role="combobox"` input with `aria-expanded`. ES5 twin of
	 * isEscapeWithListClosed() in assets/js/font-picker.js.
	 *
	 * @param {Object} event Native key event
	 * @return {boolean}
	 */
	function isEscapeWithListClosed(event) {
		if (!event || (event.key !== 'Escape' && event.code !== 'Escape')) {
			return false;
		}
		if (event.isComposing || event.keyCode === 229) {
			return false;
		}
		var target = event.target;
		if (!target || target.tagName !== 'INPUT' || !target.getAttribute) {
			return false;
		}
		return target.getAttribute('aria-expanded') !== 'true';
	}

	/**
	 * Key handlers for the picker's wrapper that let Escape close the modal
	 * that holds the picker while the list is closed (#585). Core's
	 * ComboboxControl prevents every Escape, also with its list closed, and
	 * core's Modal does not close for a prevented Escape;
	 * WordPress/gutenberg#87302 (Gutenberg 24.6, not in WordPress 7.2) fixes
	 * this in core. When the list was closed, core prevented the key and the
	 * picker is in a modal frame, `onKeyDown` stops the key and sends a new
	 * Escape from the wrapper, past core's control, so the Modal closes
	 * through its own path. An open list, an IME composition, a picker
	 * outside a modal (the block sidebar) and a core with the fix are left
	 * as before. ES5 twin of buildEscapeHandlers() in
	 * assets/js/font-picker.js, which has the full reasoning (why these are
	 * React handlers and not a native listener). Remove both copies when the
	 * plugin's minimum WordPress version includes WordPress/gutenberg#87302.
	 *
	 * @param {Function} getRoot Returns the wrapper element, or null
	 * @return {{onKeyDownCapture: Function, onKeyDown: Function}} React props
	 */
	function buildEscapeHandlers(getRoot) {
		var closedAtKeyDown = null;
		return {
			onKeyDownCapture: function (event) {
				var nativeEvent = event && event.nativeEvent ? event.nativeEvent : event;
				closedAtKeyDown = isEscapeWithListClosed(nativeEvent) ? nativeEvent : null;
			},
			onKeyDown: function (event) {
				var nativeEvent = event && event.nativeEvent ? event.nativeEvent : event;
				var wasClosed = closedAtKeyDown !== null && closedAtKeyDown === nativeEvent;
				closedAtKeyDown = null;
				if (!wasClosed || !event.defaultPrevented) {
					return;
				}
				var root = getRoot ? getRoot() : null;
				if (!root || !root.closest || !root.closest(MODAL_FRAME_SELECTOR)) {
					return;
				}
				var view = root.ownerDocument && root.ownerDocument.defaultView;
				var KeyEvent = view && view.KeyboardEvent;
				if (typeof KeyEvent !== 'function') {
					return;
				}
				event.stopPropagation();
				root.dispatchEvent(new KeyEvent('keydown', {
					key: 'Escape',
					code: 'Escape',
					keyCode: 27,
					bubbles: true,
					cancelable: true,
				}));
			},
		};
	}

	/**
	 * The text each browser row renders in its style: the author's selection,
	 * so the preview shows the words about to be styled rather than the
	 * style's name.
	 *
	 * Whitespace is collapsed (a selection can span line breaks), and the
	 * result is capped: a long selection is cut on the last whitespace before
	 * the limit when one sits past half the limit, else hard-cut, and gets a
	 * single ellipsis. An empty or whitespace-only selection (or none at all,
	 * as with a caret) falls back to the style name.
	 *
	 * @param {string} selectionText Selected text, or undefined
	 * @param {string} styleName     Fallback
	 * @param {number} maxChars      Cap before the ellipsis (default 40)
	 * @return {string} Sample text
	 */
	function buildBrowserSampleText(selectionText, styleName, maxChars) {
		var limit = parseInt(maxChars, 10) > 0 ? parseInt(maxChars, 10) : 40;
		var text = String(selectionText || '').replace(/\s+/g, ' ').trim();
		if (!text) {
			return String(styleName || '');
		}
		if (text.length <= limit) {
			return text;
		}
		var cut = text.lastIndexOf(' ', limit);
		if (cut <= limit / 2) {
			cut = limit;
		}
		return text.slice(0, cut).replace(/\s+$/, '') + '…';
	}

	/**
	 * Group-by modes the browser offers.
	 */
	var BROWSER_GROUP_MODES = ['none', 'font', 'size', 'recent'];

	/** localStorage key holding the ids of the styles this author applied last. */
	var RECENT_STYLES_KEY = 'typost_ps_recent_styles';

	/** How many recently used style ids are remembered. */
	var RECENT_STYLES_LIMIT = 8;

	/**
	 * Read the recently used style ids, most recent first.
	 *
	 * Browser storage is a per-viewer convenience: it can be missing, blocked
	 * or hold garbage, so every failure reads as "nothing remembered".
	 *
	 * @param {Storage} storage window.localStorage (or a stand-in)
	 * @return {number[]} Style ids, most recent first, deduplicated
	 */
	function readRecentStyleIds(storage) {
		var raw;
		try {
			raw = storage && storage.getItem ? storage.getItem(RECENT_STYLES_KEY) : null;
		} catch (e) {
			return [];
		}
		if (!raw) return [];
		var parsed;
		try {
			parsed = JSON.parse(raw);
		} catch (e) {
			return [];
		}
		if (!Array.isArray(parsed)) return [];
		var seen = {};
		return parsed.map(function (id) { return parseInt(id, 10); }).filter(function (id) {
			if (!(id > 0) || seen[id]) return false;
			seen[id] = true;
			return true;
		}).slice(0, RECENT_STYLES_LIMIT);
	}

	/**
	 * Remember a style as the most recently used and return the new list.
	 *
	 * @param {Storage} storage window.localStorage (or a stand-in)
	 * @param {number}  styleId Style just applied
	 * @param {number}  [limit] Ids to keep (default RECENT_STYLES_LIMIT)
	 * @return {number[]} The stored list, most recent first
	 */
	function recordRecentStyleId(storage, styleId, limit) {
		var id = parseInt(styleId, 10);
		var keep = parseInt(limit, 10) || RECENT_STYLES_LIMIT;
		var list = readRecentStyleIds(storage);
		if (!(id > 0)) return list;
		list = [id].concat(list.filter(function (other) { return other !== id; })).slice(0, keep);
		try {
			if (storage && storage.setItem) storage.setItem(RECENT_STYLES_KEY, JSON.stringify(list));
		} catch (e) {
			// Storage blocked or full: the list still works for this open modal
		}
		return list;
	}

	/**
	 * Which size bucket a style's fontSize falls in for the "Size mode" grouping.
	 *
	 * @param {*} fontSize Stored fontSize property
	 * @return {string} 'fixed' | 'responsive' | 'fit' | 'inherit'
	 */
	function sizeModeOf(fontSize) {
		if (fontSize === 'responsive') return 'responsive';
		if (fontSize === 'fit') return 'fit';
		if (fontSize !== undefined && fontSize !== null && fontSize !== '' &&
			isFinite(fontSize) && Number(fontSize) > 0) {
			return 'fixed';
		}
		return 'inherit';
	}

	/**
	 * Group styles for the browser list.
	 *
	 * Runs on the search-filtered list and before paging, so a group heading
	 * describes exactly the rows under it. Styles keep their incoming order
	 * inside a group.
	 *
	 * - 'font': one group per font name from fontNameOf(style), ordered
	 *   alphabetically (case-insensitive); styles whose font is unknown or
	 *   unset collect in a last "No font set" group.
	 * - 'size': "Fixed size", "Responsive", "Fit to width", "Inherited size",
	 *   in that fixed order, only when non-empty.
	 * - 'recent': the styles in recentIds (most recent first) under "Recently
	 *   used", the rest under "Other styles"; with nothing remembered among
	 *   the list the flat list is returned.
	 * - anything else: a single group with key 'all' and no label, which the
	 *   browser renders as the flat list.
	 *
	 * @param {Array}    styles     Styles to group (already filtered)
	 * @param {string}   mode       'none' | 'font' | 'size' | 'recent'
	 * @param {Function} fontNameOf style → font name ('' / null when none)
	 * @param {number[]} [recentIds] Recently used style ids, most recent first
	 * @return {Array} [{ key, label, styles }] in display order
	 */
	function groupParagraphStyles(styles, mode, fontNameOf, recentIds) {
		var list = (styles || []).filter(function (style) { return !!style; });

		if (mode === 'recent') {
			var ids = (recentIds || []).map(function (id) { return String(id); });
			var byId = {};
			list.forEach(function (style) { byId[String(style.id)] = style; });
			var recent = ids.map(function (id) { return byId[id]; }).filter(function (style) { return !!style; });
			if (!recent.length) {
				return [{ key: 'all', label: '', styles: list }];
			}
			var recentSet = {};
			recent.forEach(function (style) { recentSet[String(style.id)] = true; });
			var others = list.filter(function (style) { return !recentSet[String(style.id)]; });
			var out = [{ key: 'recent', label: __('Recently used', 'typost-paragraph-styles'), styles: recent }];
			if (others.length) {
				out.push({ key: 'recent:others', label: __('Other styles', 'typost-paragraph-styles'), styles: others });
			}
			return out;
		}

		if (mode === 'font') {
			// Prototype-free: a family named "constructor" must be its own group
			var byName = Object.create(null);
			var order = [];
			var noFont = [];
			list.forEach(function (style) {
				var name = fontNameOf ? String(fontNameOf(style) || '').trim() : '';
				if (!name) {
					noFont.push(style);
					return;
				}
				if (!byName[name]) {
					byName[name] = [];
					order.push(name);
				}
				byName[name].push(style);
			});
			order.sort(function (a, b) {
				var la = a.toLowerCase();
				var lb = b.toLowerCase();
				if (la < lb) return -1;
				if (la > lb) return 1;
				return a < b ? -1 : (a > b ? 1 : 0);
			});
			var groups = order.map(function (name) {
				return { key: 'font:' + name, label: name, styles: byName[name] };
			});
			if (noFont.length) {
				groups.push({ key: 'font:none', label: __('No font set', 'typost-paragraph-styles'), styles: noFont });
			}
			return groups;
		}

		if (mode === 'size') {
			var buckets = { fixed: [], responsive: [], fit: [], inherit: [] };
			list.forEach(function (style) {
				buckets[sizeModeOf(style.properties && style.properties.fontSize)].push(style);
			});
			return [
				{ key: 'size:fixed', label: __('Fixed size', 'typost-paragraph-styles'), styles: buckets.fixed },
				{ key: 'size:responsive', label: __('Responsive', 'typost-paragraph-styles'), styles: buckets.responsive },
				{ key: 'size:fit', label: __('Fit to width', 'typost-paragraph-styles'), styles: buckets.fit },
				{ key: 'size:inherit', label: __('Inherited size', 'typost-paragraph-styles'), styles: buckets.inherit },
			].filter(function (group) { return group.styles.length > 0; });
		}

		return [{ key: 'all', label: '', styles: list }];
	}

	/**
	 * Cut grouped styles down to the first visibleCount rows in display order.
	 *
	 * Paging counts rows across groups, so "Show more" reveals the next page
	 * wherever the previous one stopped — the boundary can fall inside a
	 * group. Groups left with no visible rows are dropped, so no heading ever
	 * stands over an empty list.
	 *
	 * @param {Array}  groups       Output of groupParagraphStyles
	 * @param {number} visibleCount Rows to keep
	 * @return {{groups: Array, hiddenCount: number}} Visible groups and how many rows are cut
	 */
	function paginateGroups(groups, visibleCount) {
		var remaining = Math.max(0, parseInt(visibleCount, 10) || 0);
		var visible = [];
		var hidden = 0;
		(groups || []).forEach(function (group) {
			var rows = group.styles || [];
			var take = Math.min(remaining, rows.length);
			if (take > 0) {
				visible.push({ key: group.key, label: group.label, styles: rows.slice(0, take) });
			}
			hidden += rows.length - take;
			remaining -= take;
		});
		return { groups: visible, hiddenCount: hidden };
	}

	/**
	 * Flatten paginated groups into the rows the listbox shows, in DOM order.
	 *
	 * @param {Array} groups Output of paginateGroups().groups
	 * @return {Array} Styles in display order
	 */
	function flattenGroups(groups) {
		var rows = [];
		(groups || []).forEach(function (group) {
			rows = rows.concat(group.styles || []);
		});
		return rows;
	}

	/**
	 * Where the listbox cursor sits: the remembered style if it is still
	 * shown, else the applied style's row, else the first row (-1 when the
	 * list is empty). Keyed by style id rather than index so the cursor
	 * survives search, grouping and paging re-renders.
	 *
	 * @param {Array}  rows          Visible styles in DOM order
	 * @param {*}      cursorStyleId Remembered cursor style id (0 for none)
	 * @param {*}      activeStyleId Applied style id (0 for none)
	 * @return {number} Row index
	 */
	function resolveBrowserCursorIndex(rows, cursorStyleId, activeStyleId) {
		var list = rows || [];
		function indexOf(id) {
			if (!id) return -1;
			for (var i = 0; i < list.length; i++) {
				if (list[i] && String(list[i].id) === String(id)) return i;
			}
			return -1;
		}
		var index = indexOf(cursorStyleId);
		if (index === -1) index = indexOf(activeStyleId);
		if (index === -1 && list.length) index = 0;
		return index;
	}

	/**
	 * The row a navigation key moves the listbox cursor to.
	 *
	 * ArrowDown/ArrowUp step within bounds (no wrap, per the listbox
	 * pattern), Home/End jump. Returns -1 for any other key so the caller can
	 * leave it alone (Escape belongs to the Modal, Enter/Space apply).
	 *
	 * @param {string} key         KeyboardEvent.key
	 * @param {number} cursorIndex Current cursor row
	 * @param {number} rowCount    Visible rows
	 * @return {number} New cursor index, or -1 when the key is not a navigation key
	 */
	function resolveBrowserCursorKey(key, cursorIndex, rowCount) {
		if (!rowCount) return -1;
		var last = rowCount - 1;
		var current = Math.max(0, Math.min(last, parseInt(cursorIndex, 10) || 0));
		switch (key) {
			case 'ArrowDown': return Math.min(last, current + 1);
			case 'ArrowUp':   return Math.max(0, current - 1);
			case 'Home':      return 0;
			case 'End':       return last;
			default:          return -1;
		}
	}

	/**
	 * First-letter type-ahead for the listbox.
	 *
	 * The search starts after the cursor and wraps around, ending on the
	 * cursor row itself, so a repeated single character cycles through every
	 * row starting with it, and a multi-character buffer matches the first
	 * row whose label starts with the whole buffer.
	 *
	 * @param {Array}  labels      Row labels, lowercased, in DOM order
	 * @param {string} typedBuffer Characters typed within the reset window
	 * @param {number} cursorIndex Current cursor row (-1 for none)
	 * @return {number} Matching row index, or -1
	 */
	function findTypeAheadMatch(labels, typedBuffer, cursorIndex) {
		var list = labels || [];
		var buffer = String(typedBuffer || '').toLowerCase();
		if (!buffer || !list.length) return -1;
		// "aaa" means "next row starting with a", not a row named "aaa"
		var needle = buffer.length > 1 && buffer === new Array(buffer.length + 1).join(buffer.charAt(0))
			? buffer.charAt(0)
			: buffer;
		var n = list.length;
		var start = parseInt(cursorIndex, 10);
		if (isNaN(start) || start < 0) start = -1;
		for (var step = 1; step <= n; step++) {
			var index = (start + step) % n;
			if (String(list[index] || '').toLowerCase().indexOf(needle) === 0) {
				return index;
			}
		}
		return -1;
	}

	// ---------------------------------------------------------------------
	// Contrast (#215, WCAG 1.4.3)
	// ---------------------------------------------------------------------

	/**
	 * A CSS color as {r, g, b, a} (0–255, alpha 0–1), or null when it is not
	 * a hex, rgb()/rgba() or `transparent` value. Palette colors can be any
	 * CSS color; one this cannot read is not checked.
	 *
	 * @param {string} value
	 * @return {?Object}
	 */
	function parseCssColor(value) {
		if (typeof value !== 'string') return null;
		var v = value.trim().toLowerCase();
		if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
		var hex = normalizeHexColor(v);
		if (hex) {
			return {
				r: parseInt(hex.substr(1, 2), 16),
				g: parseInt(hex.substr(3, 2), 16),
				b: parseInt(hex.substr(5, 2), 16),
				a: hex.length === 9 ? parseInt(hex.substr(7, 2), 16) / 255 : 1,
			};
		}
		var m = v.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*(?:[,\/]\s*([\d.]+%?)\s*)?\)$/);
		if (!m) return null;
		var alpha = m[4] === undefined ? 1 : (m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
		return {
			r: Math.min(255, parseFloat(m[1])),
			g: Math.min(255, parseFloat(m[2])),
			b: Math.min(255, parseFloat(m[3])),
			a: Math.max(0, Math.min(1, alpha)),
		};
	}

	/** A color laid over an opaque background (alpha compositing). */
	function compositeColor(color, background) {
		var a = color.a;
		return {
			r: color.r * a + background.r * (1 - a),
			g: color.g * a + background.g * (1 - a),
			b: color.b * a + background.b * (1 - a),
			a: 1,
		};
	}

	/** WCAG relative luminance of an opaque color. */
	function relativeLuminance(color) {
		var channel = function (c) {
			var s = c / 255;
			return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
	}

	/**
	 * The WCAG contrast ratio of a color over a background (1–21). A color
	 * with transparency is laid over the background first, so a tint is
	 * checked as it shows.
	 *
	 * @param {Object} color      parseCssColor() result.
	 * @param {Object} background parseCssColor() result (made opaque over white).
	 * @return {number}
	 */
	function contrastRatio(color, background) {
		var bg = compositeColor(background, { r: 255, g: 255, b: 255, a: 1 });
		var fg = compositeColor(color, bg);
		var l1 = relativeLuminance(fg);
		var l2 = relativeLuminance(bg);
		return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
	}

	/**
	 * Whether a style's text counts as large under WCAG 1.4.3: at least
	 * 24px, or 18.66px and bold. A fluid or fit size counts by its smallest
	 * size; text with no size of its own is not large.
	 *
	 * @param {Object} props Properties.
	 * @return {boolean}
	 */
	function isLargeText(props) {
		var p = props || {};
		var size = contrastFontSize(p);
		var weight = parseInt(p.fontWeight, 10) || (p.fontWeight === 'bold' ? 700 : 400);
		return size >= 24 || (size >= 18.66 && weight >= 700);
	}

	/**
	 * The font size in px the contrast check reads: the smallest size of a
	 * fluid or fit style, 0 when the style has no size of its own.
	 *
	 * @param {Object} p Properties.
	 * @return {number}
	 */
	function contrastFontSize(p) {
		if (p.fontSize === 'responsive' || p.fontSize === 'fit') {
			return parseFloat(p.fontSizeMin) || 0;
		}
		return p.fontSize !== undefined && isFinite(p.fontSize) ? Number(p.fontSize) || 0 : 0;
	}

	// An outline is centered on the edge of each letter, so an outline on top
	// about as wide as a stem (about a tenth of the font size in text weights)
	// covers the stem: WCAG's Understanding 1.4.3 then counts it as the color
	// of the letter, not as a border around it.
	var OUTLINE_COVERS_LETTER_RATIO = 0.1;

	/**
	 * A stored color as a color the contrast check can read: a custom color
	 * as stored, a palette color as the palette has it now (else its saved
	 * fallback).
	 *
	 * @param {string} value   Stored color.
	 * @param {Array}  palette [{slug, color}].
	 * @return {?Object} parseCssColor() result.
	 */
	function resolveStoredColor(value, palette) {
		var color = normalizeColor(value, true);
		if (!color) return null;
		var slug = paletteColorSlug(color);
		if (slug) {
			var entry = null;
			(Array.isArray(palette) ? palette : []).forEach(function (candidate) {
				if (!entry && candidate && candidate.slug === slug) entry = candidate;
			});
			return parseCssColor(entry ? String(entry.color) : paletteColorFallback(color));
		}
		return parseCssColor(color);
	}

	/**
	 * The contrast problem of a style's text color and outline (#215), or
	 * null when it meets WCAG 1.4.3 or cannot be checked.
	 *
	 * - Text with a fill and no outline: the fill against the background.
	 * - Outline-only text (transparent fill): the outline against the
	 *   background. WCAG's Understanding 1.4.3 counts a narrow border as part
	 *   of the letter.
	 * - A fill with an outline: the text reads when the fill stands out from
	 *   the background (a narrow outline) or from the outline (a wide halo,
	 *   which acts as the background), so it is flagged only when both fail.
	 * - A fill that passes, with a wide outline on top: the outline covers
	 *   the letter, so the outline against the background also counts. A
	 *   style with no size counts as 16px, as isLargeText() counts it as
	 *   not large.
	 *
	 * A fill with no color of its own is the theme's text color, and an
	 * outline with no color is the fill's color.
	 *
	 * @param {Object} props   Properties (stored form).
	 * @param {Object} context {palette: [{slug, color}], background: CSS color,
	 *                         text: the theme's text color}.
	 * @return {?{ratio: number, required: number, pair: string}} pair is
	 *         'text', 'outline', 'text-outline' or 'outline-covers'; ratio
	 *         rounded down to two decimals, as a ratio just under the line
	 *         must not read as on it.
	 */
	function findContrastProblem(props, context) {
		var p = props || {};
		var ctx = context || {};
		var background = parseCssColor(ctx.background || '#ffffff');
		if (!background) return null;
		var hasFill = !!normalizeColor(p.textColor, true);
		var width = normalizeStrokeWidth(p.textStrokeWidth);
		if (!hasFill && width <= 0) return null;
		var fill = hasFill ? resolveStoredColor(p.textColor, ctx.palette) : parseCssColor(ctx.text || '');
		var outline = width > 0
			? (normalizeColor(p.textStrokeColor) ? resolveStoredColor(p.textStrokeColor, ctx.palette) : fill)
			: null;
		var required = isLargeText(p) ? 3 : 4.5;
		var floor2 = function (n) { return Math.floor(n * 100) / 100; };
		var outlineOnly = normalizeColor(p.textColor, true) === 'transparent';
		if (outlineOnly) {
			if (!outline) return null;
			var r = contrastRatio(outline, background);
			return r < required ? { ratio: floor2(r), required: required, pair: 'outline' } : null;
		}
		if (!fill) return null;
		var fillRatio = contrastRatio(fill, background);
		if (fillRatio >= required) {
			var covers = outline && p.textStrokePosition !== 'behind' && width / (contrastFontSize(p) || 16) >= OUTLINE_COVERS_LETTER_RATIO;
			var coverRatio = covers ? contrastRatio(outline, background) : required;
			return coverRatio < required ? { ratio: floor2(coverRatio), required: required, pair: 'outline-covers' } : null;
		}
		if (outline && width > 0) {
			var bg = compositeColor(background, { r: 255, g: 255, b: 255, a: 1 });
			var halo = contrastRatio(fill, compositeColor(outline, bg));
			if (halo >= required) return null;
			return { ratio: floor2(Math.max(fillRatio, halo)), required: required, pair: 'text-outline' };
		}
		return { ratio: floor2(fillRatio), required: required, pair: 'text' };
	}


	// -------------------------------------------------------------------------
	// Nested styles (#195): the editor preview
	// -------------------------------------------------------------------------

	/**
	 * Plain text added for an element whose text is not read, as
	 * Typost_PS_Text_Ranges::OBJECT_MARK.
	 */
	var NESTED_OBJECT_MARK = '￼';

	/** Elements whose text the engine never reads (Typost_PS_Text_Ranges::SKIP_ELEMENTS). */
	var NESTED_SKIP_ELEMENTS = ['SCRIPT', 'STYLE', 'TEMPLATE', 'TEXTAREA', 'TITLE', 'XMP', 'NOSCRIPT', 'NOEMBED', 'NOFRAMES', 'IFRAME', 'SVG', 'MATH', 'CODE', 'KBD', 'SAMP', 'PRE', 'SELECT', 'BUTTON'];

	/** Void elements (Typost_PS_Text_Ranges::VOID_ELEMENTS). */
	var NESTED_VOID_ELEMENTS = ['AREA', 'BR', 'EMBED', 'HR', 'IMG', 'INPUT', 'WBR', 'SOURCE', 'TRACK'];

	/** The attribute that marks the editor's preview spans. */
	var NESTED_PREVIEW_ATTR = 'data-typost-nested-preview';

	function nestedSkipSpaces(plain, pos) {
		var re = /[\s￼]+/y;
		re.lastIndex = pos;
		var m = re.exec(plain);
		return m ? pos + m[0].length : pos;
	}

	/**
	 * The next whole occurrence of a marker: see
	 * Typost_PS_Nested::find_marker().
	 *
	 * @param {string} plain
	 * @param {string} marker
	 * @param {number} pos
	 * @return {number} UTF-16 offset, -1 for none.
	 */
	function nestedFindMarker(plain, marker, pos) {
		var at = plain.indexOf(marker, pos);
		while (at !== -1) {
			var after = at + marker.length;
			if (!/^[\p{M}‍]/u.test(plain.slice(after, after + 2))) {
				return at;
			}
			at = plain.indexOf(marker, after);
		}
		return -1;
	}

	/**
	 * The lengths of the first `count` user-perceived characters of text
	 * (PCRE's \X on the server): Intl.Segmenter where the browser has it,
	 * else code points with the combining marks after them.
	 *
	 * @param {string} text
	 * @param {number} count
	 * @return {number} UTF-16 length.
	 */
	function nestedGraphemesLength(text, count) {
		var length = 0;
		var n = 0;
		if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
			var it = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)[Symbol.iterator]();
			var step;
			while (n < count && !(step = it.next()).done) {
				length += step.value.segment.length;
				n++;
			}
			return length;
		}
		var re = /[\s\S]\p{M}*/gu;
		var m;
		while (n < count && (m = re.exec(text))) {
			length += m[0].length;
			n++;
		}
		return length;
	}

	/**
	 * Where a rule that starts at `start` ends. Twin of
	 * Typost_PS_Nested::rule_end(), in UTF-16 offsets.
	 */
	function nestedRuleEnd(plain, start, rule) {
		var length = plain.length;
		var count = Math.max(1, Math.min(100, parseInt(rule.count, 10) || 1));
		var through = rule.end !== 'upto';
		var pos;
		var i;

		if (rule.unit === 'words') {
			pos = start;
			var wordEnd = start;
			var word = /[^\s￼]+/y;
			for (i = 0; i < count; i++) {
				word.lastIndex = pos;
				var m = word.exec(plain);
				if (!m) {
					break;
				}
				pos += m[0].length;
				wordEnd = pos;
				var next = nestedSkipSpaces(plain, pos);
				if (next === pos) {
					break;
				}
				pos = next;
			}
			return through ? pos : wordEnd;
		}
		if (rule.unit === 'characters') {
			return start + nestedGraphemesLength(plain.slice(start), count);
		}
		if (rule.unit === 'marker') {
			var marker = typeof rule.marker === 'string' ? rule.marker : '';
			if (!marker) {
				return start;
			}
			pos = start;
			for (i = 1; i <= count; i++) {
				var at = nestedFindMarker(plain, marker, pos);
				if (at === -1) {
					return length;
				}
				if (i === count) {
					return through ? at + marker.length : at;
				}
				pos = at + marker.length;
			}
			return length;
		}
		return start;
	}

	/**
	 * The text a style's nested rules cover: the twin of
	 * Typost_PS_Nested::find_ranges() (#195), in UTF-16 offsets. Each rule
	 * starts at its first character after the previous rule that is not a
	 * space; a First line rule (CSS) stops the count; a rule whose style is
	 * not in validIds keeps its text but writes no range.
	 *
	 * @param {string} plain
	 * @param {Array}  rules
	 * @param {Object} [validIds] style id => true; omitted = every style.
	 * @return {Array<{start: number, end: number, styleId: number}>}
	 */
	function nestedRuleRanges(plain, rules, validIds) {
		var out = [];
		if (typeof plain !== 'string' || !plain || !Array.isArray(rules)) {
			return out;
		}
		var pos = 0;
		for (var r = 0; r < rules.length; r++) {
			var rule = rules[r];
			if (!rule || typeof rule !== 'object' || !rule.unit || rule.unit === 'line' || pos >= plain.length) {
				break;
			}
			pos = nestedSkipSpaces(plain, pos);
			if (pos >= plain.length) {
				break;
			}
			var end = nestedRuleEnd(plain, pos, rule);
			var styleId = parseInt(rule.styleId, 10) || 0;
			if (end > pos && styleId && (!validIds || validIds[styleId])) {
				out.push({ start: pos, end: end, styleId: styleId });
			}
			pos = end;
		}
		return out;
	}

	/**
	 * Whether rules hold a rule that wraps text (not only First line).
	 *
	 * @param {Array} rules
	 * @return {boolean}
	 */
	function hasNestedTextRules(rules) {
		return Array.isArray(rules) && rules.some(function(rule) {
			return rule && rule.unit && rule.unit !== 'line';
		});
	}

	/**
	 * A root element's plain text with the text node at each place, read as
	 * Typost_PS_Text_Ranges reads the rendered HTML: a <br> is "\n", a
	 * skipped or void element is U+FFFC (<wbr> nothing), comments nothing.
	 *
	 * @param {Element} root
	 * @return {{plain: string, segments: Array<{node: Text, start: number}>}}
	 */
	function collectNestedText(root) {
		var plain = '';
		var segments = [];
		(function walk(node) {
			for (var child = node.firstChild; child; child = child.nextSibling) {
				if (child.nodeType === 3) {
					if (child.data) {
						segments.push({ node: child, start: plain.length });
						plain += child.data;
					}
					continue;
				}
				if (child.nodeType !== 1) {
					continue;
				}
				var name = String(child.tagName).toUpperCase();
				if (NESTED_SKIP_ELEMENTS.indexOf(name) !== -1 || (child.namespaceURI && child.namespaceURI !== 'http://www.w3.org/1999/xhtml')) {
					plain += NESTED_OBJECT_MARK;
					continue;
				}
				if (NESTED_VOID_ELEMENTS.indexOf(name) !== -1) {
					if (name === 'BR') {
						plain += '\n';
					} else if (name !== 'WBR') {
						plain += NESTED_OBJECT_MARK;
					}
					continue;
				}
				walk(child);
			}
		})(root);
		return { plain: plain, segments: segments };
	}

	/**
	 * Wrap the text a style's nested rules cover inside an element of the
	 * block editor, for the preview (#195). Each covered piece of a text
	 * node gets its own `<span class="typost-styled typost-nested"
	 * data-style-id="B" data-typost-nested-preview>`, as the server writes
	 * it. Returns what removeNestedPreview() needs to put the very same text
	 * nodes back.
	 *
	 * The spans must never reach the saved content: the editor script adds
	 * them only to a block that is not selected and has no focus, and takes
	 * them off before the block can be edited.
	 *
	 * @param {Element} root
	 * @param {Array}   rules
	 * @param {Object}  [validIds]
	 * @return {Array<{original: Text, parts: Node[]}>}
	 */
	function applyNestedPreview(root, rules, validIds) {
		var records = [];
		if (!root || !hasNestedTextRules(rules)) {
			return records;
		}
		var text = collectNestedText(root);
		var ranges = nestedRuleRanges(text.plain, rules, validIds);
		if (!ranges.length) {
			return records;
		}
		var doc = root.ownerDocument;
		text.segments.forEach(function(segment) {
			var node = segment.node;
			var segStart = segment.start;
			var segEnd = segStart + node.data.length;
			var pieces = [];
			var pos = segStart;
			ranges.forEach(function(range) {
				var start = Math.max(range.start, segStart);
				var end = Math.min(range.end, segEnd);
				if (end <= start) {
					return;
				}
				if (start > pos) {
					pieces.push(doc.createTextNode(node.data.slice(pos - segStart, start - segStart)));
				}
				var span = doc.createElement('span');
				span.className = 'typost-styled typost-nested';
				span.setAttribute('data-style-id', String(range.styleId));
				span.setAttribute(NESTED_PREVIEW_ATTR, '');
				// A press takes the spans off in its capture phase. A press on a
				// span would leave Chromium no node to place the caret in: the
				// block is selected, and typing goes nowhere. So the target
				// must be the parent, which stays.
				span.style.pointerEvents = 'none';
				span.appendChild(doc.createTextNode(node.data.slice(start - segStart, end - segStart)));
				pieces.push(span);
				pos = end;
			});
			if (!pieces.length) {
				return;
			}
			if (pos < segEnd) {
				pieces.push(doc.createTextNode(node.data.slice(pos - segStart)));
			}
			var parent = node.parentNode;
			pieces.forEach(function(piece) {
				parent.insertBefore(piece, node);
			});
			parent.removeChild(node);
			records.push({ original: node, parts: pieces });
		});
		return records;
	}

	/**
	 * Whether a record's parts are exactly what applyNestedPreview() wrote.
	 * RichText rewrites an element in place when the block's value changes:
	 * it reuses a child of the same node name, drops its attributes and
	 * replaces its text. So a part being in the element proves nothing; the
	 * marker and the text must also be unchanged.
	 *
	 * @param {Element} root
	 * @param {Object}  record
	 * @return {boolean}
	 */
	function nestedRecordIsUntouched(root, record) {
		var parent = record.parts[0] && record.parts[0].parentNode;
		if (!parent || !root.contains(parent)) {
			return false;
		}
		var text = '';
		for (var i = 0; i < record.parts.length; i++) {
			var part = record.parts[i];
			if (part.parentNode !== parent || (part.nodeType === 1 && !part.hasAttribute(NESTED_PREVIEW_ATTR))) {
				return false;
			}
			text += part.textContent;
		}
		return text === record.original.data;
	}

	/**
	 * Take the preview off: the original text nodes go back where they
	 * were, and any preview span left over is unwrapped. Where the editor
	 * wrote a new value over a preview, what it wrote stays: the original
	 * text node is out of date by then, and putting it back would leave text
	 * in the element that a later edit reads as the block's content.
	 *
	 * @param {Element} root
	 * @param {Array}   [records] applyNestedPreview()'s result.
	 */
	function removeNestedPreview(root, records) {
		(records || []).slice().reverse().forEach(function(record) {
			if (!nestedRecordIsUntouched(root, record)) {
				return;
			}
			record.parts[0].parentNode.insertBefore(record.original, record.parts[0]);
			record.parts.forEach(function(part) {
				part.parentNode.removeChild(part);
			});
		});
		if (!root || !root.querySelectorAll) {
			return;
		}
		Array.prototype.slice.call(root.querySelectorAll('[' + NESTED_PREVIEW_ATTR + ']')).forEach(function(span) {
			var parent = span.parentNode;
			while (span.firstChild) {
				parent.insertBefore(span.firstChild, span);
			}
			parent.removeChild(span);
		});
	}

	/**
	 * The nested rules by style reference (id and legacy id) for the styles
	 * with a rule that wraps text, and the ids of every style.
	 *
	 * @param {Array} styles
	 * @return {{rules: Object, ids: Object}}
	 */
	function buildNestedRuleMap(styles) {
		var rules = {};
		var ids = {};
		(Array.isArray(styles) ? styles : []).forEach(function(style) {
			if (!style || style.id === undefined) {
				return;
			}
			ids[parseInt(style.id, 10)] = true;
			if (hasNestedTextRules(style.nestedRules)) {
				rules[String(style.id)] = style.nestedRules;
				if (style.legacyId) {
					rules[String(style.legacyId)] = style.nestedRules;
				}
			}
		});
		return { rules: rules, ids: ids };
	}

	/**
	 * The style reference of a root element with nested rules, as the
	 * server's root test reads it: `typost-styled` and a `typost-ps-{ref}`
	 * class of a style with rules, not fit to width. '' for none.
	 *
	 * @param {Element} element
	 * @param {Object}  rulesByRef
	 * @return {string}
	 */
	function nestedRootRef(element, rulesByRef) {
		if (!element || !element.classList || !element.classList.contains('typost-styled') || element.classList.contains('typost-fit')) {
			return '';
		}
		for (var i = 0; i < element.classList.length; i++) {
			var m = /^typost-ps-([A-Za-z0-9_-]+)$/.exec(element.classList[i]);
			if (m && Object.prototype.hasOwnProperty.call(rulesByRef, m[1])) {
				return m[1];
			}
		}
		return '';
	}

	var api = {
		findFontName: findFontName,
		isStyleModified: isStyleModified,
		roundLineHeight: roundLineHeight,
		normalizeHang: normalizeHang,
		TEXT_CASE_VALUES: TEXT_CASE_VALUES,
		normalizeTextCase: normalizeTextCase,
		isSmallCapsCase: isSmallCapsCase,
		caseDeclarations: caseDeclarations,
		normalizeAlignment: normalizeAlignment,
		normalizeAlignLast: normalizeAlignLast,
		normalizeTextWrap: normalizeTextWrap,
		normalizeHyphens: normalizeHyphens,
		normalizeHyphenateLimit: normalizeHyphenateLimit,
		normalizeHyphenateCharacter: normalizeHyphenateCharacter,
		hyphenationProperties: hyphenationProperties,
		hyphenationDeclarations: hyphenationDeclarations,
		HYPHENATE_LIMIT_KEYS: HYPHENATE_LIMIT_KEYS,
		HYPHENATE_LIMIT_MAX: HYPHENATE_LIMIT_MAX,
		HYPHENATE_CHARACTER_MAX: HYPHENATE_CHARACTER_MAX,
		TEXT_STROKE_MAX: TEXT_STROKE_MAX,
		normalizeHexColor: normalizeHexColor,
		normalizeColor: normalizeColor,
		buildPaletteColor: buildPaletteColor,
		paletteColorSlug: paletteColorSlug,
		paletteColorFallback: paletteColorFallback,
		colorCssValue: colorCssValue,
		normalizeStrokeWidth: normalizeStrokeWidth,
		hasOutlinePartner: hasOutlinePartner,
		buildStyleSampleSurface: buildStyleSampleSurface,
		parseCssColor: parseCssColor,
		contrastRatio: contrastRatio,
		isLargeText: isLargeText,
		findContrastProblem: findContrastProblem,
		alignmentToBlockAlign: alignmentToBlockAlign,
		buildCoreBlockAlignUpdate: buildCoreBlockAlignUpdate,
		buildDetachBlockSettings: buildDetachBlockSettings,
		measureBlockFontSize: measureBlockFontSize,
		themeTextSizeCss: themeTextSizeCss,
		readThemeTextSizeBasis: readThemeTextSizeBasis,
		readEditorPalette: readEditorPalette,
		canKeepTextIndent: canKeepTextIndent,
		styleFontSizeCss: styleFontSizeCss,
		coreDetachEmBasis: coreDetachEmBasis,
		blockCarriesStyle: blockCarriesStyle,
		readTextIndentSupport: readTextIndentSupport,
		readPreviousBlock: readPreviousBlock,
		ALIGNMENT_VALUES: ALIGNMENT_VALUES,
		normalizeLength: normalizeLength,
		indentAfterSameApplies: indentAfterSameApplies,
		LENGTH_MAX: LENGTH_MAX,
		FONT_SIZE_MAX: FONT_SIZE_MAX,
		LETTER_SPACING_MAX: LETTER_SPACING_MAX,
		isStorableFixedSize: isStorableFixedSize,
		SPACING_PROPERTIES: SPACING_PROPERTIES,
		ALIGN_LAST_VALUES: ALIGN_LAST_VALUES,
		TEXT_WRAP_VALUES: TEXT_WRAP_VALUES,
		resolveBrowserActiveStyleId: resolveBrowserActiveStyleId,
		resolvePanelScope: resolvePanelScope,
		CORE_STYLE_BLOCKS: CORE_STYLE_BLOCKS,
		isCoreStyleBlock: isCoreStyleBlock,
		getCoreBlockStyleRef: getCoreBlockStyleRef,
		applyStyleToClassName: applyStyleToClassName,
		removeStyleFromClassName: removeStyleFromClassName,
		findStyleByRef: findStyleByRef,
		resolveBrowserLaunch: resolveBrowserLaunch,
		BROWSER_PAGE_SIZE: BROWSER_PAGE_SIZE,
		BROWSER_GROUP_MODES: BROWSER_GROUP_MODES,
		RECENT_STYLES_KEY: RECENT_STYLES_KEY,
		RECENT_STYLES_LIMIT: RECENT_STYLES_LIMIT,
		readRecentStyleIds: readRecentStyleIds,
		recordRecentStyleId: recordRecentStyleId,
		filterParagraphStyles: filterParagraphStyles,
		normalizeStylePickerValue: normalizeStylePickerValue,
		buildStyleComboboxProps: buildStyleComboboxProps,
		buildStyleSelectProps: buildStyleSelectProps,
		removeSuggestionsListFromTabOrder: removeSuggestionsListFromTabOrder,
		watchSuggestionsList: watchSuggestionsList,
		hasNoHighlightedRow: hasNoHighlightedRow,
		guardEnterWithoutMatches: guardEnterWithoutMatches,
		isEscapeWithListClosed: isEscapeWithListClosed,
		buildEscapeHandlers: buildEscapeHandlers,
		buildBrowserSampleText: buildBrowserSampleText,
		groupParagraphStyles: groupParagraphStyles,
		paginateGroups: paginateGroups,
		flattenGroups: flattenGroups,
		resolveBrowserCursorIndex: resolveBrowserCursorIndex,
		resolveBrowserCursorKey: resolveBrowserCursorKey,
		findTypeAheadMatch: findTypeAheadMatch,
		buildPropertiesFromState: buildPropertiesFromState,
		keepsSavedLook: keepsSavedLook,
		buildPropertiesForStyleSave: buildPropertiesForStyleSave,
		MAX_BASED_ON_LEVELS: MAX_BASED_ON_LEVELS,
		BASED_ON_GROUPS: BASED_ON_GROUPS,
		mergeStyleProperties: mergeStyleProperties,
		compactStyleProperties: compactStyleProperties,
		resolveStyleProperties: resolveStyleProperties,
		resolveStyleList: resolveStyleList,
		computeStyleOverrides: computeStyleOverrides,
		buildStyleUpdateProperties: buildStyleUpdateProperties,
		isFlagEnabled: isFlagEnabled,
		styleRequestErrorText: styleRequestErrorText,
		buildEditModeSnapshot: buildEditModeSnapshot,
		buildEditModeRestore: buildEditModeRestore,
		editModeEndRestores: editModeEndRestores,
		resolveEditModeEnd: resolveEditModeEnd,
		createStyleEditRegistry: createStyleEditRegistry,
		runEditModeEnd: runEditModeEnd,
		resolveStylePanelView: resolveStylePanelView,
		resolveBrowserEmptyState: resolveBrowserEmptyState,
		buildEditModeEventDetail: buildEditModeEventDetail,
		CORE_BLOCK_STYLE_KEYS: CORE_BLOCK_STYLE_KEYS,
		readCoreBlockTypography: readCoreBlockTypography,
		isFluidTypography: isFluidTypography,
		coreBlockStyleDifferences: coreBlockStyleDifferences,
		buildCoreBlockStyleState: buildCoreBlockStyleState,
		buildCoreBlockClearUpdate: buildCoreBlockClearUpdate,
		getStyleDescendantIds: getStyleDescendantIds,
		normalizeApplyProperties: normalizeApplyProperties,
		buildApplyEventDetail: buildApplyEventDetail,
		buildStylePreviewStyle: buildStylePreviewStyle,
		buildStyleCssBlock: buildStyleCssBlock,
		pxToRem: pxToRem,
		responsiveZoomVw: responsiveZoomVw,
		NESTED_PREVIEW_ATTR: NESTED_PREVIEW_ATTR,
		nestedRuleRanges: nestedRuleRanges,
		hasNestedTextRules: hasNestedTextRules,
		collectNestedText: collectNestedText,
		applyNestedPreview: applyNestedPreview,
		removeNestedPreview: removeNestedPreview,
		buildNestedRuleMap: buildNestedRuleMap,
		nestedRootRef: nestedRootRef,
	};

	if (typeof window !== 'undefined') {
		window.typostPSUtils = api;
	}
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
})();
