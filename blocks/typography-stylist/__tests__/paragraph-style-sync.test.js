/**
 * useParagraphStyleSync(): the derived re-sync uses the style as stored when
 * its timer runs (#527).
 *
 * After Update Style the event re-sync changes the block's attributes (a
 * store update, which React renders at once) before the paragraph style
 * version bump (component state) renders. The derived re-sync effect then
 * ran with the memo's old style and wrote the style's old values back to the
 * block until the bump wrote the new ones. The Paragraph Styles panel read
 * that moment and cleared "is updated".
 */

const mockStore = { attributes: {}, selected: null };

jest.mock('@wordpress/data', () => {
	const actions = {
		__unstableMarkNextChangeAsNotPersistent: jest.fn(),
	};
	return {
		dispatch: () => actions,
		select: () => ({
			getBlockAttributes: (clientId) => mockStore.attributes[clientId] || null,
			getSelectedBlockClientId: () => mockStore.selected,
		}),
		__actions: actions,
	};
}, { virtual: true });

jest.mock('@wordpress/block-editor', () => ({ store: 'core/block-editor' }), { virtual: true });

import { renderHook, act } from '@testing-library/react';
import useParagraphStyleSync from '../hooks/use-paragraph-style-sync';

const CLIENT_ID = 'block-1';

function blockAttributes(letterSpacing) {
	return {
		content: 'Moonlit garden party',
		styleClass: 'typost-ps-3',
		overrideKeys: [],
		fontWeight: '300',
		letterSpacing,
	};
}

function hookProps(attributes, setAttributes) {
	return {
		clientId: CLIENT_ID,
		styleClass: attributes.styleClass,
		overrideKeys: attributes.overrideKeys,
		attributes,
		setAttributes,
		blockPropsRef: { current: { fontIdMap: {} } },
	};
}

function setStyle(letterSpacing) {
	window.typostData.paragraphStyles = [ { id: 3, name: 'Display', properties: { fontWeight: '300', letterSpacing } } ];
}

describe('useParagraphStyleSync(): the derived re-sync', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		window.typostData = {};
		window.typostPSUtils = require('../../../paragraph-styles/assets/js/lib/ps-utils.js');
		mockStore.selected = CLIENT_ID;
	});

	afterEach(() => {
		jest.useRealTimers();
		delete window.typostData;
		delete window.typostPSUtils;
	});

	test('writes nothing when the block already has the new style value and the version bump has not rendered yet', () => {
		setStyle(20);
		mockStore.attributes[CLIENT_ID] = blockAttributes(20);
		const setAttributes = jest.fn();
		const { rerender } = renderHook((props) => useParagraphStyleSync(props), { initialProps: hookProps(mockStore.attributes[CLIENT_ID], setAttributes) });
		act(() => {
			jest.runAllTimers();
		});
		expect(setAttributes).not.toHaveBeenCalled();

		// Update Style stored 60; the block has 60 too. No event yet, so the
		// memo still holds the style with 20.
		setStyle(60);
		mockStore.attributes[CLIENT_ID] = blockAttributes(60);
		rerender(hookProps(mockStore.attributes[CLIENT_ID], setAttributes));
		act(() => {
			jest.runAllTimers();
		});
		expect(setAttributes).not.toHaveBeenCalled();
	});

	test('still writes the stored style value into a setting the block does not override', () => {
		setStyle(60);
		mockStore.attributes[CLIENT_ID] = blockAttributes(20);
		const setAttributes = jest.fn();
		renderHook((props) => useParagraphStyleSync(props), { initialProps: hookProps(mockStore.attributes[CLIENT_ID], setAttributes) });
		act(() => {
			jest.runAllTimers();
		});
		expect(setAttributes).toHaveBeenCalledTimes(1);
		expect(setAttributes.mock.calls[0][0]).toEqual({ letterSpacing: 60 });
	});

	test('writes nothing when the block has left its style by the time the timer runs', () => {
		setStyle(60);
		mockStore.attributes[CLIENT_ID] = blockAttributes(20);
		const setAttributes = jest.fn();
		renderHook((props) => useParagraphStyleSync(props), { initialProps: hookProps(mockStore.attributes[CLIENT_ID], setAttributes) });
		// Detach before the timer: the store has no style class now
		mockStore.attributes[CLIENT_ID] = { ...blockAttributes(20), styleClass: '' };
		act(() => {
			jest.runAllTimers();
		});
		expect(setAttributes).not.toHaveBeenCalled();
	});
});
