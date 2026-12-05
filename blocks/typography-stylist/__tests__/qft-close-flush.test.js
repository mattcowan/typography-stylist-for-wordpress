/**
 * The Quick Feature Toggles close applies a change that still waits for its
 * debounce (found with #554).
 *
 * A slider or select change in the block's Quick Feature Toggles waits for
 * its debounce (300 to 600 ms). handlePopoverClose() resets the controls
 * (letter spacing 0, weight 'inherit', …), and the apply that ran after the
 * close read the reset value and did nothing: a change made just before
 * Escape or Close was lost. The close now runs the waiting applies first,
 * while the apply functions in the refs are still those of the open modal.
 */

import { create, act } from 'react-test-renderer';
import { debounce } from '../utils';
import useDebouncedAppliers from '../hooks/use-debounced-appliers';
import createModalActions from '../qft/modal-actions';

// Not installed (the editor provides it as wp.richText); the close reads none of it
jest.mock('@wordpress/rich-text', () => ({ create: jest.fn(), getTextContent: jest.fn(), slice: jest.fn() }), { virtual: true });

beforeEach(() => {
	jest.useFakeTimers();
});
afterEach(() => {
	jest.useRealTimers();
});

describe('debounce()', () => {
	test('flush() runs a waiting call now, once, with its arguments', () => {
		const fn = jest.fn();
		const debounced = debounce(fn, 400);
		debounced('a', 1);
		expect(debounced.pending()).toBe(true);
		debounced.flush();
		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith('a', 1);
		expect(debounced.pending()).toBe(false);
		jest.advanceTimersByTime(1000);
		expect(fn).toHaveBeenCalledTimes(1);
	});

	test('flush() with no waiting call, after the call ran or after cancel(), does nothing', () => {
		const fn = jest.fn();
		const debounced = debounce(fn, 400);
		debounced.flush();
		expect(fn).not.toHaveBeenCalled();
		debounced();
		jest.advanceTimersByTime(400);
		expect(fn).toHaveBeenCalledTimes(1);
		expect(debounced.pending()).toBe(false);
		debounced.flush();
		debounced();
		debounced.cancel();
		expect(debounced.pending()).toBe(false);
		debounced.flush();
		expect(fn).toHaveBeenCalledTimes(1);
	});
});

describe('useDebouncedAppliers()', () => {
	function renderAppliers() {
		let appliers = null;
		function Probe() {
			appliers = useDebouncedAppliers();
			return null;
		}
		let renderer;
		act(() => {
			renderer = create(<Probe />);
		});
		return { appliers: () => appliers, renderer };
	}

	test('flushPendingApplies() runs each waiting apply once, through the latest ref', () => {
		const { appliers } = renderAppliers();
		const a = appliers();
		const spacing = jest.fn();
		const weight = jest.fn();
		const size = jest.fn();
		a.applyLetterSpacingRef.current = spacing;
		a.applyFontWeightRef.current = weight;
		a.applyFontSizeRef.current = size;
		a.debouncedApplyLetterSpacing();
		a.debouncedApplyFontWeight();
		a.flushPendingApplies();
		expect(spacing).toHaveBeenCalledTimes(1);
		expect(weight).toHaveBeenCalledTimes(1);
		// Nothing waited for the font size
		expect(size).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1000);
		expect(spacing).toHaveBeenCalledTimes(1);
		expect(weight).toHaveBeenCalledTimes(1);
		// Nothing waits now
		a.flushPendingApplies();
		expect(spacing).toHaveBeenCalledTimes(1);
	});
});

describe('handlePopoverClose()', () => {
	test('applies the waiting changes before it resets the controls and closes', () => {
		const order = [];
		const setter = (name) => jest.fn((value) => order.push(`${name}(${JSON.stringify(value)})`));
		const ctx = {
			flushPendingApplies: jest.fn(() => order.push('flush')),
			originalContentRef: { current: null },
			setAttributes: setter('setAttributes'),
		};
		[
			'setInlineLetterSpacing', 'setPreviewLetterSpacing', 'setInlineLineHeight', 'setPreviewLineHeight',
			'setInlineFitScale', 'setInlineFitShift', 'setPreviewFontSize', 'setPreviewFontSizeMin',
			'setPreviewFontSizePreferred', 'setPreviewFontSizeMax', 'setInlineFontWeight', 'setInlineFontFamily',
			'setInlineFontSize', 'setInlineFontSizeMin', 'setInlineFontSizePreferred', 'setInlineFontSizeMax',
			'setInlineApplyNotice', 'setCapturedSelection', 'setIsPopoverOpen',
		].forEach((name) => {
			ctx[name] = setter(name);
		});
		createModalActions(ctx).handlePopoverClose();
		expect(ctx.flushPendingApplies).toHaveBeenCalledTimes(1);
		expect(order[0]).toBe('flush');
		expect(order).toContain('setInlineLetterSpacing(0)');
		expect(order[order.length - 1]).toBe('setIsPopoverOpen(false)');
	});
});
