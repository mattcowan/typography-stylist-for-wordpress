/**
 * Typography Stylist Block - "Remove all styling" in the block toolbar (#411).
 *
 * A real component (it keeps the confirmation's open state), rendered as
 * <StripStylesButton /> at the end of the block's BlockControls in edit.js.
 * It lives here, not in components/, because the files there are render
 * functions that must not call hooks
 * (__tests__/render-functions-no-hooks.test.js).
 *
 * The button runs the same action as "Reset Entire Block" in the sidebar
 * (strip-styles.js), which Edit passes in as onStrip. When the Options tab's
 * "clear confirmation" setting is on (typostData.showClearConfirmation), a
 * dialog asks first. The dialog is a Modal: it has a name (its title) and a
 * description (the body text, through aria-describedby), takes
 * focus when it opens, closes on Escape and Cancel, and returns focus to the
 * button when it closes. Its class name starts with "typost-", so the
 * plugin's modal focus guard (installModalFocusGuard() in utils.js) keeps
 * focus inside it. It has no Notice, so nothing is spoken before its name.
 */

import { ToolbarGroup, ToolbarButton, Modal, Button } from '@wordpress/components';
import { useState } from '@wordpress/element';
import { useInstanceId } from '@wordpress/compose';
import { __ } from '@wordpress/i18n';
import { isFlagEnabled } from '../../../assets/js/inline-editor/sanitize.js';

/**
 * Toolbar icon: a plain (not swash) "T" with a small eraser. The "T" is
 * outlined from Bookmania Regular, on the 256 grid of the swash "T", "G" and
 * "P" (cap height y 20 to 236): plain text, as the button leaves it, beside
 * the swash letters of the styling buttons. The eraser sits under the right
 * arm, clear of the stem. Source: assets/images/icons/toolbar-strip.svg;
 * assets/js/__tests__/icon-sources.test.js holds this copy to it.
 */
const StripStylesIcon = () => (
	<svg width={24} height={24} viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
		<path d="M75.08 55.9C75.08 50.52 71.79 46.93 66.1 46.93C46.95 46.93 28.11 58.59 11.95 85.52L1.18 80.73L20.63 20L33.49 20C34.99 24.19 37.98 26.58 43.36 26.58L161.23 26.58C166.62 26.58 169.91 24.19 171.41 20L183.97 20L202.82 80.73L192.05 85.52C175.89 58.59 156.45 46.93 137 46.93C131.62 46.93 128.03 50.52 128.03 55.9L128.03 202.49C128.03 219.55 132.51 221.94 151.66 223.43L151.66 236L51.44 236L51.44 223.43C70.59 221.94 75.08 219.55 75.08 202.49L75.08 55.9Z" fill="currentColor" />
		<path d="M216.8 171.2L248 202.4L214.4 236L185.6 236L170.4 220.8ZM190.4 224L209.6 224L216.8 216.8L202.4 202.4L189.6 215.2Z" fill="currentColor" />
	</svg>
);

/**
 * Whether the action asks first: the Options tab's "clear confirmation"
 * setting. Parsed with isFlagEnabled(), because a localized value can arrive
 * as the string "0" (project CLAUDE.md, "Boolean flags in typostData").
 *
 * @param {Object} [data] window.typostData
 * @return {boolean} True when a confirmation dialog opens first
 */
export function shouldConfirmStripStyles(data) {
	return isFlagEnabled(data ? data.showClearConfirmation : undefined);
}

/**
 * The toolbar group with the button and its confirmation dialog.
 *
 * @param {Object}   props
 * @param {Function} props.onStrip Removes all styling from the block
 * @return {Element} The toolbar group
 */
export default function StripStylesButton({ onStrip }) {
	const [isConfirmOpen, setIsConfirmOpen] = useState(false);
	// The dialog's description (aria-describedby: Modal's `aria` prop, there
	// since WordPress 5.8 and before)
	const descriptionId = `typost-strip-styles-description-${useInstanceId(StripStylesButton)}`;
	const asksFirst = shouldConfirmStripStyles(window.typostData);

	const handleClick = () => {
		if (shouldConfirmStripStyles(window.typostData)) {
			setIsConfirmOpen(true);
			return;
		}
		onStrip();
	};

	// The Modal returns focus to the button it was opened from when it closes
	const closeConfirm = () => setIsConfirmOpen(false);
	const confirm = () => {
		setIsConfirmOpen(false);
		onStrip();
	};

	return (
		<ToolbarGroup>
			<ToolbarButton
				icon={StripStylesIcon}
				label={__('Remove all styling', 'typography-stylist')}
				aria-haspopup={asksFirst ? 'dialog' : undefined}
				onClick={handleClick}
				className="typost-strip-styles-button"
			/>
			{isConfirmOpen && (
				<Modal
					title={__('Remove all styling?', 'typography-stylist')}
					onRequestClose={closeConfirm}
					className="typost-strip-styles-modal"
					aria={{ describedby: descriptionId }}
				>
					<p id={descriptionId} style={{ marginTop: 0, maxWidth: '36em' }}>
						{__('This removes all styling from the block: text formats such as bold and italic, the inline features, the block-level settings (font, size, features, spacing, and more), the paragraph style, colors, text alignment and the extra CSS class. The text stays, with its links, line breaks, footnotes, images, subscript and superscript. To undo, press Ctrl+Z (Cmd+Z on Mac).', 'typography-stylist')}
					</p>
					<div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
						<Button variant="tertiary" onClick={closeConfirm}>
							{__('Cancel', 'typography-stylist')}
						</Button>
						<Button variant="primary" isDestructive onClick={confirm}>
							{__('Remove styling', 'typography-stylist')}
						</Button>
					</div>
				</Modal>
			)}
		</ToolbarGroup>
	);
}
