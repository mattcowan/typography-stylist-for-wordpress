/**
 * The button rows of the inline editor modal (#584): no ButtonGroup, which
 * WordPress 6.8 deprecated, and each Button sets `variant` in place of the
 * isPrimary / isSecondary / isTertiary flags.
 *
 * The components are called as plain functions, so nothing renders. Under
 * Jest the JSX in modal-panels.js compiles to React elements (children in
 * props.children), and its explicit wp.element.createElement() calls reach
 * the stub below (children in node.children). The walker reads both.
 */

const OLD_FLAGS = ['isPrimary', 'isSecondary', 'isTertiary', 'isDefault', 'isLink'];

function Button() {}
function CheckboxControl() {}
function Notice() {}

beforeAll(() => {
	const components = { Button, CheckboxControl, Notice };
	// Reading ButtonGroup from wp.components is the use that warns in core.
	Object.defineProperty(components, 'ButtonGroup', {
		get() {
			throw new Error('ButtonGroup is deprecated since WordPress 6.8');
		},
	});
	global.wp = Object.assign({}, global.wp, {
		components,
		element: {
			createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
			Fragment: 'Fragment',
		},
		i18n: { __: (text) => text },
	});
});

const { PresetsPanel, ClearConfirmation, ModalActions } = require('../inline-editor/modal-panels.js');

const childrenOf = (node) => (node.children !== undefined ? node.children : node.props.children);

function collect(node, test, found = []) {
	if (!node || typeof node !== 'object') {
		return found;
	}
	if (Array.isArray(node)) {
		node.forEach((child) => collect(child, test, found));
		return found;
	}
	if (test(node)) {
		found.push(node);
	}
	collect(childrenOf(node), test, found);
	return found;
}

const buttonsIn = (tree) => collect(tree, (node) => node.type === Button);
const labelOf = (button) => [].concat(childrenOf(button))[0];

function expectNoOldFlags(buttons) {
	buttons.forEach((button) => {
		OLD_FLAGS.forEach((flag) => expect(button.props).not.toHaveProperty(flag));
	});
}

describe('inline editor button rows (#584)', () => {
	test('Clear and Close sit in a plain row: Clear is secondary, Close is tertiary', () => {
		const tree = ModalActions({ hidden: false, onClear() {}, onClose() {} });
		const row = collect(tree, (node) => node.props.className === 'typost-button-row');
		expect(row).toHaveLength(1);
		expect(row[0].type).toBe('div');
		const buttons = buttonsIn(tree);
		expect(buttons.map((button) => [labelOf(button), button.props.variant])).toEqual([
			['Clear', 'secondary'],
			['Close', 'tertiary'],
		]);
		expectNoOldFlags(buttons);
	});

	test('the Clear confirmation row: Clear All Settings is primary, Cancel is secondary', () => {
		const tree = ClearConfirmation({ show: true, dontShowAgain: false, onDontShowAgainChange() {}, onConfirm() {}, onCancel() {} });
		const row = collect(tree, (node) => node.props.className === 'typost-button-row');
		expect(row).toHaveLength(1);
		expect(row[0].type).toBe('div');
		const buttons = buttonsIn(tree);
		expect(buttons.map((button) => [labelOf(button), button.props.variant])).toEqual([
			['Clear All Settings', 'primary'],
			['Cancel', 'secondary'],
		]);
		expectNoOldFlags(buttons);
	});

	test('the active preset is primary, the others are secondary', () => {
		const presets = [
			{ id: 'a', name: 'One', features: ['liga'] },
			{ id: 'b', name: 'Two', features: ['swsh'] },
		];
		const buttons = buttonsIn(PresetsPanel({ presets, activePreset: 'b', onApply() {} }));
		expect(buttons.map((button) => button.props.variant)).toEqual(['secondary', 'primary']);
		expectNoOldFlags(buttons);
	});

	test('hidden or closed rows render nothing', () => {
		expect(ModalActions({ hidden: true })).toBeNull();
		expect(ClearConfirmation({ show: false })).toBeNull();
	});
});
