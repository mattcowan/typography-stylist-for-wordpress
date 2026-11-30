/**
 * The Letter Spacing and Line Height sliders of the block sidebar have an
 * accessible name (#469). The name is the panel title, and the label is
 * hidden visually, so the title does not show twice. RangeControl gives the
 * label to both the range input and the number field.
 */

const mockRangeProps = [];

jest.mock('@wordpress/components', () => {
	const React = require('react');
	return {
		PanelBody: ({ children }) => React.createElement('div', null, children),
		Button: ({ children }) => React.createElement('button', null, children),
		RangeControl: (props) => {
			mockRangeProps.push(props);
			return null;
		},
	};
}, { virtual: true });

import { render } from '@testing-library/react';
import renderLetterSpacingPanel from '../components/inspector/letter-spacing-panel';
import renderLineHeightPanel from '../components/inspector/line-height-panel';

describe('block sidebar sliders have an accessible name (#469)', () => {
	beforeEach(() => {
		mockRangeProps.length = 0;
	});

	it.each([
		['Letter Spacing', () => renderLetterSpacingPanel({ letterSpacing: 0, overrideControls: null, setAttributes: jest.fn() })],
		['Line Height', () => renderLineHeightPanel({ lineHeight: 0, overrideControls: null, setAttributes: jest.fn() })],
	])('%s: the label is the panel title, hidden visually', (title, renderPanel) => {
		render(renderPanel());
		expect(mockRangeProps).toHaveLength(1);
		expect(mockRangeProps[0].label).toBe(title);
		expect(mockRangeProps[0].hideLabelFromVision).toBe(true);
	});
});
