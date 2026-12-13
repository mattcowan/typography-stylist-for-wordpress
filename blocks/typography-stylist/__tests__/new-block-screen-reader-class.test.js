/**
 * The screen reader class of a new block (#583)
 *
 * Every path that makes a new Typography Stylist block stores
 * screenReaderClass 'screen-reader-text', the class WordPress itself hides,
 * so the block shows its text once when the plugin is deactivated: the
 * inserter variation, "Convert to Typography Stylist Block" (all three
 * paths of buildConvertBlockAttributes()), and the block transforms from a
 * core Paragraph or Heading, with or without text.
 *
 * Saved blocks keep their class: block.json's default stays
 * 'visually-hidden', "Remove all styling" keeps the class, and the
 * inserter variation's isActive does not read it.
 */

const mockRegister = jest.fn();
jest.mock('@wordpress/blocks', () => ({
	registerBlockType: (...args) => mockRegister(...args),
	createBlock: (name, attributes) => ({ name, attributes }),
}), { virtual: true });
jest.mock('@wordpress/hooks', () => ({ addFilter: () => {} }));
jest.mock('../edit', () => () => null);
jest.mock('../save', () => () => null);
jest.mock('../deprecated', () => []);
jest.mock('@wordpress/components', () => ({}), { virtual: true });
jest.mock('@wordpress/a11y', () => ({ speak: jest.fn() }), { virtual: true });

const blockJson = require('../block.json');
const themeLook = require('../../../assets/js/theme-look.js');
const { buildConvertBlockAttributes } = require('../../../assets/js/inline-apply-rules.js');
const { buildNewBlockVariation, isNewBlockVariationActive } = require('../../../assets/js/new-block-tag.js');
const { resolveScreenReaderClassControl } = require('../utils');
const { buildStripStylesAttributes } = require('../strip-styles/strip-styles');

const NEW_CLASS = 'screen-reader-text';

let transforms;
beforeAll(() => {
	window.typostData = { newFontSizeUnit: 'rem' };
	require('../index');
	transforms = mockRegister.mock.calls[0][1].transforms.from;
});

const fromParagraph = () => transforms.find((t) => t.blocks.includes('core/paragraph'));
const fromHeading = () => transforms.find((t) => t.blocks.includes('core/heading'));

describe('a new block stores the WordPress screen reader class (#583)', () => {
	test('the shared value is screen-reader-text', () => {
		expect(themeLook.NEW_BLOCK_SCREEN_READER_CLASS).toBe(NEW_CLASS);
	});

	test('the inserter variation, on every site and with any remembered tag', () => {
		['rem', 'px', undefined].forEach((unit) => {
			['', 'h2', 'h4', 'p', 'div', 'h1', 'junk'].forEach((tag) => {
				expect(buildNewBlockVariation(unit, tag).attributes).toHaveProperty('screenReaderClass', NEW_CLASS);
			});
		});
	});

	test('the Accessibility panel shows screen-reader-text for a block from the inserter', () => {
		const attributes = { ...buildNewBlockVariation('rem', '').attributes };
		expect(resolveScreenReaderClassControl(attributes.screenReaderClass)).toEqual({ selectValue: NEW_CLASS, isCustom: false, customValue: '' });
	});

	test('Convert to block: the whole block, a partial selection and an empty block', () => {
		const state = { selectedFeatures: ['dlig'], fontWeight: '700' };
		[
			{ partialSelection: false, content: 'Kicker', state },
			{ partialSelection: true, content: '<span class="typost-styled">Kick</span>er', effectiveWeight: '700' },
			{ emptySource: true, partialSelection: false, content: '' },
			{ emptySource: true, partialSelection: true, content: '' },
		].forEach((args) => {
			const attrs = buildConvertBlockAttributes({ isNewBlock: true, tagName: 'h3', fontSizeUnit: 'rem', ...args });
			expect(attrs).toHaveProperty('screenReaderClass', NEW_CLASS);
		});
	});

	test('the block made from an empty block (buildEmptySourceBlockAttributes)', () => {
		expect(themeLook.buildEmptySourceBlockAttributes('p', 'rem').screenReaderClass).toBe(NEW_CLASS);
	});

	test.each([
		['a Paragraph with text', () => fromParagraph().transform({ content: 'Moonlit <em>garden</em>' })],
		['a Paragraph with one feature on all of its text', () => fromParagraph().transform({ content: '<span class="typost-styled" data-features="dlig" style="font-feature-settings: &quot;dlig&quot; 1">Moonlit</span>' })],
		['an empty Paragraph', () => fromParagraph().transform({ content: '' })],
		['a Heading with text', () => fromHeading().transform({ content: 'Title', level: 3 })],
		['a Heading with one feature on all of its text', () => fromHeading().transform({ content: '<span class="typost-styled" data-features="dlig" style="font-feature-settings: &quot;dlig&quot; 1">Title</span>', level: 4 })],
		['an empty Heading', () => fromHeading().transform({ content: '<br>', level: 2 })],
	])('the transform from %s', (label, make) => {
		const block = make();
		expect(block.name).toBe('typost/block');
		expect(block.attributes.screenReaderClass).toBe(NEW_CLASS);
	});
});

describe('a saved block keeps its class (#583)', () => {
	test('block.json keeps the visually-hidden default, so blocks saved without the attribute still parse', () => {
		expect(blockJson.attributes.screenReaderClass.default).toBe('visually-hidden');
	});

	test('Convert to block leaves the class of an existing Typography Stylist block alone', () => {
		[false, true].forEach((partialSelection) => {
			const attrs = buildConvertBlockAttributes({ isNewBlock: false, partialSelection, content: 'Kicker', state: {} });
			expect(attrs).not.toHaveProperty('screenReaderClass');
		});
	});

	test('"Remove all styling" and "Reset Entire Block" keep the class', () => {
		expect(themeLook.THEME_LOOK_KEPT_ATTRIBUTES).toContain('screenReaderClass');
		expect(themeLook.buildThemeLookAttributes()).not.toHaveProperty('screenReaderClass');
		expect(buildStripStylesAttributes('Moonlit <strong>garden</strong>')).not.toHaveProperty('screenReaderClass');
	});

	test('a new block from the inserter still has screen-reader-text after "Remove all styling"', () => {
		const stored = { ...buildNewBlockVariation('rem', 'h3').attributes, content: 'Moonlit' };
		const after = { ...stored, ...buildStripStylesAttributes(stored.content) };
		expect(after.screenReaderClass).toBe(NEW_CLASS);
	});

	test('the inserter variation stays active for a block with any class', () => {
		const variation = buildNewBlockVariation('rem', '');
		['visually-hidden', 'sr-only', 'screen-reader-text', 'my-hidden', '', undefined].forEach((screenReaderClass) => {
			expect(isNewBlockVariationActive({ tagName: 'h2', screenReaderClass }, variation.attributes, { getBlockVariations: () => [variation] })).toBe(true);
		});
	});
});
