/**
 * dialog-sticky-top.js (#637): the focused control of a dialog stays clear
 * of the bar that sticks to the top of it.
 *
 * jsdom has no layout, so the tests give each element its size and place,
 * and call the observers by hand. How the two browsers scroll is in
 * tests/e2e/paragraph-style-edit-mode.spec.js.
 */

const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = require('react');
const { dialogContentRef, watchStickyTop } = require('../dialog-sticky-top.js');

const GAP = 16;

let observers;
let frames;
let stops;

class FakeObserver {
	constructor(callback) {
		this.callback = callback;
		this.targets = [];
		this.connected = true;
		observers.push(this);
	}
	observe(target) {
		this.targets.push(target);
	}
	disconnect() {
		this.connected = false;
	}
}
class FakeResizeObserver extends FakeObserver {}
class FakeMutationObserver extends FakeObserver {}

const saved = {};

beforeEach(() => {
	observers = [];
	frames = [];
	stops = [];
	['ResizeObserver', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame'].forEach((name) => {
		saved[name] = window[name];
	});
	window.ResizeObserver = FakeResizeObserver;
	window.MutationObserver = FakeMutationObserver;
	window.requestAnimationFrame = (callback) => frames.push(callback);
	window.cancelAnimationFrame = (id) => {
		frames[id - 1] = null;
	};
});

afterEach(() => {
	stops.forEach((stop) => stop());
	document.body.innerHTML = '';
	document.head.innerHTML = '';
	Object.keys(saved).forEach((name) => {
		window[name] = saved[name];
	});
});

const live = (type) => observers.filter((o) => o instanceof type && o.connected);
const resized = () => live(FakeResizeObserver).forEach((o) => o.callback());
const classChanged = () => live(FakeMutationObserver).forEach((o) => o.callback());
const nextFrame = () => {
	const due = frames;
	frames = [];
	due.forEach((callback) => callback && callback());
};

// An element's place, from the top of the dialog's scroll area
function place(element, top, height) {
	element.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 400, width: 400 });
}

/**
 * A dialog with a tips bar, the panel's hook container and one control. The
 * Quick Feature Toggles scroll in .typost-modal-content; the inline dialog
 * has a second scroll area in it.
 */
function dialog({ inline = false, area = 540, tips = 0, panel = 0, editing = false } = {}) {
	document.head.innerHTML = `<style>
		.typost-sticky-notice-wrapper { position: sticky; }
		.typost-hook-point.sticks { position: sticky; }
	</style>`;
	const name = inline ? 'typost_inline_modal_top' : 'typost_qft_modal_top';
	const rest = `<div class="typost-hook-point${editing ? ' sticks' : ''}" data-hook="${name}"><button id="in-panel">Save</button></div><input id="control">`;
	document.body.innerHTML = `<div class="components-modal__frame"><button id="close">Close</button>
		<div class="typost-modal-content" tabindex="-1">
			${tips ? '<div class="typost-sticky-notice-wrapper"><button id="in-tips">Dismiss</button></div>' : ''}
			${inline ? `<div class="typost-scrollable-content" tabindex="-1">${rest}</div>` : rest}
		</div></div>`;
	const q = (selector) => document.querySelector(selector);
	const d = {
		content: q('.typost-modal-content'),
		inner: q('.typost-scrollable-content'),
		tips: q('.typost-sticky-notice-wrapper'),
		hook: q('.typost-hook-point'),
		control: q('#control'),
		inPanel: q('#in-panel'),
		frame: q('.components-modal__frame'),
	};
	[d.content, d.inner].filter(Boolean).forEach((element) => {
		Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => d.areaHeight });
		place(element, 0, area);
	});
	d.areaHeight = area;
	if (d.tips) {
		place(d.tips, 0, tips);
	}
	place(d.hook, 0, panel);
	place(d.control, 400, 40);
	[d.tips, d.hook, d.control, d.inPanel].filter(Boolean).forEach((element) => {
		element.scrollIntoView = jest.fn();
	});
	return d;
}

function watch(d) {
	const stop = watchStickyTop(d.content);
	stops.push(stop);
	return stop;
}

const paddingOf = (element) => element.style.scrollPaddingTop;

describe('the padding of the scroll area', () => {
	test('follows the height of the bar that sticks', () => {
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		expect(paddingOf(d.content)).toBe(`${187 + GAP}px`);
		// The "Save Style…" confirmation opens
		place(d.hook, 0, 257.6);
		resized();
		expect(paddingOf(d.content)).toBe(`${258 + GAP}px`);
	});

	test('nothing sticks: no style on any element', () => {
		const d = dialog({ panel: 116 });
		watch(d);
		expect(paddingOf(d.content)).toBe('');
		expect(d.hook.style.position).toBe('');
	});

	test('the edit mode ends with no change of height: the padding goes', () => {
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		d.hook.classList.remove('sticks');
		classChanged();
		expect(paddingOf(d.content)).toBe('');
	});

	test('the tips bar counts too, until the author dismisses it', () => {
		const d = dialog({ tips: 74, panel: 116 });
		watch(d);
		expect(paddingOf(d.content)).toBe(`${74 + GAP}px`);
		d.tips.remove();
		resized();
		expect(paddingOf(d.content)).toBe('');
	});

	test('inline dialog: the padding is on the scroll area that holds the bar', () => {
		const d = dialog({ inline: true, tips: 74, panel: 131 });
		watch(d);
		expect([paddingOf(d.content), paddingOf(d.inner)]).toEqual([`${74 + GAP}px`, '']);
		d.hook.classList.add('sticks');
		place(d.hook, 0, 222);
		resized();
		expect([paddingOf(d.content), paddingOf(d.inner)]).toEqual(['', `${222 + GAP}px`]);
	});
});

describe('which bar sticks', () => {
	test('the panel takes the place of the tips bar, and gives it back', () => {
		const d = dialog({ tips: 74, panel: 187, editing: true });
		watch(d);
		expect(d.tips.style.position).toBe('static');
		expect(d.hook.style.position).toBe('');
		d.hook.classList.remove('sticks');
		classChanged();
		expect(d.tips.style.position).toBe('');
		expect(paddingOf(d.content)).toBe(`${74 + GAP}px`);
	});

	test('a dialog hardly higher than the panel: the panel scrolls with the content', () => {
		const d = dialog({ panel: 187, editing: true, area: 187 + 79 });
		watch(d);
		expect(d.hook.style.position).toBe('static');
		expect(paddingOf(d.content)).toBe('');
		// The author makes the dialog higher again
		d.areaHeight = 187 + 80;
		resized();
		expect(d.hook.style.position).toBe('');
		expect(paddingOf(d.content)).toBe(`${187 + GAP}px`);
	});

	test('the focused control goes with a panel that stops sticking, so it is scrolled into view', () => {
		const d = dialog({ panel: 187, editing: true, area: 320 });
		watch(d);
		d.inPanel.focus();
		nextFrame();
		expect(d.inPanel.scrollIntoView).not.toHaveBeenCalled();
		place(d.hook, 0, 258);
		resized();
		expect(d.hook.scrollIntoView).toHaveBeenCalledTimes(1);
		expect(d.inPanel.scrollIntoView).toHaveBeenCalledTimes(1);
	});
});

describe('a focus move', () => {
	const focusAt = (d, top, height = 40) => {
		place(d.control, top, height);
		d.control.focus();
		nextFrame();
	};

	test('to a control fully or partly behind the bar scrolls it out', () => {
		[[20, 40], [170, 40], [190, 40]].forEach(([top, height]) => {
			const d = dialog({ panel: 187, editing: true });
			watch(d);
			focusAt(d, top, height);
			expect(d.control.scrollIntoView.mock.calls).toEqual([[{ block: 'nearest', inline: 'nearest' }]]);
		});
	});

	test('to a control clear of the bar scrolls nothing', () => {
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		focusAt(d, 187 + GAP);
		expect(d.control.scrollIntoView).not.toHaveBeenCalled();
	});

	test('to a control higher than the free space shows its start', () => {
		const d = dialog({ panel: 187, editing: true, area: 320 });
		watch(d);
		focusAt(d, 100, 152);
		expect(d.control.scrollIntoView.mock.calls).toEqual([[{ block: 'start', inline: 'nearest' }]]);
	});

	test('by the mouse scrolls nothing, and the padding is off until the next key', () => {
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		d.control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		expect(paddingOf(d.content)).toBe('');
		focusAt(d, 170);
		// Nor when the bar grows over the control (the status line)
		place(d.hook, 0, 213);
		resized();
		expect(d.control.scrollIntoView).not.toHaveBeenCalled();
		// A key in the dialog's header, outside the scroll area
		d.frame.querySelector('#close').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(paddingOf(d.content)).toBe(`${213 + GAP}px`);
	});

	// A screen reader in its browse mode, voice control or a script moves
	// focus with no key that reaches the page
	test('after a press, but not by it: the control is scrolled out, and the padding is back', () => {
		let now = 1000;
		const clock = jest.spyOn(window.performance, 'now').mockImplementation(() => now);
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		d.frame.querySelector('#close').dispatchEvent(new Event('pointerdown', { bubbles: true }));
		document.dispatchEvent(new Event('pointerup'));
		expect(paddingOf(d.content)).toBe('');
		now += 2000;
		focusAt(d, 20);
		expect(d.control.scrollIntoView).toHaveBeenCalledTimes(1);
		expect(paddingOf(d.content)).toBe(`${187 + GAP}px`);
		clock.mockRestore();
	});

	test('by the release of a long press, or by the window that comes back to the front: nothing scrolls', () => {
		let now = 1000;
		const clock = jest.spyOn(window.performance, 'now').mockImplementation(() => now);
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		// A click on a label moves focus at the release
		d.control.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		now += 3000;
		document.dispatchEvent(new Event('pointerup'));
		focusAt(d, 170);
		// The browser sends the focus events again for the same control
		now += 3000;
		d.control.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		nextFrame();
		expect(d.control.scrollIntoView).not.toHaveBeenCalled();
		expect(paddingOf(d.content)).toBe('');
		clock.mockRestore();
	});

	test('the bar grows over the focused control: it is scrolled out; when the bar shrinks, nothing moves', () => {
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		focusAt(d, 187 + GAP);
		place(d.hook, 0, 213);
		resized();
		expect(d.control.scrollIntoView).toHaveBeenCalledTimes(1);
		place(d.hook, 0, 187);
		resized();
		expect(d.control.scrollIntoView).toHaveBeenCalledTimes(1);
	});

	test('scrolling does nothing: the author can scroll the control away', () => {
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		focusAt(d, 300);
		place(d.control, 20, 40);
		d.content.dispatchEvent(new Event('scroll'));
		nextFrame();
		expect(d.control.scrollIntoView).not.toHaveBeenCalled();
	});
});

describe('the end of a watch', () => {
	test('stop() removes every style and listener', () => {
		const d = dialog({ tips: 74, panel: 187, editing: true });
		const stop = watch(d);
		stop();
		expect(paddingOf(d.content)).toBe('');
		expect(d.tips.style.position).toBe('');
		expect(live(FakeObserver)).toEqual([]);
		place(d.control, 20, 40);
		d.control.focus();
		nextFrame();
		expect(d.control.scrollIntoView).not.toHaveBeenCalled();
		d.frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
		expect(paddingOf(d.content)).toBe('');
	});

	test('a browser with no observers gets the padding of the first measurement', () => {
		delete window.ResizeObserver;
		delete window.MutationObserver;
		const d = dialog({ panel: 187, editing: true });
		watch(d);
		expect(paddingOf(d.content)).toBe(`${187 + GAP}px`);
	});

	test('dialogContentRef: one watch per dialog in StrictMode, and none after it closes', async () => {
		window.IS_REACT_ACT_ENVIRONMENT = true;
		const host = document.body.appendChild(document.createElement('div'));
		const root = createRoot(host);
		const App = ({ open, step }) => (open
			? React.createElement('div', { className: 'typost-modal-content', ref: dialogContentRef, 'data-step': step })
			: null);
		const show = (props) => act(async () => {
			root.render(React.createElement(React.StrictMode, null, React.createElement(App, props)));
		});
		await show({ open: true, step: 1 });
		await show({ open: true, step: 2 });
		expect(live(FakeResizeObserver)).toHaveLength(1);
		// React 19 calls the ref with null and with the same element again
		const content = host.querySelector('.typost-modal-content');
		dialogContentRef(null);
		dialogContentRef(content);
		await Promise.resolve();
		expect(live(FakeResizeObserver)).toHaveLength(1);
		await show({ open: false });
		await Promise.resolve();
		expect(live(FakeObserver)).toEqual([]);
		act(() => root.unmount());
		delete window.IS_REACT_ACT_ENVIRONMENT;
	});
});
