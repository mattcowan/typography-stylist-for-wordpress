/**
 * The Letter Spacing and Line Height sliders of the block's Quick Feature
 * Toggles remove their value from the selection when they go back to the
 * "none" value.
 *
 * The slider's own Reset button (RangeControl allowReset) calls onChange
 * with resetFallbackValue 0; typing 0 in the number field does the same.
 * onChange set the control to 0 but called no apply and no clear (an apply
 * returns at 0), so the span kept its letter-spacing or line-height and the
 * text kept its look. Only the "Clear" button under the slider removed it.
 * The fit sliders (Relative size, Vertical shift) already cancel the waiting
 * apply and clear at their "none" value; the spacing sliders now do the same.
 */

// Stubs only: the test reads the element tree that the render function
// returns and never renders it.
jest.mock('@wordpress/components', () => ({
	Button: () => null,
	Modal: () => null,
	Notice: () => null,
	PanelBody: () => null,
	RangeControl: () => null,
	SelectControl: () => null,
	ToggleControl: () => null,
}), { virtual: true });
jest.mock('@wordpress/a11y', () => ({ speak: jest.fn() }), { virtual: true });

import { RangeControl } from '@wordpress/components';
import renderQuickFeatureToggles from '../components/quick-feature-toggles';

/**
 * Walk a React element tree (not rendered) and collect the props of every
 * RangeControl element, by label.
 *
 * @param {*}      node  Element, array or primitive.
 * @param {Object} found Label => props.
 * @return {Object} found
 */
function collectRangeControls(node, found = {}) {
	if (!node || typeof node !== 'object') return found;
	if (Array.isArray(node)) {
		node.forEach((child) => collectRangeControls(child, found));
		return found;
	}
	const props = node.props || {};
	if (node.type === RangeControl) {
		found[props.label] = props;
	}
	collectRangeControls(props.children, found);
	return found;
}

function debounced() {
	const fn = jest.fn();
	fn.cancel = jest.fn();
	return fn;
}

function makeProps(overrides = {}) {
	return {
		availableFeatures: [],
		groupedFeatures: {},
		features: [],
		inlineFeaturesAtSelection: [],
		inlineDisabledFeaturesAtSelection: [],
		fontOptions: [],
		tipsDismissed: true,
		fontSize: '',
		inlineFontSize: '',
		inlineLetterSpacing: 50,
		inlineLineHeight: 2,
		inlineFitScale: 100,
		inlineFitShift: 0,
		getFilteredWeightOptions: () => [],
		getClosestWeight: (w) => w,
		getCategoryTitle: (c) => c,
		setInlineLetterSpacing: jest.fn(),
		setInlineLineHeight: jest.fn(),
		clearLetterSpacing: jest.fn(),
		clearLineHeight: jest.fn(),
		debouncedApplyLetterSpacing: debounced(),
		debouncedApplyLineHeight: debounced(),
		debouncedApplyFitScale: debounced(),
		debouncedApplyFitShift: debounced(),
		debouncedApplyFontFamily: debounced(),
		debouncedApplyFontSize: debounced(),
		debouncedApplyFontWeight: debounced(),
		...overrides,
	};
}

const LETTER = 'Letter Spacing (for selected text)';
const LINE = 'Line Height (for selected text)';

describe('QFT spacing sliders: going back to "none" removes the value', () => {
	it.each([
		[LETTER, 'clearLetterSpacing', 'debouncedApplyLetterSpacing', 'setInlineLetterSpacing'],
		[LINE, 'clearLineHeight', 'debouncedApplyLineHeight', 'setInlineLineHeight'],
	])('%s: the slider reset (onChange with resetFallbackValue) cancels the waiting apply and clears the selection', (label, clearName, debouncedName, setterName) => {
		const props = makeProps();
		const control = collectRangeControls(renderQuickFeatureToggles(props))[label];
		expect(control).toBeDefined();
		expect(control.allowReset).toBe(true);
		expect(control.resetFallbackValue).toBe(0);

		control.onChange(control.resetFallbackValue);

		expect(props[setterName]).toHaveBeenCalledWith(0);
		expect(props[debouncedName].cancel).toHaveBeenCalledTimes(1);
		expect(props[clearName]).toHaveBeenCalledTimes(1);
		expect(props[debouncedName]).not.toHaveBeenCalled();
	});

	it.each([
		[LETTER, 120, 'clearLetterSpacing', 'debouncedApplyLetterSpacing'],
		[LINE, 1.8, 'clearLineHeight', 'debouncedApplyLineHeight'],
	])('%s: a value other than 0 still waits for the debounced apply (control)', (label, value, clearName, debouncedName) => {
		const props = makeProps();
		const control = collectRangeControls(renderQuickFeatureToggles(props))[label];

		control.onChange(value);

		expect(props[debouncedName]).toHaveBeenCalledTimes(1);
		expect(props[debouncedName].cancel).not.toHaveBeenCalled();
		expect(props[clearName]).not.toHaveBeenCalled();
	});
});
