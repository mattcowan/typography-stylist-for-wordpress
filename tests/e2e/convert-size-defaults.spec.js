/**
 * "Convert to Typography Stylist Block" in the inline dialog and the block's
 * three responsive size values (#421).
 *
 * The dialog keeps its own slider values (16, 24 and 32) also while its
 * size is Inherit. Before #421 a whole-block conversion stored them on the
 * block in every case: a new block then had 16/24/32 in place of the
 * block's defaults 16/32/64, and an existing block lost the values the
 * author had set. Nothing showed until the size became Responsive.
 *
 * Each test works on its own draft post; afterEach deletes it without the
 * test's page, so it goes also after a time-out.
 */
const { test, expect } = require('@playwright/test');
const { openNewPost, editable, select, deleteWithoutPage } = require('./helpers');

test.setTimeout(180000);

const TEXT = 'Moonlit garden party';
const SLIDERS = [ 'fontSizeMin', 'fontSizePreferred', 'fontSizeMax' ];

// REST routes of what the running test made, to delete
let created = [];

test.beforeEach(() => {
	created = [];
});

test.afterEach(async ({ playwright }) => {
	const failures = await deleteWithoutPage(playwright, created.splice(0));
	failures.forEach((failure) => test.info().annotations.push({ type: 'cleanup failed', description: failure }));
	expect(failures, 'cleanup: delete what the test made').toEqual([]);
});

// A new draft with one block; the caret in its text, nothing selected
async function draftWithBlock(page, name, attributes) {
	await openNewPost(page);
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	created.push(`/wp/v2/posts/${postId}?force=true`);
	const clientId = await page.evaluate(({ blockName, attrs }) => {
		const block = wp.blocks.createBlock(blockName, attrs);
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, { blockName: name, attrs: attributes });
	await select(page, clientId, 3);
	return clientId;
}

async function openInlineDialog(page, clientId) {
	// With a caret only, the editor counts the key presses as typing and
	// hides the block toolbar; a mouse move over the block shows it again.
	// The click of select() left the mouse at the block's center, so move
	// it away from there.
	const box = await editable(page, clientId).boundingBox();
	await page.mouse.move(box.x + 20, box.y + 5, { steps: 5 });
	await page.mouse.move(box.x + 60, box.y + 10, { steps: 5 });
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const dialog = page.getByRole('dialog', { name: 'Typography Stylist', exact: true });
	await expect(dialog).toBeVisible();
	return dialog;
}

// The only block of the post, once it is a Typography Stylist block
async function convertedBlock(page) {
	await expect.poll(() => page.evaluate(() => wp.data.select('core/block-editor').getBlocks().map((block) => block.name))).toEqual([ 'typost/block' ]);
	return page.evaluate(() => {
		const block = wp.data.select('core/block-editor').getBlocks()[0];
		return { clientId: block.clientId, attributes: block.attributes, saved: wp.blocks.serialize(block) };
	});
}

function sizeValues(attributes) {
	return SLIDERS.map((key) => attributes[key]);
}

test('Convert with the size Inherit stores no slider value, and the sidebar starts at 16, 32 and 64', async ({ page }) => {
	const clientId = await draftWithBlock(page, 'core/paragraph', { content: TEXT });
	const dialog = await openInlineDialog(page, clientId);
	await expect(dialog.getByRole('combobox', { name: 'Font Size' })).toHaveValue('inherit');
	await dialog.getByRole('button', { name: 'Convert to Typography Stylist Block' }).click();

	const block = await convertedBlock(page);
	expect(block.attributes.fontSize).toBe('inherit');
	// The block's own defaults (block.json), not the dialog's 16, 24 and 32
	expect(sizeValues(block.attributes)).toEqual([ 16, 32, 64 ]);
	// Defaults are not stored, and an inherit block writes no font size
	const comment = block.saved.match(/^<!-- wp:typost\/block ([^\n]*?) -->/);
	SLIDERS.forEach((key) => expect(comment ? comment[1] : '').not.toContain(`"${key}"`));
	expect(block.saved).not.toContain('font-size');

	// The author sets the size to Responsive in the sidebar
	await page.evaluate(() => wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block'));
	const inspector = page.locator('.block-editor-block-inspector');
	const sizeToggle = inspector.getByRole('button', { name: 'Font Size', exact: true });
	await sizeToggle.click();
	await expect(sizeToggle).toHaveAttribute('aria-expanded', 'true');
	const panel = inspector.locator('.components-panel__body').filter({ has: page.getByRole('button', { name: 'Font Size', exact: true }) });
	await panel.locator('select').first().selectOption('responsive');
	await expect(panel.getByRole('spinbutton', { name: 'Mobile (320px and up)' })).toHaveValue('16');
	await expect(panel.getByRole('spinbutton', { name: 'Intermediate' })).toHaveValue('32');
	await expect(panel.getByRole('spinbutton', { name: 'Large (up to 1920px)' })).toHaveValue('64');
});

test('Convert with Responsive 20, 40 and 80 in the dialog stores 20, 40 and 80', async ({ page }) => {
	const clientId = await draftWithBlock(page, 'core/paragraph', { content: TEXT });
	const dialog = await openInlineDialog(page, clientId);
	await dialog.getByRole('combobox', { name: 'Font Size' }).selectOption('responsive');
	await dialog.getByRole('spinbutton', { name: 'Minimum Size (mobile)' }).fill('20');
	await dialog.getByRole('spinbutton', { name: 'Preferred Size (tablet)' }).fill('40');
	await dialog.getByRole('spinbutton', { name: 'Maximum Size (desktop)' }).fill('80');
	await dialog.getByRole('button', { name: 'Convert to Typography Stylist Block' }).click();

	const block = await convertedBlock(page);
	expect(block.attributes.fontSize).toBe('responsive');
	expect(sizeValues(block.attributes)).toEqual([ 20, 40, 80 ]);
});

// Until #550 the event updated a Typography Stylist block with the inline
// editor's state, the default state there: the size became Inherit, the
// features empty and the letter spacing 0 (this test expected the 0, and
// only the slider values to stay, #421). Now it changes nothing.
test('typost-convert-to-block on a Typography Stylist block changes nothing (#550)', async ({ page }) => {
	const clientId = await draftWithBlock(page, 'typost/block', { content: TEXT, fontSize: 'responsive', fontSizeMin: 20, fontSizePreferred: 40, fontSizeMax: 80, letterSpacing: 50, features: [ 'dlig' ] });
	const before = await convertedBlock(page);
	// The inline editor is mounted in the block and listens for the event:
	// it answers the state filter (its toolbar button is hidden there)
	await expect.poll(() => page.evaluate(() => window.typostHooks.applyFilters('typost_current_editor_state', {}, 'inline').editorType)).toBe('inline');
	// No dialog control converts a Typography Stylist block; the event can
	// (HOOKS.md). Its listeners run before dispatchEvent() returns.
	await page.evaluate(() => document.dispatchEvent(new CustomEvent('typost-convert-to-block')));

	const after = await convertedBlock(page);
	expect(after.clientId).toBe(clientId);
	expect(after.attributes).toEqual(before.attributes);
	expect(after.saved).toBe(before.saved);
	expect(after.attributes.fontSize).toBe('responsive');
	expect(sizeValues(after.attributes)).toEqual([ 20, 40, 80 ]);
	expect(after.attributes.letterSpacing).toBe(50);
	expect(after.attributes.features).toEqual([ 'dlig' ]);
});
