/**
 * The font size that an apply event (typost-apply-block-properties) gives
 * the inline editor is sanitized before it is saved (#553).
 *
 * An apply event puts its values into the dialog state as they come. Before
 * #553 a size such as '64;color:red' was saved in data-fontsize, and a
 * slider value such as '1;x' saved clamp(0rem, 1.5rem + NaNvw, 2rem). The
 * Jest tests (assets/js/__tests__/inline-font-size-sanitize.test.js) hold
 * the builders; this test holds the saved content of a real editor.
 *
 * The Typography Stylist block's side of the event (source 'inspector' or
 * 'qft') copied the slider values into the block attributes, so save()
 * wrote '1;x' into the block's clamp(), and the Quick Feature Toggles wrote
 * it into a span (blocks/typography-stylist/__tests__/
 * qft-font-size-sanitize.test.js).
 *
 * Each test works on its own draft post; afterEach deletes it without the
 * test's page, so it goes also after a time-out.
 */
const { test, expect } = require('@playwright/test');
const { openNewPost, select, rest, deleteWithoutPage } = require('./helpers');

test.setTimeout(120000);

const TEXT = 'Moonlit garden party';
// "garden" in TEXT
const GARDEN = [ 8, 14 ];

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

function blockContent(page, clientId) {
	return page.evaluate((id) => String(wp.data.select('core/block-editor').getBlockAttributes(id).content), clientId);
}

// A new draft with one core Paragraph; "garden" selected with the keyboard,
// and the inline dialog open on it
async function paragraphWithDialog(page) {
	await openNewPost(page);
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	created.push(`/wp/v2/posts/${postId}?force=true`);
	const clientId = await page.evaluate((content) => {
		const block = wp.blocks.createBlock('core/paragraph', { content });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, TEXT);
	await select(page, clientId, ...GARDEN);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const dialog = page.getByRole('dialog', { name: 'Typography Stylist', exact: true });
	await expect(dialog).toBeVisible();
	return { postId, clientId, dialog };
}

// Send the apply event, close the dialog, save the draft, and give back the
// content the server stored
async function applyAndSave(page, { postId, clientId, dialog }, properties) {
	const before = await blockContent(page, clientId);
	await page.evaluate((props) => {
		document.dispatchEvent(new CustomEvent('typost-apply-block-properties', { detail: { source: 'inline', properties: props } }));
	}, properties);
	await expect.poll(() => blockContent(page, clientId)).not.toBe(before);
	await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(dialog).toHaveCount(0);
	await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
	await expect.poll(() => page.evaluate(() => !wp.data.select('core/editor').isSavingPost() && wp.data.select('core/editor').didPostSaveRequestSucceed())).toBe(true);
	const post = await rest(page, 'GET', `/wp/v2/posts/${postId}?context=edit`);
	return String(post.content.raw);
}

test('An apply event with the font size 64;color:red saves no size', async ({ page }) => {
	const target = await paragraphWithDialog(page);
	// The feature shows that the apply ran
	const saved = await applyAndSave(page, target, { fontSize: '64;color:red', features: [ 'dlig' ] });
	expect(saved).toContain('data-features="dlig"');
	expect(saved).not.toContain('data-fontsize');
	expect(saved).not.toContain('font-size');
	expect(saved).not.toContain('color:red');
});

// A new draft with one Typography Stylist block, selected
async function typostBlock(page) {
	await openNewPost(page);
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	created.push(`/wp/v2/posts/${postId}?force=true`);
	const clientId = await page.evaluate((content) => {
		const block = wp.blocks.createBlock('typost/block', { content });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, TEXT);
	return { postId, clientId };
}

async function saveAndRead(page, postId) {
	await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
	await expect.poll(() => page.evaluate(() => !wp.data.select('core/editor').isSavingPost() && wp.data.select('core/editor').didPostSaveRequestSucceed())).toBe(true);
	const post = await rest(page, 'GET', `/wp/v2/posts/${postId}?context=edit`);
	return String(post.content.raw);
}

test('A Typography Stylist block: an apply event with the slider value 1;x saves the block default 16', async ({ page }) => {
	const { postId, clientId } = await typostBlock(page);
	await select(page, clientId, 0);
	await page.evaluate(() => {
		document.dispatchEvent(new CustomEvent('typost-apply-block-properties', { detail: { source: 'inspector', properties: { fontSize: 'responsive', fontSizeMin: '1;x', fontSizePreferred: 24, fontSizeMax: 'abc' } } }));
	});
	await expect.poll(() => page.evaluate((id) => wp.data.select('core/block-editor').getBlockAttributes(id).fontSize, clientId)).toBe('responsive');
	expect(await page.evaluate((id) => {
		const a = wp.data.select('core/block-editor').getBlockAttributes(id);
		return [a.fontSizeMin, a.fontSizePreferred, a.fontSizeMax];
	}, clientId)).toEqual([16, 24, 64]);
	const saved = await saveAndRead(page, postId);
	expect(saved).not.toContain('NaN');
	expect(saved).not.toContain('1;x');
	expect(saved).toMatch(/font-size:clamp\((1rem, 1\.5rem \+ 3vw, 4rem|16px, 1\.5rem \+ 3vw, 64px)\)/);
});

test('A Typography Stylist block: the Quick Feature Toggles write the slider default 16 after an apply event with 1;x', async ({ page }) => {
	const { postId, clientId } = await typostBlock(page);
	await select(page, clientId, ...GARDEN);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const modal = page.locator('.typost-block-modal');
	await expect(modal).toBeVisible();
	await page.evaluate(() => {
		document.dispatchEvent(new CustomEvent('typost-apply-block-properties', { detail: { source: 'qft', properties: { fontSize: 'responsive', fontSizeMin: '1;x' } } }));
	});
	// The sliders show for Responsive; moving one applies the size to the selection
	const large = modal.getByRole('spinbutton', { name: 'Large (1920px)', exact: true });
	await expect(large).toBeVisible();
	await large.fill('40');
	await expect.poll(() => page.evaluate((id) => String(wp.data.select('core/block-editor').getBlockAttributes(id).content), clientId)).toContain('data-fontsize-max="40"');
	await modal.getByRole('button', { name: 'Close', exact: true }).first().click();
	const saved = await saveAndRead(page, postId);
	expect(saved).not.toContain('NaN');
	expect(saved).not.toContain('1;x');
	expect(saved).toContain('data-fontsize-min="16"');
});

test('An apply event with the slider value 1;x saves the default 16', async ({ page }) => {
	const target = await paragraphWithDialog(page);
	const saved = await applyAndSave(page, target, { fontSize: 'responsive', fontSizeMin: '1;x', fontSizePreferred: 24, fontSizeMax: 32 });
	expect(saved).not.toContain('NaN');
	expect(saved).not.toContain('1;x');
	expect(saved).toMatch(/<span data-fontsize="responsive" data-fontsize-min="16" data-fontsize-preferred="24" data-fontsize-max="32" style="font-size: clamp\((1rem, 1\.5rem \+ 1vw, 2rem|16px, 1\.5rem \+ 1vw, 32px)\)" class="typost-styled">garden<\/span>/);
});
