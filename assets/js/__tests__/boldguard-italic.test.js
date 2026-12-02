/**
 * Boldguard (#466), italic: which fonts have an italic face, and the help
 * text of the Font Style controls.
 *
 * PHP adds `has_italic` to a font entry where it knows the faces (uploaded
 * kits, adopted Font Library fonts); buildFontOptions() reads it into
 * fontIdMap as `hasItalic`, the way it reads available_weights. While
 * Boldguard is on, the Font Style help says that a font with no italic
 * face shows the upright face, and, when italic is chosen in a font known
 * to have no italic face, says so first. Two copies build the text, one per
 * editor build (like getWeightFaceHelp()): getFontStyleHelp() in
 * assets/js/inline-editor/feature-options.js and in
 * blocks/typography-stylist/components/weight-face-help.js.
 */

global.wp = Object.assign({}, global.wp, { i18n: require('@wordpress/i18n') });

const { buildFontOptions } = require('../font-options.js');
const { isMissingItalic } = require('../font-weights.js');
const inline = require('../inline-editor/feature-options.js').getFontStyleHelp;
const block = require('../../../blocks/typography-stylist/components/weight-face-help.js').getFontStyleHelp;

const BASE = 'Visual style only. This uses the font’s italic face and does not add emphasis. To add semantic emphasis that screen readers can announce, use the editor’s Italic button instead.';
const GENERAL = 'While Boldguard is on, a font with no italic face shows the upright face.';
const WARNING = 'This font has no italic face. The page shows the upright face.';
// With the warning, only the emphasis part of BASE: BASE says the font's
// italic face is used, which the warning contradicts
const EMPHASIS = 'To add semantic emphasis that screen readers can announce, use the editor’s Italic button instead.';

describe('buildFontOptions reads has_italic', () => {
	const { fontIdMap } = buildFontOptions({
		fonts: [
			{ font_id: 1, font_faces: [ { family: 'Kit Upright' } ], available_weights: [ '400' ], has_italic: false },
			{ font_id: 2, font_faces: [ { family: 'Kit Italic' } ], has_italic: true },
			{ font_id: 3, font_faces: [ { family: 'Kit Old' } ] },
		],
		adobeFonts: [ { font_id: 4, font_family: 'adobe-face' } ],
		manualFonts: [ { font_id: 5, font_family: 'Georgia', name: 'Georgia', has_italic: 'yes' } ],
		wpFontLibraryFonts: [ { slug: 'lib', name: 'Lib', font_family: 'Lib' } ],
		adoptedWpFonts: { lib: { font_id: 6, font_family: 'Lib', has_italic: '0' } },
	});

	test('true and false where PHP knows the faces', () => {
		expect(fontIdMap[1].hasItalic).toBe(false);
		expect(fontIdMap[2].hasItalic).toBe(true);
		// A localized string form, read defensively
		expect(fontIdMap[6].hasItalic).toBe(false);
	});

	test('null where it does not: no key, or a value that is not a boolean', () => {
		expect(fontIdMap[3].hasItalic).toBeNull();
		expect(fontIdMap[4].hasItalic).toBeNull();
		expect(fontIdMap[5].hasItalic).toBeNull();
	});
});

describe('isMissingItalic', () => {
	test.each([
		[ 'italic', false, true ],
		[ 'oblique', false, true ],
		[ ' Italic ', false, true ],
		[ 'oblique 10deg', false, true ],
		[ 'italic', true, false ],
		[ 'italic', null, false ],
		[ 'italic', undefined, false ],
		[ 'normal', false, false ],
		[ '', false, false ],
		[ 'inherit', false, false ],
		[ null, false, false ],
		[ 7, false, false ],
	])('%p in a font with hasItalic %p: %p', (style, hasItalic, expected) => {
		expect(isMissingItalic(style, hasItalic)).toBe(expected);
	});
});

describe('getFontStyleHelp (the block and the inline editor)', () => {
	const MAP = {
		1: { family: 'Upright', hasItalic: false },
		2: { family: 'Italic', hasItalic: true },
		3: { family: 'Unknown', hasItalic: null },
	};
	const ON = { boldguard: true };
	const OFF = { boldguard: '' };
	const CASES = [
		[ 'off: the sentence as before', 1, 'italic', OFF, BASE ],
		[ 'on, italic in a font with no italic face: the warning, then the emphasis sentence', 1, 'italic', ON, `${ WARNING } ${ EMPHASIS }` ],
		[ 'on, oblique in a font with no italic face', 1, 'oblique', ON, `${ WARNING } ${ EMPHASIS }` ],
		[ 'on, never saved (no key)', 1, 'italic', {}, `${ WARNING } ${ EMPHASIS }` ],
		[ 'on, upright chosen: the general line', 1, 'normal', ON, `${ BASE } ${ GENERAL }` ],
		[ 'on, a font with an italic face', 2, 'italic', ON, `${ BASE } ${ GENERAL }` ],
		[ 'on, a font with no face data', 3, 'italic', ON, `${ BASE } ${ GENERAL }` ],
		[ 'on, no font', 0, 'italic', ON, `${ BASE } ${ GENERAL }` ],
		[ 'on, a font not in the map', 9, 'italic', ON, `${ BASE } ${ GENERAL }` ],
	];

	test.each(CASES)('%s', (label, fontId, style, data, expected) => {
		expect(inline(fontId, MAP, style, data)).toBe(expected);
		expect(block(fontId, MAP, style, data)).toBe(expected);
	});

	test('the warning never says that the font’s italic face is used', () => {
		CASES.forEach(([ , fontId, style, data ]) => {
			[ inline(fontId, MAP, style, data), block(fontId, MAP, style, data) ].forEach((text) => {
				if (text.includes(WARNING)) {
					expect(text).not.toContain('uses the font’s italic face');
				}
			});
		});
	});
});
