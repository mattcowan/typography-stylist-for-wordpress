/**
 * The inline dialog's open-time state (#541), on the real component's
 * methods (TypographyFeaturesControl in block-editor.js) with a stand-in
 * for React's setState.
 *
 * The Glyphs panel and the style browser are Modals: when one opens,
 * WordPress closes the inline dialog, and when it closes, the dialog opens
 * again (createPanelClosedHandler(), inline-editor/extension-bridge.js).
 * The reopen built only part of the state a first open builds, so the
 * reopened dialog had no Convert button, previewed "ffi ffl Th AE" with no
 * font, showed and announced no word-boundary notice, and launched a second
 * panel with no selected text. After a glyph replaced the selection, it
 * kept the bounds of the old selection, so a change applied to other text.
 *
 * The second part: an apply event (typost-apply-block-properties) on text
 * in a paragraph style span while the dialog is closed. The state then has
 * no style id, so the span was rebuilt without its data-style-id.
 *
 * The third part (#554): a slider, select or font size change waits for its
 * debounce. A close within that time left the apply to run after the close,
 * with the closed dialog's state: on text in a paragraph style span the
 * span lost its data-style-id and the change was lost.
 */

const { createHookRegistry } = require('../inline-editor/hook-registry.js');
const { createPanelClosedHandler, createApplyBlockPropertiesHandler, createInsertContentHandler } = require('../inline-editor/extension-bridge.js');

const FORMAT = 'typost/features';
const TEXT = 'Moonlit garden party';
const STYLE_SPAN = { type: FORMAT, attributes: { class: 'typost-styled typost-ps-7', 'data-style-id': '7' } };

let Control;
let store;

// The format at the selection, as core's getActiveFormat() reads it
// (getActiveFormats()). A caret reads the formats before it, unless there
// are more after it, so a caret at the start of a span reads no format. An
// expanded selection reads only a format that every character in it has
// with the same attributes, so a range over two spans reads none.
function getActiveFormat(value, type) {
	if (!value || !Array.isArray(value.formats) || !Number.isFinite(value.start)) {
		return undefined;
	}
	const same = (a, b) => a.type === b.type && JSON.stringify(a.attributes) === JSON.stringify(b.attributes);
	if (value.start === value.end) {
		let at = value.formats[value.start] || [];
		const before = value.formats[value.start - 1] || [];
		at = before.length < at.length ? before : at;
		return at.find((format) => format.type === type);
	}
	const first = (value.formats[value.start] || []).find((format) => format.type === type);
	for (let i = value.start; first && i < value.end; i++) {
		if (!(value.formats[i] || []).some((format) => same(format, first))) {
			return undefined;
		}
	}
	return first;
}

function slice(value, start = value.start, end = value.end) {
	return Object.assign({}, value, { text: value.text.slice(start, end), formats: value.formats.slice(start, end) });
}

function richValue(text, start, end, formatAt) {
	const formats = [];
	for (let i = 0; i < text.length; i++) {
		formats[i] = formatAt && i >= formatAt[0] && i < formatAt[1] ? [ formatAt[2] ] : undefined;
	}
	return { text, formats, replacements: [], start, end };
}

// A component instance without React: the real methods, a synchronous
// setState that takes an object or an updater, and the props a selection
// gives the format's edit component
function makeInstance(value) {
	const self = Object.create(Control.prototype);
	self.props = { value, onChange: jest.fn((next) => { self.props = Object.assign({}, self.props, { value: next }); }) };
	self._pendingChanges = { keys: new Set(), featureToggles: [] };
	self._authorPickedWeight = false;
	self._clearWeight = false;
	self._noticeSpeakTimer = null;
	// Nothing scheduled; the close tests (#554) use timedDebouncers()
	const idle = () => ({ cancel: () => {}, flush: () => {}, pending: () => false });
	self.debouncedApplySlider = idle();
	self.debouncedApplyDropdown = idle();
	self.debouncedApplyFontSize = idle();
	self.state = self._buildInitialState();
	self._isMounted = true;
	// The computed font of the block's element (block-dom.js reads the canvas)
	self.getBlockInheritedFont = () => 'Inherited Serif';
	self.setState = function(update, done) {
		const next = typeof update === 'function' ? update(this.state) : update;
		this.state = Object.assign({}, this.state, next);
		if (done) {
			done();
		}
	};
	return self;
}

beforeAll(() => {
	global.typostData = {
		features: [],
		presets: [],
		customFonts: [],
		paragraphStyles: [ { id: 7, name: 'Seven', properties: { fontWeight: '700' } } ],
		settingsUrl: 'options.php?page=typost',
	};
	let edit = null;
	const debounce = (fn) => {
		const debounced = (...args) => fn(...args);
		debounced.cancel = () => {};
		return debounced;
	};
	// A core Paragraph that can convert
	store = {
		getSelectedBlockClientId: () => 'block-1',
		getSelectedBlock: () => ({ clientId: 'block-1', name: 'core/paragraph', attributes: {} }),
		getBlock: () => ({ clientId: 'block-1', name: 'core/paragraph', attributes: {} }),
		getBlockName: () => 'core/paragraph',
		getBlockRootClientId: () => null,
		canRemoveBlock: () => true,
		canInsertBlockType: () => true,
		getSelectionStart: () => ({}),
		getSelectionEnd: () => ({}),
	};
	global.wp = {
		richText: {
			registerFormatType: (name, settings) => { edit = settings.edit; },
			applyFormat: (value, format, start, end) => Object.assign({}, value, { applied: { format, start, end } }),
			removeFormat: (value, type, start, end) => Object.assign({}, value, { removed: { type, start, end } }),
			getActiveFormat,
			slice,
			getTextContent: (value) => (value && value.text) || '',
			insert: (value, text, start, end) => {
				const formats = value.formats.slice(0, start).concat(new Array(text.length).fill(undefined), value.formats.slice(end));
				return Object.assign({}, value, { text: value.text.slice(0, start) + text + value.text.slice(end), formats });
			},
		},
		blockEditor: {},
		element: { Component: require('react').Component, Fragment: require('react').Fragment, createElement: require('react').createElement },
		components: { Modal: () => null },
		i18n: { __: (text) => text, sprintf: (text) => text, isRTL: () => false },
		compose: { compose: () => (component) => component, debounce },
		data: {
			withSelect: () => (component) => component,
			select: () => store,
			dispatch: () => ({}),
		},
		blocks: { createBlock: () => ({}), getBlockType: () => null },
		a11y: { speak: jest.fn() },
	};
	// The shared helpers the apply paths read (window.typostSharedUtils)
	require('../../../blocks/typography-stylist/utils.js');
	jest.isolateModules(() => {
		require('../block-editor.js');
	});
	Control = edit({}).type;
});

beforeEach(() => {
	window.typostHooks = createHookRegistry();
	wp.a11y.speak.mockClear();
});

// The forced close: WordPress closes the dialog through onRequestClose,
// which is togglePopover()
function forceClose(self) {
	expect(self.state.isOpen).toBe(true);
	self.togglePopover();
	expect(self.state.isOpen).toBe(false);
}

describe('the reopen after a panel (#541)', () => {
	test('has the state of a first open on the same selection', () => {
		// "arde" in "garden": a selection that breaks a word
		const self = makeInstance(richValue(TEXT, 9, 13));
		self.togglePopover();
		const first = self.state;
		expect(first).toMatchObject({
			isOpen: true,
			selectedText: 'arde',
			blockInheritedFont: 'Inherited Serif',
			fontDetectionFailed: false,
			canConvert: true,
			convertBlockedReason: 'none',
			savedSelectionStart: 9,
			savedSelectionEnd: 13,
		});
		expect(first.wordBoundaryWarning).toMatch(/word boundary/);

		forceClose(self);
		expect(self.state).toMatchObject({ selectedText: '', canConvert: false, blockInheritedFont: '', wordBoundaryWarning: '' });

		const opened = jest.fn();
		window.typostHooks.addAction('typost_inline_modal_opened', opened);
		createPanelClosedHandler(self)('inline', { range: { start: 9, end: 13 } });
		expect(self.state).toEqual(first);
		// What a second Glyphs launch reads from the hook state (glyphs-panel
		// editor.js openModal(): savedSelectionStart/End and selectedText)
		expect(opened).toHaveBeenCalledTimes(1);
		expect(opened.mock.calls[0][0]).toMatchObject({ selectedText: 'arde', savedSelectionStart: 9, savedSelectionEnd: 13 });
	});

	// A saved range over styled and plain text: a first open reads no format
	// (core keeps only the formats the whole selection shares), so the reopen
	// must not read the format of the range's first character
	test('with a collapsed live selection over a mixed range, reads what a first open reads', () => {
		const span = { type: FORMAT, attributes: { class: 'typost-styled', 'data-font-id': '3', 'data-features': 'dlig' } };
		const self = makeInstance(richValue(TEXT, 8, 14, [ 8, 10, span ]));
		self.togglePopover();
		const first = self.state;
		expect(first).toMatchObject({ selectedFontId: 0, selectedFeatures: [] });
		forceClose(self);
		self.props = Object.assign({}, self.props, { value: richValue(TEXT, 8, 8, [ 8, 10, span ]) });
		createPanelClosedHandler(self)('inline', { range: { start: 8, end: 14 } });
		expect(self.state).toEqual(first);
		// A range inside the span still reads it
		expect(self.readSelectionProperties({ start: 8, end: 10 })).toMatchObject({ selectedFontId: 3, selectedFeatures: [ 'dlig' ] });
		// The style id too (getActiveStyleId() reads the same format)
		const styled = { type: FORMAT, attributes: { class: 'typost-styled typost-ps-7', 'data-style-id': '7' } };
		const caret = makeInstance(richValue(TEXT, 8, 8, [ 8, 10, styled ]));
		expect(caret.getActiveStyleId({ start: 8, end: 14 })).toBe(0);
		expect(caret.getActiveStyleId({ start: 8, end: 10 })).toBe('7');
	});

	test('keeps where the author moved the dialog', () => {
		const self = makeInstance(richValue(TEXT, 8, 14));
		self.togglePopover();
		self.setState({ modalX: 12, modalY: 34 });
		forceClose(self);
		createPanelClosedHandler(self)('inline', { range: { start: 8, end: 14 } });
		expect(self.state).toMatchObject({ isOpen: true, modalX: 12, modalY: 34 });
	});

	// The live selection collapsed to a caret at the start of the span while
	// focus was in the panel: the caret reads the formats before it (none),
	// and every value must come from the saved range, as the style id does
	test('with a collapsed live selection, reads every value at the saved range', () => {
		const span = { type: FORMAT, attributes: { class: 'typost-styled', 'data-font-id': '3', 'data-features': 'dlig', 'data-fontweight': '700', 'data-letterspacing': '50', 'data-textcase': 'uppercase', 'data-animation-id': '4' } };
		const self = makeInstance(richValue(TEXT, 8, 14, [ 8, 14, span ]));
		self.togglePopover();
		forceClose(self);
		self.props = Object.assign({}, self.props, { value: richValue(TEXT, 8, 8, [ 8, 14, span ]) });
		createPanelClosedHandler(self)('inline', { range: { start: 8, end: 14 } });

		// A first open on the same text with the live selection on the span
		const fresh = makeInstance(richValue(TEXT, 8, 14, [ 8, 14, span ]));
		fresh.togglePopover();
		expect(self.state).toEqual(fresh.state);
		expect(self.state).toMatchObject({ selectedFontId: 3, selectedFeatures: [ 'dlig' ], fontWeight: '700', letterSpacing: 50, textCase: 'uppercase', animationId: 4, selectedText: 'garden' });

		// The weight too, on an instance whose state has no weight to fall
		// back to (getEffectiveFontWeight() ends at state.fontWeight)
		const caret = makeInstance(richValue(TEXT, 8, 8, [ 8, 14, span ]));
		expect(caret.readSelectionProperties({ start: 8, end: 14 }).fontWeight).toBe('700');
		expect(caret.readSelectionProperties().fontWeight).toBe('400');

		// The range holds only for that read: a getter called after it
		// reads the caret
		expect(self.getActiveFontId()).toBe(0);
		expect(self.getStoredFontWeight()).toBe('');
		// Without a range, the caret is read as before
		expect(self.readSelectionProperties()).toMatchObject({ selectedFontId: 0, selectedFeatures: [], letterSpacing: 0, animationId: 0 });
		// A range whose live selection did not collapse reads the live one
		const live = makeInstance(richValue(TEXT, 0, 7, [ 8, 14, span ]));
		expect(live.readSelectionProperties({ start: 8, end: 14 })).toEqual(live.readSelectionProperties());
	});

	test('after a glyph replaced the selection, opens on the selection the author has now', () => {
		const self = makeInstance(richValue(TEXT, 8, 14));
		self.togglePopover();
		forceClose(self);
		// The Glyphs panel inserts while the dialog is closed; the caret
		// follows the glyph
		createInsertContentHandler(self, FORMAT)({ detail: { text: '★', source: 'inline', range: { start: 8, end: 14 } } });
		expect(self.props.value.text).toBe('Moonlit ★ party');
		expect([ self.props.value.start, self.props.value.end ]).toEqual([ 9, 9 ]);

		// The panel sends back the range of its launch, which no longer
		// holds the same text
		createPanelClosedHandler(self)('inline', { range: { start: 8, end: 14 } });
		const fresh = makeInstance(self.props.value);
		fresh.togglePopover();
		expect(self.state).toEqual(fresh.state);
		expect(self.state).toMatchObject({ selectedText: 'Moonlit ★ party', savedSelectionStart: 9, savedSelectionEnd: 9, wordBoundaryWarning: '' });
	});

	test('starts a new session: no change waits, no weight pick is kept', () => {
		const self = makeInstance(richValue(TEXT, 8, 14));
		self.togglePopover();
		forceClose(self);
		self._recordChange('font');
		self._authorPickedWeight = true;
		self._clearWeight = true;
		createPanelClosedHandler(self)('inline', { range: { start: 8, end: 14 } });
		expect(self._hasPendingChanges()).toBe(false);
		expect(self._authorPickedWeight).toBe(false);
		expect(self._clearWeight).toBe(false);
	});

	test('does nothing while the dialog is still open', () => {
		const self = makeInstance(richValue(TEXT, 8, 14));
		self.togglePopover();
		const before = self.state;
		self._recordChange('font');
		const opened = jest.fn();
		window.typostHooks.addAction('typost_inline_modal_opened', opened);
		createPanelClosedHandler(self)('inline', { range: { start: 2, end: 5 } });
		expect(self.state).toBe(before);
		expect(self._hasPendingChanges()).toBe(true);
		expect(opened).not.toHaveBeenCalled();
	});

	describe('the word-boundary announcement', () => {
		beforeEach(() => {
			jest.useFakeTimers();
		});
		afterEach(() => {
			jest.useRealTimers();
		});

		test('is made once for each open, the reopen included, and never after a close', () => {
			const self = makeInstance(richValue(TEXT, 9, 13));
			self.togglePopover();
			jest.advanceTimersByTime(1000);
			expect(wp.a11y.speak).toHaveBeenCalledTimes(1);

			forceClose(self);
			createPanelClosedHandler(self)('inline', { range: { start: 9, end: 13 } });
			jest.advanceTimersByTime(1000);
			expect(wp.a11y.speak).toHaveBeenCalledTimes(2);
			expect(wp.a11y.speak.mock.calls[1][0]).toMatch(/^Accessibility Notice\. Your selection breaks a word boundary/);

			// A reopen closed before the announcement: nothing is left pending
			forceClose(self);
			createPanelClosedHandler(self)('inline', { range: { start: 9, end: 13 } });
			forceClose(self);
			expect(self._noticeSpeakTimer).toBeNull();
			jest.advanceTimersByTime(5000);
			expect(wp.a11y.speak).toHaveBeenCalledTimes(2);
		});

		test('is not made on a reopen of a selection that keeps words whole', () => {
			const self = makeInstance(richValue(TEXT, 8, 14));
			self.togglePopover();
			forceClose(self);
			createPanelClosedHandler(self)('inline', { range: { start: 8, end: 14 } });
			jest.advanceTimersByTime(5000);
			expect(wp.a11y.speak).not.toHaveBeenCalled();
		});
	});
});

describe('an apply event on a paragraph style span while the dialog is closed (#541)', () => {
	function styledInstance() {
		// "garden" in style 7
		return makeInstance(richValue(TEXT, 8, 14, [ 8, 14, STYLE_SPAN ]));
	}

	function written(self) {
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		return self.props.onChange.mock.calls[0][0].applied.format.attributes;
	}

	test.each([
		[ 'features', { features: [ 'dlig' ] }, {}, /"dlig" 1/ ],
		[ 'a letter spacing', { letterSpacing: 50 }, {}, /letter-spacing: 0\.05em/ ],
		[ 'an animation', {}, { animationId: 5 }, null ],
	])('with %s, the span keeps its style', (label, properties, extra, declaration) => {
		const self = styledInstance();
		// Open and close the dialog: the close sets the style id to 0
		self.togglePopover();
		expect(self.state.paragraphStyleId).toBe('7');
		forceClose(self);
		expect(self.state.paragraphStyleId).toBe(0);

		createApplyBlockPropertiesHandler(self)({ detail: Object.assign({ source: 'inline', properties }, extra) });
		const attrs = written(self);
		expect(attrs['data-style-id']).toBe('7');
		expect(attrs.class).toContain('typost-ps-7');
		if (declaration) {
			expect(attrs.style).toMatch(declaration);
		} else {
			expect(attrs['data-animation-id']).toBe('5');
		}
	});

	test('on a new instance (the dialog was never opened) the span keeps its style', () => {
		const self = styledInstance();
		expect(self.state.paragraphStyleId).toBe(0);
		createApplyBlockPropertiesHandler(self)({ detail: { source: 'inline', properties: { features: [ 'dlig' ] } } });
		expect(written(self)['data-style-id']).toBe('7');
	});

	test('a style apply or Detach replaces the styling as before, without a new read', () => {
		const self = styledInstance();
		const read = jest.spyOn(self, 'readSelectionProperties');
		createApplyBlockPropertiesHandler(self)({ detail: { source: 'inline', paragraphStyleId: 0, properties: {} } });
		expect(read).not.toHaveBeenCalled();
		// Detach with no values of its own: the format goes
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		expect(self.props.onChange.mock.calls[0][0].removed).toEqual({ type: FORMAT, start: undefined, end: undefined });
	});

	test('with the dialog open, the dialog\'s state is used as it is', () => {
		const self = styledInstance();
		self.togglePopover();
		const read = jest.spyOn(self, 'readSelectionProperties');
		createApplyBlockPropertiesHandler(self)({ detail: { source: 'inline', properties: { features: [ 'dlig' ] } } });
		expect(read).not.toHaveBeenCalled();
		expect(written(self)['data-style-id']).toBe('7');
	});
});

describe('a change that waits for its debounce when the dialog closes (#554)', () => {
	// The debounce of wp.compose as the component uses it: a call starts the
	// wait again; flush() runs a waiting call now, and only a waiting one;
	// cancel() drops it; pending() says whether one waits
	function timedDebounce(fn, wait) {
		let timer = null;
		const debounced = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				timer = null;
				fn();
			}, wait);
		};
		debounced.pending = () => timer !== null;
		debounced.cancel = () => {
			clearTimeout(timer);
			timer = null;
		};
		debounced.flush = () => {
			if (timer !== null) {
				debounced.cancel();
				fn();
			}
		};
		return debounced;
	}

	// "garden" in style 7, the dialog open on it, the three debounced
	// applies as the constructor makes them
	function openStyled() {
		const self = makeInstance(richValue(TEXT, 8, 14, [ 8, 14, STYLE_SPAN ]));
		const apply = self._doApplyFeatures.bind(self);
		self.debouncedApplySlider = timedDebounce(apply, 400);
		self.debouncedApplyDropdown = timedDebounce(apply, 300);
		self.debouncedApplyFontSize = timedDebounce(apply, 600);
		self.togglePopover();
		expect(self.state.paragraphStyleId).toBe('7');
		// What the dialog held when each write was made
		self.seen = [];
		self.props.onChange.mockImplementation((next) => {
			self.seen.push({ isOpen: self.state.isOpen, paragraphStyleId: self.state.paragraphStyleId });
			self.props = Object.assign({}, self.props, { value: next });
		});
		return self;
	}

	beforeEach(() => {
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	test.each([
		[ 'Letter Spacing (a slider)', (self) => self.setLetterSpacing(80), (attrs) => expect(attrs.style).toMatch(/letter-spacing: 0\.08em/) ],
		[ 'Weight (a select)', (self) => self.setFontWeight('300'), (attrs) => expect(attrs.style).toMatch(/font-weight: 300/) ],
		[ 'the font size', (self) => self.setFontSize('responsive'), (attrs) => expect(attrs.style).toMatch(/font-size: clamp\(/) ],
	])('%s changed just before the close applies with the open dialog\'s state', (label, change, check) => {
		const self = openStyled();
		change(self);
		// The close comes before the debounce ends (Escape, a close
		// button, or a panel that closes the dialog)
		jest.advanceTimersByTime(100);
		expect(self.props.onChange).not.toHaveBeenCalled();
		forceClose(self);

		// Applied at the close, before the close cleared the state
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		expect(self.seen[0]).toEqual({ isOpen: true, paragraphStyleId: '7' });
		const attrs = self.props.onChange.mock.calls[0][0].applied.format.attributes;
		expect(attrs['data-style-id']).toBe('7');
		expect(attrs.class).toContain('typost-ps-7');
		check(attrs);

		// Nothing is left to run after the close
		jest.advanceTimersByTime(5000);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		expect(self.state.paragraphStyleId).toBe(0);
		expect(self._hasPendingChanges()).toBe(false);
	});

	test('changes that wait in two debounces apply once, together', () => {
		const self = openStyled();
		self.setLetterSpacing(80);
		self.setFontWeight('300');
		forceClose(self);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		const attrs = self.props.onChange.mock.calls[0][0].applied.format.attributes;
		expect(attrs['data-style-id']).toBe('7');
		expect(attrs.style).toMatch(/letter-spacing: 0\.08em/);
		expect(attrs.style).toMatch(/font-weight: 300/);
		jest.advanceTimersByTime(5000);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
	});

	// Text with no style takes the full rebuild, which does not cancel the
	// other debounces: a second run would read the value from before the
	// first write (in the editor the new value comes with the next render)
	test('on text with no style, changes that wait in two debounces apply once', () => {
		const self = makeInstance(richValue(TEXT, 8, 14));
		const apply = self._doApplyFeatures.bind(self);
		self.debouncedApplySlider = timedDebounce(apply, 400);
		self.debouncedApplyDropdown = timedDebounce(apply, 300);
		self.debouncedApplyFontSize = timedDebounce(apply, 600);
		self.togglePopover();
		self.setLetterSpacing(80);
		self.setFontWeight('300');
		self.setFontSize('responsive');
		forceClose(self);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		const attrs = self.props.onChange.mock.calls[0][0].applied.format.attributes;
		expect(attrs['data-style-id']).toBeUndefined();
		expect(attrs.style).toMatch(/letter-spacing: 0\.08em/);
		expect(attrs.style).toMatch(/font-weight: 300/);
		expect(attrs.style).toMatch(/font-size: clamp\(/);
		jest.advanceTimersByTime(5000);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
	});

	test('a close with no change waiting writes nothing', () => {
		const self = openStyled();
		self.setLetterSpacing(80);
		jest.advanceTimersByTime(400);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
		forceClose(self);
		jest.advanceTimersByTime(5000);
		expect(self.props.onChange).toHaveBeenCalledTimes(1);
	});

	test('an open does not apply anything', () => {
		const self = openStyled();
		forceClose(self);
		self.togglePopover();
		expect(self.state.isOpen).toBe(true);
		jest.advanceTimersByTime(5000);
		expect(self.props.onChange).not.toHaveBeenCalled();
	});
});
