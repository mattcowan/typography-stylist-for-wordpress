/**
 * The Font Size select of the block sidebar has an accessible name (#551),
 * as the Letter Spacing and Line Height sliders do (#469). The name is the
 * panel title, and the label is hidden visually, so the title does not show
 * twice.
 */

const mockSelectProps = [];

jest.mock('@wordpress/components', () => {
	const React = require('react');
	const none = () => null;
	return {
		PanelBody: ({ children }) => React.createElement('div', null, children),
		Button: ({ children }) => React.createElement('button', null, children),
		Notice: none,
		RangeControl: none,
		ToggleControl: none,
		SelectControl: (props) => {
			mockSelectProps.push(props);
			return null;
		},
	};
}, { virtual: true });

// The zoom notice needs @wordpress/a11y, which the test does not reach
jest.mock('../components/zoom-notice', () => () => null);

import { render } from '@testing-library/react';
import renderFontSizePanel from '../components/inspector/font-size-panel';

describe('the block sidebar Font Size select has an accessible name (#551)', () => {
	beforeEach(() => {
		mockSelectProps.length = 0;
	});

	it.each(['inherit', 'responsive', 'fit'])('with the size %s, the label is the panel title, hidden visually', (fontSize) => {
		render(renderFontSizePanel({
			attributes: {},
			blockFontSizeUnit: 'rem',
			fitMaxSize: 0,
			fontSize,
			fontSizeMax: 3,
			fontSizeMin: 1.5,
			fontSizePreferred: 2,
			formatSizeReadout: () => '',
			overrideControls: null,
			setAttributes: jest.fn(),
			sizePreviewUnit: 'rem',
		}));
		const select = mockSelectProps.find((props) => Array.isArray(props.options) && props.options.some((o) => o.value === 'fit'));
		expect(select).toBeDefined();
		expect(select.label).toBe('Font Size');
		expect(select.hideLabelFromVision).toBe(true);
	});
});
