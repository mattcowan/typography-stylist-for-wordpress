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
 * placed on the 256-unit height of the swash "T", "G" and "P"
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
 * them too (do not rely on fill-rule="evenodd").
 *
 * A swash "H" with a digit is wider than it is tall: in a square 24 × 24 box
 * its cap height was about half that of the "T". So these icons are 40 × 24
 * (viewBox 427 × 256: the same 256 height and unit as the "T", "G" and "P",
 * wider). The widest pair fills the width (x 4 to 423), centered on y 128,
 * with a cap height of about 18.6px against the "T"'s 20px. The toolbar
 * button grows to fit the icon (its 48px minimum plus padding), so it does
 * not overlap the buttons beside it. All six use one scale and one left
 * edge, so the "H" does not move or change size from one level to the next;
 * only the digit does. The pilcrow keeps its 256 drawing, moved to the
 * middle of the wider box.
 */
export const HEADING_LEVEL_ICON_VIEWBOX = '0 0 427 256';

// The rendered width of an icon, in px (its height is 24, as the other
// toolbar icons): 24 × 427 / 256, rounded
export const HEADING_LEVEL_ICON_WIDTH = 40;

export const HEADING_LEVEL_ICON_PATHS = {
	h1: 'M226.7 227.16L226.7 215.26C244.83 213.85 249.08 211.58 249.08 195.43L249.08 133.38L175.41 133.38L175.41 195.43C175.41 211.58 179.66 213.85 197.8 215.26L197.8 227.16L102.88 227.16L102.88 215.26C121.01 213.85 125.26 211.58 125.26 195.43L125.26 62.55C125.26 51.78 117.04 48.09 104.58 48.09L88.14 48.09C47.91 48.09 25.81 69.63 24.68 98.25C24.68 121.2 38.85 133.95 51.88 133.95C59.53 133.95 62.93 130.26 62.93 124.31C62.93 116.95 57.55 113.83 57.55 104.2C57.55 90.03 68.03 81.53 80.21 81.53C97.5 81.53 105.43 96.55 105.43 110.43C105.43 135.65 85.03 154.35 56.14 154.35C26.67 154.35 4 134.23 4 98.25C4 54.33 40.55 28.83 88.15 28.83L197.8 28.83L197.8 40.73C179.66 42.15 175.41 44.13 175.41 60.57L175.41 114.12L249.08 114.12L249.08 60.57C249.08 44.14 244.83 42.15 226.7 40.73L226.7 28.83L321.61 28.83L321.61 40.73C303.48 42.15 299.23 44.13 299.23 60.57L299.23 195.43C299.23 211.58 303.48 213.85 321.61 215.27L321.61 227.17L226.7 227.17ZM329.55 227.17L329.55 219.79C343.95 218.91 348.7 217.51 348.7 207.49L348.7 130.9C348.7 127.04 347.47 125.63 344.3 125.63L329.72 125.63L329.72 118.78L365.91 101.56L378.56 101.56L378.56 207.49C378.56 217.51 383.48 218.91 397.71 219.79L397.71 227.17L329.55 227.17Z',
	h2: 'M226.7 227.16L226.7 215.26C244.83 213.85 249.08 211.58 249.08 195.43L249.08 133.38L175.41 133.38L175.41 195.43C175.41 211.58 179.66 213.85 197.8 215.26L197.8 227.16L102.88 227.16L102.88 215.26C121.01 213.85 125.26 211.58 125.26 195.43L125.26 62.55C125.26 51.78 117.04 48.09 104.58 48.09L88.14 48.09C47.91 48.09 25.81 69.63 24.68 98.25C24.68 121.2 38.85 133.95 51.88 133.95C59.53 133.95 62.93 130.26 62.93 124.31C62.93 116.95 57.55 113.83 57.55 104.2C57.55 90.03 68.03 81.53 80.21 81.53C97.5 81.53 105.43 96.55 105.43 110.43C105.43 135.65 85.03 154.35 56.14 154.35C26.67 154.35 4 134.23 4 98.25C4 54.33 40.55 28.83 88.15 28.83L197.8 28.83L197.8 40.73C179.66 42.15 175.41 44.13 175.41 60.57L175.41 114.12L249.08 114.12L249.08 60.57C249.08 44.14 244.83 42.15 226.7 40.73L226.7 28.83L321.61 28.83L321.61 40.73C303.48 42.15 299.23 44.13 299.23 60.57L299.23 195.43C299.23 211.58 303.48 213.85 321.61 215.27L321.61 227.17L226.7 227.17ZM329.55 139.51C329.55 113.69 345.36 97.7 370.3 97.7C394.19 97.7 410.88 112.46 410.88 133.36C410.88 158.66 388.57 178.86 358.53 196.08L395.59 196.08C402.27 196.08 404.2 195.37 406.66 183.96L414.92 183.96L409.65 227.17L401.39 227.17C401.39 225.59 400.86 223.31 397.35 223.31L330.95 223.31L330.95 206.62C356.77 186.77 380.14 163.4 380.14 133.36C380.14 119.13 374.17 110 362.22 110C350.63 110 341.84 119.14 341.84 139.52L329.55 139.52Z',
	h3: 'M226.7 227.16L226.7 215.26C244.83 213.85 249.08 211.58 249.08 195.43L249.08 133.38L175.41 133.38L175.41 195.43C175.41 211.58 179.66 213.85 197.8 215.26L197.8 227.16L102.88 227.16L102.88 215.26C121.01 213.85 125.26 211.58 125.26 195.43L125.26 62.55C125.26 51.78 117.04 48.09 104.58 48.09L88.14 48.09C47.91 48.09 25.81 69.63 24.68 98.25C24.68 121.2 38.85 133.95 51.88 133.95C59.53 133.95 62.93 130.26 62.93 124.31C62.93 116.95 57.55 113.83 57.55 104.2C57.55 90.03 68.03 81.53 80.21 81.53C97.5 81.53 105.43 96.55 105.43 110.43C105.43 135.65 85.03 154.35 56.14 154.35C26.67 154.35 4 134.23 4 98.25C4 54.33 40.55 28.83 88.15 28.83L197.8 28.83L197.8 40.73C179.66 42.15 175.41 44.13 175.41 60.57L175.41 114.12L249.08 114.12L249.08 60.57C249.08 44.14 244.83 42.15 226.7 40.73L226.7 28.83L321.61 28.83L321.61 40.73C303.48 42.15 299.23 44.13 299.23 60.57L299.23 195.43C299.23 211.58 303.48 213.85 321.61 215.27L321.61 227.17L226.7 227.17ZM389.46 153.22C406.67 156.03 418.97 168.5 418.97 185.36C418.97 208.72 400.87 227.17 367.67 227.17C350.45 227.17 329.55 220.67 329.55 205.39C329.55 198.01 334.64 192.74 342.02 192.74C359.06 192.74 354.84 215.23 369.43 215.23C383.13 215.23 388.22 205.21 388.22 189.23C388.22 173.94 379.79 162.7 363.27 162.7L360.11 162.7L360.11 150.75L363.27 150.75C375.05 150.75 381.19 142.85 381.19 129.85C381.19 118.78 375.57 111.23 365.74 111.23C355.72 111.23 347.29 118.61 346.24 134.24L333.94 134.24C335.7 112.1 349.22 98.93 372.41 98.93C397.88 98.93 411.94 110.88 411.94 126.51C411.94 138.46 404.21 148.47 389.46 153.22Z',
	h4: 'M226.7 227.16L226.7 215.26C244.83 213.85 249.08 211.58 249.08 195.43L249.08 133.38L175.41 133.38L175.41 195.43C175.41 211.58 179.66 213.85 197.8 215.26L197.8 227.16L102.88 227.16L102.88 215.26C121.01 213.85 125.26 211.58 125.26 195.43L125.26 62.55C125.26 51.78 117.04 48.09 104.58 48.09L88.14 48.09C47.91 48.09 25.81 69.63 24.68 98.25C24.68 121.2 38.85 133.95 51.88 133.95C59.53 133.95 62.93 130.26 62.93 124.31C62.93 116.95 57.55 113.83 57.55 104.2C57.55 90.03 68.03 81.53 80.21 81.53C97.5 81.53 105.43 96.55 105.43 110.43C105.43 135.65 85.03 154.35 56.14 154.35C26.67 154.35 4 134.23 4 98.25C4 54.33 40.55 28.83 88.15 28.83L197.8 28.83L197.8 40.73C179.66 42.15 175.41 44.13 175.41 60.57L175.41 114.12L249.08 114.12L249.08 60.57C249.08 44.14 244.83 42.15 226.7 40.73L226.7 28.83L321.61 28.83L321.61 40.73C303.48 42.15 299.23 44.13 299.23 60.57L299.23 195.43C299.23 211.58 303.48 213.85 321.61 215.27L321.61 227.17L226.7 227.17ZM376.1 227.17L376.1 198.01L329.55 198.01L329.55 189.05L382.42 104.2L405.96 104.2L405.96 186.06L423 186.06L423 198.01L405.96 198.01L405.96 227.17L376.1 227.17ZM345.71 186.06L376.1 186.06L376.1 137.05L345.71 186.06Z',
	h5: 'M226.7 227.16L226.7 215.26C244.83 213.85 249.08 211.58 249.08 195.43L249.08 133.38L175.41 133.38L175.41 195.43C175.41 211.58 179.66 213.85 197.8 215.26L197.8 227.16L102.88 227.16L102.88 215.26C121.01 213.85 125.26 211.58 125.26 195.43L125.26 62.55C125.26 51.78 117.04 48.09 104.58 48.09L88.14 48.09C47.91 48.09 25.81 69.63 24.68 98.25C24.68 121.2 38.85 133.95 51.88 133.95C59.53 133.95 62.93 130.26 62.93 124.31C62.93 116.95 57.55 113.83 57.55 104.2C57.55 90.03 68.03 81.53 80.21 81.53C97.5 81.53 105.43 96.55 105.43 110.43C105.43 135.65 85.03 154.35 56.14 154.35C26.67 154.35 4 134.23 4 98.25C4 54.33 40.55 28.83 88.15 28.83L197.8 28.83L197.8 40.73C179.66 42.15 175.41 44.13 175.41 60.57L175.41 114.12L249.08 114.12L249.08 60.57C249.08 44.14 244.83 42.15 226.7 40.73L226.7 28.83L321.61 28.83L321.61 40.73C303.48 42.15 299.23 44.13 299.23 60.57L299.23 195.43C299.23 211.58 303.48 213.85 321.61 215.27L321.61 227.17L226.7 227.17ZM418.78 182.73C418.78 207.49 400.52 227.17 368.19 227.17C350.98 227.17 329.55 220.67 329.55 205.39C329.55 198.01 334.82 192.74 341.15 192.74C358.18 192.74 354.49 215.23 371.88 215.23C385.41 215.23 394.37 206.62 394.37 192.91C394.37 179.56 383.13 169.37 364.68 169.37C356.78 169.37 348 171.48 340.62 175.87L332.89 172.89L343.77 101.57L398.23 101.57C401.22 101.57 402.62 99.99 403.15 97.7L411.41 97.7L408.07 128.62L351.68 128.62L348.87 147.24C354.84 144.43 363.45 142.85 371.01 142.85C400.34 142.85 418.78 159.89 418.78 182.73Z',
	h6: 'M226.7 227.16L226.7 215.26C244.83 213.85 249.08 211.58 249.08 195.43L249.08 133.38L175.41 133.38L175.41 195.43C175.41 211.58 179.66 213.85 197.8 215.26L197.8 227.16L102.88 227.16L102.88 215.26C121.01 213.85 125.26 211.58 125.26 195.43L125.26 62.55C125.26 51.78 117.04 48.09 104.58 48.09L88.14 48.09C47.91 48.09 25.81 69.63 24.68 98.25C24.68 121.2 38.85 133.95 51.88 133.95C59.53 133.95 62.93 130.26 62.93 124.31C62.93 116.95 57.55 113.83 57.55 104.2C57.55 90.03 68.03 81.53 80.21 81.53C97.5 81.53 105.43 96.55 105.43 110.43C105.43 135.65 85.03 154.35 56.14 154.35C26.67 154.35 4 134.23 4 98.25C4 54.33 40.55 28.83 88.15 28.83L197.8 28.83L197.8 40.73C179.66 42.15 175.41 44.13 175.41 60.57L175.41 114.12L249.08 114.12L249.08 60.57C249.08 44.14 244.83 42.15 226.7 40.73L226.7 28.83L321.61 28.83L321.61 40.73C303.48 42.15 299.23 44.13 299.23 60.57L299.23 195.43C299.23 211.58 303.48 213.85 321.61 215.27L321.61 227.17L226.7 227.17ZM409.48 109.65C391.03 111.23 371.53 120.72 363.8 148.82C369.42 146.54 375.57 145.31 381.9 145.31C408.94 145.31 422.3 165.86 422.3 185.19C422.3 206.44 404.2 227.17 375.92 227.17C347.29 227.17 329.55 205.56 329.55 171.66C329.55 123.18 371.53 101.57 409.48 98.94L409.48 109.65ZM361.34 160.77C360.64 165.86 360.29 171.48 360.29 177.63C360.29 201.52 363.63 215.75 375.92 215.75C387.34 215.75 391.56 202.93 391.56 185.19C391.56 168.85 385.23 157.61 373.29 157.61C369.42 157.6 365.2 158.66 361.34 160.77Z',
	// A pilcrow, as core uses for paragraphs (a "P" would look like the
	// Paragraph Styles button beside it)
	p: 'M202.5 144A62 62 0 0 1 202.5 20zM202.5 20h28v216h-28zM254.5 20h28v216h-28zM202.5 20h80v28h-80z',
	div: 'M258.56 236L156.11 236L156.11 223.04C175.86 221.49 180.49 219.03 180.49 201.44L180.49 56.72C180.49 44.99 171.54 40.98 157.96 40.98L140.06 40.98C96.24 40.98 72.18 64.43 72.18 95.59C72.18 120.58 85.44 134.48 101.49 134.48C108.89 134.48 112.6 130.46 112.6 125.53C112.6 116.58 106.43 112.26 106.43 101.77C106.43 86.65 117.85 77.39 130.5 77.39C149.94 77.39 158.57 94.06 158.57 109.79C158.57 136.33 137.59 156.7 105.19 156.7C76.5 156.7 48.41 134.78 48.41 95.6C48.41 47.77 88.22 20 140.06 20L259.17 20C337.24 20 378.59 60.12 378.59 128C378.59 195.88 336.32 236 258.56 236ZM259.18 40.98L244.37 40.98C238.81 40.98 235.11 44.69 235.11 50.24L235.11 205.76C235.11 211.31 238.81 215.02 244.37 215.02L258.56 215.02C297.13 215.02 319.96 191.26 319.96 128C319.96 64.74 297.75 40.98 259.18 40.98Z'
};

/**
 * The icon of one tag: a 40 × 24 inline SVG in currentColor, hidden from the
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
			width={HEADING_LEVEL_ICON_WIDTH}
			height={24}
			// Core's Icon (the toolbar button and the menu items) sets the
			// width and height attributes of an SVG to 24; the inline style
			// wins over them, so the icon keeps its 40px width
			style={{ width: HEADING_LEVEL_ICON_WIDTH, height: 24 }}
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
