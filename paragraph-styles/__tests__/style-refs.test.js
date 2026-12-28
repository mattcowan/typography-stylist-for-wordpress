/**
 * The references a paragraph style answers to (#203): its id, its legacy
 * id, and the deleted styles it replaces.
 *
 * Three JavaScript copies and one PHP copy hold the rule (docs/twins.md row
 * 66), so all read fixtures/style-refs.json. The PHP reader is
 * tests/Unit/ParagraphStylesReplaceTest.php. The second half checks the
 * functions of ps-utils.js that match content to a style.
 */

const fs = require('fs');
const path = require('path');
const fixture = require('./fixtures/style-refs.json');
const core = require('../../assets/js/style-refs.js');
const utils = require('../assets/js/lib/ps-utils.js');
const kits = require('../../assets/js/editor-font-kits.js');

const lookups = fixture.lookups.concat([fixture.ownIdWins]);

describe('styleRefs() (shared fixture)', () => {
	test('the fixture is read', () => {
		expect(fixture.refs.length).toBeGreaterThanOrEqual(7);
		expect(fixture.lookups.length).toBeGreaterThanOrEqual(7);
	});

	test.each(fixture.refs.map((c) => [c.label, c]))('%s', (label, c) => {
		expect(core.styleRefs(c.style)).toEqual(c.refs);
		expect(utils.styleRefs(c.style)).toEqual(c.refs);
	});

	test.each([[null], [undefined], [{}], [{ id: null }]])('%p has no reference', (style) => {
		expect(core.styleRefs(style)).toEqual([]);
		expect(utils.styleRefs(style)).toEqual([]);
	});
});

describe('findStyleByRef() (shared fixture)', () => {
	test.each(lookups.map((c) => [c.label, c]))('%s', (label, c) => {
		[core, utils].forEach((copy) => {
			const style = copy.findStyleByRef(fixture.styles, c.ref);
			expect(style ? style.id : null).toBe(c.id);
			// The order of the list does not decide
			const reversed = copy.findStyleByRef(fixture.styles.slice().reverse(), c.ref);
			expect(reversed ? reversed.id : null).toBe(c.id);
		});
	});

	test('a number and no list', () => {
		[core, utils].forEach((copy) => {
			expect(copy.findStyleByRef(fixture.styles, 3).id).toBe(4);
			expect(copy.findStyleByRef(null, 3)).toBeNull();
			expect(copy.findStyleByRef([null], 3)).toBeNull();
		});
	});

	test('resolveStyleId() gives the id, and an unknown reference unchanged', () => {
		expect(core.resolveStyleId(fixture.styles, '3')).toBe(4);
		expect(core.resolveStyleId(fixture.styles, 'ps_1709000000_9')).toBe(4);
		expect(core.resolveStyleId(fixture.styles, '5')).toBe('5');
		expect(core.resolveStyleId(fixture.styles, 0)).toBe(0);
		expect(core.resolveStyleId(undefined, '3')).toBe('3');
	});
});

describe('the font of a style in the editor (editor-font-kits.js)', () => {
	test.each(fixture.lookups.map((c) => [c.label, c]))('%s', (label, c) => {
		const style = fixture.styles.find((s) => s.id === c.id);
		const fonts = style ? [style.properties.fontId] : [];
		expect(kits.collectFontIdsFromAttributes([{ styleClass: c.ref ? 'typost-ps-' + c.ref : '' }], fixture.styles)).toEqual(fonts);
		expect(kits.collectFontIdsFromAttributes([{ className: 'typost-styled typost-ps-' + c.ref }], fixture.styles)).toEqual(fonts);
		expect(kits.collectFontIdsFromAttributes([{ content: '<span class="typost-styled" data-style-id="' + c.ref + '">x</span>' }], fixture.styles)).toEqual(fonts);
	});
});

describe('no other JavaScript compares a legacy id', () => {
	// A place that reads legacyId itself forgets the deleted styles
	const ROOT = path.resolve(__dirname, '..', '..');
	const readers = [];
	function walk(folder) {
		fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).forEach((entry) => {
			const name = folder + '/' + entry.name;
			if (entry.isDirectory()) {
				if (!/^(__tests__|__mocks__|build|node_modules)$/.test(entry.name)) {
					walk(name);
				}
				return;
			}
			if (!/\.js$/.test(entry.name) || /\.min\.js$/.test(entry.name)) {
				return;
			}
			const code = fs.readFileSync(path.join(ROOT, name), 'utf8')
				.replace(/\/\*[\s\S]*?\*\//g, '')
				.replace(/^\s*\/\/.*$/gm, '');
			if (/\blegacyId\b/.test(code)) {
				readers.push(name);
			}
		});
	}
	['assets/js', 'blocks/typography-stylist', 'paragraph-styles/assets/js'].forEach(walk);

	test('only the files of row 66 read it', () => {
		expect(readers.sort()).toEqual([
			'assets/js/editor-font-kits.js',
			'assets/js/style-refs.js',
			'paragraph-styles/assets/js/lib/ps-utils.js',
		]);
	});
});

describe('ps-utils.js on content that names a deleted style', () => {
	const style = { id: 4, name: 'New', aliases: ['3', 'ps_1_2'], properties: {} };

	test('blockCarriesStyle(): the class of the deleted style is the style', () => {
		['3', 'ps_1_2', '4'].forEach((ref) => {
			expect(utils.blockCarriesStyle({ name: 'core/paragraph', attributes: { className: 'typost-styled typost-ps-' + ref } }, style)).toBe(true);
			expect(utils.blockCarriesStyle({ name: 'typost/block', attributes: { styleClass: 'typost-ps-' + ref } }, style)).toBe(true);
		});
		expect(utils.blockCarriesStyle({ name: 'typost/block', attributes: { styleClass: 'typost-ps-33' } }, style)).toBe(false);
	});

	test('resolveEditModeEnd(): the edit mode stays on in a block with that class', () => {
		const mode = { clientId: 'a', styleId: 4, styleRefs: utils.styleRefs(style), blockScope: true };
		const end = (styleClass) => utils.resolveEditModeEnd(mode, { selectedClientId: 'a', attributes: { styleClass } });
		expect(end('typost-ps-3')).toBe('');
		expect(end('typost-ps-ps_1_2')).toBe('');
		expect(end('typost-ps-4')).toBe('');
		expect(end('typost-ps-5')).toBe('style-changed');
		expect(end('')).toBe('style-changed');
	});

	test('buildCoreBlockClearUpdate(): the saved style is still on the block', () => {
		const attributes = { className: 'typost-styled typost-ps-3', style: { typography: { fontWeight: '700' } } };
		const sent = { fontWeight: '700' };
		expect(utils.buildCoreBlockClearUpdate(attributes, ['fontWeight'], sent, style)).not.toBeNull();
		expect(utils.buildCoreBlockClearUpdate(attributes, ['fontWeight'], sent, { id: 5 })).toBeNull();
	});

	test('groupParagraphStyles(): a remembered deleted style is the replacement, once', () => {
		const list = [{ id: 1, name: 'A', properties: {} }, style];
		const groups = utils.groupParagraphStyles(list, 'recent', null, [3, 4, 1]);
		expect(groups[0].styles.map((s) => s.id)).toEqual([4, 1]);
		expect(groups).toHaveLength(1);
	});

	test('buildNestedRuleMap(): the rules of the replacement run under each reference', () => {
		const rules = [{ styleId: 1, unit: 'words', count: 1, end: 'through' }];
		const map = utils.buildNestedRuleMap([Object.assign({}, style, { nestedRules: rules }), { id: 1 }]);
		expect(Object.keys(map.rules).sort()).toEqual(['3', '4', 'ps_1_2']);
		expect(map.ids).toEqual({ 1: true, 4: true });
	});
});
