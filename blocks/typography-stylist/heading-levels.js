/**
 * The tags of the block's "Change heading level" menu, with their names and
 * icons (#409).
 *
 * The tag values come from assets/js/new-block-tag.js (HEADING_LEVEL_TAGS),
 * which the remembered new-block tag (#410) also reads, so the menu and the
 * remembered tag accept the same tags. This module adds each tag's name and
 * icon. The toolbar button is built from it in
 * components/heading-level-toolbar.js.
 *
 * @since 2.4.0
 */

import { __, sprintf } from '@wordpress/i18n';
import { HEADING_LEVEL_TAGS } from '../../assets/js/new-block-tag.js';

/**
 * The icons: a swash "H" with the level's digit for Heading 1 to 6, and a
 * swash "D" for Div, outlined from Bookmania Bold (its swash capitals) and
 * placed on the 256 × 256 grid of the swash "T", "G" and "P"
 * (assets/images/icons/toolbar-t.svg, -g.svg, -p.svg). The digit is 62% of
 * the cap height and sits on the baseline, as in core's heading level icons.
 * Paragraph keeps the drawn pilcrow: a "P" would look like the Paragraph
 * Styles button beside it.
 *
 * The source of each icon is a file in assets/images/icons/
 * (toolbar-h1.svg … toolbar-h6.svg, toolbar-paragraph.svg, toolbar-div.svg),
 * and __tests__/heading-levels.test.js checks that the path data here is the
 * same, byte for byte. To change an icon, change its source file and copy
 * its `d` here. The files hold outlines only: no font ships for an icon.
 *
 * Each icon is ONE <path> with the default (nonzero) fill rule. The outlines
 * keep the contour directions of the font, so the counters of the "4", the
 * "6" and the "D" stay open; a path joined from other outlines must keep
 * them too (do not rely on fill-rule="evenodd"). A swash "H" with a digit is
 * wider than it is tall, so the widest pair fills the width of the grid
 * (x 6 to 250), centered on y 128: its cap height is lower than that of the
 * "T", "G" and "P". All six use one scale and one left edge, so the "H" does
 * not move or change size from one level to the next; only the digit does.
 */
export const HEADING_LEVEL_ICON_VIEWBOX = '0 0 256 256';

export const HEADING_LEVEL_ICON_PATHS = {
	h1: 'M135.69 185.75L135.69 178.82C146.25 177.99 148.72 176.67 148.72 167.27L148.72 131.13L105.82 131.13L105.82 167.27C105.82 176.67 108.3 177.99 118.86 178.82L118.86 185.75L63.58 185.75L63.58 178.82C74.14 177.99 76.62 176.67 76.62 167.27L76.62 89.88C76.62 83.61 71.83 81.47 64.57 81.47L55 81.47C31.57 81.47 18.7 94.01 18.04 110.67C18.04 124.04 26.29 131.46 33.88 131.46C38.34 131.46 40.32 129.32 40.32 125.85C40.32 121.56 37.18 119.75 37.18 114.14C37.18 105.89 43.29 100.94 50.38 100.94C60.45 100.94 65.07 109.68 65.07 117.77C65.07 132.45 53.19 143.34 36.36 143.34C19.2 143.34 6 131.63 6 110.68C6 85.1 27.29 70.25 55 70.25L118.86 70.25L118.86 77.18C108.3 78.01 105.82 79.16 105.82 88.73L105.82 119.92L148.72 119.92L148.72 88.73C148.72 79.16 146.25 78.01 135.69 77.18L135.69 70.25L190.96 70.25L190.96 77.18C180.4 78.01 177.92 79.16 177.92 88.73L177.92 167.27C177.92 176.67 180.4 177.99 190.96 178.82L190.96 185.75L135.69 185.75ZM195.58 185.75L195.58 181.45C203.97 180.94 206.73 180.12 206.73 174.29L206.73 129.69C206.73 127.44 206.01 126.62 204.17 126.62L195.68 126.62L195.68 122.63L216.76 112.61L224.12 112.61L224.12 174.29C224.12 180.12 226.98 180.94 235.27 181.45L235.27 185.75L195.58 185.75Z',
	h2: 'M135.69 185.75L135.69 178.82C146.25 177.99 148.72 176.67 148.72 167.27L148.72 131.13L105.82 131.13L105.82 167.27C105.82 176.67 108.3 177.99 118.86 178.82L118.86 185.75L63.58 185.75L63.58 178.82C74.14 177.99 76.62 176.67 76.62 167.27L76.62 89.88C76.62 83.61 71.83 81.47 64.57 81.47L55 81.47C31.57 81.47 18.7 94.01 18.04 110.67C18.04 124.04 26.29 131.46 33.88 131.46C38.34 131.46 40.32 129.32 40.32 125.85C40.32 121.56 37.18 119.75 37.18 114.14C37.18 105.89 43.29 100.94 50.38 100.94C60.45 100.94 65.07 109.68 65.07 117.77C65.07 132.45 53.19 143.34 36.36 143.34C19.2 143.34 6 131.63 6 110.68C6 85.1 27.29 70.25 55 70.25L118.86 70.25L118.86 77.18C108.3 78.01 105.82 79.16 105.82 88.73L105.82 119.92L148.72 119.92L148.72 88.73C148.72 79.16 146.25 78.01 135.69 77.18L135.69 70.25L190.96 70.25L190.96 77.18C180.4 78.01 177.92 79.16 177.92 88.73L177.92 167.27C177.92 176.67 180.4 177.99 190.96 178.82L190.96 185.75L135.69 185.75ZM195.58 134.7C195.58 119.67 204.78 110.36 219.31 110.36C233.22 110.36 242.94 118.95 242.94 131.12C242.94 145.86 229.95 157.62 212.46 167.64L234.04 167.64C237.93 167.64 239.05 167.23 240.49 160.58L245.29 160.58L242.22 185.75L237.42 185.75C237.42 184.83 237.11 183.5 235.06 183.5L196.4 183.5L196.4 173.78C211.43 162.22 225.04 148.62 225.04 131.12C225.04 122.84 221.56 117.52 214.61 117.52C207.86 117.52 202.74 122.84 202.74 134.71L195.58 134.71Z',
	h3: 'M135.69 185.75L135.69 178.82C146.25 177.99 148.72 176.67 148.72 167.27L148.72 131.13L105.82 131.13L105.82 167.27C105.82 176.67 108.3 177.99 118.86 178.82L118.86 185.75L63.58 185.75L63.58 178.82C74.14 177.99 76.62 176.67 76.62 167.27L76.62 89.88C76.62 83.61 71.83 81.47 64.57 81.47L55 81.47C31.57 81.47 18.7 94.01 18.04 110.67C18.04 124.04 26.29 131.46 33.88 131.46C38.34 131.46 40.32 129.32 40.32 125.85C40.32 121.56 37.18 119.75 37.18 114.14C37.18 105.89 43.29 100.94 50.38 100.94C60.45 100.94 65.07 109.68 65.07 117.77C65.07 132.45 53.19 143.34 36.36 143.34C19.2 143.34 6 131.63 6 110.68C6 85.1 27.29 70.25 55 70.25L118.86 70.25L118.86 77.18C108.3 78.01 105.82 79.16 105.82 88.73L105.82 119.92L148.72 119.92L148.72 88.73C148.72 79.16 146.25 78.01 135.69 77.18L135.69 70.25L190.96 70.25L190.96 77.18C180.4 78.01 177.92 79.16 177.92 88.73L177.92 167.27C177.92 176.67 180.4 177.99 190.96 178.82L190.96 185.75L135.69 185.75ZM230.47 142.68C240.49 144.32 247.65 151.58 247.65 161.4C247.65 175.01 237.11 185.75 217.78 185.75C207.75 185.75 195.58 181.97 195.58 173.07C195.58 168.77 198.55 165.7 202.84 165.7C212.77 165.7 210.31 178.79 218.8 178.79C226.78 178.79 229.75 172.96 229.75 163.65C229.75 154.75 224.84 148.21 215.22 148.21L213.38 148.21L213.38 141.25L215.22 141.25C222.08 141.25 225.65 136.65 225.65 129.08C225.65 122.63 222.38 118.23 216.65 118.23C210.82 118.23 205.91 122.53 205.3 131.63L198.14 131.63C199.16 118.74 207.04 111.07 220.54 111.07C235.37 111.07 243.56 118.03 243.56 127.13C243.56 134.09 239.06 139.92 230.47 142.68Z',
	h4: 'M135.69 185.75L135.69 178.82C146.25 177.99 148.72 176.67 148.72 167.27L148.72 131.13L105.82 131.13L105.82 167.27C105.82 176.67 108.3 177.99 118.86 178.82L118.86 185.75L63.58 185.75L63.58 178.82C74.14 177.99 76.62 176.67 76.62 167.27L76.62 89.88C76.62 83.61 71.83 81.47 64.57 81.47L55 81.47C31.57 81.47 18.7 94.01 18.04 110.67C18.04 124.04 26.29 131.46 33.88 131.46C38.34 131.46 40.32 129.32 40.32 125.85C40.32 121.56 37.18 119.75 37.18 114.14C37.18 105.89 43.29 100.94 50.38 100.94C60.45 100.94 65.07 109.68 65.07 117.77C65.07 132.45 53.19 143.34 36.36 143.34C19.2 143.34 6 131.63 6 110.68C6 85.1 27.29 70.25 55 70.25L118.86 70.25L118.86 77.18C108.3 78.01 105.82 79.16 105.82 88.73L105.82 119.92L148.72 119.92L148.72 88.73C148.72 79.16 146.25 78.01 135.69 77.18L135.69 70.25L190.96 70.25L190.96 77.18C180.4 78.01 177.92 79.16 177.92 88.73L177.92 167.27C177.92 176.67 180.4 177.99 190.96 178.82L190.96 185.75L135.69 185.75ZM222.69 185.75L222.69 168.77L195.58 168.77L195.58 163.55L226.37 114.14L240.08 114.14L240.08 161.81L250 161.81L250 168.77L240.08 168.77L240.08 185.75L222.69 185.75ZM204.99 161.81L222.69 161.81L222.69 133.27L204.99 161.81Z',
	h5: 'M135.69 185.75L135.69 178.82C146.25 177.99 148.72 176.67 148.72 167.27L148.72 131.13L105.82 131.13L105.82 167.27C105.82 176.67 108.3 177.99 118.86 178.82L118.86 185.75L63.58 185.75L63.58 178.82C74.14 177.99 76.62 176.67 76.62 167.27L76.62 89.88C76.62 83.61 71.83 81.47 64.57 81.47L55 81.47C31.57 81.47 18.7 94.01 18.04 110.67C18.04 124.04 26.29 131.46 33.88 131.46C38.34 131.46 40.32 129.32 40.32 125.85C40.32 121.56 37.18 119.75 37.18 114.14C37.18 105.89 43.29 100.94 50.38 100.94C60.45 100.94 65.07 109.68 65.07 117.77C65.07 132.45 53.19 143.34 36.36 143.34C19.2 143.34 6 131.63 6 110.68C6 85.1 27.29 70.25 55 70.25L118.86 70.25L118.86 77.18C108.3 78.01 105.82 79.16 105.82 88.73L105.82 119.92L148.72 119.92L148.72 88.73C148.72 79.16 146.25 78.01 135.69 77.18L135.69 70.25L190.96 70.25L190.96 77.18C180.4 78.01 177.92 79.16 177.92 88.73L177.92 167.27C177.92 176.67 180.4 177.99 190.96 178.82L190.96 185.75L135.69 185.75ZM247.54 159.87C247.54 174.29 236.91 185.75 218.08 185.75C208.06 185.75 195.58 181.97 195.58 173.07C195.58 168.77 198.65 165.7 202.33 165.7C212.25 165.7 210.11 178.79 220.23 178.79C228.11 178.79 233.33 173.78 233.33 165.8C233.33 158.03 226.78 152.09 216.04 152.09C211.44 152.09 206.32 153.32 202.03 155.88L197.52 154.14L203.86 112.61L235.58 112.61C237.32 112.61 238.13 111.69 238.44 110.36L243.25 110.36L241.31 128.36L208.47 128.36L206.83 139.21C210.31 137.57 215.32 136.65 219.72 136.65C236.8 136.65 247.54 146.57 247.54 159.87Z',
	h6: 'M135.69 185.75L135.69 178.82C146.25 177.99 148.72 176.67 148.72 167.27L148.72 131.13L105.82 131.13L105.82 167.27C105.82 176.67 108.3 177.99 118.86 178.82L118.86 185.75L63.58 185.75L63.58 178.82C74.14 177.99 76.62 176.67 76.62 167.27L76.62 89.88C76.62 83.61 71.83 81.47 64.57 81.47L55 81.47C31.57 81.47 18.7 94.01 18.04 110.67C18.04 124.04 26.29 131.46 33.88 131.46C38.34 131.46 40.32 129.32 40.32 125.85C40.32 121.56 37.18 119.75 37.18 114.14C37.18 105.89 43.29 100.94 50.38 100.94C60.45 100.94 65.07 109.68 65.07 117.77C65.07 132.45 53.19 143.34 36.36 143.34C19.2 143.34 6 131.63 6 110.68C6 85.1 27.29 70.25 55 70.25L118.86 70.25L118.86 77.18C108.3 78.01 105.82 79.16 105.82 88.73L105.82 119.92L148.72 119.92L148.72 88.73C148.72 79.16 146.25 78.01 135.69 77.18L135.69 70.25L190.96 70.25L190.96 77.18C180.4 78.01 177.92 79.16 177.92 88.73L177.92 167.27C177.92 176.67 180.4 177.99 190.96 178.82L190.96 185.75L135.69 185.75ZM242.12 117.31C231.38 118.23 220.03 123.76 215.53 140.12C218.8 138.79 222.38 138.08 226.06 138.08C241.81 138.08 249.59 150.05 249.59 161.3C249.59 173.68 239.05 185.75 222.58 185.75C205.91 185.75 195.58 173.17 195.58 153.43C195.58 125.19 220.03 112.61 242.12 111.07L242.12 117.31ZM214.1 147.08C213.69 150.05 213.48 153.32 213.48 156.9C213.48 170.82 215.43 179.1 222.58 179.1C229.23 179.1 231.69 171.63 231.69 161.3C231.69 151.79 228.01 145.24 221.05 145.24C218.8 145.24 216.34 145.85 214.1 147.08Z',
	// A pilcrow, as core uses for paragraphs (a "P" would look like the
	// Paragraph Styles button beside it)
	p: 'M117 144A62 62 0 0 1 117 20zM117 20h28v216h-28zM169 20h28v216h-28zM117 20h80v28h-80z',
	div: 'M161.3 207.81L85.59 207.81L85.59 198.23C100.18 197.09 103.6 195.27 103.6 182.27L103.6 75.32C103.6 66.66 96.99 63.69 86.96 63.69L73.73 63.69C41.35 63.69 23.56 81.02 23.56 104.05C23.56 122.52 33.37 132.79 45.22 132.79C50.69 132.79 53.43 129.82 53.43 126.17C53.43 119.56 48.87 116.37 48.87 108.62C48.87 97.44 57.31 90.6 66.66 90.6C81.03 90.6 87.41 102.91 87.41 114.55C87.41 134.16 71.9 149.21 47.96 149.21C26.75 149.21 6 133.01 6 104.05C6 68.71 35.42 48.19 73.73 48.19L161.75 48.19C219.44 48.19 250 77.83 250 128C250 178.17 218.77 207.81 161.3 207.81ZM161.76 63.69L150.81 63.69C146.71 63.69 143.97 66.43 143.97 70.54L143.97 185.46C143.97 189.57 146.71 192.31 150.81 192.31L161.3 192.31C189.81 192.31 206.68 174.75 206.68 128C206.68 81.25 190.26 63.69 161.76 63.69Z'
};

/**
 * The icon of one tag: a 24 × 24 inline SVG in currentColor, hidden from the
 * accessibility tree (the button and the menu items carry the name).
 *
 * @param {string} tag Tag value (h1 … h6, p, div)
 * @return {Element|null} The SVG element, or null for a tag with no icon
 */
export function renderHeadingLevelIcon(tag) {
	const d = Object.prototype.hasOwnProperty.call(HEADING_LEVEL_ICON_PATHS, tag) ? HEADING_LEVEL_ICON_PATHS[tag] : null;
	if (!d) {
		return null;
	}
	return (
		<svg
			width={24}
			height={24}
			viewBox={HEADING_LEVEL_ICON_VIEWBOX}
			xmlns="http://www.w3.org/2000/svg"
			aria-hidden="true"
			focusable="false"
			className={`typost-heading-level-icon typost-heading-level-icon--${tag}`}
		>
			<path d={d} fill="currentColor" />
		</svg>
	);
}

/**
 * The name of each tag, translated at call time (render), as the menu
 * always did. Literal strings, so the translation tools find them.
 *
 * @return {Object} Tag value → name
 */
function getHeadingLevelNames() {
	return {
		h1: __('Heading 1', 'typography-stylist'),
		h2: __('Heading 2', 'typography-stylist'),
		h3: __('Heading 3', 'typography-stylist'),
		h4: __('Heading 4', 'typography-stylist'),
		h5: __('Heading 5', 'typography-stylist'),
		h6: __('Heading 6', 'typography-stylist'),
		p: __('Paragraph', 'typography-stylist'),
		div: __('Div', 'typography-stylist')
	};
}

/**
 * The menu's tags in menu order, each with its name and icon.
 *
 * @return {{value: string, name: string, icon: Element}[]} The tags
 */
export function getHeadingLevels() {
	const names = getHeadingLevelNames();
	return HEADING_LEVEL_TAGS.map((value) => ({
		value,
		name: names[value],
		icon: renderHeadingLevelIcon(value)
	}));
}

/**
 * The menu entry of a tag, or null for a tag the menu does not have (a
 * hand-edited block can store any string).
 *
 * @param {*} tag Stored tagName
 * @return {{value: string, name: string, icon: Element}|null} The entry
 */
export function findHeadingLevel(tag) {
	return getHeadingLevels().find((level) => level.value === tag) || null;
}

/**
 * What the toolbar button shows for the block's tag, and its accessible
 * name.
 *
 * The icon is the only place a sighted author sees the tag, so the name
 * carries it too ("Change heading level (current: Heading 4)"); the tooltip
 * shows the same text. A tag the menu does not have keeps the "heading"
 * dashicon the button showed before #409 and names the stored value, so a
 * hand-edited block still has a working menu. No tag at all (undefined) is
 * the block.json default, h2.
 *
 * @param {*} tagName The block's tagName attribute
 * @return {{icon: (Element|string), label: string}} Button icon and name
 */
export function getHeadingLevelButton(tagName) {
	const tag = tagName === undefined || tagName === null || tagName === '' ? 'h2' : String(tagName);
	const level = findHeadingLevel(tag);
	return {
		icon: level ? level.icon : 'heading',
		label: sprintf(
			/* translators: %s: the block's current tag, for example "Heading 2", "Paragraph" or "Div" */
			__('Change heading level (current: %s)', 'typography-stylist'),
			level ? level.name : tag
		)
	};
}
