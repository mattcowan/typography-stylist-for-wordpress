/**
 * Shared searchable font picker
 *
 * Renders the font family control used by both editors — the inline editor
 * (assets/js/block-editor.js, bundled with browserify) and the Typography
 * Stylist block (blocks/typography-stylist/edit.js, bundled with wp-scripts).
 * Jest tests import the prop builders directly.
 *
 * Why a combobox and not the SelectControl this replaced: every option label
 * carries a source prefix emoji (see buildFontOptions() in font-options.js),
 * and a native <select> matches type-ahead from the *start* of the label — so
 * on a site with a hundred Adobe families, typing "b" for Bookmania selected
 * nothing at all and the only way to reach a font was arrowing through the
 * whole list. ComboboxControl matches the typed text anywhere in the label,
 * so the prefix stops mattering and the list stays reachable at any size.
 * (Core ranks labels that *begin* with the query above the rest; that
 * ordering never applies here, because the emoji means a font-name query is
 * never at index 0.)
 *
 * The control is used unconditionally rather than swapping in above some
 * font-count threshold: a control that changes shape as fonts are added means
 * a different keyboard and mobile model on either side of the boundary, and
 * the searchable version is no worse for a short list.
 *
 * @since 2.4.0
 */

/**
 * Value of the entry that clears the font, and what every consumer here
 * already treats as "no font".
 */
var CLEAR_VALUE = '';

/**
 * Whether a value means "nothing selected".
 *
 * The single definition of emptiness in this file — what goes in through
 * `value` and what comes back out through `onChange` have to agree, or a
 * value could be "no font" on the way out and a selection on the way back in.
 *
 * Empty string, null, undefined and false qualify; `false` because boolean
 * state is an easy thing for a consumer to pass. A numeric 0 does NOT: no
 * font source emits ID 0 today, but silently swallowing it would be a trap
 * for whichever one first does.
 *
 * @param {*} value
 * @return {boolean}
 */
function isEmptyValue(value) {
	return value === '' || value === null || value === undefined || value === false;
}

/**
 * Normalize a value coming back from the picker.
 *
 * ComboboxControl hands back null when it clears itself; every consumer here
 * expects the empty string for "no font", and would otherwise fall through
 * its numeric/legacy-family branches with a null.
 *
 * @param {*} value Raw value from the control.
 * @return {string} Value, or '' when nothing is selected.
 */
function normalizeFontPickerValue(value) {
	return isEmptyValue(value) ? '' : String(value);
}

/**
 * Build the props for the ComboboxControl form of the picker.
 *
 * @param {Object}   config                       Picker configuration.
 * @param {string}   config.label                 Accessible label (always required).
 * @param {boolean}  [config.hideLabelFromVision] Hide the label when surrounding markup already shows it.
 * @param {string}   config.value                 Current value ('' for none).
 * @param {Array}    config.options               Options from buildFontOptions().
 * @param {string}   config.placeholder           Label of the clearing entry, and the empty-field text.
 * @param {string}   [config.help]                Help text.
 * @param {Function} config.onChange              Receives a normalized string value.
 * @return {Object} Props for ComboboxControl.
 */
function buildComboboxProps(config) {
	config = config || {};

	return {
		label: config.label,
		hideLabelFromVision: !!config.hideLabelFromVision,
		help: config.help,
		// ComboboxControl looks the current option up by strict equality and
		// treats null as "nothing selected", which is what shows the
		// placeholder; '' would match the clearing entry and display it as if
		// a font had been chosen.
		value: isEmptyValue(config.value) ? null : String(config.value),
		// Clearing is an entry in the list, not ComboboxControl's own reset
		// button. Core renders that button only while the field is NOT
		// expanded (`allowReset && Boolean(value) && !isExpanded`), and typing
		// or a click expands it, so the button disappears exactly when
		// someone reaches for it — leaving no way back to "no font". An entry
		// is always visible, keyboard-reachable, and reads the same as the
		// option this control replaced.
		options: [{ label: config.placeholder, value: CLEAR_VALUE }].concat(config.options || []),
		placeholder: config.placeholder,
		allowReset: false,
		// The list opens on typing or a click, not on focus. Open on focus,
		// NVDA in Firefox read the result count and the highlighted row and
		// never the field's name (#453, SR-2). The prop is in WordPress 6.6+
		// (Gutenberg 18.5, WordPress/gutenberg#61705); an older core ignores
		// it and opens the list on focus, as before.
		expandOnFocus: false,
		onChange: function (value) {
			config.onChange(normalizeFontPickerValue(value));
		}
	};
}

/**
 * Build the props for the SelectControl fallback.
 *
 * Only used where ComboboxControl is unavailable (the plugin supports
 * WordPress 5.8+, and this keeps the picker working rather than rendering
 * nothing if it is ever absent). The same clearing entry leads the list,
 * which is how this control read before 2.4.0.
 *
 * @param {Object} config Same shape as buildComboboxProps().
 * @return {Object} Props for SelectControl.
 */
function buildSelectProps(config) {
	config = config || {};

	return {
		label: config.label,
		hideLabelFromVision: !!config.hideLabelFromVision,
		help: config.help,
		value: isEmptyValue(config.value) ? CLEAR_VALUE : String(config.value),
		options: [{ label: config.placeholder, value: CLEAR_VALUE }].concat(config.options || []),
		onChange: function (value) {
			config.onChange(normalizeFontPickerValue(value));
		}
	};
}

/**
 * Selector of ComboboxControl's suggestions list.
 */
var SUGGESTIONS_LIST_SELECTOR = 'ul[role="listbox"]';

/**
 * Take the combobox's suggestions list out of the Tab order.
 *
 * The list is a scroll container (it holds every font), and browsers put
 * scrollable elements in the Tab order, so on a site with many fonts the
 * next Tab after the field landed on the bare list — NVDA announced it as
 * "list" and nothing else (QA finding SR-5). The list is operated with the
 * arrow keys from the field, which is what the combobox pattern promises;
 * an explicit tabindex -1 keeps it reachable that way and removes the stop.
 *
 * Core renders the list without a tabindex and only while the field is
 * expanded, so this is applied to whatever list exists now and again to
 * each one added later, from a MutationObserver on the picker's wrapper.
 *
 * @param {Element|null} root Wrapper element around the control.
 * @return {number} How many lists were adjusted.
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
 * Watch a picker wrapper for suggestions lists and keep them out of the
 * Tab order. Returns a function that stops watching.
 *
 * @param {Element|null} root Wrapper element around the control.
 * @return {Function} Cleanup.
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
 *
 * Core renders the list (a `ul[role="listbox"]`) while the field is
 * expanded, also when the typed text matches nothing, and removes it when
 * the field closes. It marks the highlighted row with
 * `aria-selected="true"` (form-token-field/suggestions-list, 5.8 and
 * later). An open list with no such row is either empty or hides the
 * option that core would pick on Enter.
 *
 * @param {Element|null} root Wrapper element around the control.
 * @return {boolean} True only for an open list with no highlighted option.
 */
function hasNoHighlightedRow(root) {
	if (!root || !root.querySelector) {
		return false;
	}
	var list = root.querySelector(SUGGESTIONS_LIST_SELECTOR);
	return !!list && !list.querySelector('[role="option"][aria-selected="true"]');
}

/**
 * Stop Enter from picking a row the list does not show. Returns a function
 * that stops the guard.
 *
 * Core's ComboboxControl picks its `selectedSuggestion` on Enter, also when
 * the list no longer shows that row:
 * - When the typed text matches nothing, every version keeps the row it
 *   highlighted for the earlier text: type "Bo", then "zzzz", press Enter,
 *   and Bookmania applies with no row in sight (checked in WordPress 7.1.5).
 * - In 5.8 a new search never resets the selection, also when other rows
 *   match: highlight "Body", type "Pull", and Enter applies "Body" while
 *   only "Pull quote" shows. From 6.4 an effect highlights the first match
 *   instead (wp/6.4 combobox-control/index.tsx).
 * While the open list highlights no row, this capture listener on the
 * wrapper prevents Enter and stops its propagation. Core's key handler
 * returns early for a prevented event from WordPress 6.4, but in 5.8 it
 * does not check `defaultPrevented` (wp/5.8 combobox-control/index.js,
 * `onKeyDown`). Stopping propagation in the capture phase keeps the event
 * from reaching the React root listener that runs core's handler, so the
 * guard works on every supported version. Nothing applies, and core does
 * not say "Item selected.". Enter on a highlighted row, and Enter on a
 * closed field, work as before.
 *
 * @param {Element|null} root Wrapper element around the control.
 * @return {Function} Cleanup.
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
 * Selector of the frame of core's Modal. The class is the same from
 * WordPress 6.2 to 7.2.
 */
var MODAL_FRAME_SELECTOR = '.components-modal__frame';

/**
 * Whether a key event is an Escape in the picker's field while its list is
 * closed, outside an IME composition.
 *
 * Core's field is the `role="combobox"` input, with `aria-expanded` set
 * from the control's `isExpanded` state (form-token-field/token-input,
 * wp/6.2 and wp/7.2). The key is checked by `key` and by `code`, as core's
 * Modal checks it in WordPress 7.2.
 *
 * @param {Object} event Native key event.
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
 * that holds the picker while the list is closed (#585).
 *
 * Core's ComboboxControl prevents the default action of every Escape, also
 * while its list is closed (wp/6.2 combobox-control/index.js and wp/7.2
 * combobox-control/index.tsx, `onKeyDown`, `case 'Escape'`). Core's Modal
 * closes only for an Escape whose default action is not prevented (its
 * `handleEscapeKeyDown`, a React `onKeyDown` on the overlay, wp/6.2 and
 * wp/7.2). So in a modal, Escape in the field did nothing. Core fixed this
 * in WordPress/gutenberg#87302 (Gutenberg 24.6, not in WordPress 7.2): the
 * control now prevents Escape, and stops it, only while it is expanded.
 *
 * Why React handlers and not a native listener like the Enter guard: React
 * runs its handlers from one listener on the root container (or the portal
 * container) after the native event has bubbled there (React 18 and 19,
 * `listenToAllSupportedEvents()`). A native listener on this wrapper runs
 * before that, so `event.defaultPrevented` is always false for it and
 * cannot tell whether core consumed the key. A React `onKeyDown` on the
 * wrapper runs after core's handler (inside the wrapper) and before the
 * Modal's (outside it), and reads the `defaultPrevented` that core's
 * `preventDefault()` set on the synthetic event.
 *
 * - `onKeyDownCapture` notes whether the list was closed when the key went
 *   down, before core's handler changes the state.
 * - `onKeyDown` acts only when the list was closed, core prevented the
 *   key, and the picker is inside a modal frame. It stops the key and sends
 *   a new Escape keydown from the wrapper. The new event bubbles past
 *   core's control (which is inside the wrapper) to the Modal, which closes
 *   through its own path, as for an Escape from any other control: the
 *   consumer's `onRequestClose` (which applies a change that still waits
 *   in a debounce, #554) and the Modal's focus return.
 *
 * Left as before: an open list (core closes only the list and shows the
 * selected name again); an IME composition; a picker outside a modal (the
 * block sidebar); and a core with WordPress/gutenberg#87302, where the key
 * reaches the Modal unprevented and closes it once by itself.
 *
 * Remove this workaround (these handlers, isEscapeWithListClosed(), the
 * ES5 twin in Paragraph Styles and their tests) when the plugin's minimum
 * WordPress version includes WordPress/gutenberg#87302.
 *
 * @param {Function} getRoot Returns the wrapper element, or null.
 * @return {{onKeyDownCapture: Function, onKeyDown: Function}} React props.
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
				cancelable: true
			}));
		}
	};
}

/**
 * The font family picker.
 *
 * @param {Object} props See buildComboboxProps().
 * @return {Object} Element.
 */
function FontPicker(props) {
	var components = window.wp.components;
	var element = window.wp.element;
	var createElement = element.createElement;

	// Hooks run unconditionally, before the control branch, so the hook
	// order is the same on every render (rules of hooks). The SelectControl
	// fallback simply never attaches the ref. wp.element has shipped both
	// hooks since WordPress 5.2, below this plugin's floor.
	var ref = element.useRef(null);
	// One handler pair for the life of the picker: the capture handler and
	// the bubble handler of one key event share its state.
	var escapeRef = element.useRef(null);
	if (!escapeRef.current) {
		escapeRef.current = buildEscapeHandlers(function () {
			return ref.current;
		});
	}
	element.useEffect(function () {
		var stopWatching = watchSuggestionsList(ref.current);
		var stopGuard = guardEnterWithoutMatches(ref.current);
		return function () {
			stopWatching();
			stopGuard();
		};
	}, []);

	if (components.ComboboxControl) {
		// The wrapper exists for the suggestions-list fixes and the Escape
		// handlers above.
		return createElement(
			'div',
			{
				className: 'typost-font-picker',
				ref: ref,
				onKeyDownCapture: escapeRef.current.onKeyDownCapture,
				onKeyDown: escapeRef.current.onKeyDown
			},
			createElement(components.ComboboxControl, buildComboboxProps(props))
		);
	}

	return createElement(components.SelectControl, buildSelectProps(props));
}

module.exports = {
	FontPicker: FontPicker,
	buildComboboxProps: buildComboboxProps,
	buildSelectProps: buildSelectProps,
	normalizeFontPickerValue: normalizeFontPickerValue,
	removeSuggestionsListFromTabOrder: removeSuggestionsListFromTabOrder,
	watchSuggestionsList: watchSuggestionsList,
	hasNoHighlightedRow: hasNoHighlightedRow,
	guardEnterWithoutMatches: guardEnterWithoutMatches,
	isEscapeWithListClosed: isEscapeWithListClosed,
	buildEscapeHandlers: buildEscapeHandlers
};
