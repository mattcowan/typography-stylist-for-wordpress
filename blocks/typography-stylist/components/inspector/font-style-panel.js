/**
 * Typography Stylist Block - the Font Style panel in the block sidebar.
 *
 * Moved out of edit.js unchanged (#356). A render function, not a component:
 * Edit calls it at the place in its render where this markup was, so
 * the markup and every filter and translation call in it are evaluated
 * exactly when and as often as before. It must not call hooks: it runs inside
 * Edit's render, some calls only on a condition
 * (__tests__/render-functions-no-hooks.test.js).
 */

import { PanelBody, SelectControl } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import renderOverrideReset from './override-reset';
import { getFontStyleHelp } from '../weight-face-help';

/**
 * Block font style (visual italic). The help says, while Boldguard is on,
 * that a font with no italic face shows the upright face, and warns when
 * italic is chosen in a font known to have none (#466, getFontStyleHelp()).
 *
 * @param {Object} props Values, state and handlers from Edit, by name.
 * @return {Element} The panel.
 */
export default function renderFontStylePanel(props) {
	const {
		fontId, fontIdMap, fontStyle, overrideControls, setAttributes
	} = props;

	return (
		<PanelBody title={__('Font Style', 'typography-stylist')} initialOpen={false}>
			<SelectControl
				value={fontStyle}
				options={[
					{ label: __('Inherit', 'typography-stylist'), value: '' },
					{ label: __('Normal (upright)', 'typography-stylist'), value: 'normal' },
					{ label: __('Italic', 'typography-stylist'), value: 'italic' }
				]}
				onChange={(value) => setAttributes({ fontStyle: value })}
				help={getFontStyleHelp(fontId, fontIdMap, fontStyle, window.typostData)}
			/>
			{renderOverrideReset(overrideControls, 'fontStyle', __('Font Style', 'typography-stylist'))}
		</PanelBody>
	);
}
