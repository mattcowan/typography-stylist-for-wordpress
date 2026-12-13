/**
 * A new Typography Stylist block from the inserter starts at the theme's
 * weight (#417).
 *
 * The inserter variation (assets/js/new-block-tag.js) gives a new block
 * `fontWeight: ''`, no weight of its own, so save() and the editor write no
 * font-weight and the tag shows at the weight the theme gives it. Before,
 * the block got block.json's '400' and a heading in a theme with bold
 * headings showed at 400. Checked through the main inserter and the slash
 * command, on a rem site and on a px site (the new-content unit is set in
 * the page's typostData, not in the stored option), with and without a
 * remembered tag. block.json keeps '400', so createBlock() with no weight
 * still gives '400'.
 *
 * The last test checks the Quick Feature Toggles on such a block: with
 * "Inherit from block", the Boldguard check reads the weight the block
 * renders at, so a font with no face for it gets the warning. The font is a
 * manual font added to typostData in the page (no REST write).
 *
 * Each test works on its own draft post, which afterEach deletes, and puts
 * back the remembered tag it found. Nothing else is saved.
 */
const { test, expect } = require('@playwright/test');
const { openNewPost, deleteDraft, canvas, editable, select } = require('./helpers');

test.setTimeout(180000);

const KEY = 'typography_stylist_new_block_tag';

// The block's own item, not a pattern with the same name
const INSERTER_ITEM = '.block-editor-block-types-list__item[class*="editor-block-list-item-typost-block"]';
const SLASH_ITEM = '.components-autocomplete__result[id*="block-typost/block"]';

// Before the page's scripts: the remembered tag, and the px setting (#248)
// written into typostData as WordPress assigns it
async function prepare(page, { px = false, tag = '' } = {}) {
	await page.addInitScript(({ usePx, remembered, key }) => {
		if (usePx) {
			let data;
			Object.defineProperty(window, 'typostData', {
				configurable: true,
				get() {
					return data;
				},
				set(value) {
					if (value && typeof value === 'object') {
						value.newFontSizeUnit = 'px';
					}
					data = value;
				},
			});
		}
		if (!window.sessionStorage.getItem('typost-417-prepared')) {
			window.sessionStorage.setItem('typost-417-prepared', '1');
			window.sessionStorage.setItem('typost-417-found', JSON.stringify(window.localStorage.getItem(key)));
			if (remembered) {
				window.localStorage.setItem(key, remembered);
			} else {
				window.localStorage.removeItem(key);
			}
		}
	}, { usePx: px, remembered: tag, key: KEY });
	await openNewPost(page);
}

// The Typography Stylist block that is new since `before`
async function newBlock(page, before) {
	let added;
	await expect.poll(async () => {
		added = await page.evaluate((ids) => {
			const store = wp.data.select('core/block-editor');
			const id = store.getBlockOrder().find((clientId) => ids.indexOf(clientId) === -1 && store.getBlockName(clientId) === 'typost/block');
			if (!id) {
				return null;
			}
			const block = store.getBlock(id);
			return {
				clientId: id,
				tagName: block.attributes.tagName,
				fontWeight: block.attributes.fontWeight,
				fontSizeUnit: block.attributes.fontSizeUnit,
				comment: wp.blocks.serialize(block).split('\n')[0],
			};
		}, before);
		return added && added.clientId;
	}).toBeTruthy();
	return added;
}

const blockOrder = (page) => page.evaluate(() => wp.data.select('core/block-editor').getBlockOrder());

async function insertFromMainInserter(page) {
	const before = await blockOrder(page);
	const toggle = page.locator('.editor-document-tools__inserter-toggle');
	await toggle.click();
	await page.locator('.block-editor-inserter__main-area input[type="search"]').fill('Typography Stylist');
	await page.locator(INSERTER_ITEM).first().click();
	const added = await newBlock(page, before);
	if (await page.locator('.block-editor-inserter__main-area').count()) {
		await toggle.click();
	}
	return added;
}

async function insertWithSlashCommand(page) {
	const paragraph = await page.evaluate(() => {
		const block = wp.blocks.createBlock('core/paragraph', {});
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	});
	await editable(page, paragraph).click();
	const before = await blockOrder(page);
	await page.keyboard.type('/typography stylist');
	await page.locator(SLASH_ITEM).first().click();
	return newBlock(page, before);
}

// The computed weight of the new block's text and of a core block with the
// same tag, in the editor canvas
async function weights(page, clientId, tagName) {
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { content: 'Weight check' }), clientId);
	const coreId = await page.evaluate((tag) => {
		const block = /^h[1-6]$/.test(tag)
			? wp.blocks.createBlock('core/heading', { level: parseInt(tag.slice(1), 10), content: 'Core check' })
			: wp.blocks.createBlock('core/paragraph', { content: 'Core check' });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, tagName);
	const text = canvas(page).locator(`[data-block="${clientId}"] .typost-block-content`);
	const core = canvas(page).locator(`[data-block="${coreId}"]`);
	await expect(text).toHaveText('Weight check');
	await expect(core).toHaveText('Core check');
	return {
		block: await text.evaluate((el) => getComputedStyle(el).fontWeight),
		core: await core.evaluate((el) => getComputedStyle(el).fontWeight),
	};
}

test.describe('Typography Stylist block - a new block starts at the theme weight', () => {
	test.afterEach(async ({ page }) => {
		await page.evaluate((key) => {
			const found = JSON.parse(window.sessionStorage.getItem('typost-417-found') || 'null');
			if (found === null) {
				window.localStorage.removeItem(key);
			} else {
				window.localStorage.setItem(key, found);
			}
		}, KEY).catch(() => {});
		await deleteDraft(page);
	});

	test('rem site, nothing remembered: the main inserter and the slash command store no weight', async ({ page }) => {
		await prepare(page);
		expect(await page.evaluate(() => window.typostData.newFontSizeUnit)).toBe('rem');

		const fromInserter = await insertFromMainInserter(page);
		expect(fromInserter).toMatchObject({ tagName: 'h2', fontWeight: '', fontSizeUnit: 'rem' });
		expect(fromInserter.comment).toBe('<!-- wp:typost/block {"fontWeight":"","screenReaderClass":"screen-reader-text"} -->');

		const fromSlash = await insertWithSlashCommand(page);
		expect(fromSlash).toMatchObject({ tagName: 'h2', fontWeight: '', fontSizeUnit: 'rem' });
		expect(fromSlash.comment).toBe('<!-- wp:typost/block {"fontWeight":"","screenReaderClass":"screen-reader-text"} -->');

		// The same weight as a core Heading 2 in the theme
		const measured = await weights(page, fromInserter.clientId, 'h2');
		expect(measured.block).toBe(measured.core);

		// The sidebar shows "Theme default"
		await page.evaluate((id) => wp.data.dispatch('core/block-editor').selectBlock(id), fromInserter.clientId);
		const panel = page.getByRole('button', { name: 'Font Weight', exact: true }).first();
		if ((await panel.getAttribute('aria-expanded')) !== 'true') {
			await panel.click();
		}
		const weight = page.getByRole('combobox', { name: 'Font Weight', exact: true });
		await expect(weight).toHaveValue('');
		expect(await weight.evaluate((el) => el.options[el.selectedIndex].text)).toBe('Theme default');

		// Blocks that code creates keep block.json's '400'
		expect(await page.evaluate(() => wp.blocks.createBlock('typost/block', {}).attributes.fontWeight)).toBe('400');
	});

	test('px site with Heading 4 remembered: the unit, the tag and no weight', async ({ page }) => {
		await prepare(page, { px: true, tag: 'h4' });
		expect(await page.evaluate(() => window.typostData.newFontSizeUnit)).toBe('px');

		for (const added of [await insertFromMainInserter(page), await insertWithSlashCommand(page)]) {
			expect(added).toMatchObject({ tagName: 'h4', fontWeight: '', fontSizeUnit: 'px' });
			expect(added.comment).toBe('<!-- wp:typost/block {"tagName":"h4","fontSizeUnit":"px","fontWeight":"","screenReaderClass":"screen-reader-text"} -->');
		}

		const added = await insertFromMainInserter(page);
		const measured = await weights(page, added.clientId, 'h4');
		expect(measured.block).toBe(measured.core);
	});

	test('the Quick Feature Toggles: Inherit on a new block checks the weight the block renders at', async ({ page }) => {
		const FONT_ID = 94661;
		const FONT_NAME = 'TEMP 417 Light';
		await prepare(page);
		await page.evaluate(({ id, name }) => {
			window.typostData.manualFonts = (window.typostData.manualFonts || []).concat([{
				font_id: id, name, font_family: 'Georgia', fallbacks: 'serif', available_weights: [ '300', '400' ],
			}]);
			window.typostData.boldguard = true;
		}, { id: FONT_ID, name: FONT_NAME });

		const added = await insertFromMainInserter(page);
		await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { content: 'Moonlit garden party' }), added.clientId);
		const rendered = await canvas(page).locator(`[data-block="${added.clientId}"] .typost-block-content`).evaluate((el) => getComputedStyle(el).fontWeight);
		test.skip([ '300', '400' ].includes(rendered), `the theme shows Heading 2 at ${rendered}, a weight the test font has`);

		await select(page, added.clientId, 8, 14);
		const button = page.getByRole('button', { name: 'Typography Stylist Features' });
		if (!(await button.isVisible())) {
			await page.keyboard.press('Alt+F10');
		}
		await button.click();
		const modal = page.locator('.typost-block-modal');
		await expect(modal).toBeVisible();
		const picker = modal.getByRole('combobox', { name: 'Font Family (for selected text)' });
		await picker.fill(FONT_NAME);
		await page.getByRole('option', { name: FONT_NAME }).click();
		await expect.poll(() => page.evaluate((id) => String(wp.data.select('core/block-editor').getBlockAttributes(id).content), added.clientId))
			.toContain(`data-font-id="${FONT_ID}"`);

		// The selection keeps "Inherit from block" and gets no weight of its own
		const weight = modal.getByRole('combobox', { name: 'Font Weight (for selected text)' });
		await expect(weight).toHaveValue('inherit');
		expect(await page.evaluate((id) => String(wp.data.select('core/block-editor').getBlockAttributes(id).content), added.clientId)).not.toContain('data-fontweight');
		// The font has 300 and 400: the page shows 300 for a weight under 300, else 400
		const shown = parseInt(rendered, 10) < 300 ? '300' : '400';
		await expect(weight).toHaveAccessibleDescription(`This font has no ${rendered} weight. The page shows its nearest weight, ${shown}.`);
	});
});
