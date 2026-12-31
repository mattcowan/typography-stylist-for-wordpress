/**
 * "Clear" in the inline dialog (#635), on the real component's methods
 * (TypographyFeaturesControl in block-editor.js) with a stand-in for React's
 * setState and for the RichText functions.
 *
 * "Clear" takes the span off the text and keeps the dialog open. The state
 * kept the font ID, the paragraph style, the italic, the font axes and the
 * animation, and every apply on text with no style writes the whole state:
 * the next change brought them back.
 *
 * The first part pins the one list of values (noStylingValues()): a new
 * property that is added in only one place fails here.
 */

const { createHookRegistry } = require('../hook-registry.js');
const { createApplyBlockPropertiesHandler } = require('../inline-editor/extension-bridge.js');
const { noStylingValues, describeStyling } = require('../inline-editor/dialog-values.js');

const FORMAT = 'typost/features';
const TEXT = 'Moonlit garden party';
// "garden"
const START = 8;
const END = 14;

// A span with a value for every attribute that holds styling
const EVERYTHING = {
	class: 'typost-styled',
	'data-features': 'dlig,ss01',
	'data-font': 'Test Serif',
	'data-font-id': '3',
	'data-fontsize': 'responsive',
	'data-fontsize-min': '20',
	'data-fontsize-preferred': '30',
	'data-fontsize-max': '40',
	'data-fontweight': '600',
	'data-fontstyle': 'italic',
	'data-textcase': 'small-caps',
	'data-fakesmallcaps': 'false',
	'data-letterspacing': '50',
	'data-lineheight': '1.4',
	'data-style-id': '7',
	'data-font-variation-settings': '"wdth" 80',
	'data-animation-id': '5',
};

// State fields that are not the styling of the text: a new one goes here, or,
// when it holds a property of the text, in noStylingValues()
const DIALOG_ONLY = [
	'isOpen', 'selectedText', 'activePreset', 'wordBoundaryWarning', 'canConvert', 'convertBlockedReason',
	'convertParentTitle', 'showClearConfirmation', 'dontShowClearWarning', 'tipsDismissed', 'inlineFeatures',
	'blockInheritedFont', 'fontDetectionFailed', 'wpAdoptError', 'savedSelectionStart', 'savedSelectionEnd',
	'modalX', 'modalY', 'modalWidth', 'modalHeight', 'isDragging', 'dragStartX', 'dragStartY', 'isResizing',
	'resizeStartX', 'resizeStartY', 'resizeStartWidth', 'resizeStartHeight', 'resizeDirection',
];

// Attributes of the format type that hold no value of the dialog's state:
// the CSS that the values give, the raw feature value that an apply reads
// from the span itself, and the label of an option that was removed
const NO_STATE_VALUE = [ 'style', 'data-feature-settings', 'aria-label' ];

let Control;
let formatAttributes;
let adopt;

// RichText's functions, for one format per character
function sameFormat(a, b) {
	return a.type === b.type && JSON.stringify(a.attributes) === JSON.stringify(b.attributes);
}

// As core's getActiveFormat(): a caret reads the formats on both sides of it
// that have fewer, a selection reads a format only when all of it has it
function getActiveFormat(value, type) {
	if (!value || !Number.isFinite(value.start)) {
		return undefined;
	}
	const at = (index) => value.formats[index] || [];
	if (value.start === value.end) {
		const formats = at(value.start - 1).length < at(value.start).length ? at(value.start - 1) : at(value.start);
		return formats.find((format) => format.type === type);
	}
	const first = at(value.start).find((format) => format.type === type);
	for (let i = value.start; first && i < value.end; i++) {
		if (!at(i).some((format) => sameFormat(format, first))) {
			return undefined;
		}
	}
	return first;
}

function withFormats(value, start, end, change) {
	return Object.assign({}, value, {
		formats: value.formats.map((formats, i) => {
			if (i < start || i >= end) {
				return formats;
			}
			const next = change(formats || []);
			return next.length ? next : undefined;
		}),
	});
}

function applyFormat(value, format, start = value.start, end = value.end) {
	return withFormats(value, start, end, (formats) => formats.filter((item) => item.type !== format.type).concat([ format ]));
}

function removeFormat(value, type, start = value.start, end = value.end) {
	return withFormats(value, start, end, (formats) => formats.filter((item) => item.type !== type));
}

// runs: [ start, end, attributes ] of each span in the text
function richValue(runs, start = START, end = END) {
	let value = { text: TEXT, formats: new Array(TEXT.length).fill(undefined), replacements: [], start, end };
	(runs || []).forEach(([ from, to, attributes ]) => {
		value = applyFormat(value, { type: FORMAT, attributes }, from, to);
	});
	return value;
}

// The span attributes on each character of a range
function attributesOn(value, start = START, end = END) {
	const format = getActiveFormat(Object.assign({}, value, { start, end }), FORMAT);
	return format ? format.attributes : null;
}

// wp.compose.debounce as the component uses it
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
	return debounced;
}

/**
 * A component instance without React: the real constructor and methods, a
 * synchronous setState, and componentDidUpdate() after each change of the
 * text, as React calls it.
 *
 * @param {Object} value           RichText value
 * @param {Object} [options]       {weight}: the weight the block renders at
 * @return {Object} The instance, with setValue() for a change from outside
 *                  (an undo) and written() for the text now
 */
function openDialog(value, options = {}) {
	const self = new Control({ value, onChange: (next) => self.setValue(next) });
	self._isMounted = true;
	self.getBlockInheritedFont = () => 'Inherited Serif';
	self.getBlockInheritedWeight = () => options.weight || '';
	self.setState = function(update, done) {
		const next = typeof update === 'function' ? update(this.state) : update;
		this.state = Object.assign({}, this.state, next);
		if (done) {
			done();
		}
	};
	self.setValue = (next) => {
		const before = self.props;
		self.props = Object.assign({}, self.props, { value: next });
		self.componentDidUpdate(before, self.state);
	};
	self.written = () => self.props.value;
	self.togglePopover();
	expect(self.state.isOpen).toBe(true);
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
	const store = {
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
	const react = require('react');
	global.wp = {
		richText: {
			registerFormatType: (name, settings) => {
				edit = settings.edit;
				formatAttributes = Object.keys(settings.attributes);
			},
			applyFormat,
			removeFormat,
			getActiveFormat,
			slice: (value, start = value.start, end = value.end) => Object.assign({}, value, { text: value.text.slice(start, end), formats: value.formats.slice(start, end) }),
			getTextContent: (value) => (value && value.text) || '',
			insert: (value) => value,
		},
		blockEditor: {},
		element: { Component: react.Component, Fragment: react.Fragment, createElement: react.createElement },
		components: { Modal: () => null },
		i18n: { __: (text) => text, sprintf: (text) => text, isRTL: () => false },
		compose: { compose: () => (component) => component, debounce: timedDebounce },
		data: {
			withSelect: () => (component) => component,
			select: () => store,
			dispatch: () => ({}),
		},
		blocks: { createBlock: () => ({}), getBlockType: () => null },
		a11y: { speak: jest.fn() },
	};
	// The request that adds a Font Library font to the site (adoptWpFont())
	window.fetch = () => new Promise((resolve) => {
		adopt = (font) => resolve({ ok: true, json: () => Promise.resolve({ font }) });
	});
	// The shared helpers the apply paths read (window.typostSharedUtils)
	require('../../../blocks/typography-stylist/utils.js');
	jest.isolateModules(() => {
		require('../block-editor.js');
	});
	Control = edit({}).type;
});

beforeEach(() => {
	window.typostHooks = createHookRegistry();
	jest.useFakeTimers();
});

afterEach(() => {
	jest.useRealTimers();
});

describe('one list of values for text with no styling', () => {
	test('has every value that the dialog reads from the text, and no other', () => {
		const self = openDialog(richValue());
		expect(Object.keys(self.readSelectionProperties()).sort()).toEqual(Object.keys(noStylingValues()).sort());
	});

	test('the start state has them all, and every other field is one of the dialog itself', () => {
		const state = new Control({ value: richValue(), onChange: () => {} }).state;
		expect(state).toMatchObject(noStylingValues());
		expect(Object.keys(state).filter((key) => !(key in noStylingValues())).sort()).toEqual(DIALOG_ONLY.slice().sort());
	});

	test('every attribute of the format type gives a value that "Clear" resets', () => {
		// The fixture has them all, so a new attribute needs a value here
		expect(Object.keys(EVERYTHING).filter((key) => key !== 'class').sort())
			.toEqual(formatAttributes.filter((key) => !NO_STATE_VALUE.includes(key)).sort());

		// Under a style, the values the span does not change are the style's
		// (its features here), so the other values are read without it
		const noStyle = Object.assign({}, EVERYTHING);
		delete noStyle['data-style-id'];
		const read = openDialog(richValue([ [ START, END, noStyle ] ])).readSelectionProperties();
		read.paragraphStyleId = openDialog(richValue([ [ START, END, EVERYTHING ] ])).readSelectionProperties().paragraphStyleId;
		const none = noStylingValues();
		Object.keys(none).forEach((key) => {
			expect([ key, read[key] ]).not.toEqual([ key, none[key] ]);
		});
	});

	test('gives a new object and a new feature list each time', () => {
		noStylingValues().selectedFeatures.push('dlig');
		expect(noStylingValues().selectedFeatures).toEqual([]);
	});
});

describe('the state after "Clear"', () => {
	test.each([
		[ 'the block renders at 400', '400' ],
		[ 'a theme-bold heading', '700' ],
		[ 'a block whose weight is not known', '' ],
	])('is the state of a dialog opened on text with no styling (%s)', (label, weight) => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]), { weight });
		self.clearFeatures();
		expect(attributesOn(self.written())).toBeNull();

		const plain = openDialog(richValue(), { weight });
		expect(self.state).toEqual(plain.state);
		expect(self.state.fontWeight).toBe(weight || '400');
	});

	// What an extension's panel reads (typost_current_editor_state) has the
	// style from the state: the Paragraph Style panel shows none
	test('reports no paragraph style and no animation to extensions', () => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		const { createStateProviderFilter } = require('../inline-editor/extension-bridge.js');
		expect(Number(createStateProviderFilter(self)({}, 'inline').paragraphStyleId)).toBe(7);
		self.clearFeatures();
		const reported = createStateProviderFilter(self)({}, 'inline');
		expect(reported).toMatchObject({ paragraphStyleId: 0, animationId: 0, fontVariationSettings: '', fontStyle: '' });
		expect(reported.explicitFontId).toBeFalsy();
		expect(reported.explicitFontWeight).toBeFalsy();
	});

	test('names a font that could not be detected, as an open does', () => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		self.setState({ blockInheritedFont: '' });
		self.clearFeatures();
		expect(self.state.fontDetectionFailed).toBe(true);
	});
});

describe('the change after "Clear" writes only that change', () => {
	const ONLY_CASE = { 'data-textcase': 'uppercase', style: 'text-transform: uppercase' };

	function clearThenCase(attributes) {
		const self = openDialog(richValue([ [ START, END, attributes ] ]));
		self.clearFeatures();
		self.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		return attributesOn(self.written());
	}

	const caseOnly = (() => {
		let cached;
		return () => {
			if (!cached) {
				const self = openDialog(richValue());
				self.setTextCase('uppercase');
				jest.advanceTimersByTime(5000);
				cached = attributesOn(self.written());
			}
			return cached;
		};
	})();

	test('the control: Case on text with no styling', () => {
		expect(caseOnly()).toMatchObject({ 'data-textcase': ONLY_CASE['data-textcase'] });
		expect(caseOnly().style).toContain(ONLY_CASE.style);
	});

	test.each([
		[ 'a font', { 'data-font': 'Test Serif', 'data-font-id': '3' } ],
		[ 'a paragraph style', { class: 'typost-styled typost-ps-7', 'data-style-id': '7' } ],
		[ 'italic', { 'data-fontstyle': 'italic' } ],
		[ 'font axes', { 'data-font': 'Test Serif', 'data-font-id': '3', 'data-font-variation-settings': '"wdth" 80' } ],
		[ 'an animation', { 'data-animation-id': '5' } ],
		[ 'a letter spacing (cleared before #635 too)', { 'data-letterspacing': '50' } ],
		[ 'every value', EVERYTHING ],
	])('on text that had %s', (label, attributes) => {
		expect(clearThenCase(attributes)).toEqual(caseOnly());
	});

	test('on text that had a weight pick: no weight', () => {
		const self = openDialog(richValue(), { weight: '700' });
		self.setFontWeight('900');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())['data-fontweight']).toBe('900');
		self.clearFeatures();
		self.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())).toEqual(caseOnly());
	});

	// The animation as an extension sets it, through the apply bridge
	test('on text that got an animation through the apply event', () => {
		const self = openDialog(richValue());
		createApplyBlockPropertiesHandler(self)({ detail: { source: 'inline', animationId: 5, properties: {} } });
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())['data-animation-id']).toBe('5');
		self.clearFeatures();
		self.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())).toEqual(caseOnly());
	});

	test('for each selection: part of a span, several spans, and the saved bounds', () => {
		const font = { 'data-font': 'Test Serif', 'data-font-id': '3' };
		const italic = { 'data-fontstyle': 'italic' };

		const part = openDialog(richValue([ [ 0, 20, font ] ]));
		part.clearFeatures();
		part.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(part.written())).toEqual(caseOnly());
		expect(attributesOn(part.written(), 0, START)).toEqual(font);
		expect(attributesOn(part.written(), END, 20)).toEqual(font);

		const several = openDialog(richValue([ [ 8, 11, font ], [ 11, 14, italic ] ]));
		several.clearFeatures();
		several.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(several.written())).toEqual(caseOnly());

		// The live selection collapsed while focus was in the dialog
		const lost = openDialog(richValue([ [ START, END, font ] ]));
		lost.setValue(richValue([ [ START, END, font ] ], START, START));
		lost.clearFeatures();
		expect(attributesOn(lost.written())).toBeNull();
		lost.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(lost.written())).toEqual(caseOnly());
	});
});

describe('a change that waits when the author clicks "Clear"', () => {
	test.each([
		[ 'a slider', (self) => self.setLetterSpacing(80) ],
		[ 'a select', (self) => self.setFontWeight('300') ],
		[ 'the font size', (self) => self.setFontSize('responsive') ],
	])('%s: is dropped, and the text stays clear', (label, change) => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		change(self);
		jest.advanceTimersByTime(100);
		const write = jest.spyOn(self, 'setValue');
		self.clearFeatures();
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())).toBeNull();
		expect(self._hasPendingChanges()).toBe(false);
		// Nor does the close apply it (#554)
		self.togglePopover();
		expect(attributesOn(self.written())).toBeNull();
		// "Clear" wrote the text once: the waiting apply did not run
		expect(write).toHaveBeenCalledTimes(1);
	});

	async function addedToTheSite() {
		adopt({ font_id: 12, font_family: 'Test Library Font', fallbacks: '' });
		// The promises of the request, its body and the dialog's own
		for (let i = 0; i < 10; i++) {
			await Promise.resolve();
		}
		jest.advanceTimersByTime(5000);
	}

	test('a Font Library font that is still being added to the site is not applied', async () => {
		const self = openDialog(richValue([ [ START, END, { 'data-fontstyle': 'italic' } ] ]));
		self.setFont('wp:test-library-font');
		self.clearFeatures();
		await addedToTheSite();
		expect(attributesOn(self.written())).toBeNull();
		expect(self.state).toMatchObject({ selectedFont: '', selectedFontId: 0 });

		// Without "Clear" it is
		self.setFont('wp:test-library-font');
		await addedToTheSite();
		expect(attributesOn(self.written())['data-font-id']).toBe('12');
	});
});

describe('an undo of "Clear" while the dialog is open', () => {
	// What the saved HTML gives after an undo: a new format object whose
	// attributes are in another order, with no class
	const reparsed = (attributes) => Object.keys(attributes).filter((key) => key !== 'class').reverse()
		.reduce((all, key) => Object.assign(all, { [key]: attributes[key] }), {});
	const styled = () => richValue([ [ START, END, reparsed(EVERYTHING) ] ]);

	// RichText gives a new value object for a new selection too
	test('a new selection on the same text keeps a change that waits', () => {
		const attributes = { 'data-letterspacing': '50' };
		const self = openDialog(richValue([ [ START, END, attributes ] ]));
		self.clearFeatures();
		self.setValue(richValue([ [ START, END, attributes ] ]));
		self.setLetterSpacing(80);
		jest.advanceTimersByTime(100);
		self.setValue(richValue([ [ START, END, attributes ] ], START, START));
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())['data-letterspacing']).toBe('80');
	});

	test('loads the controls from the text again, so the next change keeps its styling', () => {
		const attributes = Object.assign({}, EVERYTHING);
		delete attributes['data-style-id'];
		const self = openDialog(richValue([ [ START, END, attributes ] ]));
		const opened = self.state;
		self.clearFeatures();
		expect(self.state).not.toEqual(opened);

		self.setValue(richValue([ [ START, END, reparsed(attributes) ] ]));
		expect(self.state).toEqual(opened);

		self.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())).toMatchObject({
			'data-textcase': 'uppercase',
			'data-font-id': '3',
			'data-fontstyle': 'italic',
			'data-letterspacing': '50',
			'data-font-variation-settings': '"wdth" 80',
			'data-animation-id': '5',
		});
	});

	test('of a style span: the span keeps its style on the next change', () => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		self.clearFeatures();
		self.setValue(styled());
		expect(self.state.paragraphStyleId).toBe('7');
		self.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())).toMatchObject({ 'data-style-id': '7', 'data-textcase': 'uppercase' });
	});

	test('after later changes, step by step, and a redo', () => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		const opened = self.state;
		self.clearFeatures();
		const cleared = self.state;
		self.setTextCase('uppercase');
		jest.advanceTimersByTime(5000);

		// The first undo gives the cleared text, the second the styled text
		self.setValue(richValue());
		self.setValue(styled());
		expect(self.state).toEqual(opened);
		// Redo of "Clear"
		self.setValue(richValue());
		expect(self.state).toEqual(cleared);
		self.setValue(styled());
		expect(self.state).toEqual(opened);
	});

	test('of the second "Clear" of the same dialog', () => {
		const italic = { 'data-fontstyle': 'italic' };
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		self.clearFeatures();
		self.setValue(richValue([ [ START, END, italic ] ]));
		self.clearFeatures();
		self.setValue(richValue([ [ START, END, italic ] ]));
		expect(self.state).toMatchObject({ fontStyle: 'italic', selectedFontId: 0, paragraphStyleId: 0 });
	});

	test('any other change of the text leaves the controls as they are', () => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		self.clearFeatures();
		self.setLetterSpacing(80);
		const read = jest.spyOn(self, 'readSelectionProperties');
		// Another part of the block gets a span while the slider waits
		self.setValue(richValue([ [ 0, 7, { 'data-fontstyle': 'italic' } ] ]));
		expect(read).not.toHaveBeenCalled();
		expect(self.state.letterSpacing).toBe(80);
		jest.advanceTimersByTime(5000);
		expect(attributesOn(self.written())['data-letterspacing']).toBe('80');
	});

	test('a new open does not remember the "Clear" of the last one', () => {
		const self = openDialog(richValue([ [ START, END, EVERYTHING ] ]));
		self.clearFeatures();
		self.togglePopover();
		self.togglePopover();
		const read = jest.spyOn(self, 'readSelectionProperties');
		self.setValue(styled());
		expect(read).not.toHaveBeenCalled();
	});
});

describe('describeStyling()', () => {
	test('is the same for the same characters and styling, whatever the order, the empty attributes and the class', () => {
		const a = richValue([ [ START, END, { class: 'typost-styled', 'data-font': '', 'data-font-id': '3', 'data-features': 'dlig' } ] ]);
		const b = richValue([ [ START, END, { 'data-features': 'dlig', 'data-font-id': 3 } ] ], 0, 2);
		expect(describeStyling(a, FORMAT)).toBe(describeStyling(b, FORMAT));
	});

	test('differs for another value, another place, other text and another format', () => {
		const base = describeStyling(richValue([ [ START, END, { 'data-font-id': '3' } ] ]), FORMAT);
		expect(describeStyling(richValue([ [ START, END, { 'data-font-id': '4' } ] ]), FORMAT)).not.toBe(base);
		expect(describeStyling(richValue([ [ START, END - 1, { 'data-font-id': '3' } ] ]), FORMAT)).not.toBe(base);
		expect(describeStyling(Object.assign(richValue([ [ START, END, { 'data-font-id': '3' } ] ]), { text: 'Moonlit gardin party' }), FORMAT)).not.toBe(base);
		expect(describeStyling(richValue([ [ START, END, { 'data-font-id': '3' } ] ]), 'core/bold')).toBe(describeStyling(richValue(), FORMAT));
	});

	test('of nothing is the text of an empty value', () => {
		expect(describeStyling(null, FORMAT)).toBe(describeStyling({ text: '', formats: [] }, FORMAT));
	});
});
