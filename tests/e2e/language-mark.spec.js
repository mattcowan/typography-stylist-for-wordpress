/**
 * #612: text with core's Language format has its language in the heading
 * that screen readers read.
 *
 * The block has two copies of its text. The language was only in the styled
 * copy, which has aria-hidden="true", so screen readers read the text in the
 * language of the page. Typost::mark_up_screen_reader_copy() writes the
 * language into the screen reader copy at render time.
 *
 * Each test makes its own draft, looks at its preview, and deletes it.
 */
const { test, expect } = require('@playwright/test');
const { BASE, rest, openNewPost, canvas, deleteWithoutPage } = require('./helpers');

test.setTimeout(120000);

let created = [];

test.beforeEach(() => {
	created = [];
});

test.afterEach(async ({ playwright }) => {
	expect(await deleteWithoutPage(playwright, created.splice(0)), 'cleanup: delete what the test made').toEqual([]);
});

// Save the content, and open the preview
async function openPreview(page, content) {
	const post = await rest(page, 'POST', '/wp/v2/posts', { title: 'ZZ E2E language mark', status: 'draft', content });
	created.push(`/wp/v2/posts/${post.id}?force=true`);
	await page.goto(`${BASE}/?p=${post.id}&preview=true`);
}

// The heading that is in the accessibility tree
function readHeading(page, name) {
	return page.locator('.wp-block-typost').getByRole('heading', { name, level: 2 });
}

test('#612: a word marked with the Language format has its language in the heading that screen readers read', async ({ page }) => {
	await openNewPost(page);
	const clientId = await page.evaluate(() => {
		const block = wp.blocks.createBlock('typost/block', { content: 'Say bonjour' });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	});

	// The author marks the word with the block toolbar
	await canvas(page).locator(`[data-block="${clientId}"] [contenteditable="true"]`).first().click();
	await page.keyboard.press('End');
	await page.keyboard.press('Control+Shift+ArrowLeft');
	await page.getByRole('toolbar', { name: 'Block tools' }).getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: 'Language', exact: true }).click();
	const popover = page.locator('.block-editor-format-toolbar__language-popover');
	await popover.getByRole('textbox', { name: 'Language' }).fill('fr');
	await popover.getByRole('button', { name: 'Apply', exact: true }).click();
	const getContent = () => page.evaluate(() => wp.data.select('core/editor').getEditedPostContent());
	await expect.poll(getContent).toContain('<bdo lang="fr" dir="ltr">bonjour</bdo></h2>');

	await openPreview(page, await getContent());

	const heading = readHeading(page, 'Say bonjour');
	await expect(heading).toHaveCount(1);
	expect(await heading.innerHTML()).toBe('Say <bdo lang="fr" dir="ltr">bonjour</bdo>');
	// The template of the site can have blocks of its own
	await expect(page.locator('.wp-block-typost', { has: page.getByRole('heading', { name: 'Say bonjour' }) }).locator('.typost-styled')).toHaveText('Say bonjour');
});

test('#612: a link in a marked text keeps its language and its visible focus, over two fit-to-width lines too', async ({ page }) => {
	await openNewPost(page);
	const content = await page.evaluate(() => wp.blocks.serialize([
		wp.blocks.createBlock('typost/block', { content: '<bdo lang="fr" dir="ltr">Lire <a href="#guide">le guide</a></bdo>' }),
		wp.blocks.createBlock('typost/block', { content: '<bdo lang="fr" dir="ltr"><a href="#soldes">Grandes soldes<br>de juillet</a></bdo>', fontSize: 'fit' }),
	]));
	await openPreview(page, content);

	await expect(readHeading(page, 'Lire le guide').locator('[lang="fr"]')).toHaveText(['Lire le guide']);
	await expect(readHeading(page, 'Grandes soldes de juillet').locator('[lang="fr"]')).toHaveText(['Grandes soldes de juillet']);

	const outlined = () => page.evaluate(() => Array.from(document.querySelectorAll('.wp-block-typost .typost-styled a'))
		.filter((link) => getComputedStyle(link).outlineStyle !== 'none')
		.map((link) => link.textContent));
	await readHeading(page, 'Lire le guide').getByRole('link', { name: 'le guide' }).focus();
	expect(await outlined()).toEqual(['le guide']);
	await page.keyboard.press('Tab');
	await expect(readHeading(page, 'Grandes soldes de juillet').getByRole('link')).toBeFocused();
	expect(await outlined()).toEqual(['Grandes soldes', 'de juillet']);
});
