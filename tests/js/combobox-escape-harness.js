/**
 * Models of core's ComboboxControl and Modal key handling, for the tests of
 * the Escape handlers of the font picker and the Paragraph Style picker
 * (#585, docs/twins.md row 51).
 *
 * The site runs one WordPress version, so both core behaviors are modeled
 * here and run with React's real event system:
 *
 * - `core: 'old'`: ComboboxControl in WordPress 6.2 to 7.2 prevents the
 *   default action of every Escape and closes its list (wp/6.2
 *   combobox-control/index.js and wp/7.2 combobox-control/index.tsx,
 *   `onKeyDown`, `case 'Escape'`).
 * - `core: 'fixed'`: after WordPress/gutenberg#87302 (Gutenberg 24.6) it
 *   still closes its list, but prevents and stops Escape only while it is
 *   expanded (trunk a818bc8 combobox-control/index.tsx).
 * - `modal: '6.2'`: Modal's `handleEscapeKeyDown`, a React `onKeyDown` on
 *   the overlay, checks `event.code` and closes for an Escape whose
 *   default action is not prevented, then prevents it.
 * - `modal: '7.2'`: the same, checks `code` or `key`, and also stops the
 *   key. Both skip an IME composition.
 * - `modal: null`: no Modal (the block sidebar).
 *
 * Both handlers skip an event whose default action is already prevented
 * and an IME composition, as core does. The input is the `role="combobox"`
 * field with `aria-expanded`, and shows the typed text while expanded and
 * the selected option's label while closed, as core's TokenInput does.
 *
 * `nestedRoot: true` renders the picker into its own createRoot() root
 * inside the Modal, as the Paragraph Styles module renders its panel into
 * the dialogs' hook containers.
 *
 * Outside every folder Jest collects, so it is a helper, not a test. It
 * does not ship (`/tests` is in .distignore).
 */

const React = require('react');
const ReactDOM = require('react-dom');
const { createRoot } = require('react-dom/client');
const { render, act, fireEvent } = require('@testing-library/react');

const el = React.createElement;

const isIme = (event) => !!(event.nativeEvent && event.nativeEvent.isComposing) || event.keyCode === 229;

function createCombobox(core) {
	return function ComboboxControl(props) {
		const [expanded, setExpanded] = React.useState(false);
		const [inputValue, setInputValue] = React.useState('');
		const current = (props.options || []).find((option) => option.value === props.value);
		const onKeyDown = (event) => {
			if (event.defaultPrevented || isIme(event)) {
				return;
			}
			if (event.code !== 'Escape') {
				return;
			}
			if (core === 'old') {
				setExpanded(false);
				event.preventDefault();
				return;
			}
			if (expanded) {
				event.preventDefault();
				event.stopPropagation();
			}
			setExpanded(false);
		};
		return el(
			'div',
			{ className: 'components-combobox-control__suggestions-container', tabIndex: -1, onKeyDown },
			el('input', {
				type: 'text',
				role: 'combobox',
				'aria-expanded': expanded,
				value: expanded ? inputValue : current ? current.label : '',
				onChange: (event) => {
					setInputValue(event.target.value);
					setExpanded(true);
				},
				onClick: () => setExpanded(true),
			}),
			expanded ? el('ul', { role: 'listbox' }) : null
		);
	};
}

function createModal(version) {
	return function Modal(props) {
		const onKeyDown = (event) => {
			if (isIme(event)) {
				return;
			}
			const isEscape = version === '6.2' ? event.code === 'Escape' : event.code === 'Escape' || event.key === 'Escape';
			if (isEscape && !event.defaultPrevented) {
				event.preventDefault();
				if (version !== '6.2') {
					event.stopPropagation();
				}
				props.onRequestClose(event);
			}
		};
		return ReactDOM.createPortal(
			el(
				'div',
				{ className: 'components-modal__screen-overlay', onKeyDown },
				el('div', { className: 'components-modal__frame', role: 'dialog', tabIndex: -1 }, props.children)
			),
			document.body
		);
	};
}

// Renders its child into a createRoot() root of its own, as the Paragraph
// Styles panel is rendered into a hook container.
function NestedRoot(props) {
	const ref = React.useRef(null);
	const rootRef = React.useRef(null);
	React.useEffect(() => {
		rootRef.current = createRoot(ref.current);
		return () => {
			const root = rootRef.current;
			rootRef.current = null;
			setTimeout(() => root.unmount(), 0);
		};
	}, []);
	React.useEffect(() => {
		if (rootRef.current) {
			rootRef.current.render(props.child);
		}
	});
	return el('div', { className: 'hook-container', ref });
}

/**
 * Mount a picker with a core model, inside a Modal model or not.
 *
 * @param {Object}   options
 * @param {Function} options.renderPicker Receives { ComboboxControl, value, options, onChange } and returns the picker element.
 * @param {string}   options.core         'old' or 'fixed'.
 * @param {string}   [options.modal]      '6.2', '7.2', or null for no Modal.
 * @param {boolean}  [options.nestedRoot] Render the picker into its own root.
 * @param {Array}    options.options      Options; the first non-empty one is selected.
 * @return {Object} Helpers.
 */
function mountPicker(options) {
	const ComboboxControl = createCombobox(options.core);
	const Modal = options.modal ? createModal(options.modal) : null;
	const selected = options.options.find((option) => option.value !== '').value;
	const state = { closes: 0, documentKeys: [] };

	function App() {
		const [open, setOpen] = React.useState(true);
		const [value, setValue] = React.useState(selected);
		if (!open) {
			return el('p', null, 'closed');
		}
		const picker = options.renderPicker({ ComboboxControl, value, options: options.options, onChange: setValue });
		const content = options.nestedRoot ? el(NestedRoot, { child: picker }) : picker;
		if (!Modal) {
			return el('div', { className: 'sidebar' }, content);
		}
		return el(
			Modal,
			{
				onRequestClose: () => {
					state.closes++;
					setOpen(false);
				},
			},
			content
		);
	}

	const recordKey = (event) => {
		state.documentKeys.push({ key: event.key, prevented: event.defaultPrevented, fromInput: event.target.tagName === 'INPUT' });
	};
	document.addEventListener('keydown', recordKey);

	let view;
	act(() => {
		view = render(el(App));
	});
	// The nested root renders in an effect of the outer one
	act(() => {});

	const input = () => document.querySelector('input[role="combobox"]');
	return {
		state,
		input,
		isOpen: () => !!document.querySelector('.components-modal__frame'),
		listOpen: () => input().getAttribute('aria-expanded') === 'true',
		press(key, extra) {
			const event = new KeyboardEvent('keydown', Object.assign({ key, code: key, bubbles: true, cancelable: true }, extra));
			act(() => {
				input().dispatchEvent(event);
			});
			act(() => {});
			return event;
		},
		openList() {
			act(() => {
				fireEvent.click(input());
			});
			act(() => {});
		},
		type(text) {
			act(() => {
				fireEvent.change(input(), { target: { value: text } });
			});
			act(() => {});
		},
		unmount() {
			document.removeEventListener('keydown', recordKey);
			view.unmount();
		},
	};
}

module.exports = { mountPicker, createCombobox, createModal };
