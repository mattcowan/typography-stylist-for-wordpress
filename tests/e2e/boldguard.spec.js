/**
 * Boldguard (#466): the weight controls warn when the font has no face for
 * the chosen weight, name the weight the page shows, and a screen reader
 * reads the warning with the control (its accessible description).
 *
 * The font is a manual font that the test adds to typostData before it
 * inserts a block, so the test runs on any site: "TEMP Boldguard", Georgia,
 * with the weights 400 and 700. The editors build their font lists from
 * typostData when they render. Each test works on its own draft post, which
 * afterEach deletes. Nothing else is saved.
 */
const { test, expect } = require('@playwright/test');
const { openNewPost, editable, select, deleteWithoutPage } = require('./helpers');

test.setTimeout(120000);

const FONT_ID = 94660;
const WARNING_300 = 'This font has no 300 weight. The page shows its nearest weight, 400.';

let created = [];

test.beforeEach(() => {
	created = [];
});

test.afterEach(async ({ playwright }) => {
	const failures = await deleteWithoutPage(playwright, created.splice(0));
	failures.forEach((failure) => test.info().annotations.push({ type: 'cleanup failed', description: failure }));
	expect(failures, 'cleanup: delete what the test made').toEqual([]);
});

// A draft with the test font in typostData. boldguard: the value to set, or
// undefined to keep what the server sent.
async function openDraft(page, boldguard) {
	await openNewPost(page);
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	created.push(`/wp/v2/posts/${postId}?force=true`);
	return page.evaluate(({ id, value }) => {
		const sent = window.typostData.boldguard;
		window.typostData.manualFonts = (window.typostData.manualFonts || []).concat([{
			font_id: id, name: 'TEMP Boldguard', font_family: 'Georgia', fallbacks: 'serif', available_weights: [ '400', '700' ],
		}]);
		if (value !== undefined) {
			window.typostData.boldguard = value;
		}
		return sent;
	}, { id: FONT_ID, value: boldguard });
}

async function insertBlock(page, name, attributes) {
	const clientId = await page.evaluate(({ blockName, attrs }) => {
		const block = wp.blocks.createBlock(blockName, attrs);
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, { blockName: name, attrs: attributes });
	await editable(page, clientId).waitFor();
	return clientId;
}

async function selectBlock(page, clientId) {
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').selectBlock(id), clientId);
	await expect.poll(() => page.evaluate(() => wp.data.select('core/block-editor').getSelectedBlockClientId())).toBe(clientId);
}

async function openPanel(page, title) {
	const toggle = page.getByRole('button', { name: title, exact: true }).first();
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
		await toggle.click();
	}
}

test('the option is on by default: the editor data carries it', async ({ page }) => {
	const sent = await openDraft(page);
	// A real boolean from PHP, "1" once localized
	expect([ true, '1' ]).toContain(sent);
});

test('the block sidebar: a weight the font has no face for gets the warning as the description of the select', async ({ page }) => {
	await openDraft(page);
	const clientId = await insertBlock(page, 'typost/block', { content: 'Boldguard', fontId: FONT_ID, fontWeight: '300' });
	await selectBlock(page, clientId);
	await openPanel(page, 'Font Weight');
	const weight = page.getByRole('combobox', { name: 'Font Weight', exact: true });
	await expect(weight).toHaveAccessibleDescription(WARNING_300);

	// A weight the font has: no warning
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { fontWeight: '700' }), clientId);
	await expect(weight).toHaveAccessibleDescription('');
	await expect(page.getByText(WARNING_300)).toHaveCount(0);
});

test('the Quick Feature Toggles: Inherit shows the warning for the block weight', async ({ page }) => {
	await openDraft(page);
	const clientId = await insertBlock(page, 'typost/block', { content: 'Boldguard', fontId: FONT_ID, fontWeight: '300' });
	await selectBlock(page, clientId);
	const button = page.getByRole('button', { name: 'Typography Stylist Features' });
	if (!(await button.isVisible())) {
		await page.keyboard.press('Alt+F10');
	}
	await button.click();
	const modal = page.locator('.typost-block-modal');
	await expect(modal).toBeVisible();
	await expect(modal.getByRole('combobox', { name: 'Font Weight (for selected text)' })).toHaveAccessibleDescription(WARNING_300);
});

test('the inline editor: a span at a weight the font has no face for gets the warning', async ({ page }) => {
	await openDraft(page);
	const clientId = await insertBlock(page, 'core/paragraph', {
		content: `Moonlit <span class="typost-styled" data-font-id="${FONT_ID}" data-fontweight="300" style="font-family: var(--font-${FONT_ID}), serif; font-weight: 300">garden</span> party`,
	});
	await select(page, clientId, 8, 14);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const dialog = page.getByRole('dialog', { name: 'Typography Stylist', exact: true });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('combobox', { name: 'Font Weight', exact: true })).toHaveAccessibleDescription(WARNING_300);
});

test('Boldguard off: no warning', async ({ page }) => {
	await openDraft(page, '');
	const clientId = await insertBlock(page, 'typost/block', { content: 'Boldguard', fontId: FONT_ID, fontWeight: '300' });
	await selectBlock(page, clientId);
	await openPanel(page, 'Font Weight');
	const weight = page.getByRole('combobox', { name: 'Font Weight', exact: true });
	await expect(weight).toBeVisible();
	await expect(weight).toHaveAccessibleDescription('');
	await expect(page.getByText(WARNING_300)).toHaveCount(0);
});
