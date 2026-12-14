/**
 * Tests for the shared searchable font picker (assets/js/font-picker.js)
 * used by both the inline editor and the Typography Stylist block.
 */

const {
	buildComboboxProps,
	buildSelectProps,
	normalizeFontPickerValue,
} = require('../../../assets/js/font-picker.js');

// Shape produced by buildFontOptions() — note the source prefix emoji, which
// is what made native <select> type-ahead useless and motivated the combobox.
const OPTIONS = [
	{ label: '📁 Fraunces', value: '36', fontFamily: 'Fraunces', fontId: 36 },
	{ label: '🅰️ bookmania', value: '1', fontFamily: 'bookmania', fontId: 1 },
	{ label: '🌐 Inter', value: 'wp:inter', fontFamily: 'Inter', fontId: 0 },
];

describe('normalizeFontPickerValue', () => {
	test('maps the combobox reset (null) to the empty string', () => {
		expect(normalizeFontPickerValue(null)).toBe('');
	});

	test('maps undefined and false to the empty string', () => {
		expect(normalizeFontPickerValue(undefined)).toBe('');
		expect(normalizeFontPickerValue(false)).toBe('');
	});

	test('passes a font ID through as a string', () => {
		expect(normalizeFontPickerValue('36')).toBe('36');
		expect(normalizeFontPickerValue(36)).toBe('36');
	});

	test('passes a WP Font Library value through unchanged', () => {
		expect(normalizeFontPickerValue('wp:inter')).toBe('wp:inter');
	});

	test('does not mangle a font ID of zero', () => {
		// 0 is falsy but is a real value the caller should see, unlike a reset
		expect(normalizeFontPickerValue(0)).toBe('0');
	});
});

describe('what counts as "no font" is the same going in and coming out', () => {
	// The value handed to the control and the value handed back by it have to
	// agree about emptiness, or a value could be "no font" on the way out and
	// a real selection on the way back in.
	const base = { label: 'Font Family', placeholder: '(Default)', options: OPTIONS, onChange: () => {} };

	test.each([['empty string', ''], ['null', null], ['undefined', undefined], ['false', false]])(
		'%s is empty everywhere',
		(_label, value) => {
			expect(normalizeFontPickerValue(value)).toBe('');
			expect(buildComboboxProps({ ...base, value }).value).toBeNull();
			expect(buildSelectProps({ ...base, value }).value).toBe('');
		}
	);

	test.each([['zero', 0, '0'], ['a font ID', 36, '36'], ['a Library slug', 'wp:inter', 'wp:inter']])(
		'%s is a real value everywhere',
		(_label, value, expected) => {
			expect(normalizeFontPickerValue(value)).toBe(expected);
			expect(buildComboboxProps({ ...base, value }).value).toBe(expected);
			expect(buildSelectProps({ ...base, value }).value).toBe(expected);
		}
	);
});

describe('buildComboboxProps', () => {
	const base = {
		label: 'Font Family',
		placeholder: '(Default)',
		options: OPTIONS,
		onChange: () => {},
	};

	test('leads the list with an entry that clears the font', () => {
		// Clearing must be reachable from the list itself. ComboboxControl's
		// own reset button renders only while the field is not expanded, and
		// focusing the field expands it — so relying on that button leaves no
		// way back to "no font" once the field has focus.
		const props = buildComboboxProps({ ...base, value: '36' });
		expect(props.options[0]).toEqual({ label: '(Default)', value: '' });
		expect(props.options.slice(1)).toEqual(OPTIONS);
		expect(props.placeholder).toBe('(Default)');
	});

	test('does not offer a second, disappearing way to clear', () => {
		expect(buildComboboxProps({ ...base, value: '36' }).allowReset).toBe(false);
	});

	test('selecting the clearing entry reports "no font" to the consumer', () => {
		const seen = [];
		const props = buildComboboxProps({ ...base, value: '36', onChange: (v) => seen.push(v) });

		props.onChange(props.options[0].value);

		expect(seen).toEqual(['']);
	});

	test('passes the current value through as a string', () => {
		expect(buildComboboxProps({ ...base, value: '36' }).value).toBe('36');
		expect(buildComboboxProps({ ...base, value: 36 }).value).toBe('36');
	});

	test('uses null rather than empty string for "no font selected"', () => {
		// ComboboxControl finds the current option by strict equality, so ''
		// would leave a stale label showing instead of the placeholder.
		expect(buildComboboxProps({ ...base, value: '' }).value).toBeNull();
	});

	test('treats a numeric 0 as a real value, not as "no font"', () => {
		// No font source emits ID 0 today, but "none" is '' / null / undefined
		// here — swallowing 0 would be a trap for whichever source first does.
		expect(buildComboboxProps({ ...base, value: 0 }).value).toBe('0');
		expect(buildSelectProps({ ...base, value: 0 }).value).toBe('0');
	});

	test('always supplies an accessible name, visible or not', () => {
		const visible = buildComboboxProps({ ...base, value: '' });
		expect(visible.label).toBe('Font Family');
		expect(visible.hideLabelFromVision).toBe(false);

		const hidden = buildComboboxProps({ ...base, value: '', hideLabelFromVision: true });
		expect(hidden.label).toBe('Font Family');
		expect(hidden.hideLabelFromVision).toBe(true);
	});

	test('normalizes a null from the control before handing it on', () => {
		const seen = [];
		const props = buildComboboxProps({
			...base,
			value: '36',
			onChange: (value) => seen.push(value),
		});

		props.onChange(null);
		props.onChange('1');

		expect(seen).toEqual(['', '1']);
	});
});

describe('buildSelectProps (fallback where ComboboxControl is unavailable)', () => {
	const base = {
		label: 'Font Family',
		placeholder: '(Default)',
		options: OPTIONS,
		onChange: () => {},
	};

	test('restores the placeholder as the empty option', () => {
		const props = buildSelectProps({ ...base, value: '' });
		expect(props.options[0]).toEqual({ label: '(Default)', value: '' });
		expect(props.options.slice(1)).toEqual(OPTIONS);
	});

	test('uses the empty string for "no font", as a native select needs', () => {
		expect(buildSelectProps({ ...base, value: '' }).value).toBe('');
		expect(buildSelectProps({ ...base, value: '36' }).value).toBe('36');
	});

	test('normalizes its value the same way the combobox does', () => {
		const seen = [];
		const props = buildSelectProps({ ...base, value: '', onChange: (v) => seen.push(v) });

		props.onChange(null);
		props.onChange('36');

		expect(seen).toEqual(['', '36']);
	});
});

const React = require('react');
// Required at module scope: testing-library registers Jest hooks on load.
const { render } = require('@testing-library/react');

describe('SR-5: the suggestions list is not a Tab stop', () => {
	const { removeSuggestionsListFromTabOrder, watchSuggestionsList, FontPicker } = require('../../../assets/js/font-picker.js');

	function buildList() {
		const ul = document.createElement('ul');
		ul.setAttribute('role', 'listbox');
		ul.className = 'components-form-token-field__suggestions-list';
		return ul;
	}

	test('sets tabindex -1 on an existing list and reports how many it changed', () => {
		const root = document.createElement('div');
		root.appendChild(buildList());
		expect(removeSuggestionsListFromTabOrder(root)).toBe(1);
		expect(root.querySelector('ul').getAttribute('tabindex')).toBe('-1');
		// Idempotent: a second pass changes nothing
		expect(removeSuggestionsListFromTabOrder(root)).toBe(0);
	});

	test('ignores a missing root', () => {
		expect(removeSuggestionsListFromTabOrder(null)).toBe(0);
	});

	test('a list that mounts later (the field expanding) is fixed by the observer', async () => {
		const root = document.createElement('div');
		document.body.appendChild(root);
		const stop = watchSuggestionsList(root);
		const ul = buildList();
		root.appendChild(ul);
		// MutationObserver callbacks are delivered as microtasks
		await Promise.resolve();
		expect(ul.getAttribute('tabindex')).toBe('-1');
		stop();
		const later = buildList();
		root.appendChild(later);
		await Promise.resolve();
		expect(later.getAttribute('tabindex')).toBeNull();
		root.remove();
	});

	test('FontPicker wraps the combobox and fixes the list it renders', () => {
		// Stand-in for core's ComboboxControl: renders the same listbox shape
		const ComboboxControl = () => React.createElement('ul', { role: 'listbox' });
		const previous = window.wp;
		window.wp = {
			element: {
				createElement: React.createElement,
				useRef: React.useRef,
				useEffect: React.useEffect,
			},
			components: { ComboboxControl },
		};
		try {
			const { container, unmount } = render(
				React.createElement(FontPicker, { label: 'Font Family', value: '', options: OPTIONS, placeholder: '(Default)', onChange: () => {} })
			);
			const wrapper = container.querySelector('.typost-font-picker');
			expect(wrapper).not.toBeNull();
			expect(wrapper.querySelector('ul[role="listbox"]').getAttribute('tabindex')).toBe('-1');
			unmount();
		} finally {
			window.wp = previous;
		}
	});
});

describe('#585: Escape in the font field closes the modal while the list is closed', () => {
	const { FontPicker, isEscapeWithListClosed } = require('../../../assets/js/font-picker.js');
	const { mountPicker } = require('../../../tests/js/combobox-escape-harness.js');

	let previous;
	let mounted;
	beforeEach(() => {
		previous = window.wp;
	});
	afterEach(() => {
		if (mounted) {
			mounted.unmount();
			mounted = null;
		}
		window.wp = previous;
		document.body.innerHTML = '';
	});

	const mount = (core, modal, extra) => {
		mounted = mountPicker(Object.assign({
			core,
			modal,
			options: OPTIONS,
			renderPicker: ({ ComboboxControl, value, onChange }) => {
				window.wp = {
					element: { createElement: React.createElement, useRef: React.useRef, useEffect: React.useEffect },
					components: { ComboboxControl },
				};
				return React.createElement(FontPicker, { label: 'Font Family', placeholder: '(Default)', value, options: OPTIONS, onChange });
			},
		}, extra));
		return mounted;
	};

	describe.each([['6.2'], ['7.2']])('core before WordPress/gutenberg#87302, Modal of WordPress %s', (modal) => {
		test('list closed: one Escape closes the modal once', () => {
			const picker = mount('old', modal);
			expect(picker.listOpen()).toBe(false);
			picker.press('Escape');
			expect(picker.state.closes).toBe(1);
			expect(picker.isOpen()).toBe(false);
		});

		test('list open: the first Escape closes only the list and shows the selected name, the second closes the modal', () => {
			const picker = mount('old', modal);
			picker.openList();
			expect(picker.listOpen()).toBe(true);
			picker.press('Escape');
			expect(picker.state.closes).toBe(0);
			expect(picker.listOpen()).toBe(false);
			expect(picker.input().value).toBe('📁 Fraunces');
			picker.press('Escape');
			expect(picker.state.closes).toBe(1);
		});

		test('an Escape that ends a search shows the selected name again and keeps the modal open', () => {
			const picker = mount('old', modal);
			picker.type('zzz');
			expect(picker.input().value).toBe('zzz');
			picker.press('Escape');
			expect(picker.state.closes).toBe(0);
			expect(picker.input().value).toBe('📁 Fraunces');
		});

		test('the picker in a root of its own inside the modal (as an extension panel) closes it too', () => {
			const picker = mount('old', modal, { nestedRoot: true });
			expect(picker.input()).not.toBeNull();
			picker.press('Escape');
			expect(picker.state.closes).toBe(1);
		});

		test('an Escape that ends an IME composition is left alone', () => {
			const picker = mount('old', modal);
			picker.press('Escape', { isComposing: true });
			expect(picker.state.closes).toBe(0);
			expect(picker.isOpen()).toBe(true);
		});
	});

	describe.each([['6.2'], ['7.2']])('core with WordPress/gutenberg#87302, Modal of WordPress %s', (modal) => {
		test('list closed: one Escape closes the modal once, with no second close', () => {
			const picker = mount('fixed', modal);
			picker.press('Escape');
			expect(picker.state.closes).toBe(1);
		});

		test('list open: the first Escape closes only the list, the second closes the modal once', () => {
			const picker = mount('fixed', modal);
			picker.openList();
			picker.press('Escape');
			expect(picker.state.closes).toBe(0);
			expect(picker.input().value).toBe('📁 Fraunces');
			picker.press('Escape');
			expect(picker.state.closes).toBe(1);
		});
	});

	test('outside a modal (the block sidebar) Escape is the same key event as before: one, prevented by core, from the field', () => {
		const picker = mount('old', null);
		picker.press('Escape');
		expect(picker.state.documentKeys).toEqual([{ key: 'Escape', prevented: true, fromInput: true }]);
	});

	test('a native listener on the wrapper runs before React\'s handlers, so it cannot see that core prevented the key', () => {
		// Why the handlers are React props (see buildEscapeHandlers())
		const picker = mount('old', null);
		const seen = [];
		document.querySelector('.typost-font-picker').addEventListener('keydown', (event) => seen.push(event.defaultPrevented));
		picker.press('Escape');
		expect(seen).toEqual([false]);
		expect(picker.state.documentKeys[0].prevented).toBe(true);
	});

	test('isEscapeWithListClosed reads the field and the key', () => {
		const input = document.createElement('input');
		const event = (key, expanded, extra) => {
			input.setAttribute('aria-expanded', expanded);
			return Object.assign({ key, code: key, target: input }, extra);
		};
		expect(isEscapeWithListClosed(event('Escape', 'false'))).toBe(true);
		// control: an open list, another key, a composition, a target that is not the field
		expect(isEscapeWithListClosed(event('Escape', 'true'))).toBe(false);
		expect(isEscapeWithListClosed(event('Enter', 'false'))).toBe(false);
		expect(isEscapeWithListClosed(event('Escape', 'false', { isComposing: true }))).toBe(false);
		expect(isEscapeWithListClosed(event('Escape', 'false', { keyCode: 229 }))).toBe(false);
		expect(isEscapeWithListClosed({ key: 'Escape', target: document.createElement('div') })).toBe(false);
		expect(isEscapeWithListClosed(null)).toBe(false);
	});
});
