/**
 * Typography Stylist - Paragraph Styles: Admin Tab JavaScript
 *
 * Handles editing and deletion of paragraph styles in the Typography
 * Stylist settings page.
 *
 * Edit form (#221): every stored property, not just the name. The form is
 * cloned from one <template> in the tab, filled from the style as stored
 * now, and saved through the existing PATCH route. Edit fetches the style
 * from the admin-card route first: the copy localized at page load
 * (typostPSAdmin.styles) can be older than an Update Style made in the
 * editor since, and the form sends every property, so filling from it
 * would put the old values back. The payload comes from ps-utils'
 * buildPropertiesForStyleSave() — the rule Update Style uses in the
 * editor — so fontSizeUnit is kept the
 * same way: a style with a size keeps its unit, a size added to a style
 * without one takes the site's new-content unit. PATCH replaces the whole
 * properties object, so the form always sends the complete set, and sends
 * none at all when no property changed (a rename stays a rename). After a
 * save the card's details and preview come back from the admin-card route,
 * rendered by the same PHP as the page, with the regenerated style CSS.
 *
 * Based On (#200): typostPSAdmin.styles comes in the client shape, so a
 * style based on another fills the form with its resolved values (what it
 * renders) and carries ownProperties + basedOn. The form's "Based on"
 * select lists every style except the edited one and the styles based on
 * it. A save of a child sends only what differs from its current parent
 * (computeStyleOverrides); a Based On change is applied by the server's
 * rebase, with or without edits (a first parent keeps the look). The
 * admin-card response also carries the cards of the styles based on the
 * saved one and every style in the client shape, because their resolved
 * values change with it. Reset to Base (in the form, shown only while the
 * select names the saved parent) sends empty properties.
 *
 * Delete (#203): the Delete button opens a dialog (createDeleteDialog(), the
 * markup is in admin-tab.php) that asks for a style to replace the deleted
 * one, or None, and says what happens to posts and to the rules that apply
 * the style (deleteEffects()). It gives no count of posts: nothing scans
 * them. The replacement goes in the URL of the DELETE request
 * (replacementParam()).
 *
 * Focus and announcements (QA finding ADM-2): opening the edit form moves
 * focus to the name field, saving or cancelling returns it to the card's
 * Edit button, deleting moves it to the next card (or the list itself when
 * none is left), and every rename/delete is announced through wp.a11y —
 * jQuery's slide/remove left focus on <body> and said nothing.
 *
 * The DOM helpers below take plain elements and are exported for Jest; the
 * jQuery wiring at the bottom only runs in the browser.
 */
(function($) {
	'use strict';

	/**
	 * Announce a message to assistive technology (polite).
	 *
	 * @param {string} message
	 */
	function announce(message) {
		if (window.wp && window.wp.a11y && typeof window.wp.a11y.speak === 'function') {
			window.wp.a11y.speak(message, 'polite');
		}
	}

	/**
	 * Move focus to a card's name input and select its text.
	 *
	 * @param {Element|null} card .typost-ps-style-card element
	 * @return {Element|null} The focused input
	 */
	function focusEditName(card) {
		var input = card ? card.querySelector('.typost-ps-edit-name') : null;
		if (!input) {
			return null;
		}
		input.focus();
		if (typeof input.select === 'function') {
			input.select();
		}
		return input;
	}

	/**
	 * Move focus back to a card's Edit button.
	 *
	 * @param {Element|null} card
	 * @return {Element|null} The focused button
	 */
	function focusEditButton(card) {
		var button = card ? card.querySelector('.typost-ps-edit-btn') : null;
		if (!button) {
			return null;
		}
		button.focus();
		return button;
	}

	/**
	 * Decide where focus goes once a card is removed: the next card's Edit
	 * button, else the previous card's, else the list container itself
	 * (given tabindex -1 so it can take focus and read its empty state).
	 *
	 * Pure: takes the card that is about to go and returns the target
	 * without focusing it, so the caller can remove the card first.
	 *
	 * @param {Element} card The card being deleted (still in the DOM)
	 * @param {Element} list #typost-ps-styles-list
	 * @return {Element|null}
	 */
	function focusTargetAfterDelete(card, list) {
		var cards = list ? Array.prototype.slice.call(list.querySelectorAll('.typost-ps-style-card')) : [];
		var index = cards.indexOf(card);
		var neighbour = null;
		if (index !== -1) {
			neighbour = cards[index + 1] || cards[index - 1] || null;
		}
		if (neighbour) {
			return neighbour.querySelector('.typost-ps-edit-btn') || neighbour;
		}
		if (list) {
			list.setAttribute('tabindex', '-1');
			return list;
		}
		return null;
	}

	/**
	 * Put the style name in the accessible names of a card's Edit and Delete
	 * buttons (#295), so a screen reader's list of buttons tells the cards
	 * apart. The visible text stays "Edit" and "Delete", which the names
	 * start with. admin-tab.php writes the same names at page load; this
	 * runs after a rename.
	 *
	 * @param {Element|null} card .typost-ps-style-card element
	 * @param {string}       name The style name
	 */
	function setCardButtonNames(card, name) {
		if (!card) {
			return;
		}
		var labels = {
			/* translators: %s: style name */
			'.typost-ps-edit-btn': __('Edit “%s”', 'typost-paragraph-styles'),
			/* translators: %s: style name */
			'.typost-ps-delete-btn': __('Delete “%s”', 'typost-paragraph-styles')
		};
		Object.keys(labels).forEach(function(selector) {
			var button = card.querySelector(selector);
			if (!button) {
				return;
			}
			// wp.i18n.sprintf also reads a translator's %1$s, as PHP's
			// sprintf() does on page load. Without it (Jest), a function
			// replacement keeps a "$" in the name literal.
			var label = (typeof wp !== 'undefined' && wp.i18n && typeof wp.i18n.sprintf === 'function')
				? wp.i18n.sprintf(labels[selector], String(name))
				: labels[selector].replace('%s', function() { return String(name); });
			button.setAttribute('aria-label', label);
		});
	}

	// -------------------------------------------------------------------------
	// Edit form (#221)
	// -------------------------------------------------------------------------

	/**
	 * ps-utils: window.typostPSUtils in the browser (an enqueued dependency),
	 * required directly under Jest.
	 */
	function getUtils() {
		if (typeof window !== 'undefined' && window.typostPSUtils) {
			return window.typostPSUtils;
		}
		if (typeof require === 'function') {
			return require('./lib/ps-utils.js');
		}
		return null;
	}

	/**
	 * Named __ so WP-CLI make-pot extracts the literals passed to it (the
	 * domain argument at each call site is read only by make-pot); falls
	 * back to the source string under Jest, where no wp global exists.
	 *
	 * @param {string} text
	 * @return {string}
	 */
	function __(text) {
		if (typeof wp !== 'undefined' && wp.i18n && typeof wp.i18n.__ === 'function') {
			return wp.i18n.__(text, 'typost-paragraph-styles');
		}
		return text;
	}

	// Slider defaults for a size mode the style did not have, the same
	// fallbacks isStyleModified() uses
	var SIZE_TRIO_DEFAULTS = { fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32 };

	// Same check as the CSS generators: an axis pair they would drop
	var AXIS_PAIR = /^"([a-zA-Z]{4})"\s+(-?\d+(?:\.\d+)?)$/;

	// Indent and spacing fields (#199): a number input named by the key and
	// a unit select named key + 'Unit'. Only the first line indent can be
	// negative. Fit to width hides the indents, which fitOwnValues() discards,
	// so only the spacing fields count there.
	var LENGTH_FIELDS = ['indentStart', 'indentEnd', 'firstLineIndent', 'spaceBefore', 'spaceAfter'];
	var FIT_LENGTH_FIELDS = ['spaceBefore', 'spaceAfter'];

	// Hyphenation letter limits (#208), as HYPHENATE_LIMIT_KEYS in ps-utils
	var HYPHENATE_LIMIT_FIELDS = ['hyphenateLimitWord', 'hyphenateLimitBefore', 'hyphenateLimitAfter'];

	/**
	 * Split a stored length ('1.5em', '-24px') into the form's number and
	 * unit. None gives an empty number and the em unit.
	 *
	 * @param {*} value Stored value.
	 * @return {{number: string, unit: string}}
	 */
	function splitLength(value) {
		var m = typeof value === 'string' ? /^(-?[\d.]+)(px|em)$/.exec(value) : null;
		return m ? { number: m[1], unit: m[2] } : { number: '', unit: 'em' };
	}

	/**
	 * A length field's value as the form reads it: '' for empty or 0, else
	 * the number and its unit ('1.5em'), not yet capped or rounded
	 * (validateEditValues() checks the range, normalizeLength() rounds).
	 * Text the field cannot read is NaN, as in numberOf() (#552).
	 *
	 * @param {Element} form
	 * @param {string}  key
	 * @return {string|number} The length, '', or NaN.
	 */
	function lengthOf(form, key) {
		var input = field(form, key);
		var unitSelect = field(form, key + 'Unit');
		if (input && input.validity && input.validity.badInput) {
			return NaN;
		}
		var n = input ? parseFloat(input.value) : NaN;
		if (!isFinite(n) || n === 0) {
			return '';
		}
		return String(n) + (unitSelect && unitSelect.value === 'px' ? 'px' : 'em');
	}

	/**
	 * Append a suffix to every id in a cloned form and to the attributes
	 * that point at ids, so each card's labels stay tied to its own fields.
	 *
	 * @param {Element|DocumentFragment} root
	 * @param {string|number} suffix
	 */
	function suffixIds(root, suffix) {
		var tail = '-' + suffix;
		Array.prototype.forEach.call(root.querySelectorAll('[id]'), function(el) {
			el.id = el.id + tail;
		});
		['for', 'aria-describedby', 'aria-labelledby'].forEach(function(attr) {
			Array.prototype.forEach.call(root.querySelectorAll('[' + attr + ']'), function(el) {
				var refs = el.getAttribute(attr).split(/\s+/).filter(Boolean).map(function(ref) {
					return ref + tail;
				});
				el.setAttribute(attr, refs.join(' '));
			});
		});
	}

	/**
	 * The size mode a stored fontSize stands for.
	 *
	 * @param {*} fontSize
	 * @return {string} 'inherit', 'fixed', 'responsive' or 'fit'
	 */
	function sizeModeOf(fontSize) {
		if (fontSize === 'responsive' || fontSize === 'fit') {
			return fontSize;
		}
		if (fontSize !== undefined && fontSize !== null && fontSize !== '' && isFinite(fontSize) && Number(fontSize) > 0) {
			return 'fixed';
		}
		return 'inherit';
	}

	// -------------------------------------------------------------------------
	// Boldguard (#466): the weight warning of the Edit form

	/**
	 * The weight the browser shows for a weight the font has no face for,
	 * or '' (no warning). ES5 copy of getMissingWeightFallback() in
	 * assets/js/font-weights.js, which this script cannot import;
	 * __tests__/admin-weight-face.test.js holds the two to the same result.
	 *
	 * @param {*}     weight           The chosen weight
	 * @param {Array} availableWeights The font's weights
	 * @return {string} The weight, as the list writes it, or ''
	 */
	function missingWeightFallback(weight, availableWeights) {
		if (!Array.isArray(availableWeights) || availableWeights.length === 0) {
			return '';
		}
		if (typeof weight !== 'string' && typeof weight !== 'number') {
			return '';
		}
		var text = String(weight).trim().toLowerCase();
		var keywords = { normal: 400, bold: 700 };
		var desired;
		// Own keys only: 'constructor' and the like are on Object.prototype
		if (Object.prototype.hasOwnProperty.call(keywords, text)) {
			desired = keywords[text];
		} else if (/^\d+(\.\d+)?$/.test(text)) {
			desired = Math.min(1000, Math.max(1, parseFloat(text)));
		} else {
			return '';
		}

		var faces = [];
		availableWeights.forEach(function(entry) {
			var entryText = String(entry).trim();
			if (/^\d+(\.\d+)?$/.test(entryText)) {
				faces.push({ value: parseFloat(entryText), label: String(entry) });
			}
		});
		if (faces.length === 0) {
			return '';
		}

		var snapped = Math.min(900, Math.max(100, Math.round(desired / 100) * 100));
		if (faces.some(function(face) { return face.value === snapped; })) {
			return '';
		}

		var heavier = faces.filter(function(face) { return face.value >= desired; })
			.sort(function(a, b) { return a.value - b.value; });
		var lighter = faces.filter(function(face) { return face.value < desired; })
			.sort(function(a, b) { return b.value - a.value; });
		var order;
		if (desired > 500) {
			order = heavier.concat(lighter);
		} else if (desired < 400) {
			order = lighter.concat(heavier);
		} else {
			var upTo500 = heavier.filter(function(face) { return face.value <= 500; });
			var above500 = heavier.filter(function(face) { return face.value > 500; });
			order = upTo500.concat(lighter, above500);
		}
		return order[0].label;
	}

	/**
	 * Show or hide the weight warning of an Edit form.
	 *
	 * The chosen font option carries the font's weights in data-weights
	 * (none: the font has no list of weights, so no warning). The help
	 * element (.typost-ps-edit-weight-face) shows the warning, and the
	 * weight select is described by it only while it shows: a hidden
	 * element named in aria-describedby is still read.
	 *
	 * @param {Element} form    The Edit form
	 * @param {boolean} enabled Whether Boldguard is on
	 */
	function updateWeightFaceHelp(form, enabled) {
		var help = form ? form.querySelector('.typost-ps-edit-weight-face') : null;
		var weightSelect = form ? field(form, 'fontWeight') : null;
		if (!help || !weightSelect) {
			return;
		}
		var fontSelect = field(form, 'fontId');
		var text = '';
		if (enabled && fontSelect && fontSelect.selectedIndex >= 0) {
			var list = fontSelect.options[fontSelect.selectedIndex].getAttribute('data-weights');
			var fallback = list ? missingWeightFallback(weightSelect.value, list.split(',')) : '';
			if (fallback) {
				/* translators: 1: the chosen font weight, for example 700; 2: the weight of the font that the page shows instead, for example 400 */
				var format = __('This font has no %1$s weight. The page shows its nearest weight, %2$s.', 'typost-paragraph-styles');
				text = (typeof wp !== 'undefined' && wp.i18n && typeof wp.i18n.sprintf === 'function')
					? wp.i18n.sprintf(format, weightSelect.value, fallback)
					: format.replace('%1$s', weightSelect.value).replace('%2$s', fallback);
			}
		}
		showFieldHelp(weightSelect, help, text);
	}

	/**
	 * Show a help element under a select, or hide it, and describe the
	 * select by it only while it shows (a hidden element named in
	 * aria-describedby is still read). Other descriptions are kept.
	 *
	 * @param {Element} select The select
	 * @param {Element} help   The help element
	 * @param {string}  text   The text, '' to hide
	 */
	function showFieldHelp(select, help, text) {
		help.textContent = text;
		help.hidden = !text;
		var refs = (select.getAttribute('aria-describedby') || '').split(/\s+/).filter(function(ref) {
			return ref && ref !== help.id;
		});
		if (text && help.id) {
			refs.push(help.id);
		}
		if (refs.length) {
			select.setAttribute('aria-describedby', refs.join(' '));
		} else {
			select.removeAttribute('aria-describedby');
		}
	}

	/**
	 * Show or hide the Font style help of an Edit form (Boldguard, #466).
	 *
	 * While Boldguard is on, the help says that a font with no italic face
	 * shows the upright face; when Italic or Oblique is chosen in a font
	 * whose option says it has no italic face (data-italic="0"), it says so
	 * for this font instead. A font with no data-italic is unknown (Adobe
	 * Fonts, manual fonts) and gets the general line. Off: no help.
	 *
	 * @param {Element} form    The Edit form
	 * @param {boolean} enabled Whether Boldguard is on
	 */
	function updateItalicFaceHelp(form, enabled) {
		var help = form ? form.querySelector('.typost-ps-edit-italic-face') : null;
		var styleSelect = form ? field(form, 'fontStyle') : null;
		if (!help || !styleSelect) {
			return;
		}
		var text = '';
		if (enabled) {
			var fontSelect = field(form, 'fontId');
			var option = fontSelect && fontSelect.selectedIndex >= 0 ? fontSelect.options[fontSelect.selectedIndex] : null;
			var noItalic = option && option.getAttribute('data-italic') === '0';
			text = noItalic && /^(italic|oblique)\b/.test(styleSelect.value)
				? __('This font has no italic face. The page shows the upright face.', 'typost-paragraph-styles')
				: __('While Boldguard is on, a font with no italic face shows the upright face.', 'typost-paragraph-styles');
		}
		showFieldHelp(styleSelect, help, text);
	}

	/**
	 * The unit a save writes the style's size in: the rule
	 * buildPropertiesForStyleSave() applies on an update. A style that has a
	 * size keeps its unit (no stored unit is px, pre-#233); a size added to
	 * a style without one takes the new-content unit.
	 *
	 * @param {Object} properties The stored properties.
	 * @param {string} newUnit    typostPSAdmin.newFontSizeUnit.
	 * @return {string} 'px' or 'rem'
	 */
	function resolveEditFontSizeUnit(properties, newUnit) {
		var props = properties || {};
		if (sizeModeOf(props.fontSize) !== 'inherit') {
			return props.fontSizeUnit === 'rem' ? 'rem' : 'px';
		}
		return newUnit === 'px' ? 'px' : 'rem';
	}

	/**
	 * Ask a REST route to answer in the user's language, not the site's.
	 * determine_locale() reads _locale=user only on a JSON request
	 * (wp_is_json_request(): a JSON Accept or Content-Type header), so the
	 * request must also send one — dataType: 'json' sets the Accept header.
	 * Twin of core's typostWithUserLocale(); a parity test keeps them equal.
	 *
	 * @param {string} url
	 * @return {string}
	 */
	function withUserLocale(url) {
		return url + (url.indexOf('?') === -1 ? '?' : '&') + '_locale=user';
	}

	function field(form, name) {
		return form.querySelector('[data-field="' + name + '"]');
	}

	/**
	 * Select a value, adding it as an option first when the list lacks it
	 * (a deleted font, a weight such as 350), so an untouched value saves
	 * unchanged.
	 */
	function selectValue(select, value, label) {
		if (!select) {
			return;
		}
		var str = String(value);
		var exists = Array.prototype.some.call(select.options, function(option) {
			return option.value === str;
		});
		if (!exists) {
			var option = select.ownerDocument.createElement('option');
			option.value = str;
			option.textContent = label || str;
			select.appendChild(option);
		}
		select.value = str;
	}

	function setInput(form, name, value) {
		var input = field(form, name);
		if (input) {
			input.value = value === undefined || value === null ? '' : String(value);
		}
	}

	// -------------------------------------------------------------------------
	// Text color and outline (#215)
	// -------------------------------------------------------------------------

	// The two color fields: each has a select (data-field = the property)
	// and a custom hex field (data-field = property + 'Custom')
	var COLOR_FIELDS = ['textColor', 'textStrokeColor'];

	/**
	 * The palette and the theme's colors (typostPSAdmin.palette and
	 * .themeColors). Read when needed, so a test can set them.
	 *
	 * @return {{palette: Array, themeColors: Object}}
	 */
	function colorContext() {
		var data = typeof typostPSAdmin !== 'undefined' && typostPSAdmin ? typostPSAdmin : {};
		return {
			palette: Array.isArray(data.palette) ? data.palette : [],
			themeColors: data.themeColors && typeof data.themeColors === 'object' ? data.themeColors : {}
		};
	}

	function paletteEntry(palette, slug) {
		for (var i = 0; i < palette.length; i++) {
			if (palette[i] && palette[i].slug === slug) {
				return palette[i];
			}
		}
		return null;
	}

	/**
	 * Fill a color select and its custom field from a stored color. A
	 * palette color the palette no longer has is added as an option, and
	 * the stored value is kept on the select, so an untouched form saves it
	 * unchanged (its fallback included).
	 *
	 * @param {Element} form
	 * @param {string}  name    'textColor' or 'textStrokeColor'.
	 * @param {string}  stored  Stored color.
	 * @param {Array}   palette Palette entries.
	 */
	function fillColorField(form, name, stored, palette) {
		var select = field(form, name);
		var custom = field(form, name + 'Custom');
		if (!select) {
			return;
		}
		var utils = getUtils();
		var color = utils.normalizeColor(stored, name === 'textColor');
		var slug = utils.paletteColorSlug(color);
		select.setAttribute('data-stored', color);
		if (custom) {
			custom.value = '';
		}
		if (slug) {
			var label = paletteEntry(palette, slug)
				? ''
				: /* translators: %s: palette color slug, such as accent-1 */ __('%s (not in the theme palette)', 'typost-paragraph-styles').replace('%s', function() { return slug; });
			selectValue(select, 'preset:' + slug, label);
		} else if (color && color !== 'transparent') {
			selectValue(select, 'custom');
			if (custom) {
				custom.value = color;
			}
		} else {
			selectValue(select, color);
		}
		syncColorPicker(form, name + 'Custom');
	}

	/**
	 * A color field's value as a style stores it.
	 *
	 * @param {Element} form
	 * @param {string}  name    'textColor' or 'textStrokeColor'.
	 * @param {Array}   palette Palette entries.
	 * @return {{color: string, mode: string, custom: string}|undefined}
	 *         undefined when the form has no such field. color is '' for an
	 *         invalid custom color (mode 'custom' tells validation).
	 */
	function readColorField(form, name, palette) {
		var select = field(form, name);
		if (!select) {
			return undefined;
		}
		var utils = getUtils();
		var custom = field(form, name + 'Custom');
		var value = select.value;
		var out = { color: '', mode: value, custom: custom ? custom.value.trim() : '' };
		if (value === 'custom') {
			out.color = utils.normalizeHexColor(out.custom);
		} else if (value.indexOf('preset:') === 0) {
			var slug = value.slice(7);
			var entry = paletteEntry(palette, slug);
			var stored = select.getAttribute('data-stored') || '';
			// A palette color stores the palette's color as its fallback; a
			// slug the palette no longer has keeps the one it was saved with
			out.color = entry
				? utils.buildPaletteColor(slug, String(entry.color))
				: (utils.paletteColorSlug(stored) === slug ? stored : utils.buildPaletteColor(slug, ''));
		} else if (value === 'transparent' && name === 'textColor') {
			out.color = 'transparent';
		}
		return out;
	}

	/** Copy a custom hex field to its color picker (the picker has no alpha). */
	function syncColorPicker(form, customName) {
		var custom = field(form, customName);
		var picker = form.querySelector('[data-color-picker-for="' + customName + '"]');
		var utils = getUtils();
		var hex = custom ? utils.normalizeHexColor(custom.value) : '';
		if (picker && hex) {
			picker.value = hex.slice(0, 7);
		}
	}

	/**
	 * Copy the color picker to its custom hex field, keeping the alpha
	 * digits the field had (the picker has no alpha channel).
	 *
	 * @param {Element} picker
	 */
	function applyColorPicker(picker) {
		var form = picker.form || (picker.closest ? picker.closest('form') : null);
		var custom = form ? field(form, picker.getAttribute('data-color-picker-for')) : null;
		if (!custom) {
			return;
		}
		var current = getUtils().normalizeHexColor(custom.value);
		var alpha = current.length === 9 ? current.slice(7) : '';
		custom.value = String(picker.value).toLowerCase() + alpha;
	}

	/**
	 * The color a swatch shows for a select: a palette color, the custom
	 * color, or nothing.
	 *
	 * @param {Object} read    readColorField() result.
	 * @param {Array}  palette Palette entries.
	 * @return {string} CSS color, '' for none.
	 */
	function swatchColor(read, palette) {
		if (!read || !read.color || read.color === 'transparent') {
			return '';
		}
		var utils = getUtils();
		var slug = utils.paletteColorSlug(read.color);
		if (slug) {
			var entry = paletteEntry(palette, slug);
			return entry ? String(entry.color) : utils.paletteColorFallback(read.color);
		}
		return read.color;
	}

	/**
	 * The contrast notice text for the form's values (#215, WCAG 1.4.3), ''
	 * when the colors pass or cannot be checked.
	 *
	 * @param {Object} values readEditForm() result.
	 * @param {Object} ctx    colorContext().
	 * @param {string} unit   resolveEditFontSizeUnit(): a px size is whole
	 *                        (fixedSizeFor()), so 18.66 is large text only
	 *                        in a rem style.
	 * @return {string}
	 */
	function contrastMessage(values, ctx, unit) {
		var utils = getUtils();
		if (!utils || (values.textColor === undefined && values.textStrokeWidth === undefined)) {
			return '';
		}
		var props = utils.buildPropertiesFromState(stateFromEditValues(values, unit));
		var background = ctx.themeColors && ctx.themeColors.background ? String(ctx.themeColors.background) : '#ffffff';
		var problem = utils.findContrastProblem(props, {
			palette: ctx.palette,
			background: background,
			text: ctx.themeColors && ctx.themeColors.text ? String(ctx.themeColors.text) : ''
		});
		if (!problem) {
			return '';
		}
		var templates = {
			/* translators: 1: contrast ratio, 2: the theme's background color, 3: the ratio WCAG asks for */
			text: __('Low contrast: the text color has a ratio of %1$s:1 against the theme background (%2$s). Text needs at least %3$s:1 to be readable (WCAG 1.4.3).', 'typost-paragraph-styles'),
			/* translators: 1: contrast ratio, 2: the theme's background color, 3: the ratio WCAG asks for */
			outline: __('Low contrast: the outline has a ratio of %1$s:1 against the theme background (%2$s). Outline-only text needs at least %3$s:1 (WCAG 1.4.3), and a thin outline loses more to smoothing.', 'typost-paragraph-styles'),
			/* translators: 1: contrast ratio, 2: the theme's background color, 3: the ratio WCAG asks for */
			'text-outline': __('Low contrast: the text color stands out from neither the theme background (%2$s) nor the outline; the better ratio is %1$s:1. Text needs at least %3$s:1 against one of them (WCAG 1.4.3).', 'typost-paragraph-styles'),
			/* translators: 1: contrast ratio, 2: the theme's background color, 3: the ratio WCAG asks for */
			'outline-covers': __('Low contrast: a wide outline on top of the fill covers most of each letter, and it has a ratio of %1$s:1 against the theme background (%2$s). Text needs at least %3$s:1 (WCAG 1.4.3). Use a thinner outline or another outline color, or put the outline behind the fill.', 'typost-paragraph-styles')
		};
		var args = [String(problem.ratio), background, String(problem.required)];
		return templates[problem.pair].replace(/%(\d)\$s/g, function(match, n) {
			return args[parseInt(n, 10) - 1];
		});
	}

	/**
	 * Show the custom fields, the swatches and the contrast notice for the
	 * color fields. The notice joins the color selects' descriptions while
	 * it shows, and leaves them when empty.
	 *
	 * @param {Element} form
	 */
	function updateColorFields(form) {
		var ctx = colorContext();
		COLOR_FIELDS.forEach(function(name) {
			var select = field(form, name);
			Array.prototype.forEach.call(form.querySelectorAll('[data-show-for-color="' + name + '"]'), function(el) {
				el.hidden = !select || select.value !== 'custom';
			});
			var swatch = form.querySelector('[data-swatch-for="' + name + '"]');
			if (swatch) {
				var color = swatchColor(readColorField(form, name, ctx.palette), ctx.palette);
				swatch.style.background = color;
				swatch.classList.toggle('is-empty', !color);
			}
		});
		var notice = form.querySelector('.typost-ps-edit-contrast');
		if (!notice) {
			return;
		}
		var message = contrastMessage(readEditForm(form), ctx, form.getAttribute('data-size-unit'));
		if (notice.textContent !== message) {
			notice.textContent = message;
		}
		COLOR_FIELDS.forEach(function(name) {
			var select = field(form, name);
			if (!select || !notice.id) {
				return;
			}
			var ids = (select.getAttribute('aria-describedby') || '').split(/\s+/).filter(function(id) {
				return id && id !== notice.id;
			});
			if (message) {
				ids.push(notice.id);
			}
			if (ids.length) {
				select.setAttribute('aria-describedby', ids.join(' '));
			} else {
				select.removeAttribute('aria-describedby');
			}
		});
	}

	/**
	 * Show the fields that belong to the chosen size mode, case and
	 * alignment. The justify note (#207) also joins the alignment select's
	 * description while it shows, and leaves it when hidden: a hidden
	 * element named by aria-describedby is still read.
	 *
	 * @param {Element} form
	 */
	function updateConditionalFields(form) {
		var mode = field(form, 'sizeMode') ? field(form, 'sizeMode').value : 'inherit';
		var textCase = field(form, 'textCase') ? field(form, 'textCase').value : '';
		// A fit style uses no alignment (its fields are hidden)
		var alignment = mode === 'fit' ? '' : (field(form, 'alignment') ? field(form, 'alignment').value : '');
		Array.prototype.forEach.call(form.querySelectorAll('[data-show-for-align]'), function(el) {
			el.hidden = el.getAttribute('data-show-for-align').split(/\s+/).indexOf(alignment) === -1;
		});
		var alignSelect = field(form, 'alignment');
		var note = form.querySelector('.typost-ps-edit-justify-note');
		if (alignSelect && note && note.id) {
			var ids = (alignSelect.getAttribute('aria-describedby') || '').split(/\s+/).filter(function(id) {
				return id && id !== note.id;
			});
			if (!note.hidden) {
				ids.push(note.id);
			}
			alignSelect.setAttribute('aria-describedby', ids.join(' '));
		}
		Array.prototype.forEach.call(form.querySelectorAll('[data-show-for-size]'), function(el) {
			el.hidden = el.getAttribute('data-show-for-size').split(/\s+/).indexOf(mode) === -1;
		});
		Array.prototype.forEach.call(form.querySelectorAll('[data-show-for-case]'), function(el) {
			el.hidden = el.getAttribute('data-show-for-case').split(/\s+/).indexOf(textCase) === -1;
		});
		// Hyphenation (#208): the limits and the character only while it is on
		var hyphens = field(form, 'hyphens') && field(form, 'hyphens').checked ? 'auto' : '';
		Array.prototype.forEach.call(form.querySelectorAll('[data-show-for-hyphens]'), function(el) {
			el.hidden = el.getAttribute('data-show-for-hyphens').split(/\s+/).indexOf(hyphens) === -1;
		});
		updateColorFields(form);
	}

	/**
	 * Fill the Based On select (#200): None, then every style except the
	 * edited one and the styles based on it, in stored order. A parent that
	 * no longer exists is added so an untouched form keeps the link.
	 *
	 * @param {Element} form
	 * @param {Object}  style
	 * @param {Array}   styles Every style.
	 */
	function fillBasedOn(form, style, styles) {
		var select = field(form, 'basedOn');
		if (!select) {
			return;
		}
		var utils = getUtils();
		var list = Array.isArray(styles) ? styles : [];
		var excluded = {};
		if (style && style.id !== undefined) {
			excluded[parseInt(style.id, 10)] = true;
			(utils ? utils.getStyleDescendantIds(list, style.id) : []).forEach(function(id) {
				excluded[id] = true;
			});
		}
		list.forEach(function(candidate) {
			var id = candidate ? parseInt(candidate.id, 10) : 0;
			if (!id || excluded[id] || !candidate.name) {
				return;
			}
			var option = select.ownerDocument.createElement('option');
			option.value = String(id);
			option.textContent = candidate.name;
			select.appendChild(option);
		});
		var parentId = style && style.basedOn ? parseInt(style.basedOn, 10) || 0 : 0;
		selectValue(select, parentId, __('A deleted style', 'typost-paragraph-styles'));
		updateResetToBase(form, style);
	}

	/**
	 * Show Reset to Base only when it does what it says: the style has a
	 * saved parent, overrides it, and the select still names that parent.
	 * The button resets against the saved parent, so after another choice
	 * in the select it would drop that choice (#200 review).
	 *
	 * @param {Element} form
	 * @param {Object}  style The style (client shape).
	 */
	function updateResetToBase(form, style) {
		var reset = form.querySelector('.typost-ps-reset-base-btn');
		if (!reset) {
			return;
		}
		var select = field(form, 'basedOn');
		var parentId = style && style.basedOn ? parseInt(style.basedOn, 10) || 0 : 0;
		var own = style && style.ownProperties;
		var chosen = select ? parseInt(select.value, 10) || 0 : parentId;
		reset.hidden = !(parentId && own && Object.keys(own).length && chosen === parentId);
	}

	/**
	 * Fill a cloned edit form from a stored style.
	 *
	 * @param {Element} form      The form element.
	 * @param {Object}  style     {id, name, properties} — properties resolved
	 *                            for a style based on another (#200).
	 * @param {string}  fontLabel The card's text for the style's font, used
	 *                            when the font is not in the list.
	 * @param {string}  unit      resolveEditFontSizeUnit() for the style: a
	 *                            px size takes whole steps, as px CSS is
	 *                            written with whole numbers.
	 * @param {Array}   [styles]  Every style, for the Based On choices (#200)
	 *                            and the GREP style selects (#196).
	 * @param {Object}  [grep]    typostPSAdmin.grep (#196).
	 * @param {Object}  [nested]  typostPSAdmin.nested (#195).
	 */
	function fillEditForm(form, style, fontLabel, unit, styles, grep, nested) {
		var utils = getUtils();
		var props = (style && style.properties) || {};
		var mode = sizeModeOf(props.fontSize);

		var sizeInput = field(form, 'fontSize');
		if (sizeInput) {
			sizeInput.setAttribute('step', unit === 'px' ? '1' : 'any');
		}
		// For the contrast notice, which runs on every later change
		form.setAttribute('data-size-unit', unit === 'px' ? 'px' : 'rem');

		setInput(form, 'name', style && style.name);
		fillBasedOn(form, style, styles);
		selectValue(field(form, 'fontId'), parseInt(props.fontId, 10) || 0, fontLabel);
		selectValue(field(form, 'fontWeight'), props.fontWeight ? String(props.fontWeight) : '');
		var fontStyle = ['normal', 'italic', 'oblique'].indexOf(props.fontStyle) !== -1 ? props.fontStyle : '';
		selectValue(field(form, 'fontStyle'), fontStyle);

		selectValue(field(form, 'sizeMode'), mode);
		setInput(form, 'fontSize', mode === 'fixed' ? props.fontSize : '');
		Object.keys(SIZE_TRIO_DEFAULTS).forEach(function(key) {
			var stored = mode === 'responsive' || mode === 'fit' ? parseInt(props[key], 10) : 0;
			setInput(form, key, stored > 0 ? stored : SIZE_TRIO_DEFAULTS[key]);
		});
		setInput(form, 'fitMaxSize', mode === 'fit' ? (parseInt(props.fitMaxSize, 10) || 0) : 0);

		setInput(form, 'letterSpacing', parseInt(props.letterSpacing, 10) || 0);
		setInput(form, 'lineHeight', utils ? utils.roundLineHeight(props.lineHeight || 0) : (props.lineHeight || 0));
		setInput(form, 'initialHang', utils ? utils.normalizeHang(props.initialHang) : 0);

		var textCase = utils ? utils.normalizeTextCase(props.textCase) : (props.textCase || '');
		selectValue(field(form, 'textCase'), textCase);
		var fake = field(form, 'fakeSmallCaps');
		if (fake) {
			fake.checked = props.fakeSmallCaps !== false;
		}

		var alignment = utils ? utils.normalizeAlignment(props.alignment) : (props.alignment || '');
		selectValue(field(form, 'alignment'), alignment);
		selectValue(field(form, 'alignLast'), utils ? utils.normalizeAlignLast(alignment, props.alignLast) : (props.alignLast || ''));
		setInput(form, 'wordSpacing', parseInt(props.wordSpacing, 10) || 0);
		selectValue(field(form, 'textWrap'), utils ? utils.normalizeTextWrap(props.textWrap) : (props.textWrap || ''));

		// Hyphenation (#208): a limit of 0 (auto) is an empty field
		var hyphenation = utils ? utils.hyphenationProperties(props) : {};
		var hyphens = field(form, 'hyphens');
		if (hyphens) {
			hyphens.checked = hyphenation.hyphens === 'auto';
		}
		HYPHENATE_LIMIT_FIELDS.forEach(function(key) {
			setInput(form, key, hyphenation[key] || '');
		});
		setInput(form, 'hyphenateCharacter', hyphenation.hyphenateCharacter || '');

		// Indents and paragraph spacing (#199)
		LENGTH_FIELDS.forEach(function(key) {
			var stored = utils ? utils.normalizeLength(props[key], key === 'firstLineIndent') : props[key];
			var parts = splitLength(stored);
			setInput(form, key, parts.number);
			selectValue(field(form, key + 'Unit'), parts.unit);
		});
		var afterSame = field(form, 'indentAfterSame');
		if (afterSame) {
			afterSame.checked = props.indentAfterSame === true;
		}
		// Text color and outline (#215)
		var palette = colorContext().palette;
		fillColorField(form, 'textColor', props.textColor, palette);
		var strokeWidth = utils ? utils.normalizeStrokeWidth(props.textStrokeWidth) : (parseFloat(props.textStrokeWidth) || 0);
		setInput(form, 'textStrokeWidth', strokeWidth);
		fillColorField(form, 'textStrokeColor', props.textStrokeColor, palette);
		// A style with no outline opens on Behind the fill, so a new outline
		// keeps the letters' shape. An outline (own or from the parent
		// style) keeps its saved position; '' is On top. The position is
		// stored only with a width, so the default alone writes nothing.
		selectValue(field(form, 'textStrokePosition'), strokeWidth <= 0 || props.textStrokePosition === 'behind' ? 'behind' : '');

		var features = Array.isArray(props.features) ? props.features.map(String) : [];
		var boxes = Array.prototype.slice.call(form.querySelectorAll('input[data-feature]'));
		var known = {};
		boxes.forEach(function(box) {
			known[box.value] = true;
			box.checked = features.indexOf(box.value) !== -1;
		});
		// A stored feature the list does not offer (an extension's) stays
		// checked in its own group, so saving does not drop it.
		var extra = form.querySelector('[data-extra-features]');
		features.forEach(function(tag) {
			if (known[tag] || !extra) {
				return;
			}
			known[tag] = true;
			var doc = form.ownerDocument;
			var row = doc.createElement('p');
			row.className = 'typost-ps-edit-checkbox';
			var box = doc.createElement('input');
			box.type = 'checkbox';
			box.setAttribute('data-feature', '');
			box.value = tag;
			box.checked = true;
			var label = doc.createElement('label');
			var code = doc.createElement('code');
			code.textContent = tag;
			label.appendChild(code);
			// Wrap rather than for/id: these tags come from stored data
			label.insertBefore(box, code);
			label.insertBefore(doc.createTextNode(' '), code);
			row.appendChild(label);
			extra.appendChild(row);
			extra.hidden = false;
		});
		// Saving keeps the stored order (it is the CSS order), new picks after
		form.setAttribute('data-feature-order', JSON.stringify(features));

		setInput(form, 'fontVariationSettings', props.fontVariationSettings || '');

		// GREP styles (#196): rules are on the style record, not in its
		// properties, and are not inherited through Based On
		fillGrepRules(form, style, styles, grep);
		// Nested styles (#195), the same way
		fillNestedRules(form, style, styles, nested);

		updateConditionalFields(form);
	}

	/**
	 * A number field where empty means 0: 0 when empty or absent. Text the
	 * field cannot read is NaN (#552): Firefox lets the author type it into
	 * a number field, and then reports an empty value and badInput, so
	 * reading it as empty would save 0 over the author's value with no
	 * message. validateEditValues() reports it.
	 *
	 * @param {HTMLElement} form Edit form.
	 * @param {string}      name Field name.
	 * @return {number} The number, 0, or NaN.
	 */
	function numberOf(form, name) {
		var input = field(form, name);
		if (input && input.validity && input.validity.badInput) {
			return NaN;
		}
		var n = input ? parseFloat(input.value) : NaN;
		return isFinite(n) ? n : 0;
	}

	/**
	 * A number field where empty has a meaning of its own: '' when empty or
	 * absent, so validation can tell it from a typed 0. Text the field cannot
	 * read is NaN: the browser reports an empty value and badInput for it, and
	 * reading that as empty would save Auto over the author's value.
	 *
	 * @param {HTMLElement} form Edit form.
	 * @param {string}      name Field name.
	 * @return {number|string} The number, NaN, or ''.
	 */
	function optionalNumberOf(form, name) {
		var input = field(form, name);
		if (input && input.validity && input.validity.badInput) {
			return NaN;
		}
		return input && input.value.trim() !== '' ? parseFloat(input.value) : '';
	}

	/**
	 * Read the edit form's values.
	 *
	 * @param {Element} form
	 * @return {Object}
	 */
	function readEditForm(form) {
		var order = [];
		try {
			order = JSON.parse(form.getAttribute('data-feature-order') || '[]') || [];
		} catch (e) {
			order = [];
		}
		var checked = Array.prototype.filter.call(form.querySelectorAll('input[data-feature]'), function(box) {
			return box.checked;
		}).map(function(box) {
			return box.value;
		});
		var features = order.filter(function(tag) {
			return checked.indexOf(tag) !== -1;
		}).concat(checked.filter(function(tag) {
			return order.indexOf(tag) === -1;
		}));
		var fake = field(form, 'fakeSmallCaps');
		var hyphensBox = field(form, 'hyphens');
		var sizeInput = field(form, 'fontSize');
		var afterSame = field(form, 'indentAfterSame');
		var palette = colorContext().palette;
		var textColor = readColorField(form, 'textColor', palette);
		var strokeColor = readColorField(form, 'textStrokeColor', palette);
		var strokePosition = field(form, 'textStrokePosition');

		return {
			indentStart: lengthOf(form, 'indentStart'),
			indentEnd: lengthOf(form, 'indentEnd'),
			firstLineIndent: lengthOf(form, 'firstLineIndent'),
			indentAfterSame: afterSame ? !!afterSame.checked : false,
			spaceBefore: lengthOf(form, 'spaceBefore'),
			spaceAfter: lengthOf(form, 'spaceAfter'),
			name: field(form, 'name') ? field(form, 'name').value.trim() : '',
			basedOn: parseInt(field(form, 'basedOn') ? field(form, 'basedOn').value : 0, 10) || 0,
			fontId: parseInt(field(form, 'fontId') ? field(form, 'fontId').value : 0, 10) || 0,
			fontWeight: field(form, 'fontWeight') ? field(form, 'fontWeight').value : '',
			fontStyle: field(form, 'fontStyle') ? field(form, 'fontStyle').value : '',
			sizeMode: field(form, 'sizeMode') ? field(form, 'sizeMode').value : 'inherit',
			fontSize: sizeInput ? sizeInput.value.trim() : '',
			fontSizeMin: numberOf(form, 'fontSizeMin'),
			fontSizePreferred: numberOf(form, 'fontSizePreferred'),
			fontSizeMax: numberOf(form, 'fontSizeMax'),
			fitMaxSize: numberOf(form, 'fitMaxSize'),
			letterSpacing: numberOf(form, 'letterSpacing'),
			lineHeight: numberOf(form, 'lineHeight'),
			initialHang: numberOf(form, 'initialHang'),
			textCase: field(form, 'textCase') ? field(form, 'textCase').value : '',
			fakeSmallCaps: fake ? !!fake.checked : true,
			alignment: field(form, 'alignment') ? field(form, 'alignment').value : '',
			alignLast: field(form, 'alignLast') ? field(form, 'alignLast').value : '',
			wordSpacing: numberOf(form, 'wordSpacing'),
			textWrap: field(form, 'textWrap') ? field(form, 'textWrap').value : '',
			// Hyphenation (#208). undefined when the form has no such field,
			// so the save keeps the stored values
			hyphens: hyphensBox ? (hyphensBox.checked ? 'auto' : '') : undefined,
			hyphenateLimitWord: optionalNumberOf(form, 'hyphenateLimitWord'),
			hyphenateLimitBefore: optionalNumberOf(form, 'hyphenateLimitBefore'),
			hyphenateLimitAfter: optionalNumberOf(form, 'hyphenateLimitAfter'),
			hyphenateCharacter: field(form, 'hyphenateCharacter') ? field(form, 'hyphenateCharacter').value.trim() : '',
			// Text color and outline (#215). undefined when the form has no
			// such field, so the save keeps the stored value
			textColor: textColor ? textColor.color : undefined,
			textColorMode: textColor ? textColor.mode : '',
			textColorCustom: textColor ? textColor.custom : '',
			textStrokeWidth: field(form, 'textStrokeWidth') ? numberOf(form, 'textStrokeWidth') : undefined,
			textStrokeColor: strokeColor ? strokeColor.color : undefined,
			textStrokeColorMode: strokeColor ? strokeColor.mode : '',
			textStrokeColorCustom: strokeColor ? strokeColor.custom : '',
			textStrokePosition: strokePosition ? strokePosition.value : undefined,
			features: features,
			fontVariationSettings: field(form, 'fontVariationSettings') ? field(form, 'fontVariationSettings').value.trim() : '',
			grepRules: readGrepRules(form),
			nestedRules: readNestedRules(form)
		};
	}

	/**
	 * A fixed size as a save stores it. px CSS is written with intval()
	 * (PHP) and phpInt() (JS), so a px size is stored as that whole number:
	 * the card then shows what renders, and a stored decimal keeps its
	 * rendered size when another value changes. rem keeps decimals.
	 *
	 * @param {string} value The size field's text.
	 * @param {string} unit  'px' or 'rem'.
	 * @return {number} NaN when the text is not a number.
	 */
	function fixedSizeFor(value, unit) {
		var size = parseFloat(value);
		return unit === 'px' ? Math.floor(size) : size;
	}

	/**
	 * Check the values before saving.
	 *
	 * @param {Object} values  readEditForm() result.
	 * @param {Object} options {baseline: readEditForm() right after filling,
	 *                         unit: resolveEditFontSizeUnit()}. A field the
	 *                         author did not change is not checked against
	 *                         the axis format: a stored value the check
	 *                         rejects (the editor writes single quotes and
	 *                         exponents) must not block a rename. The same
	 *                         goes for the fixed size and letter spacing
	 *                         ranges (#542): a value stored before #387 can
	 *                         be outside them, and renders as the server
	 *                         would store it (no size, or held to 10em).
	 *                         grep: typostPSAdmin.grep, for the GREP checks.
	 * @return {{field: string, message: string}|null}
	 */
	function validateEditValues(values, options) {
		var opts = options || {};
		if (!values.name) {
			return { field: 'name', message: __('Enter a name for the style.', 'typost-paragraph-styles') };
		}
		if (values.sizeMode === 'fixed' && !(fixedSizeFor(values.fontSize, opts.unit) > 0)) {
			return { field: 'fontSize', message: __('Enter a size greater than 0.', 'typost-paragraph-styles') };
		}
		// The size as stateFromEditValues() sends it, held to the server's
		// rule (#542): above FONT_SIZE_MAX, or a number String() writes with
		// an exponent (1e-7), the server drops the size with no message
		var sizeUnchanged = opts.baseline && opts.baseline.sizeMode === values.sizeMode &&
			opts.baseline.fontSize === values.fontSize;
		if (values.sizeMode === 'fixed' && !sizeUnchanged &&
			!getUtils().isStorableFixedSize(String(fixedSizeFor(values.fontSize, opts.unit)))) {
			return { field: 'fontSize', message: __('Enter a size greater than 0 and up to 1000000.', 'typost-paragraph-styles') };
		}
		if (values.sizeMode === 'responsive' || values.sizeMode === 'fit') {
			var missing = ['fontSizeMin', 'fontSizePreferred', 'fontSizeMax'].filter(function(key) {
				return !(Math.round(values[key]) >= 1);
			});
			if (missing.length) {
				return { field: missing[0], message: __('Enter all three sizes, each greater than 0.', 'typost-paragraph-styles') };
			}
		}
		// Text a number field cannot read (#552): numberOf() and lengthOf()
		// read it as NaN, and a save would store 0 or none in its place. Only
		// the fields the size mode shows, in form order: a hidden field is
		// not saved (fitOwnValues() in fit mode; the fit maximum only in fit
		// mode), and an error could not focus it. The sizes above keep their
		// own messages for it.
		var numberFields = values.sizeMode === 'fit'
			? ['fitMaxSize', 'letterSpacing', 'lineHeight', 'initialHang'].concat(FIT_LENGTH_FIELDS)
			: ['letterSpacing', 'lineHeight', 'initialHang', 'wordSpacing'].concat(LENGTH_FIELDS);
		numberFields = numberFields.concat(['textStrokeWidth']);
		for (var n = 0; n < numberFields.length; n++) {
			if (typeof values[numberFields[n]] === 'number' && isNaN(values[numberFields[n]])) {
				return { field: numberFields[n], message: __('Enter a number.', 'typost-paragraph-styles') };
			}
		}
		// Letter spacing as stateFromEditValues() sends it (whole
		// thousandths of an em); outside the range the server changes it to
		// the limit with no message (#542)
		var spacingUnchanged = opts.baseline && opts.baseline.letterSpacing === values.letterSpacing;
		if (!spacingUnchanged && Math.abs(Math.round(values.letterSpacing) || 0) > getUtils().LETTER_SPACING_MAX) {
			return { field: 'letterSpacing', message: __('Enter a value from -10000 to 10000.', 'typost-paragraph-styles') };
		}
		// Indents and spacing (#199): zero or more (the first line indent can
		// be negative), up to the sanitizer's caps. A hidden field holds what
		// it held before fit mode: it is not saved, so it must not block Save,
		// and an error could not focus it.
		var lengthFields = values.sizeMode === 'fit' ? FIT_LENGTH_FIELDS : LENGTH_FIELDS;
		var lengthMax = getUtils().LENGTH_MAX;
		for (var i = 0; i < lengthFields.length; i++) {
			var key = lengthFields[i];
			var length = values[key] ? /^(-?[\d.e+-]+)(px|em)$/.exec(values[key]) : null;
			if (!length) {
				continue;
			}
			var amount = parseFloat(length[1]);
			if (amount < 0 && key !== 'firstLineIndent') {
				return { field: key, message: __('Enter 0 or more.', 'typost-paragraph-styles') };
			}
			if (Math.abs(amount) > lengthMax[length[2]]) {
				return { field: key, message: __('Enter a value up to 1000px or 50em.', 'typost-paragraph-styles') };
			}
		}
		// Hyphenation (#208), checked only while it is on and shown, like
		// the indents: a hidden field is not saved
		if (values.hyphens === 'auto' && values.sizeMode !== 'fit') {
			var hyphenUtils = getUtils();
			for (var h = 0; h < HYPHENATE_LIMIT_FIELDS.length; h++) {
				var limit = values[HYPHENATE_LIMIT_FIELDS[h]];
				if (limit !== '' && !(limit >= 1 && limit <= hyphenUtils.HYPHENATE_LIMIT_MAX && Math.floor(limit) === limit)) {
					return { field: HYPHENATE_LIMIT_FIELDS[h], message: fill(
						/* translators: %d: largest letter limit */
						__('Enter a whole number from 1 to %d, or leave it empty.', 'typost-paragraph-styles'), hyphenUtils.HYPHENATE_LIMIT_MAX) };
				}
			}
			if (values.hyphenateCharacter && !hyphenUtils.normalizeHyphenateCharacter(values.hyphenateCharacter)) {
				return { field: 'hyphenateCharacter', message: __('Enter up to 4 characters with no quotes, backslashes, angle brackets, braces or semicolons, or leave it empty.', 'typost-paragraph-styles') };
			}
		}
		// Text color and outline (#215)
		var colorChecks = [['textColor', 'textColorCustom'], ['textStrokeColor', 'textStrokeColorCustom']];
		for (var c = 0; c < colorChecks.length; c++) {
			if (values[colorChecks[c][0] + 'Mode'] === 'custom' && !values[colorChecks[c][0]]) {
				return { field: colorChecks[c][1], message: __('Enter a hex color, such as #c00 or #cc0000.', 'typost-paragraph-styles') };
			}
		}
		if (values.textStrokeWidth !== undefined && (values.textStrokeWidth < 0 || values.textStrokeWidth > 20)) {
			return { field: 'textStrokeWidth', message: __('Enter an outline width from 0 to 20.', 'typost-paragraph-styles') };
		}
		// The width and color as the generators read them: 0.004 rounds to no
		// outline, and #cc000000 draws nothing
		if (values.textColor === 'transparent' && !getUtils().hasOutlinePartner(values)) {
			return { field: 'textColor', message: __('Transparent text shows only its outline. Give the outline a width and a visible color of its own, or choose another text color.', 'typost-paragraph-styles') };
		}
		var axesUnchanged = opts.baseline && opts.baseline.fontVariationSettings === values.fontVariationSettings;
		if (values.fontVariationSettings && !axesUnchanged) {
			var bad = values.fontVariationSettings.split(',').some(function(pair) {
				return !AXIS_PAIR.test(pair.trim());
			});
			if (bad) {
				return { field: 'fontVariationSettings', message: __('Each axis setting needs a four-letter tag in quotes and a number, such as "wght" 650.', 'typost-paragraph-styles') };
			}
		}
		return validateGrepRules(values.grepRules, opts.grep) || validateNestedRules(values.nestedRules, opts.nested);
	}

	/**
	 * Turn form values into the editor state that buildPropertiesFromState()
	 * reads. The form reports initialHang, textCase, alignment, wordSpacing,
	 * textWrap and hyphenation, so its values win over the stored ones (0,
	 * Default, Normal and off included).
	 *
	 * @param {Object} values readEditForm() result.
	 * @param {string} unit   resolveEditFontSizeUnit(); px makes a fixed
	 *                        size whole (fixedSizeFor()).
	 * @return {Object}
	 */
	function stateFromEditValues(values, unit) {
		var mode = values.sizeMode;
		var fontSize = 'inherit';
		if (mode === 'fixed') {
			fontSize = String(fixedSizeFor(values.fontSize, unit));
		} else if (mode === 'responsive' || mode === 'fit') {
			fontSize = mode;
		}
		return {
			explicitFontId: values.fontId || 0,
			explicitFontWeight: values.fontWeight || '',
			explicitFontStyle: values.fontStyle || '',
			fontSize: fontSize,
			fontSizeMin: Math.round(values.fontSizeMin) || 0,
			fontSizePreferred: Math.round(values.fontSizePreferred) || 0,
			fontSizeMax: Math.round(values.fontSizeMax) || 0,
			fitMaxSize: Math.max(0, Math.round(values.fitMaxSize) || 0),
			letterSpacing: Math.round(values.letterSpacing) || 0,
			lineHeight: values.lineHeight > 0 ? values.lineHeight : 0,
			features: values.features || [],
			fontVariationSettings: values.fontVariationSettings || '',
			initialHang: values.initialHang,
			textCase: values.textCase || '',
			fakeSmallCaps: values.fakeSmallCaps !== false,
			alignment: values.alignment || '',
			alignLast: values.alignLast || '',
			wordSpacing: Math.round(values.wordSpacing) || 0,
			textWrap: values.textWrap || '',
			// Hyphenation (#208); undefined (no field) is carried from the
			// stored style by buildPropertiesForStyleSave()
			hyphens: values.hyphens,
			hyphenateLimitWord: values.hyphenateLimitWord,
			hyphenateLimitBefore: values.hyphenateLimitBefore,
			hyphenateLimitAfter: values.hyphenateLimitAfter,
			hyphenateCharacter: values.hyphenateCharacter,
			indentStart: values.indentStart || '',
			indentEnd: values.indentEnd || '',
			firstLineIndent: values.firstLineIndent || '',
			indentAfterSame: values.indentAfterSame === true,
			spaceBefore: values.spaceBefore || '',
			spaceAfter: values.spaceAfter || '',
			// Text color and outline (#215); undefined (no field) is carried
			// from the stored style by buildPropertiesForStyleSave()
			textColor: values.textColor,
			textStrokeWidth: values.textStrokeWidth,
			textStrokeColor: values.textStrokeColor,
			textStrokePosition: values.textStrokePosition
		};
	}

	function stableStringify(value) {
		if (Array.isArray(value)) {
			return '[' + value.map(stableStringify).join(',') + ']';
		}
		if (value && typeof value === 'object') {
			return '{' + Object.keys(value).sort().map(function(key) {
				return JSON.stringify(key) + ':' + stableStringify(value[key]);
			}).join(',') + '}';
		}
		return JSON.stringify(value);
	}

	/**
	 * The PATCH body for a save.
	 *
	 * Properties are built like Update Style in the editor
	 * (buildPropertiesForStyleSave with isUpdate), so fontSizeUnit is kept
	 * or taken from the site setting by the same rule. They are sent only
	 * when they differ from what the untouched form builds: PATCH replaces
	 * the whole set, and a rename must not rewrite properties the form
	 * cannot represent.
	 *
	 * Based On (#200): basedOn is sent when the select changed, and the
	 * server rebases the style (a first parent and None keep the look; a
	 * move to another parent keeps the style's own overrides). Changed
	 * properties are sent relative to the style's current parent, as
	 * overrides of it (computeStyleOverrides) or the whole look when it has
	 * none, so the rebase treats a save with edits like one without. The
	 * compare with the untouched form runs on the whole look, before the
	 * overrides are taken.
	 *
	 * @param {Object} values         readEditForm() now.
	 * @param {Object} baselineValues readEditForm() right after filling.
	 * @param {Object} style          The style (client shape).
	 * @param {string} newUnit        typostPSAdmin.newFontSizeUnit.
	 * @param {Array}  [styles]       Every style (client shape), to find the parent.
	 * @return {{name: string, basedOn?: number, properties?: Object, grepRules?: Array}}
	 */
	function buildEditPayload(values, baselineValues, style, newUnit, styles) {
		var utils = getUtils();
		var base = (style && style.properties) || {};
		var unit = resolveEditFontSizeUnit(base, newUnit);
		var payload = { name: values.name };

		var currentParent = style && style.basedOn ? parseInt(style.basedOn, 10) || 0 : 0;
		var parent = null;
		(Array.isArray(styles) ? styles : []).forEach(function(candidate) {
			if (currentParent && candidate && parseInt(candidate.id, 10) === currentParent) {
				parent = candidate;
			}
		});
		var parentProps = parent ? utils.resolveStyleProperties(parent, styles) : null;

		var properties = utils.buildPropertiesForStyleSave(stateFromEditValues(fitOwnValues(values, parentProps), unit), base, true, newUnit);
		var baseline = baselineValues
			? utils.buildPropertiesForStyleSave(stateFromEditValues(fitOwnValues(baselineValues, parentProps), unit), base, true, newUnit)
			: null;

		var parentId = values.basedOn !== undefined ? (parseInt(values.basedOn, 10) || 0) : currentParent;
		if (parentId !== currentParent) {
			payload.basedOn = parentId;
		}

		// GREP rules (#196) only when the list changed: a save that sends
		// none leaves the stored rules alone
		if (Array.isArray(values.grepRules)) {
			var baselineRules = baselineValues && Array.isArray(baselineValues.grepRules) ? baselineValues.grepRules : null;
			var rules = values.grepRules.map(normalizeGrepRule);
			if (!baselineRules || stableStringify(rules) !== stableStringify(baselineRules.map(normalizeGrepRule))) {
				payload.grepRules = rules;
			}
		}
		// Nested rules (#195), the same way
		if (Array.isArray(values.nestedRules)) {
			var baselineNested = baselineValues && Array.isArray(baselineValues.nestedRules) ? baselineValues.nestedRules : null;
			var nestedRules = values.nestedRules.map(normalizeNestedRule);
			if (!baselineNested || stableStringify(nestedRules) !== stableStringify(baselineNested.map(normalizeNestedRule))) {
				payload.nestedRules = nestedRules;
			}
		}

		if (!baseline || stableStringify(properties) !== stableStringify(baseline)) {
			// Relative to the current parent: the server applies a Based On
			// change itself (rebase_properties()), so a save with edits and a
			// save without them follow the same rule
			payload.properties = parentProps
				? utils.computeStyleOverrides(properties, parentProps)
				: properties;
		}
		return payload;
	}

	/**
	 * Form values without the settings fit to width hides (PR #329 review).
	 *
	 * In fit mode the form hides alignment, the last line, word spacing,
	 * line breaking and hyphenation (#208), and the CSS writes none of them, but their fields keep
	 * whatever they held. A fit style sets none of them itself: with no
	 * parent they are dropped, and a style based on another takes the
	 * parent's values, so the save stores no override (an empty value would
	 * unset the parent's value, and it would come back as "None" when the
	 * style leaves fit mode).
	 *
	 * @param {Object}  values      readEditForm() result.
	 * @param {?Object} parentProps The parent's resolved properties, or null.
	 * @return {Object} The values, a copy when in fit mode.
	 */
	function fitOwnValues(values, parentProps) {
		if (!values || values.sizeMode !== 'fit') {
			return values;
		}
		var p = parentProps || {};
		return Object.assign({}, values, {
			alignment: p.alignment || '',
			alignLast: p.alignLast || '',
			wordSpacing: p.wordSpacing || 0,
			textWrap: p.textWrap || '',
			// Hyphenation (#208), as a group
			hyphens: values.hyphens === undefined ? undefined : (p.hyphens === 'auto' ? 'auto' : ''),
			hyphenateLimitWord: p.hyphenateLimitWord || 0,
			hyphenateLimitBefore: p.hyphenateLimitBefore || 0,
			hyphenateLimitAfter: p.hyphenateLimitAfter || 0,
			hyphenateCharacter: p.hyphenateCharacter || '',
			// Indents (#199); space before and after stay, fit uses them
			indentStart: p.indentStart || '',
			indentEnd: p.indentEnd || '',
			firstLineIndent: p.firstLineIndent || '',
			indentAfterSame: p.indentAfterSame === true
		});
	}

	/**
	 * Whether the edit form holds a change that a save would store (#300).
	 * Reset to Base saves no overrides and closes the form, so it asks a
	 * different question when this is true. Properties are compared the way
	 * buildEditPayload() compares them (built, against the untouched form),
	 * so a change typed and then undone counts as none; the name counts too,
	 * because the reset drops a typed name with the form.
	 *
	 * @param {Object}  values         readEditForm() now.
	 * @param {?Object} baselineValues readEditForm() when the form opened;
	 *                                 none counts as a change.
	 * @param {Object}  style          The style (client shape).
	 * @param {string}  newUnit        Site setting for new content.
	 * @param {Array}   [styles]       All styles (client shape).
	 * @return {boolean}
	 */
	function hasUnsavedEditChanges(values, baselineValues, style, newUnit, styles) {
		if (!baselineValues) {
			return true;
		}
		var payload = buildEditPayload(values, baselineValues, style, newUnit, styles);
		return payload.properties !== undefined
			|| payload.basedOn !== undefined
			|| payload.grepRules !== undefined
			|| payload.nestedRules !== undefined
			|| values.name !== baselineValues.name;
	}

	/**
	 * Swap the cards that an admin-card response renders: the saved
	 * style's and those of the styles based on it (#200).
	 *
	 * @param {Element} list #typost-ps-styles-list
	 * @param {Object}  data admin-card response.
	 * @param {number|string} styleId The saved style.
	 */
	function replaceRelatedCards(list, data, styleId) {
		if (!list || !data) {
			return;
		}
		var cardFor = function(id) {
			var cards = list.querySelectorAll('.typost-ps-style-card');
			for (var i = 0; i < cards.length; i++) {
				if (String(cards[i].getAttribute('data-style-id')) === String(id)) {
					return cards[i];
				}
			}
			return null;
		};
		replaceCardParts(cardFor(styleId), data);
		(Array.isArray(data.related) ? data.related : []).forEach(function(related) {
			replaceCardParts(cardFor(related.id), related);
		});
	}

	/**
	 * Hide the form's error and remove the marks showFormError() added.
	 *
	 * @param {Element} form
	 */
	function clearFormError(form) {
		var box = form.querySelector('.typost-ps-edit-error');
		var boxId = box ? box.id : '';
		Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function(input) {
			input.removeAttribute('aria-invalid');
			var refs = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(function(ref) {
				return ref && ref !== boxId;
			});
			if (refs.length) {
				input.setAttribute('aria-describedby', refs.join(' '));
			} else {
				input.removeAttribute('aria-describedby');
			}
		});
		if (box) {
			box.hidden = true;
			box.textContent = '';
		}
	}

	/**
	 * Show an error in the form. A field error marks the field invalid, adds
	 * the message to its description (so it is read with the field when
	 * focus lands there) and focuses it. An error with no field (the server
	 * refused the save) focuses Save, not a field that is not the cause.
	 *
	 * @param {Element} form
	 * @param {{field: ?string, message: string}} error
	 */
	function showFormError(form, error) {
		clearFormError(form);
		var box = form.querySelector('.typost-ps-edit-error');
		if (box) {
			// Shown before it is filled, so the alert's text change is announced
			box.hidden = false;
			box.textContent = error.message;
		}
		var input = error.field ? field(form, error.field) : null;
		if (input) {
			input.setAttribute('aria-invalid', 'true');
			if (box && box.id) {
				var refs = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
				refs.push(box.id);
				input.setAttribute('aria-describedby', refs.join(' '));
			}
			input.focus();
			return;
		}
		var save = form.querySelector('.typost-ps-save-edit-btn');
		if (save) {
			save.focus();
		}
	}

	/**
	 * Swap a card's details and preview for freshly rendered ones.
	 *
	 * @param {Element} card
	 * @param {Object}  data admin-card response ({details, preview}).
	 */
	function replaceCardParts(card, data) {
		if (!card || !data) {
			return;
		}
		var details = card.querySelector('.typost-ps-style-card-details');
		if (details && typeof data.details === 'string' && data.details) {
			details.outerHTML = data.details;
		}
		var preview = card.querySelector('.typost-ps-preview');
		if (preview && typeof data.preview === 'string' && data.preview) {
			preview.outerHTML = data.preview;
		}
	}

	/**
	 * Replace the style CSS the page printed for the previews. WordPress
	 * prints wp_add_inline_style() text as <style id="{handle}-inline-css">;
	 * replacing it (not appending a rule) drops a property the save removed.
	 *
	 * @param {Document} doc
	 * @param {string}   css
	 * @return {Element|null}
	 */
	function replaceStyleCss(doc, css) {
		if (typeof css !== 'string') {
			return null;
		}
		var id = 'typost-paragraph-styles-admin-inline-css';
		var el = doc.getElementById(id);
		if (!el) {
			el = doc.createElement('style');
			el.id = id;
			doc.head.appendChild(el);
		}
		el.textContent = css;
		return el;
	}

	// -------------------------------------------------------------------------
	// GREP styles (#196)
	// -------------------------------------------------------------------------

	var GREP_CUSTOM = 'custom';
	var grepRowCount = 0;

	/**
	 * Replace %d / %s in a translated string (wp.i18n.sprintf is not there
	 * under Jest).
	 */
	function fill(text, value) {
		return String(text).replace(/%[ds]/, function() { return String(value); });
	}

	/**
	 * The GREP settings of the page (typostPSAdmin.grep), with defaults.
	 *
	 * @param {Object} [grep]
	 * @return {{supported: boolean, canWriteCustom: boolean, maxRules: number, maxLength: number, patterns: Array}}
	 */
	function grepSettings(grep) {
		var g = grep || {};
		return {
			supported: !!g.supported,
			canWriteCustom: !!g.canWriteCustom,
			maxRules: parseInt(g.maxRules, 10) || 20,
			maxLength: parseInt(g.maxLength, 10) || 200,
			patterns: Array.isArray(g.patterns) ? g.patterns : []
		};
	}

	/**
	 * A rule as stored and compared: pattern, numeric style id, and the
	 * expression for a custom pattern only.
	 *
	 * @param {Object} rule
	 * @return {Object}
	 */
	function normalizeGrepRule(rule) {
		var r = rule || {};
		var out = {
			pattern: typeof r.pattern === 'string' ? r.pattern : '',
			styleId: parseInt(r.styleId, 10) || 0
		};
		if (out.pattern === GREP_CUSTOM) {
			out.regex = typeof r.regex === 'string' ? r.regex : '';
		}
		return out;
	}

	function makeEl(doc, tag, attrs, text) {
		var el = doc.createElement(tag);
		Object.keys(attrs || {}).forEach(function(name) {
			if (name === 'className') {
				el.className = attrs[name];
			} else {
				el.setAttribute(name, attrs[name]);
			}
		});
		if (text !== undefined) {
			el.textContent = text;
		}
		return el;
	}

	/**
	 * Build one rule's row: pattern select, the custom expression field,
	 * the style select, and Move up / Move down / Remove buttons.
	 *
	 * @param {Document} doc
	 * @param {Object}   rule     Stored rule (or a new one).
	 * @param {Object}   ctx      {ownId, styles, settings: grepSettings()}.
	 * @return {Element} li, holding the named group (a role on the li itself
	 *                   would remove its list item semantics)
	 */
	function buildGrepRow(doc, rule, ctx) {
		var settings = ctx.settings;
		var r = normalizeGrepRule(rule);
		var uid = 'typost-ps-grep-' + ctx.ownId + '-' + (++grepRowCount);
		var row = makeEl(doc, 'li', { className: 'typost-ps-grep-rule' });
		var group = makeEl(doc, 'div', { role: 'group' });
		row.appendChild(group);

		var fields = makeEl(doc, 'div', { className: 'typost-ps-edit-row' });

		// Pattern
		var patternField = makeEl(doc, 'p', { className: 'typost-ps-edit-field' });
		patternField.appendChild(makeEl(doc, 'label', { 'for': uid + '-pattern' }, __('Pattern', 'typost-paragraph-styles')));
		var patternSelect = makeEl(doc, 'select', { id: uid + '-pattern', 'data-grep': 'pattern' });
		settings.patterns.forEach(function(option) {
			// A custom pattern is offered to administrators, and kept in a
			// row that already has one
			if (option.value === GREP_CUSTOM && !settings.canWriteCustom && r.pattern !== GREP_CUSTOM) {
				return;
			}
			patternSelect.appendChild(makeEl(doc, 'option', { value: option.value }, option.label));
		});
		patternSelect.value = r.pattern || (settings.patterns[0] ? settings.patterns[0].value : '');
		patternField.appendChild(patternSelect);
		fields.appendChild(patternField);

		// Custom expression
		var regexField = makeEl(doc, 'p', { className: 'typost-ps-edit-field typost-ps-grep-regex', 'data-grep-regex-field': '' });
		regexField.appendChild(makeEl(doc, 'label', { 'for': uid + '-regex' }, __('Regular expression', 'typost-paragraph-styles')));
		var regexInput = makeEl(doc, 'input', {
			type: 'text',
			id: uid + '-regex',
			'data-grep': 'regex',
			spellcheck: 'false',
			autocomplete: 'off',
			maxlength: String(settings.maxLength),
			'aria-describedby': uid + '-regex-help'
		});
		regexInput.value = r.regex || '';
		regexField.appendChild(regexInput);
		var help = settings.canWriteCustom
			? __('JavaScript-style syntax without slashes or flags, for example \\b[A-Z]{2,}\\b. Matching is case-sensitive.', 'typost-paragraph-styles')
			: __('Only administrators can change a custom pattern.', 'typost-paragraph-styles');
		regexField.appendChild(makeEl(doc, 'span', { className: 'typost-ps-edit-help', id: uid + '-regex-help' }, help));
		if (!settings.canWriteCustom) {
			regexInput.readOnly = true;
		}
		fields.appendChild(regexField);

		// Style
		var styleField = makeEl(doc, 'p', { className: 'typost-ps-edit-field' });
		styleField.appendChild(makeEl(doc, 'label', { 'for': uid + '-style' }, __('Apply style', 'typost-paragraph-styles')));
		var styleSelect = makeEl(doc, 'select', { id: uid + '-style', 'data-grep': 'styleId' });
		styleSelect.appendChild(makeEl(doc, 'option', { value: '0' }, __('Choose a style', 'typost-paragraph-styles')));
		var found = false;
		(Array.isArray(ctx.styles) ? ctx.styles : []).forEach(function(candidate) {
			var id = parseInt(candidate && candidate.id, 10) || 0;
			if (!id || id === ctx.ownId) {
				return;
			}
			if (id === r.styleId) {
				found = true;
			}
			styleSelect.appendChild(makeEl(doc, 'option', { value: String(id) }, candidate.name || String(id)));
		});
		if (r.styleId && !found) {
			styleSelect.appendChild(makeEl(doc, 'option', { value: String(r.styleId) }, __('A deleted style', 'typost-paragraph-styles')));
		}
		styleSelect.value = String(r.styleId || 0);
		styleField.appendChild(styleSelect);
		fields.appendChild(styleField);

		group.appendChild(fields);

		var actions = makeEl(doc, 'p', { className: 'typost-ps-grep-actions' });
		actions.appendChild(makeEl(doc, 'button', { type: 'button', className: 'button typost-ps-grep-up' }, __('Move up', 'typost-paragraph-styles')));
		actions.appendChild(makeEl(doc, 'button', { type: 'button', className: 'button typost-ps-grep-down' }, __('Move down', 'typost-paragraph-styles')));
		actions.appendChild(makeEl(doc, 'button', { type: 'button', className: 'button-link button-link-delete typost-ps-grep-remove' }, __('Remove', 'typost-paragraph-styles')));
		group.appendChild(actions);

		updateGrepRow(row);
		return row;
	}

	/**
	 * Show the expression field only for a custom pattern.
	 *
	 * @param {Element} row
	 */
	function updateGrepRow(row) {
		var select = row.querySelector('[data-grep="pattern"]');
		var regexField = row.querySelector('[data-grep-regex-field]');
		if (regexField) {
			regexField.hidden = !select || select.value !== GREP_CUSTOM;
		}
	}

	function grepRows(form) {
		var list = form.querySelector('[data-grep-rules]');
		return list ? Array.prototype.slice.call(list.children) : [];
	}

	/**
	 * Number the rows after a change: each row's group name, its buttons'
	 * names, the data-field names errors point at, which ends of the list
	 * cannot move further, the empty note and the Add button's limit.
	 *
	 * @param {Element} form
	 * @param {Object}  [grep] typostPSAdmin.grep
	 */
	function renumberGrepRows(form, grep) {
		var rows = grepRows(form);
		var settings = grepSettings(grep);
		rows.forEach(function(row, index) {
			var n = index + 1;
			/* translators: %d: rule number */
			row.querySelector('[role="group"]').setAttribute('aria-label', fill(__('GREP rule %d', 'typost-paragraph-styles'), n));
			['pattern', 'regex', 'styleId'].forEach(function(name) {
				var input = row.querySelector('[data-grep="' + name + '"]');
				if (input) {
					input.setAttribute('data-field', 'grep-' + index + '-' + name);
				}
			});
			var up = row.querySelector('.typost-ps-grep-up');
			var down = row.querySelector('.typost-ps-grep-down');
			var remove = row.querySelector('.typost-ps-grep-remove');
			if (up) {
				/* translators: %d: rule number */
				up.setAttribute('aria-label', fill(__('Move rule %d up', 'typost-paragraph-styles'), n));
				up.disabled = index === 0;
			}
			if (down) {
				/* translators: %d: rule number */
				down.setAttribute('aria-label', fill(__('Move rule %d down', 'typost-paragraph-styles'), n));
				down.disabled = index === rows.length - 1;
			}
			if (remove) {
				/* translators: %d: rule number */
				remove.setAttribute('aria-label', fill(__('Remove rule %d', 'typost-paragraph-styles'), n));
			}
		});
		var empty = form.querySelector('[data-grep-empty]');
		if (empty) {
			empty.hidden = rows.length > 0;
		}
		var add = form.querySelector('.typost-ps-grep-add');
		if (add) {
			add.disabled = rows.length >= settings.maxRules;
		}
	}

	/**
	 * Fill the GREP list from the style's rules.
	 *
	 * @param {Element} form
	 * @param {Object}  style  The style (client shape).
	 * @param {Array}   styles Every style, for the style selects.
	 * @param {Object}  [grep] typostPSAdmin.grep
	 */
	function fillGrepRules(form, style, styles, grep) {
		var list = form.querySelector('[data-grep-rules]');
		if (!list) {
			return;
		}
		while (list.firstChild) {
			list.removeChild(list.firstChild);
		}
		var ctx = { ownId: parseInt(style && style.id, 10) || 0, styles: styles, settings: grepSettings(grep) };
		(style && Array.isArray(style.grepRules) ? style.grepRules : []).forEach(function(rule) {
			list.appendChild(buildGrepRow(form.ownerDocument, rule, ctx));
		});
		renumberGrepRows(form, grep);
	}

	/**
	 * Add a rule row at the end, for the Add button.
	 *
	 * @param {Element} form
	 * @param {Object}  style
	 * @param {Array}   styles
	 * @param {Object}  [grep]
	 * @return {Element|null} The new row, null at the limit.
	 */
	function addGrepRule(form, style, styles, grep) {
		var list = form.querySelector('[data-grep-rules]');
		var settings = grepSettings(grep);
		if (!list || list.children.length >= settings.maxRules) {
			return null;
		}
		var first = settings.patterns[0] ? settings.patterns[0].value : '';
		var row = buildGrepRow(form.ownerDocument, { pattern: first, styleId: 0 }, {
			ownId: parseInt(style && style.id, 10) || 0,
			styles: styles,
			settings: settings
		});
		list.appendChild(row);
		renumberGrepRows(form, grep);
		return row;
	}

	/**
	 * Move a row up (-1) or down (+1). Returns the control to focus: the
	 * same button, or the other move button when the row reached an end
	 * and the used one is now disabled.
	 *
	 * @param {Element} form
	 * @param {Element} row
	 * @param {number}  direction -1 or 1.
	 * @param {Object}  [grep]
	 * @return {Element|null}
	 */
	function moveGrepRule(form, row, direction, grep) {
		var list = row.parentNode;
		if (direction < 0 && row.previousElementSibling) {
			list.insertBefore(row, row.previousElementSibling);
		} else if (direction > 0 && row.nextElementSibling) {
			list.insertBefore(row.nextElementSibling, row);
		}
		renumberGrepRows(form, grep);
		var used = row.querySelector(direction < 0 ? '.typost-ps-grep-up' : '.typost-ps-grep-down');
		var other = row.querySelector(direction < 0 ? '.typost-ps-grep-down' : '.typost-ps-grep-up');
		if (used && !used.disabled) {
			return used;
		}
		return other && !other.disabled ? other : row.querySelector('[data-grep="pattern"]');
	}

	/**
	 * Remove a row. Returns the control to focus: the next row's pattern,
	 * else the previous row's, else the Add button.
	 *
	 * @param {Element} form
	 * @param {Element} row
	 * @param {Object}  [grep]
	 * @return {Element|null}
	 */
	function removeGrepRule(form, row, grep) {
		var next = row.nextElementSibling || row.previousElementSibling;
		row.parentNode.removeChild(row);
		renumberGrepRows(form, grep);
		return next ? next.querySelector('[data-grep="pattern"]') : form.querySelector('.typost-ps-grep-add');
	}

	/**
	 * The rules in the form, in order; null when the form has no GREP list
	 * (WordPress before 6.9), so a save leaves the stored rules alone.
	 *
	 * @param {Element} form
	 * @return {Array|null}
	 */
	function readGrepRules(form) {
		if (!form.querySelector('[data-grep-rules]')) {
			return null;
		}
		return grepRows(form).map(function(row) {
			var pattern = row.querySelector('[data-grep="pattern"]');
			var regex = row.querySelector('[data-grep="regex"]');
			var styleId = row.querySelector('[data-grep="styleId"]');
			return normalizeGrepRule({
				pattern: pattern ? pattern.value : '',
				regex: regex ? regex.value : '',
				styleId: styleId ? styleId.value : 0
			});
		});
	}

	/**
	 * The first problem in the GREP rules, as a form error, or null.
	 * The server checks the same and more (the PHP side of a custom
	 * pattern, and the match limits); this adds the browser's own check,
	 * so a pattern must compile in both engines.
	 *
	 * @param {Array|null} rules readGrepRules()
	 * @param {Object}     [grep] typostPSAdmin.grep
	 * @return {{field: string, message: string}|null}
	 */
	function validateGrepRules(rules, grep) {
		var settings = grepSettings(grep);
		if (!Array.isArray(rules)) {
			return null;
		}
		for (var i = 0; i < rules.length; i++) {
			var rule = rules[i];
			if (!rule.pattern) {
				return { field: 'grep-' + i + '-pattern', message: __('Choose a pattern for each GREP rule.', 'typost-paragraph-styles') };
			}
			if (rule.pattern === GREP_CUSTOM) {
				if (!rule.regex) {
					return { field: 'grep-' + i + '-regex', message: __('Enter a pattern.', 'typost-paragraph-styles') };
				}
				if (Array.from(rule.regex).length > settings.maxLength) {
					/* translators: %d: the most characters a pattern can have */
					return { field: 'grep-' + i + '-regex', message: fill(__('The pattern is too long. Use %d characters or fewer.', 'typost-paragraph-styles'), settings.maxLength) };
				}
				try {
					new RegExp(rule.regex, 'u'); // eslint-disable-line no-new
				} catch (e) {
					/* translators: %s: the browser's error message (often in English) */
					return { field: 'grep-' + i + '-regex', message: fill(__('The pattern is not valid in the browser: %s', 'typost-paragraph-styles'), e && e.message ? e.message : '') };
				}
			}
			if (!rule.styleId) {
				return { field: 'grep-' + i + '-styleId', message: __('Choose a style for each GREP rule.', 'typost-paragraph-styles') };
			}
		}
		return null;
	}

	/**
	 * The form field a server error about a GREP rule points at.
	 *
	 * @param {Object} response {field: 'grepRules', ruleIndex, ruleField}
	 * @return {?string}
	 */
	function grepErrorField(response) {
		if (!response || response.field !== 'grepRules') {
			return null;
		}
		var index = parseInt(response.ruleIndex, 10);
		if (!(index >= 0)) {
			return null;
		}
		var name = ['pattern', 'regex', 'styleId'].indexOf(response.ruleField) !== -1 ? response.ruleField : 'pattern';
		return 'grep-' + index + '-' + name;
	}


	// -------------------------------------------------------------------------
	// Nested styles (#195)
	// -------------------------------------------------------------------------

	var NESTED_UNITS_WITH_END = ['words', 'marker'];
	var NESTED_FIELDS = ['styleId', 'end', 'count', 'unit', 'marker'];
	var nestedRowCount = 0;

	/**
	 * The nested rule settings of the page (typostPSAdmin.nested), with
	 * defaults.
	 *
	 * @param {Object} [nested]
	 * @return {{supported: boolean, maxRules: number, maxCount: number, units: Array, ends: Array}}
	 */
	function nestedSettings(nested) {
		var n = nested || {};
		return {
			supported: !!n.supported,
			maxRules: parseInt(n.maxRules, 10) || 10,
			maxCount: parseInt(n.maxCount, 10) || 100,
			units: Array.isArray(n.units) ? n.units : [],
			ends: Array.isArray(n.ends) ? n.ends : []
		};
	}

	/**
	 * A rule as Typost_PS_Nested::sanitize_rules() stores it. A count that
	 * is not a whole number stays as the text typed, so the check can name
	 * it.
	 *
	 * @param {Object} rule
	 * @return {Object}
	 */
	function normalizeNestedRule(rule) {
		var r = rule || {};
		var out = {
			styleId: parseInt(r.styleId, 10) || 0,
			unit: typeof r.unit === 'string' ? r.unit : ''
		};
		if (out.unit === 'line') {
			return out;
		}
		var count = typeof r.count === 'number' ? r.count : String(r.count === undefined || r.count === null ? '' : r.count).trim();
		out.count = typeof count === 'string' && /^\d+$/.test(count) ? parseInt(count, 10) : count;
		if (out.unit === 'marker') {
			out.marker = typeof r.marker === 'string' ? r.marker : '';
		}
		if (NESTED_UNITS_WITH_END.indexOf(out.unit) !== -1) {
			out.end = r.end === 'upto' ? 'upto' : 'through';
		}
		return out;
	}

	/**
	 * Whether a string can be one user-perceived character. Only Intl.Segmenter
	 * can tell. A browser without it says yes and the server decides: counting
	 * code points would refuse a flag or a family emoji, also on a style that
	 * already has one.
	 *
	 * @param {string} text
	 * @return {boolean}
	 */
	function canBeOneCharacter(text) {
		if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
			return true;
		}
		var it = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)[Symbol.iterator]();
		return !it.next().done && it.next().done;
	}

	/**
	 * A string's length in UTF-8 bytes, which is what the server's marker limit
	 * counts (Typost_PS_Nested::MAX_MARKER_BYTES).
	 *
	 * @param {string} text
	 * @return {number}
	 */
	function utf8ByteLength(text) {
		return Array.from(text).reduce(function(total, ch) {
			var code = ch.codePointAt(0);
			return total + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4);
		}, 0);
	}

	function selectWith(doc, attrs, options, value) {
		var select = makeEl(doc, 'select', attrs);
		options.forEach(function(option) {
			select.appendChild(makeEl(doc, 'option', { value: option.value }, option.label));
		});
		select.value = value;
		return select;
	}

	/**
	 * Build one rule's row, in the order the rule reads: Apply style,
	 * Through / Up to, Count, Unit, Character; then Move up / Move down /
	 * Remove.
	 *
	 * @param {Document} doc
	 * @param {Object}   rule Stored rule (or a new one).
	 * @param {Object}   ctx  {ownId, styles, settings: nestedSettings()}.
	 * @return {Element}
	 */
	function buildNestedRow(doc, rule, ctx) {
		var settings = ctx.settings;
		var r = normalizeNestedRule(rule);
		var uid = 'typost-ps-nested-' + ctx.ownId + '-' + (++nestedRowCount);
		var row = makeEl(doc, 'li', { className: 'typost-ps-nested-rule' });
		var group = makeEl(doc, 'div', { role: 'group' });
		row.appendChild(group);
		var fields = makeEl(doc, 'div', { className: 'typost-ps-edit-row' });

		function addField(name, label, control, extraClass) {
			var p = makeEl(doc, 'p', { className: 'typost-ps-edit-field' + (extraClass ? ' ' + extraClass : ''), 'data-nested-field': name });
			p.appendChild(makeEl(doc, 'label', { 'for': control.id }, label));
			p.appendChild(control);
			fields.appendChild(p);
			return p;
		}

		// Style
		var styleSelect = makeEl(doc, 'select', { id: uid + '-style', 'data-nested': 'styleId' });
		styleSelect.appendChild(makeEl(doc, 'option', { value: '0' }, __('Choose a style', 'typost-paragraph-styles')));
		var found = false;
		(Array.isArray(ctx.styles) ? ctx.styles : []).forEach(function(candidate) {
			var id = parseInt(candidate && candidate.id, 10) || 0;
			if (!id || id === ctx.ownId) {
				return;
			}
			if (id === r.styleId) {
				found = true;
			}
			styleSelect.appendChild(makeEl(doc, 'option', { value: String(id) }, candidate.name || String(id)));
		});
		if (r.styleId && !found) {
			styleSelect.appendChild(makeEl(doc, 'option', { value: String(r.styleId) }, __('A deleted style', 'typost-paragraph-styles')));
		}
		styleSelect.value = String(r.styleId || 0);
		addField('styleId', __('Apply style', 'typost-paragraph-styles'), styleSelect);

		addField('end', __('Ends', 'typost-paragraph-styles'),
			selectWith(doc, { id: uid + '-end', 'data-nested': 'end' }, settings.ends, r.end || 'through'));

		var countInput = makeEl(doc, 'input', {
			type: 'number',
			id: uid + '-count',
			'data-nested': 'count',
			min: '1',
			max: String(settings.maxCount),
			step: '1',
			inputmode: 'numeric'
		});
		countInput.value = r.count !== undefined && r.count !== '' ? String(r.count) : '1';
		addField('count', __('Count', 'typost-paragraph-styles'), countInput, 'typost-ps-nested-count');

		addField('unit', __('Unit', 'typost-paragraph-styles'),
			selectWith(doc, { id: uid + '-unit', 'data-nested': 'unit' }, settings.units, r.unit || (settings.units[0] ? settings.units[0].value : '')));

		var markerInput = makeEl(doc, 'input', {
			type: 'text',
			id: uid + '-marker',
			'data-nested': 'marker',
			autocomplete: 'off',
			spellcheck: 'false',
			// UTF-16 units, not characters: a family emoji is one character and
			// 11 units. Cutting it would save another character without an
			// error. The server's limit is Typost_PS_Nested::MAX_MARKER_BYTES.
			maxlength: '32',
			'aria-describedby': uid + '-marker-help'
		});
		markerInput.value = r.marker || '';
		var markerField = addField('marker', __('Character', 'typost-paragraph-styles'), markerInput, 'typost-ps-nested-marker');
		markerField.appendChild(makeEl(doc, 'span', { className: 'typost-ps-edit-help', id: uid + '-marker-help' },
			__('One character, such as : or —. Matching is case-sensitive.', 'typost-paragraph-styles')));

		group.appendChild(fields);

		var actions = makeEl(doc, 'p', { className: 'typost-ps-grep-actions typost-ps-nested-actions' });
		actions.appendChild(makeEl(doc, 'button', { type: 'button', className: 'button typost-ps-nested-up' }, __('Move up', 'typost-paragraph-styles')));
		actions.appendChild(makeEl(doc, 'button', { type: 'button', className: 'button typost-ps-nested-down' }, __('Move down', 'typost-paragraph-styles')));
		actions.appendChild(makeEl(doc, 'button', { type: 'button', className: 'button-link button-link-delete typost-ps-nested-remove' }, __('Remove', 'typost-paragraph-styles')));
		group.appendChild(actions);

		updateNestedRow(row);
		return row;
	}

	/**
	 * Show the fields the unit uses: Through / Up to for words and a typed
	 * character, a count for every unit but First line, the character for
	 * a typed character.
	 *
	 * @param {Element} row
	 */
	function updateNestedRow(row) {
		var unitSelect = row.querySelector('[data-nested="unit"]');
		var unit = unitSelect ? unitSelect.value : '';
		var show = {
			end: NESTED_UNITS_WITH_END.indexOf(unit) !== -1,
			count: unit !== 'line',
			marker: unit === 'marker'
		};
		Object.keys(show).forEach(function(name) {
			var p = row.querySelector('[data-nested-field="' + name + '"]');
			if (p) {
				p.hidden = !show[name];
			}
		});
	}

	function nestedRows(form) {
		var list = form.querySelector('[data-nested-rules]');
		return list ? Array.prototype.slice.call(list.children) : [];
	}

	/**
	 * Number the rows after a change (see renumberGrepRows()).
	 *
	 * @param {Element} form
	 * @param {Object}  [nested] typostPSAdmin.nested
	 */
	function renumberNestedRows(form, nested) {
		var rows = nestedRows(form);
		var settings = nestedSettings(nested);
		rows.forEach(function(row, index) {
			var n = index + 1;
			/* translators: %d: rule number */
			row.querySelector('[role="group"]').setAttribute('aria-label', fill(__('Nested rule %d', 'typost-paragraph-styles'), n));
			NESTED_FIELDS.forEach(function(name) {
				var input = row.querySelector('[data-nested="' + name + '"]');
				if (input) {
					input.setAttribute('data-field', 'nested-' + index + '-' + name);
				}
			});
			var up = row.querySelector('.typost-ps-nested-up');
			var down = row.querySelector('.typost-ps-nested-down');
			var remove = row.querySelector('.typost-ps-nested-remove');
			if (up) {
				/* translators: %d: rule number */
				up.setAttribute('aria-label', fill(__('Move nested rule %d up', 'typost-paragraph-styles'), n));
				up.disabled = index === 0;
			}
			if (down) {
				/* translators: %d: rule number */
				down.setAttribute('aria-label', fill(__('Move nested rule %d down', 'typost-paragraph-styles'), n));
				down.disabled = index === rows.length - 1;
			}
			if (remove) {
				/* translators: %d: rule number */
				remove.setAttribute('aria-label', fill(__('Remove nested rule %d', 'typost-paragraph-styles'), n));
			}
		});
		var empty = form.querySelector('[data-nested-empty]');
		if (empty) {
			empty.hidden = rows.length > 0;
		}
		var add = form.querySelector('.typost-ps-nested-add');
		if (add) {
			add.disabled = rows.length >= settings.maxRules;
		}
	}

	/**
	 * Fill the nested list from the style's rules.
	 *
	 * @param {Element} form
	 * @param {Object}  style
	 * @param {Array}   styles
	 * @param {Object}  [nested] typostPSAdmin.nested
	 */
	function fillNestedRules(form, style, styles, nested) {
		var list = form.querySelector('[data-nested-rules]');
		if (!list) {
			return;
		}
		while (list.firstChild) {
			list.removeChild(list.firstChild);
		}
		var ctx = { ownId: parseInt(style && style.id, 10) || 0, styles: styles, settings: nestedSettings(nested) };
		(style && Array.isArray(style.nestedRules) ? style.nestedRules : []).forEach(function(rule) {
			list.appendChild(buildNestedRow(form.ownerDocument, rule, ctx));
		});
		renumberNestedRows(form, nested);
	}

	/**
	 * Add a rule row at the end (3 words, through, no style yet), for the
	 * Add button.
	 *
	 * @return {Element|null} The new row, null at the limit.
	 */
	function addNestedRule(form, style, styles, nested) {
		var list = form.querySelector('[data-nested-rules]');
		var settings = nestedSettings(nested);
		if (!list || list.children.length >= settings.maxRules) {
			return null;
		}
		var row = buildNestedRow(form.ownerDocument, { styleId: 0, unit: 'words', count: 1, end: 'through' }, {
			ownId: parseInt(style && style.id, 10) || 0,
			styles: styles,
			settings: settings
		});
		list.appendChild(row);
		renumberNestedRows(form, nested);
		return row;
	}

	/**
	 * Move a row up (-1) or down (+1); returns the control to focus, as
	 * moveGrepRule() does.
	 */
	function moveNestedRule(form, row, direction, nested) {
		var list = row.parentNode;
		if (direction < 0 && row.previousElementSibling) {
			list.insertBefore(row, row.previousElementSibling);
		} else if (direction > 0 && row.nextElementSibling) {
			list.insertBefore(row.nextElementSibling, row);
		}
		renumberNestedRows(form, nested);
		var used = row.querySelector(direction < 0 ? '.typost-ps-nested-up' : '.typost-ps-nested-down');
		var other = row.querySelector(direction < 0 ? '.typost-ps-nested-down' : '.typost-ps-nested-up');
		if (used && !used.disabled) {
			return used;
		}
		return other && !other.disabled ? other : row.querySelector('[data-nested="styleId"]');
	}

	/**
	 * Remove a row; returns the control to focus: the next row's style,
	 * else the previous row's, else the Add button.
	 */
	function removeNestedRule(form, row, nested) {
		var next = row.nextElementSibling || row.previousElementSibling;
		row.parentNode.removeChild(row);
		renumberNestedRows(form, nested);
		return next ? next.querySelector('[data-nested="styleId"]') : form.querySelector('.typost-ps-nested-add');
	}

	/**
	 * The rules in the form, in order; null when the form has no nested
	 * list (WordPress before 6.9), so a save leaves the stored rules alone.
	 *
	 * @param {Element} form
	 * @return {Array|null}
	 */
	function readNestedRules(form) {
		if (!form.querySelector('[data-nested-rules]')) {
			return null;
		}
		return nestedRows(form).map(function(row) {
			var values = {};
			NESTED_FIELDS.forEach(function(name) {
				var input = row.querySelector('[data-nested="' + name + '"]');
				values[name] = input ? input.value : '';
			});
			return normalizeNestedRule(values);
		});
	}

	/**
	 * The names of the styles with a nested rule that applies a style. The
	 * server removes those rules when the style is deleted (#195), or gives
	 * them the replacement (#203).
	 *
	 * @param {Array}         list    Every style.
	 * @param {number|string} styleId Style id.
	 * @return {string[]} Style names, each once.
	 */
	function nestedRuleUsers(list, styleId) {
		return (Array.isArray(list) ? list : []).filter(function(style) {
			return hasRuleFor(style, 'nestedRules', styleId);
		}).map(function(style) {
			return style.name;
		});
	}

	/**
	 * Whether a style has a rule that applies another style.
	 *
	 * @param {?Object}       style   Style.
	 * @param {string}        key     'grepRules' or 'nestedRules'.
	 * @param {number|string} styleId The other style's id.
	 * @return {boolean}
	 */
	function hasRuleFor(style, key, styleId) {
		return !!style && Array.isArray(style[key]) && style[key].some(function(rule) {
			return rule && String(rule.styleId) === String(styleId);
		});
	}

	// -------------------------------------------------------------------------
	// Delete dialog (#203)
	// -------------------------------------------------------------------------

	/**
	 * Fill the placeholders of a translated string: %s and %1$s, each value
	 * at its place in any order (wp.i18n.sprintf is not there under Jest).
	 *
	 * @param {string}   text
	 * @param {string[]} values
	 * @return {string}
	 */
	function fillAll(text, values) {
		var next = 0;
		return String(text).replace(/%(?:(\d+)\$)?s/g, function(match, position) {
			return String(values[position ? position - 1 : next++]);
		});
	}

	/**
	 * What a delete does, one string per paragraph of the Delete dialog.
	 *
	 * With a replacement, the server gives it the rules that apply the
	 * deleted style. Only the replacement's own rules go: a rule cannot
	 * apply the style it belongs to (rest_delete_style()). A removed nested
	 * rule moves the rules after it, so the text says so (#195).
	 *
	 * @param {Array}         list          Every style.
	 * @param {number|string} styleId       The style to delete.
	 * @param {number|string} replacementId The style that replaces it, '' for none.
	 * @return {string[]}
	 */
	function deleteEffects(list, styleId, replacementId) {
		var all = Array.isArray(list) ? list : [];
		var replacement = replacementId ? all.filter(function(style) {
			return style && String(style.id) === String(replacementId);
		})[0] : null;
		if (!replacement) {
			var users = nestedRuleUsers(all, styleId);
			var deleted = all.filter(function(style) {
				return style && String(style.id) === String(styleId);
			})[0];
			var lost = [__('Text that uses this style will lose the look of the style, on every post.', 'typost-paragraph-styles')];
			if (deleted && Array.isArray(deleted.aliases) && deleted.aliases.length) {
				lost.push(__('This style replaces styles that were deleted earlier. Text that used them will lose the look too.', 'typost-paragraph-styles'));
			}
			return lost.concat(users.length ? [
				/* translators: %s: comma-separated list of style names */
				fillAll(__('Nested rules that apply this style will be removed from: %s. The rules after them will start earlier on every post that uses those styles.', 'typost-paragraph-styles'), [users.join(', ')])
			] : []);
		}
		var effects = [
			/* translators: %s: name of the style that replaces the deleted one */
			fillAll(__('Text that uses this style will show in “%s”, on every post. The saved posts do not change.', 'typost-paragraph-styles'), [replacement.name])
		];
		var switched = all.filter(function(style) {
			return style !== replacement && (hasRuleFor(style, 'grepRules', styleId) || hasRuleFor(style, 'nestedRules', styleId));
		}).map(function(style) {
			return style.name;
		});
		if (switched.length) {
			/* translators: %1$s: name of the style that replaces the deleted one, %2$s: comma-separated list of style names */
			effects.push(fillAll(__('GREP rules and nested rules that apply this style will apply “%1$s” instead, in: %2$s.', 'typost-paragraph-styles'), [replacement.name, switched.join(', ')]));
		}
		if (hasRuleFor(replacement, 'nestedRules', styleId)) {
			/* translators: %1$s: name of the style that replaces the deleted one (used two times) */
			effects.push(fillAll(__('Nested rules of “%1$s” that apply this style will be removed, because a style cannot apply itself. The rules after them will start earlier on every post that uses “%1$s”.', 'typost-paragraph-styles'), [replacement.name]));
		}
		return effects;
	}

	/**
	 * Note in the page's list that a style replaces a deleted one. The
	 * server stores every reference (aliases_after_delete()), but a delete
	 * does not load the list again. The next Delete dialog reads only
	 * whether a style replaces others, so the IDs are enough here.
	 *
	 * @param {Array}         list          Every style, the deleted one too.
	 * @param {number|string} deletedId     The deleted style.
	 * @param {number|string} replacementId The style that replaces it, '' for none.
	 */
	function recordReplacement(list, deletedId, replacementId) {
		var byId = function(id) {
			return (Array.isArray(list) ? list : []).filter(function(style) {
				return style && String(style.id) === String(id);
			})[0];
		};
		var deleted     = byId(deletedId);
		var replacement = byId(replacementId);
		if (!deleted || !replacement) {
			return;
		}
		replacement.aliases = (replacement.aliases || []).concat(String(deleted.id), deleted.aliases || []);
	}

	/**
	 * The query parameter of a DELETE request that names the replacement.
	 * It follows withUserLocale(), whose URL always has a query. It is in
	 * the URL, not in a body: some servers drop the body of a DELETE
	 * request, and the style would go without its replacement.
	 *
	 * @param {?Object} replacement The style that replaces the deleted one.
	 * @return {string} '' for none.
	 */
	function replacementParam(replacement) {
		return replacement ? '&replacement=' + encodeURIComponent(replacement.id) : '';
	}

	/**
	 * The Delete dialog of the tab (#203, markup in admin-tab.php).
	 *
	 * Focus goes in to the replacement select, or to Cancel when there is no
	 * other style; Tab and Shift+Tab stay in the dialog; Escape, Cancel, the
	 * close button and a click on the background close it and give focus
	 * back to the Delete button. While the request runs the dialog stays and
	 * the Delete button keeps focus (aria-disabled, never disabled, which
	 * would drop focus to the page). An error shows in the dialog, with
	 * focus still on the button.
	 *
	 * The dialog's description is the effect of the choice, so a screen
	 * reader reads it on open; a new choice speaks its effect.
	 *
	 * @param {Element}  modal     #typost-ps-delete-modal
	 * @param {Function} onConfirm Called with (style, replacement): the style
	 *                             to delete, and the chosen style or null.
	 * @return {{open: Function, close: Function, fail: Function}}
	 */
	function createDeleteDialog(modal, onConfirm) {
		var find = function(selector) { return modal.querySelector(selector); };
		var title     = find('#typost-ps-delete-title');
		var field     = find('[data-replacement-field]');
		var select    = find('#typost-ps-replacement');
		var effect    = find('#typost-ps-delete-effect');
		var error     = find('.typost-ps-delete-error');
		var cancel    = find('.typost-ps-delete-cancel');
		var submit    = find('.typost-ps-delete-confirm');
		var label     = submit.textContent;
		var current   = null;

		function showEffects() {
			var effects = deleteEffects(current.list, current.style.id, select.value);
			effect.textContent = '';
			effects.forEach(function(text) {
				var paragraph = modal.ownerDocument.createElement('p');
				paragraph.textContent = text;
				effect.appendChild(paragraph);
			});
			return effects.join(' ');
		}

		function setBusy(busy) {
			current.busy = busy;
			select.disabled = busy;
			if (busy) {
				submit.setAttribute('aria-disabled', 'true');
				submit.textContent = __('Deleting…', 'typost-paragraph-styles');
			} else {
				submit.removeAttribute('aria-disabled');
				submit.textContent = label;
			}
		}

		function showError(message) {
			error.textContent = message;
			error.hidden = !message;
		}

		/**
		 * @param {Object}  style  The style to delete.
		 * @param {Array}   list   Every style.
		 * @param {Element} opener The Delete button, which gets focus back.
		 */
		function open(style, list, opener) {
			current = { style: style, list: list, opener: opener, busy: false };
			while (select.options.length > 1) {
				select.remove(1);
			}
			list.forEach(function(other) {
				if (!other || !other.name || String(other.id) === String(style.id)) {
					return;
				}
				var option = modal.ownerDocument.createElement('option');
				option.value = String(other.id);
				option.textContent = other.name;
				select.appendChild(option);
			});
			select.value = '';
			field.hidden = select.options.length < 2;
			/* translators: %s: style name */
			title.textContent = fillAll(__('Delete “%s”', 'typost-paragraph-styles'), [style.name]);
			setBusy(false);
			showError('');
			showEffects();
			modal.hidden = false;
			(field.hidden ? cancel : select).focus();
		}

		/**
		 * @param {boolean} [keepFocus] Leave focus to the caller.
		 */
		function close(keepFocus) {
			var opener = current && current.opener;
			current = null;
			modal.hidden = true;
			if (!keepFocus && opener) {
				opener.focus();
			}
		}

		function closeUnlessBusy() {
			if (current && !current.busy) {
				close();
			}
		}

		select.addEventListener('change', function() {
			announce(showEffects());
		});
		cancel.addEventListener('click', closeUnlessBusy);
		find('.typost-ps-delete-close').addEventListener('click', closeUnlessBusy);
		find('.typost-ps-delete-overlay').addEventListener('click', closeUnlessBusy);
		submit.addEventListener('click', function() {
			if (!current || current.busy) {
				return;
			}
			showError('');
			// Safari does not focus a button that is clicked, and the select
			// loses focus when it is disabled: Escape and Tab must keep working
			submit.focus();
			setBusy(true);
			onConfirm(current.style, current.list.filter(function(other) {
				return other && select.value && String(other.id) === select.value;
			})[0] || null);
		});
		modal.addEventListener('keydown', function(event) {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeUnlessBusy();
				return;
			}
			if (event.key !== 'Tab') {
				return;
			}
			var stops = Array.prototype.slice.call(modal.querySelectorAll('button, select')).filter(function(element) {
				return !element.disabled && !(field.hidden && field.contains(element));
			});
			var index = stops.indexOf(modal.ownerDocument.activeElement);
			// -1: a click on the text put focus on the dialog's frame
			if (event.shiftKey ? index <= 0 : index === stops.length - 1) {
				event.preventDefault();
				stops[event.shiftKey ? stops.length - 1 : 0].focus();
			}
		});

		return {
			open: open,
			close: close,
			fail: function(message) {
				setBusy(false);
				showError(message);
			}
		};
	}

	/**
	 * The first problem in the nested rules, as a form error, or null.
	 * The server checks the same.
	 *
	 * @param {Array|null} rules readNestedRules()
	 * @param {Object}     [nested] typostPSAdmin.nested
	 * @return {{field: string, message: string}|null}
	 */
	function validateNestedRules(rules, nested) {
		var settings = nestedSettings(nested);
		if (!Array.isArray(rules)) {
			return null;
		}
		for (var i = 0; i < rules.length; i++) {
			var rule = rules[i];
			if (!rule.styleId) {
				return { field: 'nested-' + i + '-styleId', message: __('Choose a style for each nested rule.', 'typost-paragraph-styles') };
			}
			if (rule.unit === 'line') {
				if (i !== rules.length - 1) {
					return { field: 'nested-' + i + '-unit', message: __('A First line rule must be the last nested rule: where the first line ends depends on the screen width, so no rule can start after it.', 'typost-paragraph-styles') };
				}
				continue;
			}
			if (typeof rule.count !== 'number' || rule.count < 1 || rule.count > settings.maxCount) {
				/* translators: %d: the highest count */
				return { field: 'nested-' + i + '-count', message: fill(__('Enter a whole number from 1 to %d.', 'typost-paragraph-styles'), settings.maxCount) };
			}
			if (rule.unit === 'marker') {
				if (!rule.marker) {
					return { field: 'nested-' + i + '-marker', message: __('Type the character that ends the rule, such as a colon.', 'typost-paragraph-styles') };
				}
				if (!canBeOneCharacter(rule.marker)) {
					return { field: 'nested-' + i + '-marker', message: __('Type one character only.', 'typost-paragraph-styles') };
				}
				if (utf8ByteLength(rule.marker) > 32 || /[\u0000-\u001F\u007F-\u009F￼]/.test(rule.marker)) {
					return { field: 'nested-' + i + '-marker', message: __('This character cannot end a rule. Type a letter, a digit, a punctuation mark or a symbol.', 'typost-paragraph-styles') };
				}
			}
		}
		return null;
	}

	/**
	 * The form field a server error about a nested rule points at.
	 *
	 * @param {Object} response {field: 'nestedRules', ruleIndex, ruleField}
	 * @return {?string}
	 */
	function nestedErrorField(response) {
		if (!response || response.field !== 'nestedRules') {
			return null;
		}
		var index = parseInt(response.ruleIndex, 10);
		if (!(index >= 0)) {
			return null;
		}
		var name = NESTED_FIELDS.indexOf(response.ruleField) !== -1 ? response.ruleField : 'styleId';
		return 'nested-' + index + '-' + name;
	}

	var helpers = {
		announce: announce,
		focusEditName: focusEditName,
		focusEditButton: focusEditButton,
		focusTargetAfterDelete: focusTargetAfterDelete,
		setCardButtonNames: setCardButtonNames,
		suffixIds: suffixIds,
		sizeModeOf: sizeModeOf,
		missingWeightFallback: missingWeightFallback,
		updateWeightFaceHelp: updateWeightFaceHelp,
		updateItalicFaceHelp: updateItalicFaceHelp,
		updateConditionalFields: updateConditionalFields,
		updateColorFields: updateColorFields,
		applyColorPicker: applyColorPicker,
		contrastMessage: contrastMessage,
		fillEditForm: fillEditForm,
		updateResetToBase: updateResetToBase,
		readEditForm: readEditForm,
		validateEditValues: validateEditValues,
		stateFromEditValues: stateFromEditValues,
		buildEditPayload: buildEditPayload,
		hasUnsavedEditChanges: hasUnsavedEditChanges,
		resolveEditFontSizeUnit: resolveEditFontSizeUnit,
		withUserLocale: withUserLocale,
		showFormError: showFormError,
		clearFormError: clearFormError,
		replaceCardParts: replaceCardParts,
		replaceRelatedCards: replaceRelatedCards,
		replaceStyleCss: replaceStyleCss,
		normalizeGrepRule: normalizeGrepRule,
		fillGrepRules: fillGrepRules,
		addGrepRule: addGrepRule,
		moveGrepRule: moveGrepRule,
		removeGrepRule: removeGrepRule,
		readGrepRules: readGrepRules,
		validateGrepRules: validateGrepRules,
		grepErrorField: grepErrorField,
		updateGrepRow: updateGrepRow,
		normalizeNestedRule: normalizeNestedRule,
		fillNestedRules: fillNestedRules,
		addNestedRule: addNestedRule,
		moveNestedRule: moveNestedRule,
		removeNestedRule: removeNestedRule,
		readNestedRules: readNestedRules,
		validateNestedRules: validateNestedRules,
		nestedErrorField: nestedErrorField,
		updateNestedRow: updateNestedRow,
		nestedRuleUsers: nestedRuleUsers,
		deleteEffects: deleteEffects,
		recordReplacement: recordReplacement,
		replacementParam: replacementParam,
		createDeleteDialog: createDeleteDialog
	};

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = helpers;
	}

	if (!$ || typeof typostPSAdmin === 'undefined') {
		return;
	}

	var restUrl = typostPSAdmin.restUrl;
	var nonce   = typostPSAdmin.nonce;

	// Boldguard (#466): a real boolean from PHP ("1" or "" once localized)
	function boldguardOn() {
		var value = typostPSAdmin.boldguard;
		return value === true || value === 1 || value === '1';
	}

	// -------------------------------------------------------------------------
	// Edit Style
	// -------------------------------------------------------------------------

	var styles  = Array.isArray(typostPSAdmin.styles) ? typostPSAdmin.styles : [];
	var newUnit = typostPSAdmin.newFontSizeUnit === 'px' ? 'px' : 'rem';

	function findStyle(styleId) {
		for (var i = 0; i < styles.length; i++) {
			if (String(styles[i].id) === String(styleId)) {
				return styles[i];
			}
		}
		return null;
	}

	// Every style in the client shape, from the admin-card response: the
	// styles based on a saved one have new resolved values (#200)
	function storeAllStyles(list) {
		if (Array.isArray(list)) {
			styles.splice.apply(styles, [0, styles.length].concat(list));
		}
	}

	function removeStyle(styleId) {
		for (var i = styles.length - 1; i >= 0; i--) {
			if (String(styles[i].id) === String(styleId)) {
				styles.splice(i, 1);
			}
		}
	}

	/**
	 * Render a style's card and the cards of the styles based on it again
	 * from the admin-card route, with the regenerated CSS; then call done.
	 * A failed refresh after a successful write reloads the page, so a card
	 * is never stale.
	 */
	function refreshCards(styleId, done) {
		$.ajax({
			url: withUserLocale(restUrl + '/' + encodeURIComponent(styleId) + '/admin-card'),
			dataType: 'json',
			method: 'GET',
			beforeSend: function(xhr) {
				xhr.setRequestHeader('X-WP-Nonce', nonce);
			},
			success: function(card) {
				applyCardResponse(styleId, card);
				done();
			},
			error: function() {
				window.location.reload();
			}
		});
	}

	function hasDescendants(styleId) {
		var utils = getUtils();
		return !!utils && utils.getStyleDescendantIds(styles, styleId).length > 0;
	}

	function storeStyle(style) {
		for (var i = 0; i < styles.length; i++) {
			if (String(styles[i].id) === String(style.id)) {
				styles[i] = style;
				return;
			}
		}
		styles.push(style);
	}

	function closeEditForm($card) {
		var $container = $card.find('.typost-ps-edit-form');
		$container.slideUp(200, function() {
			$container.empty();
		});
		$card.find('.typost-ps-style-actions').show();
		focusEditButton($card[0]);
	}

	/**
	 * Apply an admin-card response: the stored style, the card's details
	 * and preview, and the regenerated preview CSS. Based On (#200): also
	 * every style in the client shape (the styles based on this one have
	 * new resolved values) and the cards of the styles based on it.
	 *
	 * @param {number|string} styleId
	 * @param {Object}        card    admin-card response.
	 */
	function applyCardResponse(styleId, card) {
		if (card && Array.isArray(card.styles)) {
			storeAllStyles(card.styles);
		} else if (card && card.style) {
			storeStyle(card.style);
		}
		var list = document.getElementById('typost-ps-styles-list');
		replaceRelatedCards(list, card, styleId);
		replaceStyleCss(document, card && card.css);
		if (window.typostAdminFonts && list) {
			window.typostAdminFonts.scan(list);
		}
	}

	function openEditForm($card, styleId) {
		var template = document.getElementById('typost-ps-edit-form-template');
		var style    = findStyle(styleId);
		if (!template || !template.content || !style) {
			return;
		}

		var fragment = template.content.cloneNode(true);
		suffixIds(fragment, styleId);
		var $container = $card.find('.typost-ps-edit-form');
		// Finish a close still running first: its callback empties the
		// container, and would empty this form (Escape, then Enter at once)
		$container.stop(true, true).empty().append(fragment);

		var form    = $container.find('form')[0];
		var details = $card[0].querySelector('.typost-ps-style-card-details');
		var unit    = resolveEditFontSizeUnit(style.properties, newUnit);
		fillEditForm(form, style, details ? details.getAttribute('data-font-label') : '', unit, styles, typostPSAdmin.grep, typostPSAdmin.nested);
		updateWeightFaceHelp(form, boldguardOn());
		updateItalicFaceHelp(form, boldguardOn());
		$(form).data('baseline', readEditForm(form));

		$card.find('.typost-ps-style-actions').hide();
		$container.slideDown(200, function() {
			focusEditName($card[0]);
		});
	}

	$(document).on('click', '.typost-ps-edit-btn', function() {
		var $button = $(this);
		var $card   = $button.closest('.typost-ps-style-card');
		var styleId = $card.data('style-id');
		if ($card.hasClass('typost-ps-loading')) {
			return;
		}

		// Fill from the style as stored now, not the page-load copy: the
		// form sends every property, so an old copy would undo an Update
		// Style made in the editor since. If the request fails, open with
		// the copy the page has; the save reports its own error.
		$card.addClass('typost-ps-loading');
		$button.attr('aria-busy', 'true');
		$.ajax({
			url: withUserLocale(restUrl + '/' + encodeURIComponent(styleId) + '/admin-card'),
			dataType: 'json',
			method: 'GET',
			beforeSend: function(xhr) {
				xhr.setRequestHeader('X-WP-Nonce', nonce);
			},
			success: function(card) {
				applyCardResponse(styleId, card);
			},
			complete: function() {
				$card.removeClass('typost-ps-loading');
				$button.removeAttr('aria-busy');
				openEditForm($card, styleId);
			}
		});
	});

	// Color fields (#215): the custom fields, swatches and the contrast
	// notice follow every change; the size and weight change the notice's
	// threshold (large text)
	$(document).on('input', '.typost-ps-edit-form [data-color-picker-for]', function() {
		applyColorPicker(this);
		updateColorFields($(this).closest('form')[0]);
	});
	// A select fires both input and change on one pick, so it binds change only
	$(document).on('change', '.typost-ps-edit-form [data-field="textColor"], .typost-ps-edit-form [data-field="textStrokeColor"], .typost-ps-edit-form [data-field="fontWeight"]', function() {
		updateColorFields($(this).closest('form')[0]);
	});
	$(document).on('change input', '.typost-ps-edit-form [data-field="textColorCustom"], .typost-ps-edit-form [data-field="textStrokeColorCustom"], .typost-ps-edit-form [data-field="textStrokeWidth"], .typost-ps-edit-form [data-field="fontSize"], .typost-ps-edit-form [data-field="fontSizeMin"]', function() {
		var form = $(this).closest('form')[0];
		if (/Custom$/.test(this.getAttribute('data-field') || '')) {
			syncColorPicker(form, this.getAttribute('data-field'));
		}
		updateColorFields(form);
	});

	// Boldguard (#466): the weight and Font style help follow the font, the
	// weight and the style
	$(document).on('change', '.typost-ps-edit-form [data-field="fontId"], .typost-ps-edit-form [data-field="fontWeight"], .typost-ps-edit-form [data-field="fontStyle"]', function() {
		var form = $(this).closest('form')[0];
		updateWeightFaceHelp(form, boldguardOn());
		updateItalicFaceHelp(form, boldguardOn());
	});

	$(document).on('change', '.typost-ps-edit-form [data-field="sizeMode"], .typost-ps-edit-form [data-field="textCase"], .typost-ps-edit-form [data-field="alignment"], .typost-ps-edit-form [data-field="hyphens"]', function() {
		updateConditionalFields($(this).closest('form')[0]);
	});

	$(document).on('change', '.typost-ps-edit-form [data-field="basedOn"]', function() {
		updateResetToBase($(this).closest('form')[0], findStyle($(this).closest('.typost-ps-style-card').data('style-id')));
	});

	$(document).on('click', '.typost-ps-cancel-edit-btn', function() {
		closeEditForm($(this).closest('.typost-ps-style-card'));
	});

	$(document).on('keydown', '.typost-ps-edit-form form', function(event) {
		if (event.key === 'Escape') {
			event.preventDefault();
			closeEditForm($(this).closest('.typost-ps-style-card'));
		}
	});

	$(document).on('submit', '.typost-ps-edit-form form', function(event) {
		event.preventDefault();
		var form    = this;
		var $card   = $(form).closest('.typost-ps-style-card');
		var styleId = $card.data('style-id');
		var style   = findStyle(styleId);
		var values  = readEditForm(form);
		var error   = validateEditValues(values, {
			baseline: $(form).data('baseline'),
			unit: resolveEditFontSizeUnit(style && style.properties, newUnit),
			grep: typostPSAdmin.grep,
			nested: typostPSAdmin.nested
		});
		var $save   = $(form).find('.typost-ps-save-edit-btn');

		if (error) {
			showFormError(form, error);
			return;
		}
		clearFormError(form);

		var payload = buildEditPayload(values, $(form).data('baseline'), style, newUnit, styles);
		var renamed = !!style && payload.name !== style.name;

		$card.addClass('typost-ps-saving');
		$save.prop('disabled', true);

		function done() {
			$card.removeClass('typost-ps-saving');
			$save.prop('disabled', false);
		}

		$.ajax({
			url: withUserLocale(restUrl + '/' + encodeURIComponent(styleId)),
			dataType: 'json',
			method: 'PATCH',
			beforeSend: function(xhr) {
				xhr.setRequestHeader('X-WP-Nonce', nonce);
			},
			contentType: 'application/json',
			data: JSON.stringify(payload),
			success: function(response) {
				storeStyle(response);
				$card.find('.typost-ps-style-name').text(response.name);
				setCardButtonNames($card[0], response.name);
				var message;
				if (payload.basedOn) {
					/* translators: %s: style name */
					message = wp.i18n.sprintf(wp.i18n.__('Style “%s” saved. It now inherits from the style it is based on.', 'typost-paragraph-styles'), response.name);
				} else if (payload.basedOn === 0) {
					/* translators: %s: style name */
					message = wp.i18n.sprintf(wp.i18n.__('Style “%s” saved. It is no longer based on another style.', 'typost-paragraph-styles'), response.name);
				} else if (payload.properties || !renamed) {
					/* translators: %s: style name */
					message = wp.i18n.sprintf(wp.i18n.__('Style “%s” saved.', 'typost-paragraph-styles'), response.name);
				} else {
					/* translators: %s: style name */
					message = wp.i18n.sprintf(wp.i18n.__('Style renamed to “%s”.', 'typost-paragraph-styles'), response.name);
				}

				// A rename alone changes no card but the styles based on this
				// one, whose details name it (#200), and the cards whose GREP
				// rules name it (#196) — refreshed to be safe
				if (!payload.properties && payload.basedOn === undefined && payload.grepRules === undefined && payload.nestedRules === undefined && !hasDescendants(styleId) && !isGrepTarget(styleId)) {
					done();
					closeEditForm($card);
					announce(message);
					return;
				}

				// The cards' details and previews, rendered by the same PHP
				// as the page, and the regenerated CSS for the previews
				refreshCards(styleId, function() {
					done();
					closeEditForm($card);
					announce(message);
				});
			},
			error: function(xhr) {
				done();
				var serverMessage = xhr && xhr.responseJSON && xhr.responseJSON.message;
				var serverField = xhr && xhr.responseJSON && xhr.responseJSON.field;
				// A 400 names its field (Based on, #200; a GREP rule, #196) or
				// is about the name (empty after sanitizing); a 404, a 429 or
				// a lost connection is not any field's fault
				var errorField = null;
				if (xhr && xhr.status === 400) {
					if (serverField === 'grepRules') {
						errorField = grepErrorField(xhr.responseJSON);
					} else if (serverField === 'nestedRules') {
						errorField = nestedErrorField(xhr.responseJSON);
					} else {
						errorField = serverField === 'basedOn' ? 'basedOn' : 'name';
					}
				}
				showFormError(form, {
					field: errorField,
					message: serverMessage || wp.i18n.__('Failed to update style. Please try again.', 'typost-paragraph-styles')
				});
			}
		});
	});

	// -------------------------------------------------------------------------
	// GREP rules (#196)
	// -------------------------------------------------------------------------

	// Whether another style's GREP or nested rules (#195) apply this one:
	// its card names it
	function isGrepTarget(styleId) {
		return styles.some(function(candidate) {
			return ['grepRules', 'nestedRules'].some(function(key) {
				return Array.isArray(candidate[key]) && candidate[key].some(function(rule) {
					return String(rule && rule.styleId) === String(styleId);
				});
			});
		});
	}

	$(document).on('click', '.typost-ps-grep-add', function() {
		var form  = $(this).closest('form')[0];
		var style = findStyle($(this).closest('.typost-ps-style-card').data('style-id'));
		var row   = addGrepRule(form, style, styles, typostPSAdmin.grep);
		if (!row) {
			return;
		}
		var select = row.querySelector('[data-grep="pattern"]');
		if (select) {
			select.focus();
		}
		/* translators: %d: rule number */
		announce(fill(wp.i18n.__('GREP rule %d added.', 'typost-paragraph-styles'), grepRows(form).length));
	});

	$(document).on('change', '.typost-ps-edit-form [data-grep="pattern"]', function() {
		updateGrepRow($(this).closest('.typost-ps-grep-rule')[0]);
	});

	$(document).on('click', '.typost-ps-grep-up, .typost-ps-grep-down', function() {
		var form = $(this).closest('form')[0];
		var row  = $(this).closest('.typost-ps-grep-rule')[0];
		var up   = $(this).hasClass('typost-ps-grep-up');
		var target = moveGrepRule(form, row, up ? -1 : 1, typostPSAdmin.grep);
		if (target) {
			target.focus();
		}
		var position = grepRows(form).indexOf(row) + 1;
		/* translators: %d: the rule's new position in the list */
		announce(fill(wp.i18n.__('Rule moved to position %d.', 'typost-paragraph-styles'), position));
	});

	$(document).on('click', '.typost-ps-grep-remove', function() {
		var form = $(this).closest('form')[0];
		var row  = $(this).closest('.typost-ps-grep-rule')[0];
		var target = removeGrepRule(form, row, typostPSAdmin.grep);
		if (target) {
			target.focus();
		}
		announce(wp.i18n.__('GREP rule removed.', 'typost-paragraph-styles'));
	});

	// -------------------------------------------------------------------------
	// Nested rules (#195)
	// -------------------------------------------------------------------------

	$(document).on('click', '.typost-ps-nested-add', function() {
		var form  = $(this).closest('form')[0];
		var style = findStyle($(this).closest('.typost-ps-style-card').data('style-id'));
		var row   = addNestedRule(form, style, styles, typostPSAdmin.nested);
		if (!row) {
			return;
		}
		var select = row.querySelector('[data-nested="styleId"]');
		if (select) {
			select.focus();
		}
		/* translators: %d: rule number */
		announce(fill(wp.i18n.__('Nested rule %d added.', 'typost-paragraph-styles'), nestedRows(form).length));
	});

	$(document).on('change', '.typost-ps-edit-form [data-nested="unit"]', function() {
		updateNestedRow($(this).closest('.typost-ps-nested-rule')[0]);
	});

	$(document).on('click', '.typost-ps-nested-up, .typost-ps-nested-down', function() {
		var form = $(this).closest('form')[0];
		var row  = $(this).closest('.typost-ps-nested-rule')[0];
		var up   = $(this).hasClass('typost-ps-nested-up');
		var target = moveNestedRule(form, row, up ? -1 : 1, typostPSAdmin.nested);
		if (target) {
			target.focus();
		}
		/* translators: %d: the rule's new position in the list */
		announce(fill(wp.i18n.__('Rule moved to position %d.', 'typost-paragraph-styles'), nestedRows(form).indexOf(row) + 1));
	});

	$(document).on('click', '.typost-ps-nested-remove', function() {
		var form = $(this).closest('form')[0];
		var row  = $(this).closest('.typost-ps-nested-rule')[0];
		var target = removeNestedRule(form, row, typostPSAdmin.nested);
		if (target) {
			target.focus();
		}
		announce(wp.i18n.__('Nested rule removed.', 'typost-paragraph-styles'));
	});

	// -------------------------------------------------------------------------
	// Reset to Base (#200)
	// -------------------------------------------------------------------------

	$(document).on('click', '.typost-ps-reset-base-btn', function() {
		var form    = $(this).closest('form')[0];
		var $card   = $(form).closest('.typost-ps-style-card');
		var styleId = $card.data('style-id');
		var name    = $card.find('.typost-ps-style-name').text();
		var $button = $(this);

		// Cancel keeps the form open with its changes (#300). An if, not a
		// ternary: make-pot reads a translators comment only right above
		// the call.
		var question;
		if (hasUnsavedEditChanges(readEditForm(form), $(form).data('baseline'), findStyle(styleId), newUnit, styles)) {
			/* translators: %s: style name */
			question = wp.i18n.__('The changes in this form are not saved, and Reset to Base discards them. Remove every setting “%s” sets itself, so it uses all values of the style it is based on?', 'typost-paragraph-styles');
		} else {
			/* translators: %s: style name */
			question = wp.i18n.__('Remove every setting “%s” sets itself, so it uses all values of the style it is based on?', 'typost-paragraph-styles');
		}
		if (!confirm(wp.i18n.sprintf(question, name))) {
			return;
		}

		$card.addClass('typost-ps-saving');
		$button.prop('disabled', true);

		$.ajax({
			url: withUserLocale(restUrl + '/' + encodeURIComponent(styleId)),
			dataType: 'json',
			method: 'PATCH',
			beforeSend: function(xhr) {
				xhr.setRequestHeader('X-WP-Nonce', nonce);
			},
			contentType: 'application/json',
			data: JSON.stringify({ properties: {} }),
			success: function(response) {
				storeStyle(response);
				refreshCards(styleId, function() {
					$card.removeClass('typost-ps-saving');
					closeEditForm($card);
					/* translators: %s: style name */
					announce(wp.i18n.sprintf(wp.i18n.__('Style “%s” reset to the style it is based on.', 'typost-paragraph-styles'), name));
				});
			},
			error: function(xhr) {
				$card.removeClass('typost-ps-saving');
				$button.prop('disabled', false);
				var serverMessage = xhr && xhr.responseJSON && xhr.responseJSON.message;
				showFormError(form, {
					field: '',
					message: serverMessage || wp.i18n.__('Failed to update style. Please try again.', 'typost-paragraph-styles')
				});
			}
		});
	});

	// -------------------------------------------------------------------------
	// Delete Style
	// -------------------------------------------------------------------------

	$(document).on('click', '.typost-ps-delete-btn', function() {
		var $card   = $(this).closest('.typost-ps-style-card');
		var styleId = $card.data('style-id');
		var name    = $card.find('.typost-ps-style-name').text();

		if (deleteDialog) {
			deleteDialog.open({ id: styleId, name: name }, styles, this);
		}
	});

	var deleteModal  = document.getElementById('typost-ps-delete-modal');
	var deleteDialog = deleteModal ? createDeleteDialog(deleteModal, deleteStyle) : null;

	/**
	 * Delete a style after the dialog, and replace it with another (#203).
	 *
	 * @param {Object}  style       {id, name}
	 * @param {?Object} replacement The style that replaces it, or null.
	 */
	function deleteStyle(style, replacement) {
		var styleId = style.id;
		var name    = style.name;
		var $card   = $('#typost-ps-styles-list .typost-ps-style-card').filter(function() {
			return String($(this).data('style-id')) === String(styleId);
		});

		$.ajax({
			url: withUserLocale(restUrl + '/' + encodeURIComponent(styleId)) + replacementParam(replacement),
			dataType: 'json',
			method: 'DELETE',
			beforeSend: function(xhr) {
				xhr.setRequestHeader('X-WP-Nonce', nonce);
			},
			success: function(response) {
				var list   = document.getElementById('typost-ps-styles-list');
				var target = focusTargetAfterDelete($card[0], list);
				$card.addClass('typost-ps-deleting');
				deleteDialog.close(true);
				// The dialog is gone, so the next card takes focus now. With no
				// card left, the list takes it below, when it has its empty
				// state to read.
				if (target && target !== list) {
					target.focus();
				}
				recordReplacement(styles, styleId, replacement ? replacement.id : '');
				removeStyle(styleId);
				// The styles based on the deleted one took its values and lost
				// the link (#200): their cards drop "Based on" and the labels
				var detached = response && Array.isArray(response.detached) ? response.detached : [];
				detached.forEach(function(childId) {
					refreshCards(childId, function() {});
				});
				// Styles whose GREP rules applied the deleted one lost those
				// rules (#196), or apply the replacement (#203)
				var grepChanged = response && Array.isArray(response.grepChanged) ? response.grepChanged : [];
				// and their nested rules (#195)
				if (response && Array.isArray(response.nestedChanged)) {
					response.nestedChanged.forEach(function(changedId) {
						if (grepChanged.indexOf(changedId) === -1) {
							grepChanged.push(changedId);
						}
					});
				}
				grepChanged.forEach(function(changedId) {
					if (detached.indexOf(changedId) === -1) {
						refreshCards(changedId, function() {});
					}
				});
				$card.slideUp(target === list ? 0 : 300, function() {
					$card.remove();
					// Show empty state if no cards remain
					if ($('#typost-ps-styles-list .typost-ps-style-card').length === 0) {
						$('#typost-ps-styles-list').html(
							'<div class="typost-ps-empty-state"><p>' +
							wp.i18n.__('No paragraph styles saved yet. Create styles from the Typography Stylist editor when editing a post.', 'typost-paragraph-styles') +
							'</p></div>'
						);
					}
					if (target && target === list) {
						target.focus();
					}
					if (replacement) {
						/* translators: %1$s: name of the deleted style, %2$s: name of the style that replaces it */
						announce(wp.i18n.sprintf(wp.i18n.__('Style “%1$s” deleted. “%2$s” replaces it.', 'typost-paragraph-styles'), name, replacement.name));
						return;
					}
					/* translators: %s: style name */
					announce(wp.i18n.sprintf(wp.i18n.__('Style “%s” deleted.', 'typost-paragraph-styles'), name));
				});
			},
			error: function(xhr) {
				// The server says why it refused, for example a replacement
				// that was deleted in another window
				var serverMessage = xhr && xhr.responseJSON && xhr.responseJSON.message;
				deleteDialog.fail(serverMessage || wp.i18n.__('Failed to delete style. Please try again.', 'typost-paragraph-styles'));
			}
		});
	}

})(typeof jQuery !== 'undefined' ? jQuery : null);
