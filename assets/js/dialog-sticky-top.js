/**
 * Keep the focused control of a dialog clear of the bar that sticks to the
 * top of it (#637, WCAG 2.2 success criterion 2.4.11).
 *
 * Shared by the inline editor's dialog (assets/js/block-editor.js, bundled
 * with browserify) and the Quick Feature Toggles (the block, bundled with
 * wp-scripts). Each gives `dialogContentRef` to its `.typost-modal-content`.
 *
 * Two bars stick there: the tips bar (assets/css/block-editor.css), and the
 * Paragraph Style panel while a style's edit mode is on (the module's own
 * CSS makes the hook container stick, #467). A browser counts a control
 * behind a sticky element as visible, so Shift+Tab moved focus behind the
 * bar and nothing scrolled.
 *
 * - `scroll-padding-top` on the element that scrolls, as high as the bar,
 *   makes the browser scroll such a control into the free space. The bar's
 *   height changes (a status line, a confirmation, wrapped text), so a
 *   ResizeObserver measures it. The callback changes no size that is
 *   observed, so it cannot start a loop.
 * - Firefox scrolls to a focused control only when no part of it is in
 *   view, and leaves one that is partly behind the bar. So the position is
 *   checked again in the frame after a focus move.
 * - One bar sticks at a time, the last one in the dialog: the panel covers
 *   the tips bar, whose button could otherwise have focus behind the panel.
 * - A small dialog can be hardly higher than the bar, and then no padding
 *   leaves room for a control. The bar scrolls with the content there.
 * - A mouse click does not scroll the dialog. The padding is off from a
 *   press in the dialog, because Chromium also uses it when a click on a
 *   label moves focus to a control behind the bar. It is on again at the
 *   next key, or when focus moves with no press just before: a screen
 *   reader in its browse mode and voice control send the page no key.
 *
 * All of it is inline style on elements to which core gives no such style:
 * `scroll-padding-top` on the scroll area and `position` on a bar. Both are
 * removed when no bar sticks and when the dialog closes.
 *
 * @since 2.5.0
 */

const BARS = '.typost-sticky-notice-wrapper, .typost-hook-point[data-hook$="_modal_top"]';

// The Quick Feature Toggles scroll in .typost-modal-content. The inline
// dialog has a second scroll area in it, which holds the panel; its tips
// bar sticks in the outer one.
const SCROLL_AREAS = '.typost-scrollable-content, .typost-modal-content';

// Space between the bar and a focused control, in px. The Font Family field
// has focus on an input that is 10 px smaller at the top than the frame
// that shows its focus ring.
const GAP = 16;

// The least free space, in px, that a sticking bar leaves: the highest
// button of the Quick Feature Toggles (51 px), its focus ring and GAP
const MIN_FREE = 80;

// How long after a press or its release a focus move belongs to it, in ms:
// the click on a label, or a script that answers the click
const PRESS_TIME = 500;

/**
 * Watch one dialog.
 *
 * @param {Element} content The dialog's .typost-modal-content, on the page
 * @return {Function} Stops watching and removes every style it set
 */
function watchStickyTop(content) {
	const doc = content.ownerDocument;
	const view = doc.defaultView;
	const frame = content.closest('.components-modal__frame') || content;
	const observed = new Set();
	// The bar that sticks: { bar, area, padding }
	let stuck = null;
	// Bars that would stick, but scroll with the content for now
	let released = [];
	// The scroll area that has the padding
	let padded = null;
	let usesPointer = false;
	// The time of the last press or release
	let lastPress = 0;
	let lastFocused = null;
	let frameRequest = 0;

	function writePadding() {
		const target = stuck && !usesPointer ? stuck : null;
		if (padded && (!target || target.area !== padded)) {
			padded.style.scrollPaddingTop = '';
			padded = null;
		}
		if (target) {
			target.area.style.scrollPaddingTop = `${target.padding}px`;
			padded = target.area;
		}
	}

	// Scroll a control that is fully or partly behind the bar out of it
	function reveal(control) {
		if (!stuck || stuck.bar.contains(control) || !stuck.area.contains(control)) {
			return;
		}
		const bar = stuck.bar.getBoundingClientRect();
		const rect = control.getBoundingClientRect();
		// Clear of the bar (1 px for rounding), or above a bar that is
		// still at its own place in the content
		if (rect.top >= bar.bottom + GAP - 1 || rect.bottom <= bar.top) {
			return;
		}
		// 'nearest' shows the end of a control that is higher than the free
		// space, with its start behind the bar
		const free = stuck.area.getBoundingClientRect().bottom - bar.bottom;
		control.scrollIntoView({ block: rect.height + GAP > free ? 'start' : 'nearest', inline: 'nearest' });
	}

	// A bar that no longer sticks can be out of view: show all of it (the
	// question of a confirmation, not only its buttons), then the control
	function revealInReleased(bar, control) {
		bar.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function update() {
		const bars = Array.from(content.querySelectorAll(BARS));
		bars.forEach(observe);
		const before = stuck;

		// Read what the style sheets say, without the last answer
		released.forEach((bar) => {
			bar.style.position = '';
		});
		const sticky = bars.filter((bar) => view.getComputedStyle(bar).position === 'sticky');
		const last = sticky[sticky.length - 1];
		stuck = null;
		if (last) {
			const area = last.closest(SCROLL_AREAS);
			const height = Math.ceil(last.getBoundingClientRect().height);
			if (area.clientHeight - height >= MIN_FREE) {
				stuck = { bar: last, area: area, padding: height + GAP };
			}
		}
		released = sticky.filter((bar) => !stuck || bar !== stuck.bar);
		released.forEach((bar) => {
			bar.style.position = 'static';
		});
		writePadding();

		const control = doc.activeElement;
		if (!control || control === content || !content.contains(control)) {
			return;
		}
		if (before && released.indexOf(before.bar) !== -1 && before.bar.contains(control)) {
			// The bar went back to its place in the content and took the
			// focused control with it
			revealInReleased(before.bar, control);
		} else if (!usesPointer && stuck && (!before || stuck.padding > before.padding)) {
			// The bar grew over the focused control
			reveal(control);
		}
	}

	const sizes = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(update) : null;
	// The edit mode starts and ends with a class in the panel, which need
	// not change the panel's height
	const classes = typeof view.MutationObserver === 'function' ? new view.MutationObserver(update) : null;

	function observe(element) {
		if (observed.has(element)) {
			return;
		}
		observed.add(element);
		if (sizes) {
			sizes.observe(element);
		}
		if (classes && element.matches(BARS)) {
			classes.observe(element, { attributes: true, attributeFilter: ['class'], subtree: true });
		}
	}

	// After the browser's own scrolling for this focus move
	function onFocusIn(event) {
		const moved = event.target !== lastFocused;
		lastFocused = event.target;
		if (usesPointer) {
			// The same control again: the window came back to the front
			if (!moved || view.performance.now() - lastPress < PRESS_TIME) {
				return;
			}
			setUsesPointer(false);
		}
		view.cancelAnimationFrame(frameRequest);
		frameRequest = view.requestAnimationFrame(() => {
			const control = doc.activeElement;
			if (usesPointer || !control || control === content || !content.contains(control)) {
				return;
			}
			const bar = released.find((item) => item.contains(control));
			if (bar) {
				revealInReleased(bar, control);
			} else {
				reveal(control);
			}
		});
	}

	function setUsesPointer(value) {
		if (usesPointer !== value) {
			usesPointer = value;
			writePadding();
		}
	}
	const onPointerDown = () => {
		lastPress = view.performance.now();
		setUsesPointer(true);
	};
	// On the document: the pointer can leave the dialog before the release
	const onPointerUp = () => {
		lastPress = view.performance.now();
	};
	// In the capture phase, so before the browser moves focus for the key
	const onKeyDown = () => setUsesPointer(false);

	frame.addEventListener('pointerdown', onPointerDown, true);
	doc.addEventListener('pointerup', onPointerUp, true);
	frame.addEventListener('keydown', onKeyDown, true);
	content.addEventListener('focusin', onFocusIn);
	observe(content);
	content.querySelectorAll(SCROLL_AREAS).forEach(observe);
	update();

	return function stop() {
		if (sizes) {
			sizes.disconnect();
		}
		if (classes) {
			classes.disconnect();
		}
		view.cancelAnimationFrame(frameRequest);
		frame.removeEventListener('pointerdown', onPointerDown, true);
		doc.removeEventListener('pointerup', onPointerUp, true);
		frame.removeEventListener('keydown', onKeyDown, true);
		content.removeEventListener('focusin', onFocusIn);
		released.forEach((bar) => {
			bar.style.position = '';
		});
		released = [];
		stuck = null;
		writePadding();
	};
}

// The stop function of each dialog content that is watched
const watched = new Map();

/**
 * Ref callback for a dialog's .typost-modal-content.
 *
 * React calls it with null when the element leaves, but also for an element
 * that stays (StrictMode of React 19), so the watch ends only when the
 * element is no longer on the page after the commit, as in
 * hook-container.js. An element that is watched already is not watched
 * twice.
 *
 * @param {?Element} element The element, or null
 */
function dialogContentRef(element) {
	if (element) {
		if (!watched.has(element)) {
			watched.set(element, watchStickyTop(element));
		}
		return;
	}
	Promise.resolve().then(() => {
		watched.forEach((stop, content) => {
			if (!content.isConnected) {
				watched.delete(content);
				stop();
			}
		});
	});
}

module.exports = {
	dialogContentRef: dialogContentRef,
	watchStickyTop: watchStickyTop
};
