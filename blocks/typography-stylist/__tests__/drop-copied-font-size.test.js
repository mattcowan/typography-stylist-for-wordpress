/**
 * A core Heading or Paragraph made from a Typography Stylist block gets no
 * font size slug from it (#423). WordPress's core/font-size/addTransforms
 * copies the source's fontSize to the result at priority 10; the filter in
 * transforms/drop-copied-font-size.js removes it at priority 20. The copy
 * itself is WordPress's, so these tests start from a result that already
 * carries it, as core's filter leaves it.
 */

const mockRegister = jest.fn();
const mockAddFilter = jest.fn();
jest.mock('@wordpress/blocks', () => ({
	registerBlockType: (...args) => mockRegister(...args),
	createBlock: (name, attributes) => ({ name, attributes }),
}), { virtual: true });
jest.mock('@wordpress/hooks', () => ({ addFilter: (...args) => mockAddFilter(...args) }));
jest.mock('../edit', () => () => null);
jest.mock('../save', () => () => null);
jest.mock('../deprecated', () => []);
jest.mock('@wordpress/components', () => ({}), { virtual: true });

const { dropCopiedFontSize } = require('../transforms/drop-copied-font-size');

let transformsTo;
beforeAll(() => {
	window.typostData = { newFontSizeUnit: 'px' };
	require('../index');
	transformsTo = mockRegister.mock.calls[0][1].transforms.to;
});

const typost = (attributes) => ({ name: 'typost/block', attributes: { content: 'Moonlit', tagName: 'h3', ...attributes }, innerBlocks: [] });

/** The result as WordPress's own filters leave it: the copied fontSize, class and color. */
const copied = (name, source, extra = {}) => ({
	name,
	attributes: { content: source.attributes.content, ...extra, fontSize: source.attributes.fontSize, className: 'extra-class', textColor: 'accent' },
	innerBlocks: [],
});

describe('index.js registers the filter', () => {
	it('after the WordPress filters (priority 20)', () => {
		expect(mockAddFilter).toHaveBeenCalledWith('blocks.switchToBlockType.transformedBlock', 'typost/block/drop-copied-font-size', dropCopiedFontSize, 20);
	});

	it('the to transforms still build the core block from the text and level only', () => {
		const toHeading = transformsTo.find((t) => t.blocks.includes('core/heading'));
		const toParagraph = transformsTo.find((t) => t.blocks.includes('core/paragraph'));
		expect(toHeading.transform({ content: 'Title', tagName: 'h4', fontSize: '48' }).attributes).toEqual({ content: 'Title', level: 4 });
		expect(toParagraph.transform({ content: 'Body', fontSize: 'fit' }).attributes).toEqual({ content: 'Body' });
	});
});

describe('a copied fontSize is removed', () => {
	const sizes = [
		['inherit', { fontSize: 'inherit' }],
		['responsive', { fontSize: 'responsive', fontSizeMin: 20, fontSizePreferred: 30, fontSizeMax: 48 }],
		['fixed', { fontSize: '48' }],
		['fit', { fontSize: 'fit' }],
	];

	describe.each(sizes)('size %s', (label, size) => {
		it.each([
			['core/heading', { level: 3 }],
			['core/paragraph', {}],
		])('to %s, keeping the text, the level, the class and the color', (name, extra) => {
			const source = typost(size);
			const result = copied(name, source, extra);
			const filtered = dropCopiedFontSize(result, [source], 0, [result]);
			expect(filtered.attributes).not.toHaveProperty('fontSize');
			expect(filtered.attributes).toEqual({ content: 'Moonlit', ...extra, className: 'extra-class', textColor: 'accent' });
			expect(filtered.name).toBe(name);
			// The input is not changed
			expect(result.attributes.fontSize).toBe(size.fontSize);
		});
	});

	it('when switchToBlockType() was given one block object, not an array', () => {
		const source = typost({ fontSize: 'inherit' });
		const result = copied('core/heading', source, { level: 3 });
		expect(dropCopiedFontSize(result, source, 0, [result]).attributes).not.toHaveProperty('fontSize');
	});

	it('for each result of several blocks, from the source at the same index', () => {
		const sources = [typost({ fontSize: 'inherit' }), typost({ fontSize: '36' })];
		const results = sources.map((s) => copied('core/heading', s, { level: 2 }));
		results.forEach((result, index) => {
			expect(dropCopiedFontSize(result, sources, index, results).attributes).not.toHaveProperty('fontSize');
		});
	});
});

describe('everything else is unchanged', () => {
	it('a fontSize that is not the source value (another filter set it)', () => {
		const source = typost({ fontSize: 'inherit' });
		const result = { name: 'core/heading', attributes: { content: 'Moonlit', level: 3, fontSize: 'large' }, innerBlocks: [] };
		expect(dropCopiedFontSize(result, [source], 0, [result])).toBe(result);
	});

	it('a result with no fontSize', () => {
		const source = typost({ fontSize: 'inherit' });
		const result = { name: 'core/paragraph', attributes: { content: 'Moonlit' }, innerBlocks: [] };
		expect(dropCopiedFontSize(result, [source], 0, [result])).toBe(result);
	});

	it('a transform from a core block (core Heading to Paragraph keeps its theme size)', () => {
		const source = { name: 'core/heading', attributes: { content: 'Title', level: 2, fontSize: 'large' }, innerBlocks: [] };
		const result = { name: 'core/paragraph', attributes: { content: 'Title', fontSize: 'large' }, innerBlocks: [] };
		expect(dropCopiedFontSize(result, [source], 0, [result])).toBe(result);
	});

	it('a transform to a Typography Stylist block (its own fontSize)', () => {
		const source = { name: 'core/heading', attributes: { content: 'Title', level: 2, fontSize: 'inherit' }, innerBlocks: [] };
		const result = typost({ fontSize: 'inherit' });
		expect(dropCopiedFontSize(result, [source], 0, [result])).toBe(result);
	});

	it.each([null, undefined, {}, { name: 'core/heading' }])('a result that is not a block (%p)', (result) => {
		expect(dropCopiedFontSize(result, [typost({ fontSize: 'inherit' })], 0, [result])).toBe(result);
	});

	it.each([null, undefined, [], [null], [{ name: 'typost/block' }]])('a source that is missing or has no attributes (%p)', (source) => {
		const result = { name: 'core/heading', attributes: { content: 'x', level: 2, fontSize: 'inherit' }, innerBlocks: [] };
		expect(dropCopiedFontSize(result, source, 0, [result])).toBe(result);
	});
});
