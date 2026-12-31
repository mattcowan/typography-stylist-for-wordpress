/**
 * Typography Stylist - Paragraph Styles: Editor Script
 *
 * Hooks into both the inline editor (block-editor.js) and the Typography
 * Stylist block editor (edit.js) via window.typostHooks to render a
 * paragraph styles panel at the top of each modal.
 *
 * Features:
 * - Dropdown to apply a saved paragraph style
 * - "Save Current Settings as Style" for new styles
 * - Style badge when a style is active, with a line that says when the text
 *   differs from the style
 * - "Edit Style" (#467): an edit mode in which the editor's controls change
 *   the style. "Save Style…" overwrites the style with the current settings
 *   after a confirmation (the "Update Style" request of #452); "Cancel"
 *   puts the text back. Core Paragraph and Heading blocks keep their own
 *   "Update Style…"
 * - "Save as New Style…" to create a new style from current settings
 * - With "Only administrators can change paragraph styles" on, a user
 *   without manage_options gets no button that creates or changes a style
 * - "Detach Style" to remove class association and convert to inline styles
 *
 * Applies styles by dispatching the typost-apply-block-properties
 * CustomEvent (core's generic write bridge). Pure logic lives in
 * lib/ps-utils.js (window.typostPSUtils), shared with the Jest tests.
 */
(function() {
	'use strict';

	var el             = wp.element.createElement;
	var useState       = wp.element.useState;
	var useEffect      = wp.element.useEffect;
	var useRef         = wp.element.useRef;
	var useCallback    = wp.element.useCallback;
	var useMemo        = wp.element.useMemo;
	var SelectControl  = wp.components.SelectControl;
	var Button         = wp.components.Button;
	var TextControl    = wp.components.TextControl;
	var Modal          = wp.components.Modal;
	var __             = wp.i18n.__;
	var _n             = wp.i18n._n;
	var sprintf        = wp.i18n.sprintf;

	var utils                    = window.typostPSUtils;
	var findFontName             = utils.findFontName;
	var isStyleModified          = utils.isStyleModified;
	var resolveBrowserActiveStyleId = utils.resolveBrowserActiveStyleId;
	var resolvePanelScope        = utils.resolvePanelScope;
	var filterParagraphStyles    = utils.filterParagraphStyles;
	var BROWSER_PAGE_SIZE        = utils.BROWSER_PAGE_SIZE;
	var buildBrowserSampleText   = utils.buildBrowserSampleText;
	var readRecentStyleIds       = utils.readRecentStyleIds;
	var recordRecentStyleId      = utils.recordRecentStyleId;
	var groupParagraphStyles     = utils.groupParagraphStyles;
	var paginateGroups           = utils.paginateGroups;
	var flattenGroups            = utils.flattenGroups;
	var resolveBrowserCursorIndex = utils.resolveBrowserCursorIndex;
	var resolveBrowserCursorKey  = utils.resolveBrowserCursorKey;
	var findTypeAheadMatch       = utils.findTypeAheadMatch;
	var buildPropertiesFromState = utils.buildPropertiesFromState;
	var buildPropertiesForStyleSave = utils.buildPropertiesForStyleSave;
	var buildStyleUpdateProperties = utils.buildStyleUpdateProperties;
	var resolveStyleList         = utils.resolveStyleList;
	var buildApplyEventDetail    = utils.buildApplyEventDetail;
	var buildStylePreviewStyle   = utils.buildStylePreviewStyle;
	var buildStyleSampleSurface  = utils.buildStyleSampleSurface;
	var isCoreStyleBlock         = utils.isCoreStyleBlock;
	var getCoreBlockStyleRef     = utils.getCoreBlockStyleRef;
	var applyStyleToClassName    = utils.applyStyleToClassName;
	var removeStyleFromClassName = utils.removeStyleFromClassName;
	var findStyleByRef           = utils.findStyleByRef;
	var resolveBrowserLaunch     = utils.resolveBrowserLaunch;

	/**
	 * Toolbar icon: a swash "P". Drawn as one of a set with core's swash "T"
	 * (the two popover editors) and the Glyphs Panel swash "G", on a shared
	 * 256×256 grid and a common cap height, so the toolbar group reads as one
	 * family. Source: the core plugin's assets/images/icons/toolbar-p.svg.
	 *
	 * Square, unlike the "Ps" ligature this replaced — that mark needed a
	 * viewBox wider than tall to hold its cap height, and it no longer exists.
	 */
	var PS_ICON_PATH = 'M112.53,47.29c0-8.78-6.7-11.78-16.86-11.78h-13.4c-32.8,0-50.82,17.56-51.74,40.89,0,18.71,11.55,29.1,22.17,29.1,6.24,0,9.01-3,9.01-7.85,0-6.01-4.39-8.55-4.39-16.4,0-11.55,8.55-18.48,18.48-18.48,14.09,0,20.56,12.24,20.56,23.56,0,20.56-16.63,35.8-40.19,35.8S13.67,105.73,13.67,76.39c0-35.8,29.8-56.59,68.6-56.59h91.7c48.04,0,75.99,9.47,75.99,42.73s-27.95,43.89-76.69,43.89h-19.87v64.91c0,42.27-27.72,59.83-58.9,59.83-26.56,0-37.19-11.55-37.19-24.48,0-10.16,7.62-17.32,17.09-17.32,21.02,0,16.4,22.64,26.56,22.64,8.78,0,11.55-9.93,11.55-32.11V47.29ZM173.97,35.51h-13.63c-4.16,0-6.93,2.77-6.93,6.93v48.28h19.87c20.56,0,32.8-6.93,32.8-28.18s-12.24-27.03-32.11-27.03Z';

	function PSIcon() {
		return el('svg', {
			height: 24,
			width: 24,
			viewBox: '0 0 256 256',
			xmlns: 'http://www.w3.org/2000/svg',
			'aria-hidden': 'true',
			focusable: 'false'
		}, el('path', { d: PS_ICON_PATH, fill: 'currentColor' }));
	}

	// Get paragraph styles from localized data
	function getStyles() {
		return (window.typostData && window.typostData.paragraphStyles) || [];
	}

	// The theme's background and text color, for the browser sample's surface
	function getThemeColors() {
		var options = window.typostData && window.typostData.paragraphStylesOptions;
		return (options && options.themeColors) || {};
	}

	// DOM ids for the browser's listbox rows and group headings. One browser
	// is mounted at a time (openBrowser closes any previous one), so the
	// style id / group index alone keeps them unique.
	function rowDomId(styleId) {
		return 'typost-ps-browser-row-' + String(styleId).replace(/[^A-Za-z0-9_-]/g, '');
	}
	/** window.localStorage when the browser allows it, else null. */
	function storageOrNull() {
		try {
			return window.localStorage || null;
		} catch (e) {
			return null;
		}
	}

	function groupDomId(index) {
		return 'typost-ps-browser-group-' + index;
	}

	// The site's unit for new font sizes (#248): 'px' when the Options
	// setting "Write new font sizes in px" is on, else 'rem' (#233)
	function getNewFontSizeUnit() {
		return window.typostData && window.typostData.newFontSizeUnit === 'px' ? 'px' : 'rem';
	}

	// Whether the site has opted into the direct block toolbar button
	function toolbarButtonEnabled() {
		return !!(window.typostData &&
			window.typostData.paragraphStylesOptions &&
			window.typostData.paragraphStylesOptions.toolbarButton);
	}

	// Whether the current user may not create, change or delete styles: the
	// Options setting "Only administrators can change paragraph styles" is on
	// and the user is not an administrator (#452). The server enforces it;
	// this only hides the buttons. "0" and "false" are off.
	function styleChangesLocked() {
		var options = window.typostData && window.typostData.paragraphStylesOptions;
		return !!options && utils.isFlagEnabled(options.styleChangesLocked);
	}

	// Speak a message through the editor's live region, when there is one
	function speak(message, politeness) {
		if (message && window.wp && window.wp.a11y && typeof window.wp.a11y.speak === 'function') {
			window.wp.a11y.speak(message, politeness);
		}
	}

	/**
	 * Send "Update Style": one PATCH with the properties (#452). On success
	 * the style list is resolved again (the styles based on this one change
	 * with it) and written to typostData. The result's notify() fires
	 * typost-paragraph-styles-updated, so every use in the open editor
	 * changes: the CSS is rebuilt and read again from the server, and
	 * Typography Stylist blocks re-sync. The event's detail names the style
	 * and the editor the update came from, for listeners that treat the
	 * source text differently. The caller fires it after it has set the
	 * panel's result, so the re-synced block and the result render together
	 * (before, the help text showed for a moment between the two).
	 *
	 * @param {Object} style        The style to update (client shape).
	 * @param {Object} properties   buildStyleUpdateProperties() result.
	 * @param {Array}  styles       Every style.
	 * @param {string} editorSource 'inline' | 'qft' | 'inspector' | 'core-block'.
	 * @return {Promise<{style: Object, styles: Array, notify: Function}>} The updated
	 *         style and list, and the function that fires the event.
	 */
	function sendStyleUpdate(style, properties, styles, editorSource) {
		return wp.apiFetch({
			path: '/typost/v1/paragraph-styles/' + style.id,
			method: 'PATCH',
			data: { properties: properties },
		}).then(function(updatedStyle) {
			var updated = resolveStyleList(styles.map(function(s) {
				return String(s.id) === String(updatedStyle.id) ? updatedStyle : s;
			}));
			if (window.typostData) {
				window.typostData.paragraphStyles = updated;
			}
			var resolved = updatedStyle;
			for (var i = 0; i < updated.length; i++) {
				if (String(updated[i].id) === String(updatedStyle.id)) {
					resolved = updated[i];
					break;
				}
			}
			return {
				style: resolved,
				styles: updated,
				notify: function() {
					if (window.typostData) {
						document.dispatchEvent(new CustomEvent('typost-paragraph-styles-updated', {
							detail: { styleId: updatedStyle.id, editorSource: editorSource },
						}));
					}
				},
			};
		});
	}

	var styleUpdateCount = 0;

	/**
	 * State of "Update Style…" in one panel (#452): the confirmation, the
	 * request's busy state, the result, and where focus goes.
	 *
	 * - open(): shows the confirmation; focus goes to its "Cancel", which
	 *   carries the question as its description (the #420 pattern).
	 * - cancel(): closes it, sends nothing; focus goes back to "Update
	 *   Style…".
	 * - run(): one request. While it runs, "Yes, Update Style" shows busy and
	 *   is aria-disabled, never disabled: a disabled button loses focus to
	 *   the page body. Success closes the confirmation, shows and speaks the
	 *   result, and focuses the badge. A failure keeps the confirmation open
	 *   with the error (shown and spoken), focus on the button, and the
	 *   author's changes on the text.
	 *
	 * Focus moves through its own requests, not keepFocusInPanel(): each
	 * target is known, and the confirmation's buttons are not the panel's
	 * first controls.
	 *
	 * @param {Object} panelRef Ref to the panel's root element.
	 * @return {Object}
	 */
	function useStyleUpdate(panelRef) {
		var idRef = useRef(0);
		if (!idRef.current) {
			idRef.current = ++styleUpdateCount;
		}
		var confirmState = useState(false);
		var busyState    = useState(false);
		var statusState  = useState(null);
		var focusState   = useState(null);
		var busyRef      = useRef(false);
		var mountedRef   = useRef(true);
		var setConfirming = confirmState[1];
		var setBusy       = busyState[1];
		var setStatus     = statusState[1];
		var setFocus      = focusState[1];
		var focusRequest  = focusState[0];

		useEffect(function() {
			mountedRef.current = true;
			return function() {
				mountedRef.current = false;
			};
		}, []);

		// After the render that shows the target
		useEffect(function() {
			if (!focusRequest) return undefined;
			var timer = setTimeout(function() {
				var panel = panelRef.current;
				if (!panel) return;
				var target = panel.querySelector(focusRequest.selector) || panel.querySelector('.typost-ps-badge');
				if (target && typeof target.focus === 'function') {
					target.focus();
				}
			}, 0);
			return function() {
				clearTimeout(timer);
			};
		}, [focusRequest]);

		return {
			id: idRef.current,
			confirming: confirmState[0],
			busy: busyState[0],
			status: statusState[0],
			open: function() {
				setStatus(null);
				setConfirming(true);
				setFocus({ selector: '.typost-ps-confirm-cancel' });
			},
			cancel: function() {
				if (busyRef.current) return;
				setStatus(null);
				setConfirming(false);
				setFocus({ selector: '.typost-ps-update-btn' });
			},
			// Forget a result once the text differs from its style again
			clearStatus: function() {
				setStatus(null);
			},
			// Move focus to another element of the panel after the next render
			focusTo: function(selector) {
				setFocus({ selector: selector });
			},
			// Another style is shown: close the confirmation, keep focus
			// where it is. A request that runs still ends with its result.
			dismiss: function() {
				setStatus(null);
				if (!busyRef.current) {
					setConfirming(false);
				}
			},
			/**
			 * @param {Object}   style      The style to update.
			 * @param {Function} build      Returns the properties to send.
			 * @param {Array}    styles     Every style.
			 * @param {string}   source     The editor ('inline', 'qft', 'inspector', 'core-block').
			 * @param {Function} onSuccess  Called with sendStyleUpdate()'s result, only while the
			 *                              panel is still mounted (work that needs the panel or
			 *                              its host's state).
			 * @param {Function} [onSaved]  Called with the result even when the panel has gone:
			 *                              work on the content that must follow the saved style,
			 *                              by clientId through the store. It runs first.
			 */
			run: function(style, build, styles, source, onSuccess, onSaved) {
				if (busyRef.current || !style) return;
				var properties = build();
				if (!properties) return;
				busyRef.current = true;
				setBusy(true);
				setStatus(null);
				sendStyleUpdate(style, properties, styles, source).then(function(result) {
					busyRef.current = false;
					var text = sprintf(
						/* translators: %s: paragraph style name. */
						__('“%s” is updated. All text that uses this style changed.', 'typost-paragraph-styles'),
						style.name
					);
					// The result first, then the event: React renders the
					// re-synced block and the result together, so the help
					// text does not show in between
					if (mountedRef.current) {
						setBusy(false);
						setConfirming(false);
						setStatus({ type: 'success', text: text });
					}
					result.notify();
					if (onSaved) {
						// The style is saved whatever happens here: a failure in
						// this follow-up must not report the save as failed
						try {
							onSaved(result);
						} catch (e) {
							// Nothing to undo; the block keeps its own values
						}
					}
					// Spoken also when the author has moved on (another block
					// selected, the dialog closed): the request was theirs
					speak(text, 'polite');
					if (!mountedRef.current) return;
					setFocus({ selector: '.typost-ps-badge' });
					if (onSuccess) {
						onSuccess(result);
					}
				}).catch(function(error) {
					busyRef.current = false;
					var text = sprintf(
						/* translators: 1: paragraph style name, 2: the reason from the server, a full sentence. */
						__('“%1$s” did not change. %2$s Your changes stay.', 'typost-paragraph-styles'),
						style.name,
						utils.styleRequestErrorText(error, __('The server did not answer.', 'typost-paragraph-styles'))
					);
					speak(text, 'assertive');
					if (!mountedRef.current) return;
					setBusy(false);
					setStatus({ type: 'error', text: text });
				});
			},
		};
	}

	/**
	 * The confirmation of "Update Style…" (#452; "Save Style…" in the edit
	 * mode, #467): the question, an error after a failed request, "Cancel"
	 * and "Yes, Update Style". Escape works as its "Cancel".
	 *
	 * @param {Object}   updater useStyleUpdate() result.
	 * @param {Object}   style   The style.
	 * @param {boolean}  isBlock The update comes from a whole block, not selected text.
	 * @param {Function} onYes   Sends the update.
	 */
	function renderStyleUpdateConfirm(updater, style, isBlock, onYes) {
		var messageId = 'typost-ps-confirm-message-' + updater.id;
		var errorId = 'typost-ps-confirm-error-' + updater.id;
		var error = updater.status && updater.status.type === 'error' ? updater.status.text : '';
		var question = isBlock
			? /* translators: %s: paragraph style name. */ __('Update “%s” on all pages? The style changes to match this block. All text and blocks that use the style change. You cannot undo this.', 'typost-paragraph-styles')
			: /* translators: %s: paragraph style name. */ __('Update “%s” on all pages? The style changes to match this text. All text and blocks that use the style change. You cannot undo this.', 'typost-paragraph-styles');
		// Escape closes only the confirmation, as its Cancel does, and
		// focus goes back to the button that opened it (#467 review).
		// preventDefault() keeps the key from the edit mode's Escape in the
		// block sidebar (onEditKeyDown) and from core's Modal, which both
		// skip an event that is defaultPrevented (Modal: WordPress 7.1.5,
		// handleEscapeKeyDown). While the request runs, cancel() does
		// nothing, so Escape cannot end the mode in the middle of a save.
		// Measured: without preventDefault() the closed confirmation takes
		// the focused button out of the page before the key bubbles on, and
		// neither listener acts; but on a busy confirmation nothing leaves
		// the page, and the key ended the mode.
		function onKeyDown(e) {
			if (e.key !== 'Escape' || e.defaultPrevented) return;
			e.preventDefault();
			updater.cancel();
		}
		return el('div', { className: 'typost-ps-confirm', onKeyDown: onKeyDown },
			el('p', { id: messageId, className: 'typost-ps-confirm-message' }, sprintf(question, style.name)),
			error && el('p', { id: errorId, className: 'typost-ps-confirm-error' }, error),
			el('div', { className: 'typost-ps-save-actions' },
				el(Button, {
					variant: 'secondary',
					className: 'typost-ps-confirm-cancel',
					onClick: updater.cancel,
					'aria-describedby': messageId,
					size: 'small',
				}, __('Cancel', 'typost-paragraph-styles')),
				el(Button, {
					variant: 'primary',
					className: 'typost-ps-confirm-yes',
					onClick: onYes,
					isBusy: updater.busy,
					// Not disabled: focus stays on the button while it works
					'aria-disabled': updater.busy ? 'true' : undefined,
					'aria-describedby': error ? errorId : undefined,
					size: 'small',
				}, __('Yes, Update Style', 'typost-paragraph-styles'))
			)
		);
	}

	// Resolve a font name from a numeric font ID. A style may reference any font
	// source, so search all of them — uploaded kits alone would report "Default"
	// for every Adobe, manual, or adopted Font Library face.
	function getFontName(fontId) {
		var data = window.typostData || {};
		var fonts = [].concat(
			data.fonts || [],
			data.adobeFonts || [],
			data.manualFonts || [],
			data.adoptedWpFonts || []
		);
		return findFontName(fontId, fonts) || __('Default', 'typost-paragraph-styles');
	}

	// Dispatch the apply event for a style (or a detach when style is null).
	// applyTo 'selection' scopes it to the selected text; omitted means
	// block-level, which is what a paragraph style normally describes.
	// savedFromSelection: the style was just saved from the selected text.
	function dispatchApply(style, editorSource, detachProperties, applyTo, savedFromSelection) {
		document.dispatchEvent(new CustomEvent('typost-apply-block-properties', {
			detail: buildApplyEventDetail(style, editorSource, detachProperties, applyTo, savedFromSelection),
		}));
	}

	// Whether a Save in this panel builds the style from selected text: the
	// inline editor always works on its selection, the Quick Feature Toggles
	// with text selected (#303)
	function savesFromSelection(editorSource, scope) {
		return editorSource === 'inline' || scope.applyTo === 'selection';
	}

	// -------------------------------------------------------------------------
	// Styles on core Paragraph and Heading blocks (#219)
	// -------------------------------------------------------------------------

	// The block a toolbar button was clicked in: the selected block.
	function getSelectedBlock() {
		if (!window.wp || !wp.data || !wp.data.select) return null;
		var store = wp.data.select('core/block-editor');
		return store && store.getSelectedBlock ? store.getSelectedBlock() : null;
	}

	function getBlockClassName(clientId) {
		if (!clientId || !window.wp || !wp.data) return '';
		var attrs = wp.data.select('core/block-editor').getBlockAttributes(clientId);
		return (attrs && attrs.className) || '';
	}

	/**
	 * Tell the author what Detach removed from a whole block, and that em
	 * values became px (#346). An editor notice, because Detach can come
	 * from the style browser, which closes, so a panel cannot hold it. It
	 * stays until dismissed, and core speaks it. Nothing to say, no notice,
	 * and an earlier Detach's notice goes.
	 *
	 * @param {{removed: string[], emConverted: boolean, followsTextSize: boolean}} result See buildDetachBlockSettings().
	 */
	function showDetachNotice(result) {
		var notices = window.wp && wp.data && wp.data.dispatch && wp.data.dispatch('core/notices');
		if (!result || !notices || !notices.createNotice) return;
		var labels = {
			textColor: __('text color', 'typost-paragraph-styles'),
			textStrokeWidth: __('outline', 'typost-paragraph-styles'),
			firstLineIndent: __('first line indent', 'typost-paragraph-styles'),
			indentAfterSame: __('“Indent the first line only after a paragraph with the same style”', 'typost-paragraph-styles'),
			wordSpacing: __('word spacing', 'typost-paragraph-styles'),
			textWrap: __('line breaking', 'typost-paragraph-styles'),
			hyphens: __('hyphenation', 'typost-paragraph-styles'),
			alignment: __('justified alignment', 'typost-paragraph-styles'),
			alignLast: __('last line alignment', 'typost-paragraph-styles'),
			grepRules: __('GREP rules', 'typost-paragraph-styles'),
			nestedRules: __('nested styles', 'typost-paragraph-styles'),
			fontId: __('font', 'typost-paragraph-styles'),
			fontWeight: __('font weight', 'typost-paragraph-styles'),
			fontStyle: __('font style', 'typost-paragraph-styles'),
			fontSize: __('font size', 'typost-paragraph-styles'),
			letterSpacing: __('letter spacing', 'typost-paragraph-styles'),
			lineHeight: __('line height', 'typost-paragraph-styles'),
			features: __('OpenType features', 'typost-paragraph-styles'),
			fontVariationSettings: __('variable font axes', 'typost-paragraph-styles'),
			initialHang: __('first letter hang', 'typost-paragraph-styles'),
			textCase: __('case', 'typost-paragraph-styles'),
		};
		var names = (result.removed || []).map(function(key) { return labels[key] || key; });
		var parts = [];
		if (names.length) {
			parts.push(sprintf(
				/* translators: %s: comma-separated list of style settings. */
				__('Detach Style removed these settings from the block: %s.', 'typost-paragraph-styles'),
				names.join(', ')
			));
		}
		if (result.emConverted) {
			parts.push(__('Some values set in em are now in px, at the current text size.', 'typost-paragraph-styles'));
		}
		// #363: core's controls cannot show a calc() value
		if (result.followsTextSize) {
			parts.push(__('Some indents or spacing now follow the text size as it changes with the screen width. The block’s sidebar shows them as empty: type a value there to replace one.', 'typost-paragraph-styles'));
		}
		if (parts.length) {
			notices.createNotice('info', parts.join(' '), { id: 'typost-ps-detach', isDismissible: true });
		} else if (notices.removeNotice) {
			// An earlier Detach's notice would no longer match this block
			notices.removeNotice('typost-ps-detach');
		}
	}

	// A Typography Stylist block keeps its values in its own apply handler
	document.addEventListener('typost-paragraph-style-detached', function(e) {
		showDetachNotice(e.detail);
	});

	/**
	 * Apply a style to a whole core block (style), or detach it (null).
	 *
	 * The style lives in the block's className as `typost-styled
	 * typost-ps-N`: core serializes className into the block comment and
	 * the root element's class, so the block stays valid, and the
	 * generator's block-level selector renders it. The block's own sidebar
	 * settings are inline styles or `!important` preset classes, so they
	 * still win over the style. One undo step, like any attribute change.
	 */
	function setCoreBlockStyle(clientId, style) {
		if (!clientId || !window.wp || !wp.data) return;
		var current = getBlockClassName(clientId);
		var next = style ? applyStyleToClassName(current, style.id) : removeStyleFromClassName(current);
		var update = { className: next };
		if (!style) {
			// Detach keeps the style's alignment (#207, PR #329 review) on a
			// block without one of its own, in the attribute its version uses
			var detached = findStyleByRef(getStyles(), getCoreBlockStyleRef(current));
			var editor = wp.data.select('core/block-editor');
			var blockType = window.wp.blocks && wp.blocks.getBlockType ? wp.blocks.getBlockType(editor.getBlockName(clientId)) : null;
			var isRtl = !!(wp.i18n && wp.i18n.isRTL && wp.i18n.isRTL());
			var alignUpdate = detached
				? utils.buildCoreBlockAlignUpdate(blockType, editor.getBlockAttributes(clientId), (detached.properties || {}).alignment, isRtl)
				: null;
			if (alignUpdate) {
				Object.assign(update, alignUpdate);
			}
			// The values a block setting can hold stay on the block (#346).
			// It reads the alignment's update too, which can be in style. A
			// first line indent goes to core's Text indent where the block
			// type has it (#348: Paragraph from WordPress 7.0, not Heading),
			// and only where it showed
			if (detached) {
				var kept = utils.buildDetachBlockSettings(
					detached.properties,
					Object.assign({}, editor.getBlockAttributes(clientId), alignUpdate),
					{
						isRtl: isRtl,
						palette: utils.readEditorPalette(),
						fontSizePx: utils.measureBlockFontSize(clientId),
						coreBlock: true,
						hasGrepRules: !!(detached.grepRules && detached.grepRules.length),
						hasNestedRules: !!(detached.nestedRules && detached.nestedRules.length),
						textIndent: utils.readTextIndentSupport(editor.getBlockName(clientId)),
						followsSameStyle: utils.blockCarriesStyle(utils.readPreviousBlock(clientId), detached),
						// The size its em values resolved against (#363)
						emBasis: utils.coreDetachEmBasis(detached.properties, editor.getBlockAttributes(clientId)),
					}
				);
				Object.assign(update, kept.attributes);
				showDetachNotice(kept);
			}
		}
		// One attribute change, so Detach stays one undo step
		wp.data.dispatch('core/block-editor').updateBlockAttributes(clientId, update);
		if (style) {
			// Core no longer loads every Adobe Fonts kit in the editor (#230)
			var kits = window.typostFontKits;
			if (kits && typeof kits.ensureFontIds === 'function' && style.properties) {
				kits.ensureFontIds([style.properties.fontId]);
			}
		}
	}

	/**
	 * The Paragraph Style picker of the Typography Stylist block's sidebar
	 * panel and of the Quick Feature Toggles (#453). The author types to
	 * find a style: the list holds the styles whose "Name — Font (weight)"
	 * label contains the text, so a style name and a font name both match.
	 * Where wp.components has no ComboboxControl it is the plain select.
	 *
	 * Module scope on purpose: a component defined inside the panel is a new
	 * component on every render, which would remount the field and drop focus.
	 * The prop builders and the Tab-order fix are in ps-utils.js (Jest tests).
	 *
	 * @param {Object} props See buildStyleComboboxProps() in ps-utils.js
	 */
	function StylePicker(props) {
		// Hooks run before the branch so their order never changes; the
		// select never attaches the ref.
		var wrapRef = useRef(null);
		// One handler pair for the life of the picker: the capture and the
		// bubble handler of one key event share its state
		var escapeRef = useRef(null);
		if (!escapeRef.current) {
			escapeRef.current = utils.buildEscapeHandlers(function() {
				return wrapRef.current;
			});
		}
		useEffect(function() {
			var stopWatching = utils.watchSuggestionsList(wrapRef.current);
			var stopGuard = utils.guardEnterWithoutMatches(wrapRef.current);
			return function() {
				stopWatching();
				stopGuard();
			};
		}, []);

		if (wp.components.ComboboxControl) {
			// The wrapper keeps core's suggestions list out of the Tab order
			// (QA finding SR-5), stops Enter from applying a style the
			// list no longer shows, and lets Escape close a dialog while the
			// list is closed (#585)
			return el('div', {
				className: 'typost-ps-style-picker',
				ref: wrapRef,
				onKeyDownCapture: escapeRef.current.onKeyDownCapture,
				onKeyDown: escapeRef.current.onKeyDown,
			},
				el(wp.components.ComboboxControl, utils.buildStyleComboboxProps(props))
			);
		}
		return el(SelectControl, utils.buildStyleSelectProps(props));
	}

	// -------------------------------------------------------------------------
	// Edit mode (#467): "Edit Style" changes the style with the editor's own
	// controls. The controls keep writing the block (its attributes, or the
	// spans of the selected text), so the text shows each change; the block
	// is put back as it was when the mode ends without a save. While the mode
	// is on, the post cannot be saved or autosaved: the staged values never
	// reach the saved post.
	// -------------------------------------------------------------------------

	// The one mode of the editor; the panels subscribe to it
	var editRegistry = utils.createStyleEditRegistry();
	var EDIT_LOCK_NAME = 'typost-ps-style-edit';
	// Listeners that live as long as a mode: added by startStyleEdit(),
	// removed by endStyleEdit()
	var editUnsubscribeStore = null;
	var editStoreTimer = null;
	var editPanelTimer = null;
	var editKeyListening = false;

	// Lock or unlock saving and autosaving the post. lockPostAutosaving()
	// is newer than the plugin's oldest WordPress, so it is checked.
	function setPostSavingLocked(locked) {
		var editor = null;
		try {
			editor = window.wp && wp.data && wp.data.dispatch ? wp.data.dispatch('core/editor') : null;
		} catch (e) {
			editor = null;
		}
		if (!editor) return;
		var save = locked ? editor.lockPostSaving : editor.unlockPostSaving;
		var autosave = locked ? editor.lockPostAutosaving : editor.unlockPostAutosaving;
		if (typeof save === 'function') save(EDIT_LOCK_NAME);
		if (typeof autosave === 'function') autosave(EDIT_LOCK_NAME);
	}

	function dispatchEditModeEvent(mode, active, restored, reason) {
		document.dispatchEvent(new CustomEvent('typost-paragraph-style-edit-mode', {
			detail: utils.buildEditModeEventDetail(mode, active, restored, reason),
		}));
	}

	// After a store change, once React has rendered it: another block
	// selected, the block gone, or (a whole block) the style replaced. Not
	// in the subscriber, which runs inside the dispatch.
	function onEditStoreChange() {
		if (editStoreTimer !== null) return;
		editStoreTimer = setTimeout(function() {
			editStoreTimer = null;
			var mode = editRegistry.get();
			if (!mode) return;
			var store = wp.data.select('core/block-editor');
			var reason = utils.resolveEditModeEnd(mode, {
				selectedClientId: store.getSelectedBlockClientId(),
				attributes: store.getBlockAttributes(mode.clientId),
			});
			if (reason) {
				endStyleEdit(reason);
			}
		}, 0);
	}

	// Escape in the block sidebar ends a mode that began there. In the
	// dialogs, Escape closes the dialog, and that ends the mode. A control
	// that uses Escape itself (an open list) marks it as handled.
	function onEditKeyDown(e) {
		if (e.key !== 'Escape' || e.defaultPrevented) return;
		var target = e.target;
		if (!target || typeof target.closest !== 'function' || !target.closest('.block-editor-block-inspector')) return;
		endStyleEdit('escape');
	}

	/**
	 * Start the edit mode for a panel's style on the selected block.
	 *
	 * @param {string} source 'inspector' | 'qft' | 'inline'
	 * @param {Object} style  The active style.
	 * @param {Object} scope  resolvePanelScope() result at the click.
	 * @return {boolean} Whether the mode started.
	 */
	function startStyleEdit(source, style, scope) {
		if (!style || styleChangesLocked() || !window.wp || !wp.data) return false;
		var store = wp.data.select('core/block-editor');
		var clientId = store.getSelectedBlockClientId();
		var snapshot = clientId ? utils.buildEditModeSnapshot(store.getBlockAttributes(clientId)) : null;
		if (!snapshot) return false;
		var mode = {
			clientId: clientId,
			styleId: style.id,
			styleName: style.name,
			source: source,
			applyTo: scope ? scope.applyTo : undefined,
			// The block's attributes hold the style's values: the block
			// sidebar, and the Quick Feature Toggles with only a caret
			blockScope: source !== 'inline' && !(scope && scope.applyTo === 'selection'),
			snapshot: snapshot,
		};
		try {
			editRegistry.start(mode);
		} finally {
			// Also when a panel's listener threw: the mode is on, so it gets
			// its lock and the listeners that end it
			if (editRegistry.get() === mode) {
				setPostSavingLocked(true);
				editUnsubscribeStore = wp.data.subscribe(onEditStoreChange);
				if (source === 'inspector') {
					document.addEventListener('keydown', onEditKeyDown);
					editKeyListening = true;
				}
				dispatchEditModeEvent(mode, true, false);
			}
		}
		return editRegistry.get() === mode;
	}

	/**
	 * End the edit mode. Every end but a save (and a block or a text that
	 * lost its style, or a block that is gone) puts the block back as it was
	 * at the start. The
	 * event goes first, so the editors drop changes they have not applied
	 * yet, then the attributes go back in one change through the store
	 * (not the block's own setter, which would list them as overrides).
	 *
	 * @param {string}      reason     Why it ends (see editModeEndRestores()).
	 * @param {Object|null} [onlyMode] End only this mode: a save that comes
	 *                                 back after its mode has ended leaves a
	 *                                 newer mode alone.
	 * @return {Object|null} The mode that ended.
	 */
	function endStyleEdit(reason, onlyMode) {
		// The order and the failure handling are in runEditModeEnd(): the
		// listeners and the lock go before the panels hear the end, so a
		// panel that throws cannot leave the post locked
		return utils.runEditModeEnd(editRegistry, reason, onlyMode || null, {
			release: function() {
				if (editUnsubscribeStore) {
					editUnsubscribeStore();
					editUnsubscribeStore = null;
				}
				clearTimeout(editStoreTimer);
				editStoreTimer = null;
				clearTimeout(editPanelTimer);
				editPanelTimer = null;
				if (editKeyListening) {
					document.removeEventListener('keydown', onEditKeyDown);
					editKeyListening = false;
				}
				setPostSavingLocked(false);
			},
			dispatch: function(mode, restores, why) {
				dispatchEditModeEvent(mode, false, restores, why);
			},
			restore: function(mode) {
				var store = wp.data.select('core/block-editor');
				var patch = utils.buildEditModeRestore(mode.snapshot, store.getBlockAttributes(mode.clientId));
				if (patch) {
					wp.data.dispatch('core/block-editor').updateBlockAttributes(mode.clientId, patch);
				}
			},
		});
	}

	// A panel left the page. When none of the mode's own editor is back
	// after the current task (a remount: StrictMode, the sidebar's extra
	// render), its dialog or the sidebar has closed, and the mode ends.
	function checkEditSourcePanel() {
		clearTimeout(editPanelTimer);
		editPanelTimer = setTimeout(function() {
			editPanelTimer = null;
			if (editRegistry.get() && !editRegistry.hasSourcePanel()) {
				endStyleEdit('closed');
			}
		}, 0);
	}

	/**
	 * ParagraphStylesPanel component.
	 *
	 * Props:
	 *   editorSource: 'inline' | 'qft' | 'inspector' — which editor this panel is in
	 */
	function ParagraphStylesPanel(props) {
		var editorSource = props.editorSource;

		var styles          = getStyles();
		var selectedStyle   = useState('');
		var selectedStyleId = selectedStyle[0];
		var setSelectedStyleId = selectedStyle[1];

		var savingState = useState(false);
		var isSaving    = savingState[0];
		var setIsSaving = savingState[1];

		var showSave    = useState(false);
		var isShowSave  = showSave[0];
		var setShowSave = showSave[1];

		var nameState   = useState('');
		var styleName   = nameState[0];
		var setStyleName = nameState[1];

		var stylesState     = useState(styles);
		var currentStyles   = stylesState[0];
		var setCurrentStyles = stylesState[1];

		// Active style ID detected from the editor (read from format attributes)
		var activeStyleState = useState(0);
		var activeStyleId    = activeStyleState[0];
		var setActiveStyleId = activeStyleState[1];

		// "Save as New" mode
		var saveAsNewState   = useState(false);
		var isSaveAsNew      = saveAsNewState[0];
		var setIsSaveAsNew   = saveAsNewState[1];

		var saveAsNewNameState = useState('');
		var saveAsNewName      = saveAsNewNameState[0];
		var setSaveAsNewName   = saveAsNewNameState[1];

		// Most actions here remove the control that was used: the panel
		// switches between its badge and its select, Update Style shows only
		// while the style is modified, and the save forms close. Focus then
		// fell to the page body, where Escape no longer closed the modal.
		// After such an action focus goes back into the panel: the open save
		// form's name field, else the badge, else the first control.
		var panelRef        = useRef(null);
		var refocusRef      = useRef(false);
		var refocusTimerRef = useRef(null);
		var savingRef       = useRef(false);
		savingRef.current   = isSaving;
		// "Update Style…" and its confirmation (#452)
		var updater         = useStyleUpdate(panelRef);
		// The dialogs speak "use Edit Style at the top" once (#452, #467)
		var hintSpokenRef   = useRef(false);

		// The edit mode (#467). The panel belongs to the block selected when
		// it mounted (the block sidebar and the dialogs show one block). The
		// mode is the editor's one mode, shown here when it is on this block.
		var panelClientIdRef = useRef(null);
		if (panelClientIdRef.current === null) {
			var blockStore = window.wp && wp.data ? wp.data.select('core/block-editor') : null;
			panelClientIdRef.current = (blockStore && blockStore.getSelectedBlockClientId()) || '';
		}
		var registryModeState = useState(editRegistry.get());
		var registryMode      = registryModeState[0];
		var setRegistryMode   = registryModeState[1];
		var editMode = registryMode && registryMode.clientId === panelClientIdRef.current && !styleChangesLocked()
			? registryMode
			: null;
		var editingRef = useRef(false);
		editingRef.current = !!editMode;
		// Registered once, so the listener keeps the first render's updater.
		// That works because updater.dismiss() and updater.focusTo() use only
		// state setters and refs, which React keeps stable. A value read
		// from a render (state, props) added to them would be stale here.
		useEffect(function() {
			var token = editRegistry.mountPanel(panelClientIdRef.current, editorSource);
			setRegistryMode(editRegistry.get());
			var unsubscribe = editRegistry.subscribe(function(event) {
				setRegistryMode(editRegistry.get());
				// A save ends the mode inside "Update Style"'s own success
				// path, which shows the result and focuses the badge
				if (event.type !== 'end' || event.reason === 'saved' || event.mode.clientId !== panelClientIdRef.current) return;
				updater.dismiss();
				// Save Style… and Cancel leave with the mode: focus that was
				// on them goes to "Edit Style"
				var panel = panelRef.current;
				if (panel && panel.contains(panel.ownerDocument.activeElement)) {
					updater.focusTo('.typost-ps-edit-btn');
				}
			});
			return function() {
				unsubscribe();
				editRegistry.unmountPanel(token);
				checkEditSourcePanel();
			};
		}, []); // eslint-disable-line react-hooks/exhaustive-deps -- one registration per mounted panel

		function keepFocusInPanel() {
			refocusRef.current = true;
		}
		useEffect(function() {
			var root = panelRef.current;
			if (!refocusRef.current || !root) return;
			var doc = root.ownerDocument;
			// The used control is still there (Update Style waits for its
			// request): try again on the next render
			if (root.contains(doc.activeElement)) return;
			// One action can render several times (a legacy root, before
			// WordPress 6.2, renders each state change in a promise callback
			// on its own), and an in-between view may not be the last one:
			// act once they are done
			clearTimeout(refocusTimerRef.current);
			refocusTimerRef.current = setTimeout(function() {
				// While a save request runs, its view is not the last one:
				// Firefox drops focus from the Save button when it is
				// disabled, focus goes to the name field, and the field goes
				// when the form closes on success. Keep the flag until then.
				refocusRef.current = savingRef.current;
				var panel = panelRef.current;
				var active = doc.activeElement;
				// The panel is gone, or the author has moved focus elsewhere
				if (!panel || (active && active !== doc.body)) return;
				var target = panel.querySelector('.typost-ps-save-form input') ||
					panel.querySelector('.typost-ps-badge') ||
					// Not the style combobox (#453): before WordPress 6.6 focus
					// opens its list, and the first Escape then closes only the
					// list, not the dialog (#585)
					panel.querySelector('button:not([disabled]), select:not([disabled]), input:not([disabled]):not([role="combobox"])');
				if (target) {
					target.focus();
				}
			}, 0);
		});
		useEffect(function() {
			return function() {
				clearTimeout(refocusTimerRef.current);
			};
		}, []);

		// Sync styles from typostData on mount and when notified of external changes.
		useEffect(function() {
			setCurrentStyles(getStyles());
			function onStylesUpdated() {
				setCurrentStyles(getStyles());
			}
			document.addEventListener('typost-paragraph-styles-updated', onStylesUpdated);
			return function() {
				document.removeEventListener('typost-paragraph-styles-updated', onStylesUpdated);
			};
		}, []);

		// Detect active style from editor state: the selection's style in
		// the Quick Feature Toggles with text selected, else the block's (#303)
		useEffect(function() {
			if (!window.typostHooks) return;
			var styleId = resolvePanelScope(editorSource, getCurrentState()).activeStyleId;
			if (styleId) {
				setActiveStyleId(styleId);
				setSelectedStyleId(String(styleId));
			}
		}, [editorSource]);

		// The block sidebar's panel stays mounted while its block is
		// selected, so it follows the block's style class: a style applied
		// from the toolbar's style browser or the Quick Feature Toggles, or
		// a Detach there, shows here at once (#452). Read from the store,
		// not through the editor state filter, so a keystroke costs one
		// attribute read.
		useEffect(function() {
			if (editorSource !== 'inspector' || !window.wp || !wp.data || !wp.data.subscribe) return undefined;
			function readBlockStyleId() {
				var store = wp.data.select('core/block-editor');
				var clientId = store && store.getSelectedBlockClientId ? store.getSelectedBlockClientId() : null;
				var attrs = clientId ? store.getBlockAttributes(clientId) : null;
				var match = attrs && typeof attrs.styleClass === 'string' ? attrs.styleClass.match(/typost-ps-(\d+)/) : null;
				return match ? parseInt(match[1], 10) : 0;
			}
			var last = readBlockStyleId();
			return wp.data.subscribe(function() {
				var next = readBlockStyleId();
				if (next === last) return;
				last = next;
				setActiveStyleId(next);
				setSelectedStyleId(next ? String(next) : '');
			});
		}, [editorSource]);

		// What the panel checks after a change of the editor's stores. Each
		// check gets the editor state that the one subscription below read.
		var storeChecksRef = useRef({ textStyle: null, modified: null, savedLook: null });

		// The dialogs' panels stay mounted too while the style of their text
		// changes without them (#635): "Clear" and an undo of it in the inline
		// editor, "Clear All" in the Quick Feature Toggles. The panel kept the
		// style it had read when it mounted. Only a change of the style is
		// followed, so a style that was picked here and waits for the host's
		// question stays on the badge.
		useEffect(function() {
			if (editorSource === 'inspector' || !window.typostHooks) return undefined;
			var checks = storeChecksRef.current;
			var last = resolvePanelScope(editorSource, getCurrentState()).activeStyleId;
			checks.textStyle = function(state) {
				var scope = resolvePanelScope(editorSource, state);
				var next = scope.activeStyleId;
				if (next === last) return;
				last = next;
				setActiveStyleId(next);
				setSelectedStyleId(next ? String(next) : '');
				// An edit mode begun on text in this dialog ends when its style
				// leaves the text, as a whole-block mode does in
				// resolveEditModeEnd(): "Clear" or "Clear All" is the author's
				// later action, so the text stays clear. Without this the close
				// of the dialog put the style back. The scope is compared too:
				// with no text selected, the Quick Feature Toggles report the
				// block's style, which says nothing about the text.
				var mode = editRegistry.get();
				if (mode && mode.source === editorSource && !mode.blockScope && mode.applyTo === scope.applyTo &&
					mode.clientId === panelClientIdRef.current && String(mode.styleId) !== String(next)) {
					endStyleEdit('style-changed', mode);
				}
			};
			return function() {
				checks.textStyle = null;
			};
		}, [editorSource]); // eslint-disable-line react-hooks/exhaustive-deps -- reads through the filter, the registry and refs

		// One subscription for the checks, and one read of the editor state
		// for each change: every read runs the filters of all extensions. Both
		// checks can share it, because an edit mode shown here began in the
		// same editor (the block sidebar and the Quick Feature Toggles report
		// one state).
		//
		// A store change is checked after the current task, not in the
		// subscriber (#527): the subscriber runs inside the dispatch,
		// before React renders the block, and the block's state provider
		// (the 'qft' filter) reads values the block sets while it renders,
		// so it still reported the state before the change. React renders
		// a store update (useSelect) and an event's update before the next
		// task, so a 0 ms timer reads the new state. With React 18 a later
		// store change usually came after that render and hid the
		// problem; with React 19 often none came. One timer covers a burst
		// of changes (a keystroke changes the store several times). The
		// block must not write a value it is about to replace (#527 found
		// the style sync doing that, use-paragraph-style-sync.js): a read
		// at that moment flips "modified" and clears "is updated".
		useEffect(function() {
			if (!window.typostHooks || !window.wp || !wp.data || !wp.data.subscribe) return undefined;
			var timer = null;
			function runChecks() {
				timer = null;
				var checks = storeChecksRef.current;
				if (!checks.textStyle && !checks.modified && !checks.savedLook) return;
				var state = getCurrentState();
				if (checks.textStyle) checks.textStyle(state);
				if (checks.modified) checks.modified(state);
				if (checks.savedLook) checks.savedLook(state);
			}
			var unsubscribe = wp.data.subscribe(function() {
				if (timer === null) {
					timer = setTimeout(runChecks, 0);
				}
			});
			return function() {
				clearTimeout(timer);
				unsubscribe();
			};
		}, [editorSource]); // eslint-disable-line react-hooks/exhaustive-deps -- reads through the filter and refs

		// The style shown before the last pick, so a cancelled apply (the
		// host asked before replacing the selection's own styling and the
		// author said no) can put the badge back. The host reports the cancel
		// through typost-paragraph-style-apply-cancelled; without this the
		// panel kept showing a style that was never applied. Only the inline
		// panel (its style browser's picks) uses it; the block's panels read
		// the style back from the editor state instead.
		var lastActiveRef = useRef({ id: 0, selected: '' });
		function rememberActive() {
			lastActiveRef.current = { id: activeStyleId, selected: selectedStyleId };
		}
		useEffect(function() {
			var editorType = editorSource === 'inspector' ? 'qft' : editorSource;
			function onCancelled(e) {
				if (!e.detail || e.detail.source !== editorType) return;
				if (editorSource !== 'inline') {
					// Nothing was applied, so the block reports the style that
					// is really there. The Inspector's panel reads the same
					// 'qft' state and hears this cancel too, and a style
					// saved from a selection was never picked here (#303)
					var styleId = resolvePanelScope(editorSource, getCurrentState()).activeStyleId;
					setActiveStyleId(styleId);
					setSelectedStyleId(styleId ? String(styleId) : '');
					return;
				}
				setActiveStyleId(lastActiveRef.current.id);
				setSelectedStyleId(lastActiveRef.current.selected);
			}
			document.addEventListener('typost-paragraph-style-apply-cancelled', onCancelled);
			return function() {
				document.removeEventListener('typost-paragraph-style-apply-cancelled', onCancelled);
			};
		}, [editorSource]);

		// "Browse styles…" (inline editor): the visual browser replaces the
		// native select there — a select with no preview was unusable at a
		// few hundred styles (QA §4, decision 3). The browser applies through
		// the inline route and reports back so the badge follows.
		// Opening a second Modal makes WordPress close this one (the Glyphs
		// panel documents the same), so the host's saved selection range goes
		// with the browser and comes back through typost_extension_panel_closed,
		// which reopens the inline modal where the author left it.
		// The host's selectedText (the selection sliced when the modal opened,
		// or the whole text with a caret only) is read here, before the
		// forced close resets it, so the browser rows can sample it.
		function openBrowserFromPanel() {
			var host = props.hostState || {};
			var range = (typeof host.savedSelectionStart === 'number' && typeof host.savedSelectionEnd === 'number')
				? { start: host.savedSelectionStart, end: host.savedSelectionEnd }
				: null;
			openBrowser({
				editorSource: 'inline',
				hasSelection: true,
				selectedText: host.selectedText || '',
				state: getCurrentState(),
				onClosed: function() {
					if (window.typostHooks) {
						window.typostHooks.doAction('typost_extension_panel_closed', 'inline', { range: range, reopenHost: true });
					}
				},
				onApplied: function(style) {
					rememberActive();
					setActiveStyleId(style ? style.id : 0);
					setSelectedStyleId(style ? String(style.id) : '');
				},
			});
		}

		// Look up the active style object
		var activeStyle = useMemo(function() {
			if (!activeStyleId) return null;
			for (var i = 0; i < currentStyles.length; i++) {
				if (String(currentStyles[i].id) === String(activeStyleId)) {
					return currentStyles[i];
				}
			}
			return null;
		}, [activeStyleId, currentStyles]);

		// In the edit mode the panel shows the mode's style and reads the
		// editor the mode began in (#467): a whole-block mode begun in the
		// sidebar stays whole-block in the Quick Feature Toggles
		var modeStyleId = editMode ? editMode.styleId : 0;
		var shownStyle = useMemo(function() {
			if (!modeStyleId) return activeStyle;
			for (var i = 0; i < currentStyles.length; i++) {
				if (String(currentStyles[i].id) === String(modeStyleId)) {
					return currentStyles[i];
				}
			}
			return activeStyle;
		}, [modeStyleId, activeStyle, currentStyles]);
		var scopeSource = editMode ? editMode.source : editorSource;

		// Is the editor state modified from the active style?
		//
		// Computed live, not memoized on [activeStyle, editorSource]: that memo
		// ran once in the render right after a style was picked — before core
		// had applied it, so it said "(modified)" for an unmodified style — and
		// never re-ran after a real edit, so it stayed blank until the panel
		// remounted (QA findings PS-1/PS-1b). The block-editor store changes on
		// every apply and every Inspector edit, so a store subscription is the
		// signal; the value is only committed to state when it actually flips.
		var modifiedState = useState(false);
		var modified       = modifiedState[0];
		var setModified    = modifiedState[1];

		// Whether the panel works on a whole block (the block sidebar, or the
		// Quick Feature Toggles with only a caret), for the wording (#452)
		var blockScopeState = useState(editorSource === 'inspector');
		var isBlockScope    = blockScopeState[0];
		var setBlockScope   = blockScopeState[1];

		useEffect(function() {
			if (!shownStyle || !window.typostHooks) {
				setModified(false);
				return undefined;
			}
			var checks = storeChecksRef.current;
			var cancelled = false;
			// The dialogs show the panel at their top, out of view when the
			// author changes a setting further down. The first time the text
			// becomes different from its style, a polite message says where
			// "Edit Style" is (#452, #467). Only a change the author makes
			// counts: not text that differed when the dialog opened, and not
			// the apply that made the style active (settled after the 150 ms
			// check). Not in the edit mode: the author is already there.
			var settled = false;
			var last = null;
			var compute = function(state) {
				if (cancelled) return;
				var scope = resolvePanelScope(scopeSource, state || getCurrentState(scopeSource));
				var next = isStyleModified(scope.state, shownStyle.properties);
				// .hint: a dialog (not the block sidebar) and not locked
				// Nor when the style left the text ("Clear", #635): then there
				// is no style to change
				if (settled && last === false && next && !editingRef.current && !hintSpokenRef.current &&
					scope.activeStyleId === parseInt(shownStyle.id, 10) &&
					utils.resolveStylePanelView({ editorSource: editorSource, locked: styleChangesLocked() }).hint) {
					hintSpokenRef.current = true;
					speak(sprintf(
						/* translators: %s: paragraph style name. */
						__('This text is different from the style “%s”. To change the style, use “Edit Style” at the top of this dialog.', 'typost-paragraph-styles'),
						shownStyle.name
					), 'polite');
				}
				last = next;
				var block = scopeSource !== 'inline' && scope.applyTo !== 'selection';
				setBlockScope(function(prev) { return prev === block ? prev : block; });
				setModified(function(prev) { return prev === next ? prev : next; });
			};
			// The apply that made this style active is dispatched as an event and
			// lands in the store a tick later; check now and again after it.
			compute();
			var timer = setTimeout(function() {
				compute();
			}, 150);
			var settleTimer = setTimeout(function() {
				settled = true;
			}, 300);
			// And after each store change (the subscription above)
			checks.modified = compute;
			return function() {
				cancelled = true;
				clearTimeout(timer);
				clearTimeout(settleTimer);
				checks.modified = null;
			};
		}, [shownStyle, scopeSource]);

		// A result belongs to the moment after an update: once the text
		// differs from its style again, the panel says that instead
		var clearUpdateStatus = updater.clearStatus;
		var updateStatus = updater.status;
		useEffect(function() {
			if (modified && updateStatus && updateStatus.type === 'success') {
				clearUpdateStatus();
			}
		}, [modified]); // eslint-disable-line react-hooks/exhaustive-deps -- reacts to the flip only
		// Nor do a result and a confirmation belong to another style
		var dismissUpdate = updater.dismiss;
		var activeIdRef = useRef(activeStyleId);
		useEffect(function() {
			if (String(activeIdRef.current || '') !== String(activeStyleId || '')) {
				activeIdRef.current = activeStyleId;
				dismissUpdate();
			}
		}, [activeStyleId]); // eslint-disable-line react-hooks/exhaustive-deps -- reacts to a new style only

		// Get current editor state for saving: this panel's editor, or the
		// one an edit mode began in
		function getCurrentState(source) {
			if (window.typostHooks) {
				var from = source || editorSource;
				var editorType = from === 'inspector' ? 'qft' : from;
				return window.typostHooks.applyFilters('typost_current_editor_state', {}, editorType);
			}
			return {};
		}

		// Build dropdown options
		var options = [{ label: __('Select a style…', 'typost-paragraph-styles'), value: '' }];
		currentStyles.forEach(function(style) {
			var detail = getFontName(style.properties && style.properties.fontId);
			if (style.properties && style.properties.fontWeight) {
				detail += ' (' + style.properties.fontWeight + ')';
			}
			options.push({
				label: style.name + ' — ' + detail,
				value: String(style.id),
			});
		});

		// Handle style selection — dispatch event to editor
		var onSelectStyle = useCallback(function(styleId) {
			setSelectedStyleId(styleId);
			if (!styleId) return;

			var style = null;
			for (var i = 0; i < currentStyles.length; i++) {
				if (String(currentStyles[i].id) === String(styleId)) {
					style = currentStyles[i];
					break;
				}
			}
			if (!style || !style.properties) return;

			keepFocusInPanel();
			setActiveStyleId(style.id);
			dispatchApply(style, editorSource, undefined, resolvePanelScope(editorSource, getCurrentState()).applyTo);
		}, [currentStyles, editorSource]);

		// Watch the text while a new style is being saved from it: once its
		// look is gone ("Clear"), it stays lost (#635)
		function watchSavedLook(scope) {
			var look = {
				lost: false,
				check: function(state) {
					look.lost = look.lost || !utils.keepsSavedLook(scope, resolvePanelScope(editorSource, state));
				},
			};
			storeChecksRef.current.savedLook = look.check;
			return look;
		}

		// Apply a style that was just saved from this text or block. A save
		// from selected text can come back after "Clear" took the look off
		// that text: the style is saved, and the text stays clear (#635). The
		// same rule as Update Style's after "Clear All" (#629).
		function applySavedStyle(newStyle, scope, look) {
			var fromSelection = savesFromSelection(editorSource, scope);
			storeChecksRef.current.savedLook = null;
			look.check(getCurrentState());
			if (fromSelection && look.lost) return;
			setActiveStyleId(newStyle.id);
			setSelectedStyleId(String(newStyle.id));
			dispatchApply(newStyle, editorSource, undefined, scope.applyTo, fromSelection);
		}

		// Handle save new style
		var onSave = useCallback(function() {
			if (!styleName.trim()) return;
			keepFocusInPanel();
			setIsSaving(true);

			// With text selected in the Quick Feature Toggles, the style is
			// built from that text and applied to it only (#303)
			var scope = resolvePanelScope(editorSource, getCurrentState());
			var properties = buildPropertiesFromState(scope.state, getNewFontSizeUnit());
			var look = watchSavedLook(scope);

			wp.apiFetch({
				path: '/typost/v1/paragraph-styles',
				method: 'POST',
				data: {
					name: styleName.trim(),
					properties: properties,
				},
			}).then(function(newStyle) {
				var updated = resolveStyleList(currentStyles.concat([newStyle]));
				setCurrentStyles(updated);
				if (window.typostData) {
					window.typostData.paragraphStyles = updated;
					document.dispatchEvent(new CustomEvent('typost-paragraph-styles-updated'));
				}
				setStyleName('');
				setShowSave(false);
				setIsSaving(false);

				applySavedStyle(newStyle, scope, look);
			}).catch(function() {
				// Nothing changed and focus is still in the form: no refocus
				// is due later
				storeChecksRef.current.savedLook = null;
				refocusRef.current = false;
				setIsSaving(false);
			});
		}, [styleName, currentStyles, editorSource]);

		// "Yes, Update Style" in the confirmation of "Save Style…": write the
		// text's look into the style, with one PATCH (#452; the request is
		// sendStyleUpdate()). Part of the edit mode since #467: the mode's
		// style, read from the editor the mode began in.
		var onUpdateStyle = function() {
			if (!shownStyle || styleChangesLocked()) return;
			var style = shownStyle;
			var source = scopeSource;
			// The mode this save belongs to. The request can come back after
			// it has ended (Escape, another block, the dialog closed) and a
			// new mode has started; the save must not end that one
			var savedMode = editRegistry.get();
			// Read when the author confirms, not when the confirmation opened
			var scope = resolvePanelScope(source, getCurrentState(source));
			updater.run(style, function() {
				// Keeps block-only properties (the hang) the inline editor
				// cannot report, nor a selection in the Quick Feature Toggles
				// (#303). A style based on another sends only what differs from
				// its parent (#200), so values equal to the parent's stay
				// inherited.
				return buildStyleUpdateProperties(scope.state, style, currentStyles, getNewFontSizeUnit());
			}, currentStyles, source, function(result) {
				setCurrentStyles(result.styles);
				// The text carries the change as its own values: a declaration
				// that beats the style's class (the Quick Feature Toggles, and
				// the inline editor since #450), and in the inline editor the
				// span's data copies. The style holds the change now, so apply
				// the style to the text again: core clears them (asking first
				// only when the selection has more than one set of values),
				// and a later change to the style reaches the text again (#303
				// review). A whole block keeps no values of its own.
				// Only while the panel is mounted (onSuccess, not onSaved): the
				// apply goes to the host's saved selection, which is gone once
				// its dialog closed, and an apply then would land on whatever
				// text is selected by now. Nor when the style of the text is
				// not the one it had when the author confirmed (#629): "Clear
				// All" in the Quick Feature Toggles, or "Clear" in the inline
				// editor (#635), took the style off while the request ran, and
				// an apply would bring it back.
				if ((scope.applyTo === 'selection' || source === 'inline') &&
					resolvePanelScope(source, getCurrentState(source)).activeStyleId === scope.activeStyleId) {
					// A cancelled apply puts this style back on the badge
					rememberActive();
					dispatchApply(result.style, source, undefined, scope.applyTo, true);
				}
			}, function() {
				// The style holds the staged values now: the mode ends and the
				// block keeps them (also when the panel has gone meanwhile).
				// A mode that already ended was put back then; the style still
				// takes the values the author confirmed.
				if (savedMode) {
					endStyleEdit('saved', savedMode);
				}
			});
		};

		// "Edit Style" (#467): the mode starts on this panel's style. The
		// controls start from the text as it is, so text that already
		// differs from the style starts as "(modified)". Focus goes to the
		// banner, which a screen reader then reads once.
		function onEditStyle() {
			if (!activeStyle) return;
			if (startStyleEdit(editorSource, activeStyle, resolvePanelScope(editorSource, getCurrentState()))) {
				updater.dismiss();
				updater.focusTo('.typost-ps-edit-banner');
			}
		}

		// Handle "Save as New"
		var onSaveAsNew = useCallback(function() {
			if (!saveAsNewName.trim()) return;
			keepFocusInPanel();
			setIsSaving(true);

			var scope = resolvePanelScope(editorSource, getCurrentState());
			// A variant of the active style keeps its block-only properties too
			var properties = buildPropertiesForStyleSave(scope.state, activeStyle ? activeStyle.properties : null, false, getNewFontSizeUnit());
			var look = watchSavedLook(scope);

			wp.apiFetch({
				path: '/typost/v1/paragraph-styles',
				method: 'POST',
				data: {
					name: saveAsNewName.trim(),
					properties: properties,
				},
			}).then(function(newStyle) {
				var updated = resolveStyleList(currentStyles.concat([newStyle]));
				setCurrentStyles(updated);
				if (window.typostData) {
					window.typostData.paragraphStyles = updated;
					document.dispatchEvent(new CustomEvent('typost-paragraph-styles-updated'));
				}
				setSaveAsNewName('');
				setIsSaveAsNew(false);
				setIsSaving(false);

				// Switch to the new style
				applySavedStyle(newStyle, scope, look);
			}).catch(function() {
				// Nothing changed and focus is still in the form: no refocus
				// is due later
				storeChecksRef.current.savedLook = null;
				refocusRef.current = false;
				setIsSaving(false);
			});
		}, [saveAsNewName, currentStyles, editorSource, activeStyle]);

		// Handle "Detach Style" — remove class association, keep inline styles
		var onDetachStyle = useCallback(function() {
			keepFocusInPanel();
			// With the style lock on, the view without a style has no button
			// in the block's panels: only the style field, which focus must
			// not land on (it opens its list, #453). Focus goes to the
			// panel's heading instead (#452).
			if (styleChangesLocked() && editorSource !== 'inline') {
				updater.focusTo('.typost-ps-panel-label');
			}
			setActiveStyleId(0);
			setSelectedStyleId('');

			var scope = resolvePanelScope(editorSource, getCurrentState());
			if (scope.applyTo === 'selection') {
				// The selected text only, as the style browser does (#303).
				// Core writes the style's values onto the text in its place
				// (detachParagraphStyleFromSelection), so it needs none here
				dispatchApply(null, editorSource, {}, scope.applyTo);
				return;
			}
			// Re-apply current settings as inline styles (no paragraph style)
			// No unit: a detached block or span takes the style's unit in the
			// editor (resolveDetachFontSizeUnit / resolveSpanFontSizeUnit), and
			// neither apply handler reads fontSizeUnit from the properties
			dispatchApply(null, editorSource, buildPropertiesFromState(scope.state));
		}, [editorSource]);

		// ---- Render ----

		// Active style badge + actions
		if (shownStyle) {
			var locked = styleChangesLocked();
			// Which parts show, in and out of the edit mode (#467)
			var view = utils.resolveStylePanelView({
				editing: !!editMode,
				confirming: updater.confirming,
				locked: locked,
				modified: modified,
				editorSource: editorSource,
			});
			// One line under the badge (#452): that the text differs from the
			// style (in the edit mode: a change not saved to the style yet),
			// or the result of an update
			var statusText = '';
			if (modified) {
				statusText = isBlockScope
					? __('This block is different from the style.', 'typost-paragraph-styles')
					: __('This text is different from the style.', 'typost-paragraph-styles');
			} else if (updater.status && updater.status.type === 'success') {
				statusText = updater.status.text;
			}

			return el('div', { className: 'typost-ps-panel' + (editMode ? ' typost-ps-panel--editing' : ''), ref: panelRef },
				el('div', { className: 'typost-ps-panel-inner' },
					el('div', { className: 'typost-ps-panel-label' },
						__('Paragraph Style', 'typost-paragraph-styles')
					),
					// Style badge. Focusable from script only, so focus can
					// land on it (and a screen reader read the style) after
					// the action that showed it
					el('div', { className: 'typost-ps-badge' + (modified ? ' typost-ps-badge--modified' : ''), tabIndex: -1 },
						el('span', { className: 'typost-ps-badge-name' }, shownStyle.name)
					),
					// The edit mode's banner. A plain paragraph, not a live
					// region: the panel that started the mode focuses it, so a
					// screen reader reads it once, and the block's other panel
					// stays silent
					view.banner && el('p', { className: 'typost-ps-edit-banner', tabIndex: -1 },
						sprintf(
							/* translators: %s: paragraph style name. */
							__('Editing the style “%s”. Changes apply to all pages when you save.', 'typost-paragraph-styles'),
							shownStyle.name
						)
					),
					statusText && el('p', { className: 'typost-ps-status' }, statusText),
					view.lockNote && el('p', { className: 'typost-ps-help' },
						__('Only an administrator can change this style.', 'typost-paragraph-styles')),
					// The confirmation of "Save Style…" takes the place of the
					// actions while it is open
					view.confirm
						? renderStyleUpdateConfirm(updater, shownStyle, isBlockScope, onUpdateStyle)
						: el('div', { className: 'typost-ps-style-actions' },
							view.browse && el(Button, {
								variant: 'secondary',
								onClick: openBrowserFromPanel,
								size: 'small',
							}, __('Browse styles…', 'typost-paragraph-styles')),
							view.edit && el(Button, {
								variant: 'secondary',
								className: 'typost-ps-edit-btn',
								onClick: onEditStyle,
								size: 'small',
							}, __('Edit Style', 'typost-paragraph-styles')),
							// Keeps the class of "Update Style…": the confirmation's
							// Cancel gives focus back to it
							view.saveStyle && el(Button, {
								variant: 'primary',
								className: 'typost-ps-update-btn',
								onClick: updater.open,
								size: 'small',
							}, __('Save Style…', 'typost-paragraph-styles')),
							view.cancelEdit && el(Button, {
								variant: 'secondary',
								className: 'typost-ps-edit-cancel',
								onClick: function() { endStyleEdit('cancel'); },
								size: 'small',
							}, __('Cancel', 'typost-paragraph-styles')),
							view.saveAsNew && el(Button, {
								variant: 'secondary',
								onClick: function() { setIsSaveAsNew(true); },
								size: 'small',
							}, __('Save as New Style…', 'typost-paragraph-styles')),
							view.detach && el(Button, {
								variant: 'link',
								onClick: onDetachStyle,
								size: 'small',
								isDestructive: true,
							}, __('Detach Style', 'typost-paragraph-styles'))
						),
					// "Save as New" name input
					isSaveAsNew && !locked && !editMode && el('div', { className: 'typost-ps-save-form' },
						el(TextControl, {
							placeholder: __('New style name…', 'typost-paragraph-styles'),
							value: saveAsNewName,
							onChange: setSaveAsNewName,
							__nextHasNoMarginBottom: true,
						}),
						el('div', { className: 'typost-ps-save-actions' },
							el(Button, {
								variant: 'primary',
								onClick: onSaveAsNew,
								disabled: !saveAsNewName.trim() || isSaving,
								isBusy: isSaving,
								size: 'small',
							}, __('Save', 'typost-paragraph-styles')),
							el(Button, {
								variant: 'link',
								onClick: function() {
									keepFocusInPanel();
									setIsSaveAsNew(false);
									setSaveAsNewName('');
								},
								size: 'small',
							}, __('Cancel', 'typost-paragraph-styles'))
						)
					)
				)
			);
		}

		// No active style — show dropdown + save option
		return el('div', { className: 'typost-ps-panel', ref: panelRef },
			el('div', { className: 'typost-ps-panel-inner' },
				// Focusable from script only: the focus target after Detach
				// when the style lock hides the save button (#452)
				el('div', { className: 'typost-ps-panel-label', tabIndex: -1 },
					__('Paragraph Style', 'typost-paragraph-styles')
				),
				editorSource === 'inline'
					? el(Button, {
						variant: 'secondary',
						className: 'typost-ps-browse-btn',
						onClick: openBrowserFromPanel,
						// Names what opens; the panel heading above is a plain div
						'aria-haspopup': 'dialog',
					}, __('Browse styles…', 'typost-paragraph-styles'))
					: el(StylePicker, {
						// The visible "Paragraph Style" heading above is a plain div, so
						// without this the field had no accessible name — NVDA read the
						// select as "combo box, — Select a style —, collapsed" (QA finding SR-2).
						label: __('Paragraph Style', 'typost-paragraph-styles'),
						hideLabelFromVision: true,
						placeholder: __('Select a style…', 'typost-paragraph-styles'),
						value: selectedStyleId,
						options: options,
						onChange: onSelectStyle,
					}),
				!isShowSave && !styleChangesLocked() && el(Button, {
					variant: 'secondary',
					className: 'typost-ps-save-btn',
					onClick: function() {
						keepFocusInPanel();
						setShowSave(true);
					},
					size: 'small',
				}, __('Save Current Settings as Style', 'typost-paragraph-styles')),
				isShowSave && !styleChangesLocked() && el('div', { className: 'typost-ps-save-form' },
					el(TextControl, {
						placeholder: __('Style name…', 'typost-paragraph-styles'),
						value: styleName,
						onChange: setStyleName,
						__nextHasNoMarginBottom: true,
					}),
					el('div', { className: 'typost-ps-save-actions' },
						el(Button, {
							variant: 'primary',
							onClick: onSave,
							disabled: !styleName.trim() || isSaving,
							isBusy: isSaving,
							size: 'small',
						}, isSaving ? __('Saving…', 'typost-paragraph-styles') : __('Save', 'typost-paragraph-styles')),
						el(Button, {
							variant: 'link',
							onClick: function() {
								keepFocusInPanel();
								setShowSave(false);
								setStyleName('');
							},
							size: 'small',
						}, __('Cancel', 'typost-paragraph-styles'))
					)
				)
			)
		);
	}

	/**
	 * ParagraphStylesBrowser — the toolbar-launched style browser.
	 *
	 * Shows every saved style rendered in its own typeface rather than as a
	 * dropdown label, so the author can see a style before applying it. Each
	 * row carries the style's real CSS class (family, weight, letter-spacing,
	 * OpenType features) with only the size overridden; see
	 * buildStylePreviewStyle.
	 *
	 * Applies through the same event as the panel, with source 'inspector' —
	 * core routes an 'inspector' apply to the selected block, which is exactly
	 * the block whose toolbar was clicked. ('qft' would be dropped: core only
	 * accepts that source while the Quick Feature Toggle modal is open.)
	 *
	 * The list is a single-select listbox (roving aria-activedescendant, not
	 * a button per row): one Tab stop, arrows move a cursor across every
	 * visible row, Enter/Space apply the cursor row, printable characters do
	 * first-letter type-ahead. Rows can be grouped by font family or size
	 * mode; each group is an ARIA group with a visible heading so a screen
	 * reader names the group when arrowing into it. Every decision the
	 * keyboard layer makes lives in ps-utils (resolveBrowserCursorIndex,
	 * resolveBrowserCursorKey, findTypeAheadMatch, groupParagraphStyles,
	 * paginateGroups), where it is tested.
	 *
	 * Props:
	 *   activeStyleId: number — style currently applied (0 for none); its row
	 *     is aria-selected and the cursor starts on it
	 *   hasSelection: boolean — apply to the selected text, not the block
	 *   sampleText: string — the selected text; each row renders it in the
	 *     style instead of the style name (buildBrowserSampleText falls back
	 *     to the name when empty)
	 *   editorSource: 'inspector' | 'inline' | 'core-block'
	 *   clientId: string — the core Paragraph/Heading a 'core-block'
	 *     browser applies to (through its className)
	 *   needsSelection: boolean — opened with only a caret in a block that
	 *     takes a style on selected text only; shows how to proceed instead
	 *     of the list
	 *   onApplied: function(style|null) — optional, called before the apply
	 *   onClose: function
	 */
	function ParagraphStylesBrowser(props) {
		var editorSource = props.editorSource || 'inspector';
		var editorType   = editorSource === 'inspector' ? 'qft' : editorSource;

		var stylesState      = useState(getStyles());
		var currentStyles    = stylesState[0];
		var setCurrentStyles = stylesState[1];

		var activeState    = useState(props.activeStyleId || 0);
		var activeStyleId  = activeState[0];
		var setActiveStyleId = activeState[1];

		// Search + "first 24, show more" paging (QA §4 option 2, decision 3).
		// At 300 styles the full list was 30,000 px tall; a search box and a
		// short first page make it usable without changing what a row is.
		var queryState   = useState('');
		var query        = queryState[0];
		var setQuery     = queryState[1];
		var visibleState = useState(BROWSER_PAGE_SIZE);
		var visibleCount = visibleState[0];
		var setVisibleCount = visibleState[1];
		// Index of the first row revealed by the last "Show more", so the
		// cursor can land on it once it exists (-1: nothing pending)
		var revealFromRef = useRef(-1);

		// Recently used style ids (per browser, localStorage), read once per
		// open; onApply records the pick so the next open lists it first.
		var recentState = useState(function() { return readRecentStyleIds(storageOrNull()); });
		var recentIds = recentState[0];
		var setRecentIds = recentState[1];
		// Group by: none / font family / size mode / recently used. Session-only.
		var groupState = useState('none');
		var groupBy    = groupState[0];
		var setGroupBy = groupState[1];

		// The listbox cursor, keyed by style id so it survives search,
		// grouping and paging re-renders (resolveBrowserCursorIndex falls
		// back when the row is gone). 0 = not moved yet.
		var cursorState      = useState(0);
		var cursorStyleId    = cursorState[0];
		var setCursorStyleId = cursorState[1];

		useEffect(function() {
			function onStylesUpdated() {
				setCurrentStyles(getStyles());
			}
			document.addEventListener('typost-paragraph-styles-updated', onStylesUpdated);
			return function() {
				document.removeEventListener('typost-paragraph-styles-updated', onStylesUpdated);
			};
		}, []);

		// Each row renders in its style's font. Core no longer loads every
		// Adobe Fonts kit in the editor (#230), so ask for the styles' kits.
		useEffect(function() {
			var kits = window.typostFontKits;
			if (!kits || typeof kits.ensureFontIds !== 'function') {
				return;
			}
			kits.ensureFontIds((currentStyles || []).map(function(style) {
				return style && style.properties ? style.properties.fontId : 0;
			}));
		}, [currentStyles]);

		// Open with focus on the listbox, cursor on the applied style's row
		// (else the first), rather than on the dialog frame. From the frame,
		// a keyboard user reached Modal's scroll wrapper (a silent stop) and
		// then Close before any style (QA finding SR-6). Runs after Modal's
		// own focus-on-mount, which fires from a child ref effect; the frame
		// keeps focus when there is no list.
		var listRef = useRef(null);
		useEffect(function() {
			var list = listRef.current;
			if (list && typeof list.focus === 'function') {
				list.focus();
			}
		}, []);

		// Font name for grouping: '' when the style's font cannot be resolved,
		// so those styles land in the "No font set" group instead of one
		// labelled with the "Default" placeholder.
		function groupFontNameOf(style) {
			var data = window.typostData || {};
			var fonts = [].concat(
				data.fonts || [],
				data.adobeFonts || [],
				data.manualFonts || [],
				data.adoptedWpFonts || []
			);
			return findFontName(style.properties && style.properties.fontId, fonts) || '';
		}

		var filtered = useMemo(function() {
			return filterParagraphStyles(currentStyles, query, function(style) {
				return getFontName(style.properties && style.properties.fontId);
			});
		}, [currentStyles, query]);
		// Search → group → page: headings describe exactly the rows under them
		// and are recomputed from whatever the page shows.
		var groups = useMemo(function() {
			return groupParagraphStyles(filtered, groupBy, groupFontNameOf, recentIds);
		}, [filtered, groupBy, recentIds]);
		var page = paginateGroups(groups, visibleCount);
		var visibleGroups = page.groups;
		var hiddenCount = page.hiddenCount;
		var rows = flattenGroups(visibleGroups);
		// The button promises what one activation reveals: one page, or
		// the remainder when fewer are left
		var nextPageCount = Math.min(hiddenCount, BROWSER_PAGE_SIZE);

		var cursorIndex = resolveBrowserCursorIndex(rows, cursorStyleId, activeStyleId);
		var cursorStyle = cursorIndex >= 0 ? rows[cursorIndex] : null;
		var cursorRowId = cursorStyle ? rowDomId(cursorStyle.id) : undefined;

		function moveCursor(index) {
			if (index >= 0 && index < rows.length) {
				setCursorStyleId(rows[index].id);
			}
		}

		// Keep the cursor row in view as it moves (arrows, type-ahead, Show more).
		useEffect(function() {
			if (!cursorRowId) return;
			var row = document.getElementById(cursorRowId);
			if (row && typeof row.scrollIntoView === 'function') {
				row.scrollIntoView({ block: 'nearest' });
			}
		}, [cursorRowId]);

		// After "Show more", keep focus on the listbox and move the cursor to
		// the first newly revealed row, so a keyboard user continues where the
		// list grew instead of from the button. Rows are appended in flat
		// order, so the index recorded before the reveal is that row.
		useEffect(function() {
			var index = revealFromRef.current;
			if (index < 0) return;
			revealFromRef.current = -1;
			moveCursor(Math.min(index, rows.length - 1));
			if (listRef.current && typeof listRef.current.focus === 'function') {
				listRef.current.focus();
			}
		}, [visibleCount]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per reveal, with that render's rows

		// First-letter type-ahead: characters typed within 500 ms of each
		// other form one buffer (a repeated letter cycles, a prefix matches).
		var typeAheadRef = useRef({ buffer: '', timer: null });
		useEffect(function() {
			return function() {
				if (typeAheadRef.current.timer) {
					clearTimeout(typeAheadRef.current.timer);
				}
			};
		}, []);

		function onListKeyDown(e) {
			if (!rows.length) return;
			var key = e.key;
			var next = resolveBrowserCursorKey(key, cursorIndex, rows.length);
			if (next !== -1) {
				e.preventDefault();
				moveCursor(next);
				return;
			}
			if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
				// Space would otherwise scroll the modal
				e.preventDefault();
				if (cursorStyle) onApply(cursorStyle);
				return;
			}
			// Escape stays with the Modal; modified keys stay with the browser
			if (key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
			e.preventDefault();
			var ta = typeAheadRef.current;
			if (ta.timer) clearTimeout(ta.timer);
			ta.buffer += key;
			ta.timer = setTimeout(function() {
				ta.buffer = '';
				ta.timer = null;
			}, 500);
			var labels = rows.map(function(style) {
				return String(style.name || '').toLowerCase();
			});
			var match = findTypeAheadMatch(labels, ta.buffer, cursorIndex);
			if (match !== -1) moveCursor(match);
		}

		// Announce the match count as the author types: the list changes
		// under a screen-reader user with no other signal.
		useEffect(function() {
			if (!query || !window.wp || !window.wp.a11y || typeof window.wp.a11y.speak !== 'function') return;
			window.wp.a11y.speak(sprintf(
				/* translators: %d: number of matching styles */
				_n('%d style matches.', '%d styles match.', filtered.length, 'typost-paragraph-styles'),
				filtered.length
			), 'polite');
		}, [query, filtered.length]);

		function onQueryChange(value) {
			setQuery(value);
			setVisibleCount(BROWSER_PAGE_SIZE);
		}

		function onShowMore() {
			revealFromRef.current = rows.length;
			setVisibleCount(visibleCount + BROWSER_PAGE_SIZE);
		}

		function onGroupByChange(value) {
			setGroupBy(utils.BROWSER_GROUP_MODES.indexOf(value) === -1 ? 'none' : value);
		}

		// Applying and detaching are both terminal: close afterwards so the
		// author sees the result on the block instead of through a modal, and
		// so focus returns to the launching button. Closing also avoids
		// stranding keyboard focus — detaching unmounts the very button that
		// was clicked, which would otherwise drop focus to the document root.
		// With text selected, the style wraps that text; with only a caret it
		// applies to the whole block. Styling one word must not restyle its
		// neighbours just because they carry no explicit styling of their own.
		// The inline editor is selection-scoped by nature, so it needs no
		// applyTo flag; its host applies to the saved selection.
		var applyTo = props.hasSelection && editorSource === 'inspector' ? 'selection' : undefined;
		var isCoreBlock = editorSource === 'core-block';

		var onApply = useCallback(function(style) {
			setRecentIds(recordRecentStyleId(storageOrNull(), style.id));
			setActiveStyleId(style.id);
			// The launching panel first, so a cancel reported during the
			// apply (typost-paragraph-style-apply-cancelled) lands after it
			if (props.onApplied) props.onApplied(style);
			if (isCoreBlock) {
				setCoreBlockStyle(props.clientId, style);
			} else {
				dispatchApply(style, editorSource, undefined, applyTo);
			}
			props.onClose();
		}, [props.onClose, props.onApplied, props.clientId, applyTo, editorSource, isCoreBlock]);

		var onDetach = useCallback(function() {
			setActiveStyleId(0);
			if (props.onApplied) props.onApplied(null);
			if (isCoreBlock) {
				// The block keeps its own settings; only the class goes
				setCoreBlockStyle(props.clientId, null);
				props.onClose();
				return;
			}
			if (applyTo === 'selection') {
				// Strip the style from the selected text only
				dispatchApply(null, editorSource, {}, applyTo);
				props.onClose();
				return;
			}
			var state = window.typostHooks
				? window.typostHooks.applyFilters('typost_current_editor_state', {}, editorType)
				: {};
			// No unit, as in onDetachStyle: the editor takes the style's unit.
			// The block's own font, weight and font style, as in the panel
			dispatchApply(null, editorSource, buildPropertiesFromState(resolvePanelScope(editorSource, state).state));
			props.onClose();
		}, [props.onClose, props.onApplied, props.clientId, applyTo, editorSource, editorType, isCoreBlock]);

		// One listbox option per style. The row itself is the option (no
		// inner button): the listbox owns focus and points at the cursor row
		// through aria-activedescendant. aria-selected marks the applied
		// style only; the cursor is a separate, visible class.
		function renderRow(style) {
			var preview = buildStylePreviewStyle(style.properties);
			var isActive = String(style.id) === String(activeStyleId);
			var isCursor = !!cursorStyle && String(style.id) === String(cursorStyle.id);
			var fontName = getFontName(style.properties && style.properties.fontId);
			var meta = [fontName];
			if (style.properties && style.properties.fontWeight) {
				meta.push(style.properties.fontWeight);
			}
			if (preview.sizeLabel) {
				meta.push(preview.sizeLabel);
			}

			return el('li', {
				key: style.id,
				id: rowDomId(style.id),
				role: 'option',
				'aria-selected': isActive,
				tabIndex: -1,
				className: 'typost-ps-browser-row' + (isActive ? ' is-active' : '') + (isCursor ? ' is-cursor' : ''),
				onClick: function() { onApply(style); },
			},
				el('span', {
					className: 'typost-ps-browser-sample typost-ps-' + style.id,
					style: Object.assign({}, preview.style, buildStyleSampleSurface(style.properties, getThemeColors())),
					// Purely visual: the selected text (or the style name)
					// rendered in the style. The meta line below carries the
					// name, font, weight and size, so this is not read as well.
					'aria-hidden': 'true',
				}, buildBrowserSampleText(props.sampleText, style.name)),
				el('span', { className: 'typost-ps-browser-meta' },
					el('span', { className: 'typost-ps-browser-name' }, style.name),
					el('span', { className: 'typost-ps-browser-detail' }, meta.join(' · '))
				)
			);
		}

		// Ungrouped: options straight under the listbox. Grouped: each group
		// is a role="group" item named by its visible heading (a div, not an
		// h-tag — the modal already has its heading); see renderGroup below.
		var listChildren;
		if (visibleGroups.length === 1 && visibleGroups[0].key === 'all') {
			listChildren = rows.map(renderRow);
		} else {
			listChildren = visibleGroups.map(function(group, index) {
				var headingId = groupDomId(index);
				// The listbox may only own option and group children, so the
				// group is the <li> itself (named by its heading); the inner
				// <ul> is presentational so the options belong to the group.
				return el('li', { key: group.key, role: 'group', 'aria-labelledby': headingId, className: 'typost-ps-browser-group' },
					el('div', { id: headingId, className: 'typost-ps-browser-group-heading' }, group.label),
					el('ul', { role: 'presentation', className: 'typost-ps-browser-group-list' },
						group.styles.map(renderRow))
				);
			});
		}

		// A locked user (#452) has no "Save Current Settings as Style"
		// button, so the no-styles text asks for an administrator (#470)
		var emptyState = utils.resolveBrowserEmptyState({
			needsSelection: !!props.needsSelection,
			styleCount: currentStyles.length,
			matchCount: filtered.length,
			locked: styleChangesLocked(),
		});
		var body;
		if (emptyState === 'needs-selection') {
			body = el('p', { className: 'typost-ps-browser-empty' },
				__('Select the text to style first. A style applies to a whole block only in Paragraph and Heading blocks.', 'typost-paragraph-styles'));
		} else if (emptyState === 'no-styles-locked') {
			body = el('p', { className: 'typost-ps-browser-empty' },
				__('No paragraph styles saved yet. Ask an administrator to add one.', 'typost-paragraph-styles'));
		} else if (emptyState === 'no-styles') {
			body = el('p', { className: 'typost-ps-browser-empty' },
				__('No paragraph styles saved yet. Set up the typography you want, and then click “Save Current Settings as Style” in the Paragraph Style panel.', 'typost-paragraph-styles'));
		} else if (emptyState === 'no-match') {
			body = el('p', { className: 'typost-ps-browser-empty', role: 'status' },
				sprintf(/* translators: %s: search text */ __('No styles match “%s”.', 'typost-paragraph-styles'), query));
		} else {
			body = el('ul', {
				className: 'typost-ps-browser-list' + (cursorRowId ? ' has-cursor' : ''),
				ref: listRef,
				role: 'listbox',
				tabIndex: 0,
				'aria-label': __('Paragraph styles', 'typost-paragraph-styles'),
				'aria-activedescendant': cursorRowId,
				onKeyDown: onListKeyDown,
			}, listChildren);
		}

		return el(Modal, {
			title: __('Paragraph Styles', 'typost-paragraph-styles'),
			onRequestClose: props.onClose,
			className: 'typost-ps-browser-modal',
		},
			!props.needsSelection && currentStyles.length > 0 && el('p', { className: 'typost-ps-browser-scope' },
				props.hasSelection
					? __('Applies to the selected text.', 'typost-paragraph-styles')
					: __('Applies to the whole block.', 'typost-paragraph-styles')
			),
			!props.needsSelection && currentStyles.length > 0 && el('div', { className: 'typost-ps-browser-search' },
				el(TextControl, {
					label: __('Search styles', 'typost-paragraph-styles'),
					type: 'search',
					value: query,
					onChange: onQueryChange,
					placeholder: __('Style or font name', 'typost-paragraph-styles'),
					__nextHasNoMarginBottom: true,
				}),
				el(SelectControl, {
					label: __('Group by', 'typost-paragraph-styles'),
					value: groupBy,
					options: [
						{ label: __('None', 'typost-paragraph-styles'), value: 'none' },
						{ label: __('Font family', 'typost-paragraph-styles'), value: 'font' },
						{ label: __('Size mode', 'typost-paragraph-styles'), value: 'size' },
						// Offered only where the browser can remember picks; a blocked
						// store would otherwise show a flat list that looks like
						// "nothing used yet" (review F9)
					].concat(storageOrNull() ? [
						{ label: __('Recently used', 'typost-paragraph-styles'), value: 'recent' },
					] : []),
					onChange: onGroupByChange,
					__nextHasNoMarginBottom: true,
				})
			),
			body,
			!props.needsSelection && hiddenCount > 0 && el('div', { className: 'typost-ps-browser-more' },
				el(Button, {
					variant: 'secondary',
					onClick: onShowMore,
				}, sprintf(
					/* translators: %d: number of styles the button reveals */
					_n('Show %d more style', 'Show %d more styles', nextPageCount, 'typost-paragraph-styles'),
					nextPageCount
				))
			),
			activeStyleId && !props.needsSelection ? el('div', { className: 'typost-ps-browser-footer' },
				el(Button, {
					variant: 'link',
					isDestructive: true,
					onClick: function() { onDetach(); },
				}, __('Detach Style', 'typost-paragraph-styles'))
			) : null
		);
	}

	// -------------------------------------------------------------------------
	// React roots (#456). The same helpers are in each bundled module's
	// scripts; docs/twins.md lists the copies.
	// -------------------------------------------------------------------------

	// The createRoot() root of each container this script renders into
	var elementRoots = new WeakMap();

	/**
	 * Render an element into a container. With createRoot() where WordPress
	 * has it (React 18, WordPress 6.2 and later): one root for each
	 * container, which each later call renders into again. Else with
	 * render() (React 17). React 19 has no render().
	 *
	 * @param {Object}  element   React element
	 * @param {Element} container Container element
	 */
	function renderIntoRoot(element, container) {
		var wpElement = wp.element;
		if (typeof wpElement.createRoot === 'function') {
			var root = elementRoots.get(container);
			if (!root) {
				root = wpElement.createRoot(container);
				elementRoots.set(container, root);
			}
			root.render(element);
			return;
		}
		if (typeof wpElement.render === 'function') {
			wpElement.render(element, container);
		}
	}

	/**
	 * Unmount what renderIntoRoot() rendered into a container, with the call
	 * that matches its root: root.unmount() or unmountComponentAtNode().
	 *
	 * @param {Element} container Container element
	 * @return {boolean} True when a root was unmounted
	 */
	function unmountRoot(container) {
		var root = elementRoots.get(container);
		if (root) {
			elementRoots['delete'](container);
			root.unmount();
			return true;
		}
		if (typeof wp.element.unmountComponentAtNode === 'function') {
			return wp.element.unmountComponentAtNode(container) === true;
		}
		return false;
	}

	// The containers this script rendered a root into, while they are on the
	// page, the observer that notices when they leave, and the documents it
	// watches (an iframe's document too)
	var watchedContainers = [];
	var containerObserver = null;
	var observedDocuments = [];

	/**
	 * Unmount the root of each watched container that left the page, and
	 * stop observing when none is left. An error in one unmount does not
	 * stop the others; the first is thrown again afterward, so it still
	 * shows in the console.
	 */
	function releaseDetachedRoots() {
		var firstError = null;
		watchedContainers = watchedContainers.filter(function(container) {
			if (container.isConnected) {
				return true;
			}
			try {
				unmountRoot(container);
			} catch (error) {
				if (!firstError) {
					firstError = error;
				}
			}
			return false;
		});
		if (watchedContainers.length === 0 && containerObserver) {
			containerObserver.disconnect();
			containerObserver = null;
			observedDocuments = [];
		}
		if (firstError) {
			setTimeout(function() {
				throw firstError;
			}, 0);
		}
	}

	/**
	 * Unmount a container's root when the container leaves the page (its
	 * dialog closes, or the block sidebar shows another block). Core
	 * unmounts only a root that render() made in a hook container itself
	 * (#419): not a createRoot() root, and not a root in an element that a
	 * script appends to the container.
	 *
	 * A container that is not on the page when its hook fires is a render
	 * the editor never shows: when the block sidebar shows another block, it
	 * mounts the last block's controls once more in a panel that is not in
	 * the document. Its root is unmounted as soon as that commit is over,
	 * unless the container is on the page by then.
	 *
	 * Call it after renderIntoRoot().
	 *
	 * @param {Element} container Element a root was rendered into
	 */
	function watchRootContainer(container) {
		// Only a root that a call can unmount is watched
		if (typeof window.MutationObserver !== 'function' ||
			watchedContainers.indexOf(container) !== -1 ||
			!(elementRoots.has(container) || typeof wp.element.unmountComponentAtNode === 'function')) {
			return;
		}
		watchedContainers.push(container);
		if (!container.isConnected) {
			Promise.resolve().then(function() {
				// A container that is on the page now is watched like any
				// other: observe its document before the detached ones go
				watchedContainers.forEach(observeContainerDocument);
				releaseDetachedRoots();
			});
			return;
		}
		observeContainerDocument(container);
	}

	/**
	 * Observe the document of a watched container that is on the page, so
	 * that releaseDetachedRoots() runs when the container leaves it.
	 *
	 * @param {Element} container Watched container
	 */
	function observeContainerDocument(container) {
		if (!container.isConnected) {
			return;
		}
		if (!containerObserver) {
			containerObserver = new window.MutationObserver(releaseDetachedRoots);
		}
		var doc = container.ownerDocument;
		if (observedDocuments.indexOf(doc) === -1) {
			observedDocuments.push(doc);
			containerObserver.observe(doc.body, { childList: true, subtree: true });
		}
	}

	// This script's element in each hook container it renders into
	var hookContainerMounts = new WeakMap();

	/**
	 * Render an element into this script's own element in a hook container,
	 * and unmount its root when that element leaves the page.
	 *
	 * The root is never made on the hook container itself: another
	 * extension can render into the same container, with render() or with
	 * createRoot(), and two roots on one element conflict. React warns, the
	 * first commit of a createRoot() root empties the container, and core's
	 * unmount of a render() root then throws.
	 *
	 * The element goes into the container as soon as the commit that fired
	 * the hook is over, after the hook's other actions: the first render()
	 * into a container empties it, so an element added before an extension
	 * that renders later would leave the page at once. The first render
	 * goes into the element before that.
	 *
	 * A later call for the same container renders into the same root. If
	 * something emptied the container since, a new element goes in; the old
	 * element's root was unmounted when the element left the page.
	 *
	 * @param {Object}  element   React element
	 * @param {Element} container Hook container
	 * @param {string}  className Class of this script's element
	 */
	function renderIntoHookContainer(element, container, className) {
		var entry = hookContainerMounts.get(container);
		if (entry && (!entry.added || entry.mount.parentNode === container)) {
			renderIntoRoot(element, entry.mount);
			if (entry.added) {
				watchRootContainer(entry.mount);
			}
			return;
		}
		var mount = container.ownerDocument.createElement('div');
		mount.className = className;
		var created = { mount: mount, added: false };
		hookContainerMounts.set(container, created);
		renderIntoRoot(element, mount);
		Promise.resolve().then(function() {
			created.added = true;
			container.appendChild(mount);
			watchRootContainer(mount);
		});
	}

	// -------------------------------------------------------------------------
	// Browser mounting (a Modal outside the editor's React tree)
	// -------------------------------------------------------------------------

	var browserRoot = null;
	var browserOnClosed = null;

	function closeBrowser() {
		if (browserRoot) {
			unmountRoot(browserRoot);
			if (browserRoot.parentNode) {
				browserRoot.parentNode.removeChild(browserRoot);
			}
			browserRoot = null;
		}
		var onClosed = browserOnClosed;
		browserOnClosed = null;
		if (typeof onClosed === 'function') {
			onClosed();
		}
	}

	function openBrowser(context) {
		injectStyles();
		closeBrowser();
		// Another style is another edit: an edit mode ends, and its block
		// goes back as it was, before the browser can apply anything (#467)
		endStyleEdit('browser');
		browserOnClosed = (context && typeof context.onClosed === 'function') ? context.onClosed : null;
		browserRoot = document.createElement('div');
		browserRoot.className = 'typost-ps-browser-root';
		document.body.appendChild(browserRoot);

		// The toolbar hands over resolved state; fall back to the shared filter
		// for any caller that does not.
		var state = (context && context.state) ||
			(window.typostHooks ? window.typostHooks.applyFilters('typost_current_editor_state', {}, 'qft') : {}) ||
			{};

		// Where the browser applies (resolveBrowserLaunch): a captured
		// selection wraps that text; a caret in a core Paragraph or Heading
		// styles the whole block through its className; a caret in the
		// Typography Stylist block styles that block.
		var captured = context && context.capturedSelection;
		var launch = resolveBrowserLaunch(context, context && context.source === 'inline' ? getSelectedBlock() : null);
		var hasSelection = launch.hasSelection;

		// A core block's style is in its className, not in editor state
		var activeStyleId = resolveBrowserActiveStyleId(state, hasSelection);
		if (launch.editorSource === 'core-block') {
			var applied = findStyleByRef(getStyles(), getCoreBlockStyleRef(getBlockClassName(launch.clientId)));
			activeStyleId = applied ? applied.id : 0;
		}

		// The text the rows render in each style. Both launchers hand it
		// over: the block toolbar's click context carries selectedText (the
		// text of capturedSelection, '' with a caret) and the inline panel
		// passes its host's selectedText. capturedSelection.text is the
		// fallback for a caller that sends only the snapshot.
		var sampleText = (context && typeof context.selectedText === 'string')
			? context.selectedText
			: ((captured && captured.text) || '');

		renderIntoRoot(
			el(ParagraphStylesBrowser, {
				// In selection scope the pressed row and Detach must describe
				// the selection's own style, not the block's (see the helper).
				activeStyleId: activeStyleId,
				hasSelection: hasSelection,
				sampleText: sampleText,
				// 'inline' from the inline modal's panel or a selection in a
				// core block, 'core-block' for a whole core block, else the
				// Typography Stylist block's 'inspector' route
				editorSource: launch.editorSource,
				clientId: launch.clientId,
				needsSelection: launch.needsSelection,
				onApplied: context && context.onApplied,
				onClose: closeBrowser,
			}),
			browserRoot
		);
	}

	// -------------------------------------------------------------------------
	// Sidebar panel on core Paragraph and Heading blocks (#219)
	// -------------------------------------------------------------------------

	// Plain text of a block's content (a string, or RichTextData in WP 6.5+)
	// for the browser's sample rows. DOMParser builds an inert document: an
	// element of this document would load an <img> in the content, and run
	// its onerror, even unattached.
	function blockSampleText(content) {
		if (!content || typeof DOMParser === 'undefined') return '';
		var doc = new DOMParser().parseFromString(String(content), 'text/html');
		return (doc.body && doc.body.textContent) || '';
	}

	/**
	 * "Paragraph Style" panel in a core Paragraph or Heading block's
	 * sidebar: the style the block carries, "Browse styles…" to apply or
	 * change it, and Detach. Always present, so the feature does not depend
	 * on the optional toolbar button.
	 *
	 * The block's own sidebar settings are overrides by design. "Update
	 * Style…" (#452) copies some of them into the style: weight, italic,
	 * line height, letter spacing, case and a fixed size
	 * (readCoreBlockTypography()). After the save they are removed from the
	 * block, so it follows the style again. A preset font family, a size
	 * from the theme's list and a fluid size stay on the block, and the
	 * panel says so.
	 *
	 * Props: clientId, className, content, attributes (the block's attributes)
	 */
	function CoreBlockStylePanel(props) {
		var stylesState      = useState(getStyles());
		var currentStyles    = stylesState[0];
		var setCurrentStyles = stylesState[1];
		var browseRef        = useRef(null);
		var bodyRef          = useRef(null);
		var updater          = useStyleUpdate(bodyRef);
		// Open when the block has a style, decided once. PanelBody reads
		// initialOpen on every render until the author toggles it, so a live
		// value closed the panel on Detach, unmounting the Browse button that
		// onDetach() focuses and dropping keyboard focus to the body (#219 QA)
		var initialOpenRef   = useRef(!!getCoreBlockStyleRef(props.className));

		useEffect(function() {
			function onStylesUpdated() {
				setCurrentStyles(getStyles());
			}
			document.addEventListener('typost-paragraph-styles-updated', onStylesUpdated);
			return function() {
				document.removeEventListener('typost-paragraph-styles-updated', onStylesUpdated);
			};
		}, []);

		var ref = getCoreBlockStyleRef(props.className);
		var style = findStyleByRef(currentStyles, ref);

		// A result and a confirmation belong to the style they were for: a
		// pick through "Browse styles…" or a Detach shows another (#452)
		var dismissUpdate = updater.dismiss;
		var refRef = useRef(ref);
		useEffect(function() {
			if (String(refRef.current || '') !== String(ref || '')) {
				refRef.current = ref;
				dismissUpdate();
			}
		}, [ref]); // eslint-disable-line react-hooks/exhaustive-deps -- reacts to a new style only

		// Nothing to apply and nothing to detach
		if (!ref && !currentStyles.length) {
			return null;
		}

		function onBrowse() {
			openBrowser({
				editorSource: 'core-block',
				clientId: props.clientId,
				hasSelection: false,
				selectedText: blockSampleText(props.content),
			});
		}

		function onDetach() {
			setCoreBlockStyle(props.clientId, null);
			// Detach unmounts the button that was clicked; keep focus in the panel
			if (browseRef.current && typeof browseRef.current.focus === 'function') {
				browseRef.current.focus();
			}
		}

		// The block's own settings that "Update Style…" can copy (#452).
		// The rendered size converts a letter spacing in px or rem.
		function readBlock(attributes) {
			var typography = attributes && attributes.style && attributes.style.typography;
			var needsSize = !!typography && /(px|rem)\s*$/i.test(String(typography.letterSpacing || ''));
			var store = wp.data.select('core/block-editor');
			return utils.readCoreBlockTypography(attributes, {
				fontSizePx: needsSize ? (utils.measureBlockFontSize(props.clientId) || 0) : 0,
				// With fluid typography a custom size renders as clamp()
				fluidTypography: !!(store && store.getSettings) && utils.isFluidTypography(store.getSettings()),
			});
		}
		var locked = styleChangesLocked();
		var read = style ? readBlock(props.attributes) : null;
		var differences = read ? utils.coreBlockStyleDifferences(read, style.properties) : [];
		var settingLabels = {
			fontWeight: __('font weight', 'typost-paragraph-styles'),
			fontStyle: __('font style', 'typost-paragraph-styles'),
			fontSize: __('font size', 'typost-paragraph-styles'),
			lineHeight: __('line height', 'typost-paragraph-styles'),
			letterSpacing: __('letter spacing', 'typost-paragraph-styles'),
			textCase: __('case', 'typost-paragraph-styles'),
			fontFamily: __('font', 'typost-paragraph-styles'),
		};
		function labelList(keys) {
			return keys.map(function(key) { return settingLabels[key] || key; }).join(', ');
		}

		function onUpdateStyle() {
			if (locked) return;
			var styles = getStyles();
			var target = findStyleByRef(styles, ref);
			if (!target) return;
			// Read when the author confirms, from the store
			var store = wp.data.select('core/block-editor');
			var confirmed = store.getBlockAttributes(props.clientId) || {};
			var fresh = readBlock(confirmed);
			// The values sent, so a setting the author changes while the
			// request runs is kept, not cleared
			var sentTypography = Object.assign({}, confirmed.style && confirmed.style.typography);
			var clientId = props.clientId;
			updater.run(target, function() {
				return buildStyleUpdateProperties(utils.buildCoreBlockStyleState(target.properties, fresh.state), target, styles, getNewFontSizeUnit());
			}, styles, 'core-block', null, function() {
				// The style holds these settings now: the block follows it.
				// Also when the author selected another block while the
				// request ran, which unmounts this panel: by clientId, through
				// the store, so the block does not keep values that would pin
				// those settings with no visible difference. Not when the
				// block no longer uses this style (#629): its own settings
				// are then what the text shows.
				var attributes = store.getBlockAttributes(clientId);
				var clear = attributes ? utils.buildCoreBlockClearUpdate(attributes, fresh.keys, sentTypography, target) : null;
				if (clear) {
					wp.data.dispatch('core/block-editor').updateBlockAttributes(clientId, clear);
				}
			});
		}

		var statusLines = [];
		if (style && differences.length) {
			statusLines.push(sprintf(
				/* translators: %s: comma-separated list of block settings, for example "font weight, line height". */
				__('This block has its own settings: %s.', 'typost-paragraph-styles'),
				labelList(differences)
			));
			if (locked) {
				statusLines.push(__('Only an administrator can change this style.', 'typost-paragraph-styles'));
			}
		} else if (style && updater.status && updater.status.type === 'success') {
			statusLines.push(updater.status.text);
		} else if (style && !locked) {
			statusLines.push(__('To change this style on all pages, change this block. Then click “Update Style”.', 'typost-paragraph-styles'));
		}
		if (style && !locked && read && read.skipped.length) {
			statusLines.push(sprintf(
				/* translators: %s: comma-separated list of block settings, for example "font, font size". */
				__('“Update Style” does not copy these settings: %s. They stay on the block.', 'typost-paragraph-styles'),
				labelList(read.skipped)
			));
		}
		var canUpdate = !!style && differences.length > 0 && !locked;

		return el(wp.blockEditor.InspectorControls, null,
			el(wp.components.PanelBody, {
				title: __('Paragraph Style', 'typost-paragraph-styles'),
				initialOpen: initialOpenRef.current,
				className: 'typost-ps-core-panel',
			},
				el('div', { className: 'typost-ps-core-body', ref: bodyRef },
					// Focusable from script only: focus lands here after an update
					ref && el('div', { className: 'typost-ps-badge' + (differences.length ? ' typost-ps-badge--modified' : ''), tabIndex: -1 },
						el('span', { className: 'typost-ps-badge-name' },
							style ? style.name : __('Missing style', 'typost-paragraph-styles'))
					),
					el('p', { className: 'typost-ps-core-help' },
						__('The style applies to the whole block. The block’s own settings override it.', 'typost-paragraph-styles')),
					statusLines.map(function(text, index) {
						return el('p', { key: index, className: 'typost-ps-status' }, text);
					}),
					updater.confirming && canUpdate
						? renderStyleUpdateConfirm(updater, style, true, onUpdateStyle)
						: el('div', { className: 'typost-ps-style-actions' },
							el(Button, {
								variant: 'secondary',
								ref: browseRef,
								onClick: onBrowse,
								'aria-haspopup': 'dialog',
							}, __('Browse styles…', 'typost-paragraph-styles')),
							canUpdate && el(Button, {
								variant: 'primary',
								className: 'typost-ps-update-btn',
								onClick: updater.open,
							}, __('Update Style…', 'typost-paragraph-styles')),
							ref && el(Button, {
								variant: 'link',
								isDestructive: true,
								onClick: onDetach,
							}, __('Detach Style', 'typost-paragraph-styles'))
						)
				)
			)
		);
	}

	if (window.wp && wp.hooks && wp.compose && wp.blockEditor && wp.blockEditor.InspectorControls) {
		var withCoreBlockStylePanel = wp.compose.createHigherOrderComponent(function(BlockEdit) {
			return function(props) {
				if (!props.isSelected || !isCoreStyleBlock(props.name)) {
					return el(BlockEdit, props);
				}
				injectStyles();
				return el(wp.element.Fragment, null,
					el(BlockEdit, props),
					el(CoreBlockStylePanel, {
						clientId: props.clientId,
						className: props.attributes && props.attributes.className,
						content: props.attributes && props.attributes.content,
						attributes: props.attributes,
					})
				);
			};
		}, 'withTypostCoreBlockStylePanel');
		wp.hooks.addFilter('editor.BlockEdit', 'typost/paragraph-styles-core-block', withCoreBlockStylePanel);
	}

	// -------------------------------------------------------------------------
	// Dynamic style CSS (freshly saved/updated styles)
	// -------------------------------------------------------------------------

	/**
	 * Rebuild the CSS for every stored style and inject it into the editor
	 * documents (top document + canvas iframe).
	 *
	 * The server prints style CSS only at page load, so a style created or
	 * updated in-session has no rules where the styled text lives — and
	 * because applying a style strips inline styles from spans/blocks
	 * (rendering is delegated to the style's CSS class), the text would fall
	 * back to theme defaults until the editor is reloaded. This listener
	 * closes that gap; buildStyleCssBlock (ps-utils) mirrors the PHP
	 * generate_style_css() so the injected rules match what the server will
	 * print on the next load.
	 */
	var dynamicCssInjected = false;
	var dynamicNestedCss = ''; // From the server: nested_css() has no JS twin (#354)
	var serverMainCss = '';
	var serverCssFetched = false;
	var serverCssRequest = 0;

	function refreshDynamicStyleCss() {
		dynamicCssInjected = true;
		var styles = getStyles();
		var blocks = [];
		for (var i = 0; i < styles.length; i++) {
			var block = utils.buildStyleCssBlock(styles[i]);
			if (block) {
				blocks.push(block);
			}
		}
		var css = blocks.join('\n\n');

		var docs = [document];
		var frames = document.querySelectorAll('iframe[name="editor-canvas"]');
		for (var f = 0; f < frames.length; f++) {
			var frame = frames[f];
			try {
				if (frame.contentDocument) {
					docs.push(frame.contentDocument);
				}
			} catch (e) {
				// Inaccessible frame — skip
			}
			// A (re)created iframe replaces its document when the srcdoc
			// loads, dropping anything injected before that — re-inject then
			if (!frame._typostPsWatched) {
				frame._typostPsWatched = true;
				frame.addEventListener('load', refreshDynamicStyleCss);
			}
		}

		for (var d = 0; d < docs.length; d++) {
			var doc = docs[d];
			var styleEl = doc.getElementById('typost-ps-dynamic-css');
			if (!styleEl) {
				styleEl = doc.createElement('style');
				styleEl.id = 'typost-ps-dynamic-css';
				(doc.head || doc.documentElement).appendChild(styleEl);
			}
			styleEl.textContent = css;

			// After the main rules, as in get_all_css()
			var nestedEl = doc.getElementById('typost-ps-dynamic-nested-css');
			if (dynamicNestedCss && !nestedEl) {
				nestedEl = doc.createElement('style');
				nestedEl.id = 'typost-ps-dynamic-nested-css';
				(doc.head || doc.documentElement).appendChild(nestedEl);
			}
			if (nestedEl) {
				nestedEl.textContent = dynamicNestedCss;
			}
			// The rules printed with the page are out of date. Left in place,
			// they keep a declaration a style dropped. A rebuilt canvas brings
			// them back, and this runs again for it.
			if (serverCssFetched) {
				var loadedMain = doc.getElementById('typost-paragraph-styles-inline-inline-css');
				if (loadedMain) {
					loadedMain.textContent = serverMainCss;
				}
				var loadedNested = doc.getElementById('typost-paragraph-styles-nested-inline-css');
				if (loadedNested) {
					loadedNested.textContent = '';
				}
			}
		}

		watchForCanvasRemount();
	}

	/**
	 * Read the current CSS from the server after a style changes (#354).
	 * refreshDynamicStyleCss() shows the change at once, but it only adds
	 * rules: a declaration a style dropped stays in the rules printed with the
	 * page. It also has no twin of the nested rules: a First line rule copies
	 * the declarations of the style it applies, and a feature rule combines two
	 * styles' features. Only the latest response counts. If the request fails,
	 * the rules stay as they were until a reload.
	 */
	function refreshServerCss() {
		if (!wp.apiFetch) {
			return;
		}
		var request = ++serverCssRequest;
		wp.apiFetch({ path: '/typost/v1/paragraph-styles/editor-css' }).then(function(response) {
			if (request !== serverCssRequest) {
				return;
			}
			if (!response || typeof response.main !== 'string' || typeof response.nested !== 'string') {
				return;
			}
			serverMainCss = response.main;
			dynamicNestedCss = response.nested;
			serverCssFetched = true;
			refreshDynamicStyleCss();
		}).catch(function() {});
	}

	// The canvas iframe is unmounted and recreated by editor mode switches
	// (Visual ⇄ Code Editor) and similar remounts — the injected <style> dies
	// with the old document, silently reverting to the stale-editor bug the
	// injection exists to fix. Once dynamic CSS is in play, watch the DOM for
	// a new canvas iframe and re-inject. Server CSS makes this unnecessary
	// after a full page load, so the observer only starts after a first
	// in-session save.
	var canvasObserver = null;
	function watchForCanvasRemount() {
		if (canvasObserver || typeof MutationObserver === 'undefined') return;
		canvasObserver = new MutationObserver(function (mutations) {
			if (!dynamicCssInjected) return;
			for (var i = 0; i < mutations.length; i++) {
				var added = mutations[i].addedNodes;
				for (var j = 0; j < added.length; j++) {
					var node = added[j];
					if (node.nodeType !== 1) continue;
					if ((node.matches && node.matches('iframe[name="editor-canvas"]')) ||
						(node.querySelector && node.querySelector('iframe[name="editor-canvas"]'))) {
						// The new frame's document may not exist yet;
						// refresh now (harmless if not) and again on its load
						// via the listener refresh attaches.
						refreshDynamicStyleCss();
						return;
					}
				}
			}
		});
		canvasObserver.observe(document.body, { childList: true, subtree: true });
	}

	// The panel dispatches this after every save/update (before it applies the
	// style), so the rules exist by the time the span/block starts relying on them.
	document.addEventListener('typost-paragraph-styles-updated', refreshDynamicStyleCss);
	document.addEventListener('typost-paragraph-styles-updated', refreshServerCss);

	// -------------------------------------------------------------------------
	// Inline styles for the panel (injected once)
	// -------------------------------------------------------------------------

	var styleInjected = false;
	function injectStyles() {
		if (styleInjected) return;
		styleInjected = true;

		var css = [
			// Base styles (inline editor — matches .typost-font-section spacing)
			'.typost-ps-panel { margin: 0 1rem; padding: 16px 20px; border-bottom: 1px solid #ddd; }',
			'.typost-ps-panel-inner { padding: 0; }',
			'.typost-ps-panel-label { font-size: 11px; font-weight: 600; text-transform: uppercase; color: #757575; margin-bottom: 12px; letter-spacing: 0.5px; }',
			'.typost-ps-panel .components-select-control__input { margin-bottom: 0; }',
			'.typost-ps-save-btn { width: 100%; justify-content: center; margin-top: 10px; }',
			'.typost-ps-save-form { margin-top: 10px; }',
			'.typost-ps-save-form .components-text-control__input { margin-bottom: 8px; }',
			'.typost-ps-save-actions { display: flex; gap: 8px; align-items: center; }',
			'.typost-ps-panel .components-base-control { margin-bottom: 0; }',
			// Style badge
			'.typost-ps-badge { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; background: #f0f6fc; border: 1px solid #c8d8e8; border-radius: 4px; margin-bottom: 10px; }',
			// Focus lands on the badge after an action removes its control
			'.typost-ps-badge:focus { outline: 2px solid #007cba; outline-offset: 1px; }',
			'.typost-ps-badge--modified { background: #fef8ee; border-color: #e0c8a0; }',
			'.typost-ps-badge-name { font-size: 13px; font-weight: 600; color: #1e1e1e; }',
			// Help, status and the Update Style confirmation (#452). #50575e is
			// 7.1:1 on white; #cc1818 is WordPress's error red, 5.7:1
			'.typost-ps-help, .typost-ps-status { font-size: 12px; color: #50575e; margin: -2px 0 10px; }',
			'.typost-ps-panel-label:focus { outline: 2px solid #007cba; outline-offset: 2px; }',
			'.typost-ps-status { color: #1e1e1e; }',
			'.typost-ps-confirm { margin-top: 2px; padding: 10px 12px; border: 1px solid #e0c8a0; border-radius: 4px; background: #fffdf8; }',
			'.typost-ps-confirm-message { font-size: 13px; color: #1e1e1e; margin: 0 0 10px; }',
			'.typost-ps-confirm-error { font-size: 13px; color: #cc1818; margin: 0 0 10px; }',
			// Edit mode (#467). The banner is focused when the mode starts.
			// In the two dialogs the panel is at the top and the controls the
			// author changes are further down: the panel's root is in a hook
			// container only as tall as the panel, so the container itself
			// sticks to the top of the scrolled dialog, and "(modified)", Save
			// and Cancel stay in view. Above the dialogs' sticky tips bar
			// (z-index 10). Not in the block sidebar: its tab bar is sticky
			// at the same place, and there the container also holds other
			// extensions' panels (measured). Without :has() the panel stays
			// in its place. Core reads this rule's effect: it keeps the
			// focused control clear of a container that sticks, and sets
			// `position: static` on it in a dialog too small for both
			// (assets/js/dialog-sticky-top.js, #637).
			'.typost-ps-edit-banner { font-size: 13px; color: #1e1e1e; margin: 0 0 10px; padding: 8px 12px; background: #f0f6fc; border-left: 4px solid #3858e9; }',
			'.typost-ps-edit-banner:focus { outline: 2px solid #007cba; outline-offset: 1px; }',
			'.typost-modal-content .typost-hook-point:has(> .typost-ps-root .typost-ps-panel--editing) { position: sticky; top: 0; z-index: 11; background: #fff; }',
			// Style actions row
			'.typost-ps-style-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }',
			// QFT override — no horizontal margin (parent wrapper handles padding)
			'[data-hook="typost_qft_modal_top"] .typost-ps-panel { margin: 0; padding: 0 0 16px 0; border-bottom: 2px solid #ddd; margin-bottom: 16px; }',
			// Inspector sidebar override — compact spacing
			'[data-hook="typost_inspector_top"] .typost-ps-panel { margin: 0; padding: 12px 16px; border-bottom: 1px solid #e0e0e0; }',
			'[data-hook="typost_inspector_top"] .typost-ps-panel-label { margin-bottom: 8px; }',
			// Style browser (toolbar button)
			'.typost-ps-browser-modal { max-width: 720px; width: 90vw; }',
			'.typost-ps-browser-list, .typost-ps-browser-group-list { list-style: none; margin: 0; padding: 0; }',
			// The listbox is the Tab stop; the cursor row carries the ring while
			// a row exists, so the list itself shows one only when it has none
			'.typost-ps-browser-list:focus-visible { outline: 2px solid #007cba; outline-offset: -2px; }',
			'.typost-ps-browser-list.has-cursor:focus, .typost-ps-browser-list.has-cursor:focus-visible { outline: none; }',
			'.typost-ps-browser-row + .typost-ps-browser-row { border-top: 1px solid #e0e0e0; }',
			'.typost-ps-browser-row { display: flex; flex-direction: column; gap: 6px; width: 100%; box-sizing: border-box; padding: 14px 12px; background: none; border: 0; border-radius: 4px; cursor: pointer; text-align: left; }',
			'.typost-ps-browser-row:hover { background: #f0f0f0; }',
			'.typost-ps-browser-list:focus .typost-ps-browser-row.is-cursor { outline: 2px solid #007cba; outline-offset: -2px; }',
			'.typost-ps-browser-row.is-active { background: #f0f6fc; box-shadow: inset 3px 0 0 #007cba; }',
			// Group headings (Group by: font family / size mode)
			'.typost-ps-browser-group + .typost-ps-browser-group { margin-top: 8px; }',
			'.typost-ps-browser-group-heading { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: #50575e; margin: 12px 0 4px; padding: 0 12px; }',
			'.typost-ps-browser-group:first-child .typost-ps-browser-group-heading { margin-top: 0; }',
			// Long sample text must not push the modal wide
			'.typost-ps-browser-sample { display: block; overflow-wrap: anywhere; }',
			// No specificity, so a style's own color wins: at (0,1,0) this rule
			// came after the style class and hid its color and transparent fill
			':where(.typost-ps-browser-sample) { color: #1e1e1e; }',
			'.typost-ps-browser-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }',
			'.typost-ps-browser-name { font-size: 13px; font-weight: 600; color: #1e1e1e; }',
			// #50575e is 6.4:1 on the #f0f0f0 hover background; #757575 at 11px was 4.0:1 (QA finding A11Y-3)
			'.typost-ps-browser-detail { font-size: 12px; color: #50575e; }',
			'.typost-ps-browser-search { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; margin: 0 0 12px 0; }',
			'.typost-ps-browser-search > .components-base-control:first-child { flex: 1 1 200px; }',
			'.typost-ps-browser-more { margin-top: 12px; text-align: center; }',
			'.typost-ps-browse-btn { width: 100%; justify-content: center; }',
			'.typost-ps-browser-empty { color: #757575; margin: 0; }',
			'.typost-ps-browser-scope { margin: 0 0 12px 0; font-size: 12px; color: #757575; }',
			'.typost-ps-browser-footer { margin-top: 16px; padding-top: 12px; border-top: 1px solid #e0e0e0; }',
			// Core Paragraph/Heading sidebar panel (#219)
			'.typost-ps-core-help { font-size: 12px; color: #757575; margin: 0 0 12px; }',
		].join('\n');

		var styleEl = document.createElement('style');
		styleEl.textContent = css;
		document.head.appendChild(styleEl);
	}

	// -------------------------------------------------------------------------
	// Nested styles preview (#195)
	// -------------------------------------------------------------------------

	/**
	 * Show nested styles in the editor canvas, as the frontend renders
	 * them, without ever putting their spans in the content.
	 *
	 * The text the rules cover is wrapped (utils.applyNestedPreview(), the
	 * twin of the server's counting) only in blocks that are not selected
	 * and hold no focus. RichText reads its element's DOM only while it is
	 * being edited (input, composition and selection events on the focused
	 * element), and the block content is serialized from the block
	 * attributes, not from the DOM. So the spans come off before the block
	 * can be edited: when the block is selected (store), and synchronously,
	 * in the capture phase, on a pointer press or a focus inside it, before
	 * the browser places a caret or RichText sees the focus. A First line
	 * rule is CSS and needs none of this.
	 */
	function initNestedPreview() {
		var options = window.typostData && window.typostData.paragraphStylesOptions;
		if (!options || !options.nestedPreview || !wp.data || !wp.data.subscribe || typeof utils.applyNestedPreview !== 'function') {
			return;
		}

		var decorated = []; // {root, records, signature}
		var scheduled = false;
		var watchedDocs = [];
		var ruleMap = null; // Rebuilt after typost-paragraph-styles-updated

		function currentRuleMap() {
			if (!ruleMap) {
				ruleMap = utils.buildNestedRuleMap(getStyles());
			}
			return ruleMap;
		}

		function canvasDocuments() {
			var docs = [document];
			var frames = document.querySelectorAll('iframe[name="editor-canvas"]');
			for (var i = 0; i < frames.length; i++) {
				try {
					if (frames[i].contentDocument) {
						docs.push(frames[i].contentDocument);
					}
				} catch (e) {
					// Inaccessible frame
				}
			}
			return docs;
		}

		// Whether the block around a root is being edited, or could be
		function isActive(root) {
			var blockEl = root.closest('[data-block]');
			var store = wp.data.select('core/block-editor');
			if (!blockEl || !store) {
				return true;
			}
			var clientId = blockEl.getAttribute('data-block');
			if (store.isBlockSelected(clientId) || store.isBlockMultiSelected(clientId)
				|| (store.hasSelectedInnerBlock && store.hasSelectedInnerBlock(clientId, true))
				|| (store.isMultiSelecting && store.isMultiSelecting())) {
				return true;
			}
			var active = root.ownerDocument.activeElement;
			return !!(active && active !== root.ownerDocument.body && (root.contains(active) || active.contains(root)));
		}

		function entryFor(root) {
			for (var i = 0; i < decorated.length; i++) {
				if (decorated[i].root === root) {
					return i;
				}
			}
			return -1;
		}

		function undecorate(root) {
			var index = entryFor(root);
			if (index === -1) {
				return;
			}
			utils.removeNestedPreview(root, decorated[index].records);
			decorated.splice(index, 1);
		}

		// Whether every preview span is still where it was written
		function intact(entry) {
			return entry.root.isConnected && entry.records.every(function(record) {
				return record.parts.every(function(part) {
					return entry.root.contains(part);
				});
			});
		}

		// Capture phase: the spans come off before anything else in the
		// canvas reacts to a press or a focus inside the block
		function onPress(event) {
			var target = event.target;
			if (!target || target.nodeType !== 1) {
				return;
			}
			// Inside the element, or anywhere in its block (the block wrapper
			// of a Typography Stylist block takes focus too); not a press on
			// the canvas around it, which would flicker every block
			var block = target.closest ? target.closest('[data-block]') : null;
			for (var i = decorated.length - 1; i >= 0; i--) {
				var root = decorated[i].root;
				if (root.contains(target) || (block && block === root.closest('[data-block]'))) {
					undecorate(root);
				}
			}
		}

		function watch(doc) {
			if (watchedDocs.indexOf(doc) !== -1) {
				return;
			}
			watchedDocs.push(doc);
			['pointerdown', 'mousedown', 'touchstart', 'focusin', 'dragstart'].forEach(function(type) {
				doc.addEventListener(type, onPress, true);
			});
		}

		function sync() {
			scheduled = false;
			var map = currentRuleMap();

			// Entries whose element left the page, lost its style, or can be edited
			decorated.slice().forEach(function(entry) {
				if (!entry.root.isConnected || isActive(entry.root) || !utils.nestedRootRef(entry.root, map.rules)) {
					undecorate(entry.root);
				}
			});
			if (!Object.keys(map.rules).length) {
				return;
			}

			canvasDocuments().forEach(function(doc) {
				watch(doc);
				var candidates = doc.querySelectorAll('[data-block] .typost-styled[class*="typost-ps-"], .typost-styled[data-block][class*="typost-ps-"]');
				for (var i = 0; i < candidates.length; i++) {
					var root = candidates[i];
					var ref = utils.nestedRootRef(root, map.rules);
					if (!ref || isActive(root)) {
						continue;
					}
					var rules = map.rules[ref];
					var signature = JSON.stringify([utils.collectNestedText(root).plain, rules]);
					var index = entryFor(root);
					if (index !== -1) {
						if (decorated[index].signature === signature && intact(decorated[index])) {
							continue;
						}
						undecorate(root);
					}
					// Spans left over from a rewrite the records missed
					utils.removeNestedPreview(root);
					var records = utils.applyNestedPreview(root, rules, map.ids);
					if (records.length) {
						decorated.push({ root: root, records: records, signature: signature });
					}
				}
			});
		}

		function schedule() {
			// A decorated block that became editable (selected from the List
			// View or the keyboard) loses its spans at once
			for (var i = decorated.length - 1; i >= 0; i--) {
				if (isActive(decorated[i].root)) {
					undecorate(decorated[i].root);
				}
			}
			// A site with no text rules has nothing to scan on every store change
			if (scheduled || (!decorated.length && !Object.keys(currentRuleMap().rules).length)) {
				return;
			}
			// The store changes on every keystroke: re-decorate at most every
			// 150 ms (taking spans off never waits, see above)
			scheduled = true;
			window.setTimeout(sync, 150);
		}

		wp.data.subscribe(schedule);
		document.addEventListener('typost-paragraph-styles-updated', function() {
			ruleMap = null;
			schedule();
		});
		schedule();
	}

	if (wp.domReady) {
		wp.domReady(initNestedPreview);
	} else {
		initNestedPreview();
	}

	// -------------------------------------------------------------------------
	// Hook into both editors
	// -------------------------------------------------------------------------

	// The panel's root is in an element of its own in the hook container,
	// so other extensions can render into the container too
	function renderPanel(containerEl, editorSource, hostState) {
		injectStyles();
		renderIntoHookContainer(
			el(ParagraphStylesPanel, { editorSource: editorSource, hostState: hostState || null }),
			containerEl,
			'typost-ps-root'
		);
	}

	// The typost_inline_modal_top container the panel was rendered into
	// last: typost_inline_modal_opened renders into the same root again
	var inlineTopContainer = null;

	// Wait for typostHooks to be available
	function waitForHooks(callback) {
		if (window.typostHooks) {
			callback();
			return;
		}
		// Poll briefly — hooks initialize before extensions load
		var attempts = 0;
		var interval = setInterval(function() {
			attempts++;
			if (window.typostHooks) {
				clearInterval(interval);
				callback();
			} else if (attempts >= 50) {
				clearInterval(interval);
			}
		}, 100);
	}

	waitForHooks(function() {
		// Inline editor — top of modal
		// The host's state rides along: its saved selection range is what the
		// style browser hands back so the modal can reopen where it was.
		window.typostHooks.addAction('typost_inline_modal_top', function(el, state) {
			inlineTopContainer = el;
			renderPanel(el, 'inline', state);
		}, 10);

		// Typography Stylist block — Quick Feature Toggle top
		window.typostHooks.addAction('typost_qft_modal_top', function(el) {
			renderPanel(el, 'qft');
		}, 10);

		// Typography Stylist block — Inspector Controls sidebar top
		window.typostHooks.addAction('typost_inspector_top', function(el) {
			renderPanel(el, 'inspector');
		}, 10);

		// Re-render on modal open to refresh styles list and detect active
		// style. The dialog's typost_inline_modal_top container fires in the
		// commit that opens it, before this action; a container that left
		// the page belongs to a dialog that closed.
		window.typostHooks.addAction('typost_inline_modal_opened', function(state) {
			if (inlineTopContainer && inlineTopContainer.isConnected) {
				renderPanel(inlineTopContainer, 'inline', state);
			}
		}, 10);

		// The inline dialog closed (Escape, Close, or a second dialog such as
		// the style browser or the Glyphs panel): an edit mode begun in it
		// ends and the text goes back as it was (#467). The panel's unmount
		// finds it too; endStyleEdit() ends a mode once.
		window.typostHooks.addAction('typost_inline_modal_closed', function() {
			var mode = editRegistry.get();
			if (mode && mode.source === 'inline') {
				endStyleEdit('closed');
			}
		}, 10);

		// Optional direct-access button, in the Typography Stylist block
		// toolbar ('qft') and in the inline editor's toolbar on core blocks
		// ('inline'). openBrowser() decides the scope from the click context:
		// the selected text, or the whole block with only a caret.
		if (toolbarButtonEnabled()) {
			window.typostHooks.addFilter('typost_editor_toolbar_buttons', function(buttons) {
				return buttons.concat([{
					id: 'paragraph-styles',
					icon: PSIcon,
					label: __('Paragraph Styles', 'typost-paragraph-styles'),
					editors: ['qft', 'inline'],
					onClick: openBrowser,
				}]);
			}, 10);
			window.typostHooks.doAction('typost_editor_toolbar_buttons_changed');
		}
	});

})();
