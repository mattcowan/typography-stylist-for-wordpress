/**
 * The block toolbar's "Change heading level" button and menu (#409, #410).
 *
 * A render function, called by Edit as renderHeadingLevelToolbar({...}), so
 * it must not call hooks (__tests__/render-functions-no-hooks.test.js).
 *
 * The button shows the icon of the block's current tag and names the tag
 * (getHeadingLevelButton). The menu lists every tag with its icon and name;
 * the current one is marked (is-active) and, as in core's heading level
 * menu, exposed as a checked menuitemradio. Picking a tag writes tagName as
 * before and remembers it for the next block from the inserter
 * (rememberNewBlockTag; Heading 1 is not remembered).
 *
 * After a pick, focus goes back to the button, also in Firefox on WordPress
 * before 7.2 (#426): see returnFocusToHeadingLevelButton().
 *
 * @since 2.4.0
 */

import { __ } from '@wordpress/i18n';
import { ToolbarGroup, ToolbarDropdownMenu } from '@wordpress/components';
import { getHeadingLevels, getHeadingLevelButton } from '../heading-levels';
import { rememberNewBlockTag } from '../../../assets/js/new-block-tag.js';

// The data attribute that marks the menu's button, so focus can find it
// after a pick (the button's label changes with the tag)
export const HEADING_LEVEL_TOGGLE_ATTRIBUTE = 'data-typost-heading-level';

// When to check focus after a pick (ms): once the pick's render is done,
// and once more a moment later, as installModalFocusGuard() does
const FOCUS_RETURN_DELAYS = [0, 80];

/**
 * Put focus back on the menu's button when a tag change moved it into the
 * editor canvas.
 *
 * A new tag gives the block's RichText a new element. On WordPress before
 * 7.2, RichText applies the stored selection to a new element even when it
 * does not have focus (useRichText's ref effect: applyFromProps →
 * applyRecord → applySelection, in @wordpress/rich-text). In Firefox that
 * selection write moves focus into the canvas iframe (Firefox 157 without a
 * focus event; applySelection's focus() on the canvas body then fires them
 * in Firefox 159), after the menu has already returned focus to its
 * button. The keyboard user is then in the text, not in the toolbar.
 * Chromium keeps focus on the button. Gutenberg fixed it in
 * https://github.com/WordPress/gutenberg/pull/82581 (WordPress 7.2): the
 * selection is set in the DOM only when the field has focus. The core
 * Heading block has the same problem on WordPress 7.1 when its level
 * changes in the block switcher.
 *
 * Acts only when the active element is the canvas iframe, so focus that the
 * author put anywhere else stays where it is, and it does nothing on
 * WordPress 7.2 and in Chromium, where focus stays on the button.
 *
 * @param {Document} [doc] The document of the block toolbar (default: document)
 * @return {boolean} Whether focus was moved to the button
 */
export function returnFocusToHeadingLevelButton(doc) {
	const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
	if (!targetDoc || typeof targetDoc.querySelector !== 'function') {
		return false;
	}
	const active = targetDoc.activeElement;
	if (!active || typeof active.matches !== 'function' || !active.matches('iframe[name="editor-canvas"]')) {
		return false;
	}
	const toggle = targetDoc.querySelector(`[${HEADING_LEVEL_TOGGLE_ATTRIBUTE}]`);
	if (!toggle || toggle.disabled || typeof toggle.focus !== 'function') {
		return false;
	}
	const focus = () => {
		try {
			toggle.focus({ preventScroll: true });
		} catch (e) {
			toggle.focus();
		}
	};
	focus();
	if (targetDoc.activeElement !== toggle) {
		// Firefox 157 moves focus into the iframe without a focus event and
		// then ignores focus() on the button, which it still records as the
		// focused node (Firefox 159 fires the events and takes the first
		// focus()). Blurring the element that has focus inside the canvas
		// clears that state; then focus() works. A blur of the button itself
		// does not (measured). A related trap: restoreModalFocus() in utils.js.
		let inner = null;
		try {
			inner = active.contentDocument ? active.contentDocument.activeElement : null;
		} catch (e) {
			inner = null;
		}
		if (inner && typeof inner.blur === 'function') {
			inner.blur();
			focus();
		}
	}
	return targetDoc.activeElement === toggle;
}

/**
 * The menu's controls for a block.
 *
 * @param {string}   tagName       The block's tagName attribute
 * @param {Function} setAttributes The block's setAttributes
 * @return {Object[]} Controls for ToolbarDropdownMenu
 */
export function buildHeadingLevelControls(tagName, setAttributes) {
	return getHeadingLevels().map((level) => ({
		title: level.name,
		icon: level.icon,
		isActive: tagName === level.value,
		role: 'menuitemradio',
		onClick: () => {
			setAttributes({ tagName: level.value });
			rememberNewBlockTag(level.value);
			if (typeof document !== 'undefined') {
				const doc = document;
				FOCUS_RETURN_DELAYS.forEach((ms) => {
					setTimeout(() => returnFocusToHeadingLevelButton(doc), ms);
				});
			}
		}
	}));
}

/**
 * @param {Object}   props
 * @param {string}   props.tagName       The block's tagName attribute
 * @param {Function} props.setAttributes The block's setAttributes
 * @return {Element} The toolbar group
 */
export default function renderHeadingLevelToolbar({ tagName, setAttributes }) {
	const button = getHeadingLevelButton(tagName);
	return (
		<ToolbarGroup>
			<ToolbarDropdownMenu
				icon={button.icon}
				label={button.label}
				menuProps={{ 'aria-label': __('Change heading level', 'typography-stylist') }}
				toggleProps={{ [HEADING_LEVEL_TOGGLE_ATTRIBUTE]: '' }}
				controls={buildHeadingLevelControls(tagName, setAttributes)}
			/>
		</ToolbarGroup>
	);
}
