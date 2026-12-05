/**
 * The typost-convert-to-block event on a Typography Stylist block (#550).
 *
 * No control of the inline dialog converts a Typography Stylist block: its
 * toolbar button is hidden there and the convert capability answers
 * 'already'. Only an extension's typost-convert-to-block event reached
 * convertToBlock() there, and it updated the block with the inline
 * editor's state, which in that block is the default state: the block's
 * size became Inherit, its features empty, its letter spacing 0. Now the
 * conversion does nothing in a Typography Stylist block. A core Paragraph
 * converts as before.
 */

const React = require('react');
const { createConvertRequestHandler } = require('../inline-editor/extension-bridge.js');

const TEXT = 'Moonlit garden party';

// The inline editor's state in a Typography Stylist block: its dialog
// never opened, so it holds the defaults
const DEFAULT_STATE = {
	selectedFeatures: [],
	selectedFont: '',
	selectedFontId: 0,
	fontSize: 'inherit',
	fontSizeMin: 16,
	fontSizePreferred: 24,
	fontSizeMax: 32,
	fontWeight: '400',
	fontStyle: '',
	textCase: '',
	fakeSmallCaps: true,
	letterSpacing: 0,
	lineHeight: 0,
	paragraphStyleId: 0,
	animationId: 0,
	fontVariationSettings: '',
	savedSelectionStart: null,
	savedSelectionEnd: null,
};

describe('typost-convert-to-block in a Typography Stylist block (#550)', () => {
	let Control;
	let savedWp;
	let savedData;
	let block;
	let calls;

	beforeAll(() => {
		savedWp = global.wp;
		savedData = global.typostData;
		let edit = null;
		global.typostData = { features: [], presets: [], customFonts: [], paragraphStyles: [] };
		global.wp = {
			richText: {
				registerFormatType: (name, settings) => { edit = settings.edit; },
				applyFormat: (value) => value,
				removeFormat: (value) => value,
				getActiveFormat: () => undefined,
				slice: (value) => value,
				getTextContent: (value) => (value && value.text) || '',
			},
			blockEditor: {},
			element: { Component: React.Component, Fragment: React.Fragment, createElement: React.createElement },
			components: { Modal: () => null },
			i18n: { __: (text) => text, sprintf: (text) => text, isRTL: () => false },
			compose: { compose: () => (component) => component, debounce: (fn) => fn },
			data: {
				withSelect: () => (component) => component,
				select: () => ({
					getSelectedBlockClientId: () => block.clientId,
					getBlock: (id) => (id === block.clientId ? block : null),
					getSelectedBlock: () => block,
				}),
				dispatch: (store) => ({
					replaceBlocks: (...args) => calls.push([ store, 'replaceBlocks', args ]),
					updateBlockAttributes: (...args) => calls.push([ store, 'updateBlockAttributes', args ]),
					createInfoNotice: (...args) => calls.push([ store, 'createInfoNotice', args ]),
				}),
			},
			blocks: {
				createBlock: (name, attributes) => {
					calls.push([ 'blocks', 'createBlock', [ name, attributes ] ]);
					return { name, attributes };
				},
			},
		};
		jest.isolateModules(() => {
			require('../block-editor.js');
		});
		Control = edit({}).type;
	});

	afterAll(() => {
		global.wp = savedWp;
		global.typostData = savedData;
	});

	beforeEach(() => {
		calls = [];
		jest.useFakeTimers();
	});

	afterEach(() => {
		// The safety fallback of a real conversion runs on a timer
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	// A mounted inline editor in the selected block, with the caret at
	// `start` and `end`; setState() is recorded
	function instance(start, end) {
		const self = Object.create(Control.prototype);
		self._isMounted = true;
		self.props = { value: { text: block.attributes.content, formats: [], replacements: [], start, end } };
		self.state = Object.assign({}, DEFAULT_STATE);
		self._pendingChanges = { keys: new Set(), featureToggles: [] };
		self._clearWeight = false;
		self._authorPickedWeight = false;
		self._styleEditClientId = null;
		self.getBlockInheritedWeight = () => '';
		self.getExplicitFontWeight = () => '';
		self.getEffectiveFontWeight = () => '400';
		self.getZoomNoticeUnit = () => 'rem';
		self._doApplyFeatures = () => calls.push([ 'self', '_doApplyFeatures', [] ]);
		self.setState = (update) => calls.push([ 'self', 'setState', [ update ] ]);
		// The event's listener, as attachExtensionListeners() registers it
		self._handleConvertRequest = createConvertRequestHandler(self);
		return self;
	}

	// A block the author set up: Responsive size, letter spacing 50, a feature
	function typostBlock(content) {
		return {
			clientId: 't1',
			name: 'typost/block',
			attributes: {
				content: content,
				tagName: 'h2',
				fontSize: 'responsive',
				fontSizeMin: 20,
				fontSizePreferred: 40,
				fontSizeMax: 80,
				letterSpacing: 50,
				features: [ 'dlig' ],
				fontWeight: '700',
			},
		};
	}

	test('with the caret only, the event changes nothing in the block', () => {
		block = typostBlock(TEXT);
		const before = JSON.stringify(block);
		const self = instance(3, 3);
		expect(() => self._handleConvertRequest(new CustomEvent('typost-convert-to-block'))).not.toThrow();
		// No block update, no new block, no notice, no state change
		expect(calls).toEqual([]);
		jest.runOnlyPendingTimers();
		expect(calls).toEqual([]);
		expect(JSON.stringify(block)).toBe(before);
	});

	test('with part of the text selected, the event changes nothing in the block', () => {
		block = typostBlock(TEXT);
		const self = instance(8, 14);
		self._handleConvertRequest(new CustomEvent('typost-convert-to-block'));
		expect(calls).toEqual([]);
	});

	test('in a block with no text, the event changes nothing in the block', () => {
		block = typostBlock('');
		const self = instance(0, 0);
		self._handleConvertRequest(new CustomEvent('typost-convert-to-block'));
		expect(calls).toEqual([]);
	});

	test('the dialog\'s convertToBlock() does nothing in a Typography Stylist block either', () => {
		// An extension can force the capability on through
		// typost_can_convert_to_block; the dialog's button then calls the
		// same method
		block = typostBlock(TEXT);
		instance(3, 3).convertToBlock();
		expect(calls).toEqual([]);
	});

	test('a core Paragraph still becomes a Typography Stylist block with the inline editor\'s settings', () => {
		block = { clientId: 'p1', name: 'core/paragraph', attributes: { content: TEXT } };
		const self = instance(3, 3);
		self.state = Object.assign({}, DEFAULT_STATE, { selectedFeatures: [ 'liga' ], letterSpacing: 25 });
		self._handleConvertRequest(new CustomEvent('typost-convert-to-block'));
		const names = calls.map((call) => call[1]);
		expect(names).toEqual([ 'createBlock', 'replaceBlocks', 'setState' ]);
		const [ name, attributes ] = calls[0][2];
		expect(name).toBe('typost/block');
		expect(attributes).toMatchObject({ content: TEXT, tagName: 'p', features: [ 'liga' ], letterSpacing: 25 });
		expect(calls[1][2][0]).toBe('p1');
		expect(calls[2][2][0]).toEqual({ isOpen: false });
	});

	test('an unmounted instance does nothing', () => {
		block = { clientId: 'p1', name: 'core/paragraph', attributes: { content: TEXT } };
		const self = instance(3, 3);
		self._isMounted = false;
		self._handleConvertRequest(new CustomEvent('typost-convert-to-block'));
		expect(calls).toEqual([]);
	});
});
