/**
 * Typography Stylist Block - the end of a Paragraph Style edit mode (#467).
 *
 * The Paragraph Styles module's "Edit Style" lets the block's controls
 * change a style. The controls keep writing the block while the mode is
 * on; when the mode ends without a save, the module puts the block's
 * attributes back as they were through the store. It fires
 * typost-paragraph-style-edit-mode first (see HOOKS.md), so the block can
 * drop what it has not applied yet, and fill the Quick Feature Toggles'
 * controls again from the restored text.
 */

import { useRef, useEffect } from '@wordpress/element';

/**
 * Listen for the end of an edit mode on this block that puts the block back.
 *
 * Registered once per block instance, in an effect with its removal (a
 * StrictMode mount, unmount and mount adds it once). What it calls is read
 * from a ref, so it uses the latest render's functions.
 *
 * @param {Object}   args
 * @param {string}   args.clientId             The block's clientId.
 * @param {Function} args.cancelPendingApplies Drops the debounced applies (useDebouncedAppliers).
 * @param {Object}   args.originalContentRef   Content saved before a QFT live preview (no current
 *                                             code sets it since #371).
 * @param {Function} args.redetect             Fills the QFT controls from the text at the
 *                                             selection, after the restore has rendered.
 */
export default function useParagraphStyleEditMode({ clientId, cancelPendingApplies, originalContentRef, redetect }) {
	const latestRef = useRef({});
	latestRef.current = { clientId, cancelPendingApplies, redetect };

	useEffect(() => {
		let timer = null;
		const onEditMode = (event) => {
			const detail = event && event.detail;
			const latest = latestRef.current;
			if (!detail || detail.active || !detail.restored || detail.clientId !== latest.clientId) {
				return;
			}
			// Before the restore: a debounced change that ran after it would
			// write a staged value back, and a value left in
			// originalContentRef would put old content back over the
			// restored one
			if (typeof latest.cancelPendingApplies === 'function') {
				latest.cancelPendingApplies();
			}
			originalContentRef.current = null;
			// After it: the module writes the attributes right after this event,
			// and React renders the store change before the next task
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				const now = latestRef.current;
				if (typeof now.redetect === 'function') {
					now.redetect();
				}
			}, 0);
		};
		document.addEventListener('typost-paragraph-style-edit-mode', onEditMode);
		return () => {
			document.removeEventListener('typost-paragraph-style-edit-mode', onEditMode);
			window.clearTimeout(timer);
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps -- reads from the ref
}
