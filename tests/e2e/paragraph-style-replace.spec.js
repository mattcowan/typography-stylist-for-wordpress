/**
 * #203: delete a paragraph style and replace it with another style, through
 * the Delete dialog of Settings → Typography Stylist → Paragraph Styles.
 *
 * - The dialog, with the keyboard only: focus goes to the "Replace it with"
 *   list, Tab stays inside, Escape and Cancel send no request and give focus
 *   back to the card's Delete button.
 * - A delete with a replacement: a Typography Stylist block, a core
 *   Paragraph and an inline span that name the deleted style show the
 *   replacement on the frontend and in the editor. The post opens with no
 *   unsaved change, and a save after another edit keeps the references.
 * - The replacement is deleted for a third style: the first style's text
 *   follows. With "None" that text loses the look.
 *
 * Each test makes its own styles (named "ZZ #203 …") and draft post through
 * REST and deletes them. One of the styles is never deleted in the dialog:
 * with no other style on the site, the dialog has no "Replace it with" list.
 *
 * The looks are compared by letter spacing, which a theme does not set on
 * these elements.
 */
const { test, expect: baseExpect } = require('@playwright/test');
const { BASE, addAuthCookies, openPost, rest, deleteWithoutPage, canvas } = require('./helpers');

// A slow test server can take more than the default 5 s for one request
const expect = baseExpect.configure({ timeout: 20000 });

test.setTimeout(180000);

let created = [];
let styleIds = [];

test.beforeEach(() => {
	created = [];
	styleIds = [];
});

test.afterEach(async ({ page, playwright }) => {
	// A style that the test deleted answers 404, so ask which are left
	const left = (await rest(page, 'GET', '/typost/v1/paragraph-styles')).map((style) => Number(style.id));
	const routes = created.concat(styleIds.filter((id) => left.includes(id)).map((id) => `/typost/v1/paragraph-styles/${id}`));
	expect(await deleteWithoutPage(playwright, routes), 'cleanup: delete what the test made').toEqual([]);
});

async function createStyle(page, name, letterSpacing) {
	const style = await rest(page, 'POST', '/typost/v1/paragraph-styles', {
		name: `ZZ #203 ${name} ${Date.now()}`,
		properties: { letterSpacing, fontSize: '20', fontSizeUnit: 'px' },
	});
	styleIds.push(Number(style.id));
	return { id: Number(style.id), name: style.name };
}

async function openTab(page) {
	await addAuthCookies(page);
	await page.goto(`${BASE}/wp-admin/options-general.php?page=typography-stylist&tab=paragraph-styles`, { waitUntil: 'load' });
}

function deleteButton(page, id) {
	return page.locator(`.typost-ps-style-card[data-style-id="${id}"] .typost-ps-delete-btn`);
}

// Requests that delete a style
function trackDeletes(page) {
	const deletes = [];
	page.on('request', (request) => {
		const url = decodeURIComponent(request.url());
		const method = request.headers()['x-http-method-override'] || request.method();
		if (/typost\/v1\/paragraph-styles\/\d+/.test(url) && method === 'DELETE') {
			deletes.push(url);
		}
	});
	return deletes;
}

// Open the dialog of a style, choose, and delete
async function deleteThroughDialog(page, style, replacement, alsoSays) {
	await openTab(page);
	await deleteButton(page, style.id).click();
	const dialog = page.getByRole('dialog', { name: `Delete “${style.name}”` });
	await expect(dialog).toBeVisible();
	await dialog.getByLabel('Replace it with').selectOption(replacement ? { label: replacement.name } : { label: 'None' });
	await expect(dialog).toContainText(replacement
		? `Text that uses this style will show in “${replacement.name}”, on every post.`
		: 'Text that uses this style will lose the look of the style, on every post.');
	if (alsoSays) {
		await expect(dialog).toContainText(alsoSays);
	}
	await dialog.getByRole('button', { name: 'Delete style' }).click();
	await expect(page.locator(`.typost-ps-style-card[data-style-id="${style.id}"]`)).toHaveCount(0);
	await expect(dialog).toBeHidden();
	const said = replacement ? `Style “${style.name}” deleted. “${replacement.name}” replaces it.` : `Style “${style.name}” deleted.`;
	await expect(page.locator('#a11y-speak-polite')).toContainText(said);
}

// The letter spacing, in px, of each element that shows a style
function spacings(root) {
	return Promise.all(['h2.typost-styled', 'p.typost-styled', 'p span.typost-styled'].map(
		(selector) => root.locator(selector).filter({ hasText: 'Replaced' }).first().evaluate((el) => el.ownerDocument.defaultView.getComputedStyle(el).letterSpacing)
	));
}

async function frontendSpacings(page, postId) {
	await addAuthCookies(page);
	await page.goto(`${BASE}/?p=${postId}&preview=true`, { waitUntil: 'load' });
	return spacings(page);
}

async function createPost(page, id) {
	const content = [
		`<!-- wp:typost/block {"content":"Replaced block","fontWeight":"","letterSpacing":100,"fontSize":"20","fontSizeUnit":"px","styleClass":"typost-ps-${id}"} -->`,
		`<div class="wp-block-typost"><h2 class="visually-hidden">Replaced block</h2><h2 class="typost-styled typost-ps-${id}" aria-hidden="true" data-style-id="${id}">Replaced block</h2></div>`,
		'<!-- /wp:typost/block -->',
		'',
		`<!-- wp:paragraph {"className":"typost-styled typost-ps-${id}"} -->`,
		`<p class="typost-styled typost-ps-${id}">Replaced paragraph</p>`,
		'<!-- /wp:paragraph -->',
		'',
		'<!-- wp:paragraph -->',
		`<p>Plain text and <span class="typost-styled" data-style-id="${id}">Replaced words</span>.</p>`,
		'<!-- /wp:paragraph -->',
	].join('\n');
	const post = await rest(page, 'POST', '/wp/v2/posts', { title: 'ZZ #203 replaced style', status: 'draft', content });
	created.push(`/wp/v2/posts/${post.id}?force=true`);
	return post.id;
}

test('The Delete dialog works with the keyboard, and Escape and Cancel delete nothing', async ({ page }) => {
	const old = await createStyle(page, 'keyboard', 100);
	await createStyle(page, 'other', 100);
	await openTab(page);
	const deletes = trackDeletes(page);
	const opener = deleteButton(page, old.id);
	const dialog = page.getByRole('dialog', { name: `Delete “${old.name}”` });
	const list = dialog.getByLabel('Replace it with');

	await opener.focus();
	await page.keyboard.press('Enter');
	await expect(dialog).toBeVisible();
	await expect(list).toBeFocused();
	await expect(list).toHaveValue('');
	// The deleted style is not a choice; "None" is the first one
	await expect(list.locator('option').first()).toHaveText('None');
	await expect(list.locator(`option[value="${old.id}"]`)).toHaveCount(0);

	// Tab goes round in the dialog, in both directions
	await page.keyboard.press('Tab');
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(dialog.getByRole('button', { name: 'Delete style' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(dialog.getByRole('button', { name: 'Delete style' })).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();

	await page.keyboard.press('Enter');
	await dialog.getByRole('button', { name: 'Cancel' }).focus();
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
	expect(deletes).toEqual([]);
});

test('Text of a deleted style shows the replacement, and the post keeps its references', async ({ page }) => {
	const old = await createStyle(page, 'old', 100);
	const next = await createStyle(page, 'new', 200);
	const third = await createStyle(page, 'third', 300);
	await createStyle(page, 'other', 400);
	const postId = await createPost(page, old.id);
	expect(await frontendSpacings(page, postId)).toEqual(['2px', '2px', '2px']);

	await deleteThroughDialog(page, old, next);
	expect(await frontendSpacings(page, postId)).toEqual(['4px', '4px', '4px']);

	await openPost(page, postId);
	await expect.poll(() => spacings(canvas(page))).toEqual(['4px', '4px', '4px']);
	const block = (index) => page.evaluate((i) => wp.data.select('core/block-editor').getBlocks()[i].clientId, index);
	const show = async (index) => {
		const id = await block(index);
		await page.evaluate((clientId) => {
			wp.data.dispatch('core/block-editor').selectBlock(clientId);
			wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block');
		}, id);
	};
	// The panels name the replacement
	await show(0);
	await expect(page.locator('[data-hook="typost_inspector_top"] .typost-ps-badge-name')).toHaveText(next.name);
	await show(1);
	await expect(page.locator('.components-panel__body').filter({ has: page.getByRole('button', { name: 'Paragraph Style', exact: true }) })).toContainText(next.name);
	expect(await page.evaluate(() => wp.data.select('core/editor').isEditedPostDirty()), 'the post is not dirty').toBe(false);

	// A save after another edit
	await page.evaluate(async () => {
		wp.data.dispatch('core/block-editor').insertBlocks(wp.blocks.createBlock('core/paragraph', { content: 'Another edit.' }));
		await wp.data.dispatch('core/editor').savePost();
	});
	const saved = (await rest(page, 'GET', `/wp/v2/posts/${postId}?context=edit`)).content.raw;
	expect(saved).toContain('Another edit.');
	expect(saved.match(new RegExp(`typost-ps-${old.id}\\b`, 'g')), 'the classes').toHaveLength(4);
	expect(saved.match(new RegExp(`data-style-id="${old.id}"`, 'g')), 'the ids').toHaveLength(2);
	expect(saved).not.toContain(`typost-ps-${next.id}`);

	// The replacement is deleted too: both follow the third style
	await deleteThroughDialog(page, next, third);
	expect(await frontendSpacings(page, postId)).toEqual(['6px', '6px', '6px']);

	// With no replacement the look goes
	await deleteThroughDialog(page, third, null, 'This style replaces styles that were deleted earlier. Text that used them will lose the look too.');
	const last = await frontendSpacings(page, postId);
	last.forEach((value) => expect(['2px', '4px', '6px']).not.toContain(value));
});
