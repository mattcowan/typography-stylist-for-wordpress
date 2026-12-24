/**
 * #613: a link in a Typography Stylist block is a link for screen reader and
 * keyboard users.
 *
 * The block has two copies of its text, and the styled one has
 * aria-hidden="true". The link was only in the styled copy: screen readers
 * read plain text, and Tab went to an element that is not in the
 * accessibility tree. Typost::add_links_to_screen_reader_copy() writes the
 * link into the screen reader copy at render time, and style.css shows its
 * focus on the styled copy.
 *
 * Each test makes its own draft, looks at its preview, and deletes it. The
 * tests tagged @firefox also run in Firefox, which has its own accessibility
 * tree, focus order and scrolling.
 */
const { test, expect } = require('@playwright/test');
const { BASE, rest, openNewPost, deleteWithoutPage } = require('./helpers');

test.setTimeout(120000);

const BLOCKS = [
	['core/paragraph', { content: '<a href="#before">before</a>' }],
	['typost/block', { content: 'Read <a href="#guide">the <strong>g</strong>uide</a> or say <a href="#bonjour">bonjour</a>' }],
	['core/paragraph', { content: '<a href="#after">after</a>' }],
];

let created = [];

test.beforeEach(() => {
	created = [];
});

test.afterEach(async ({ playwright }) => {
	expect(await deleteWithoutPage(playwright, created.splice(0)), 'cleanup: delete what the test made').toEqual([]);
});

// Save the blocks as the editor writes them, and open the preview
async function openPreview(page, blocks) {
	await openNewPost(page);
	const content = await page.evaluate((list) => wp.blocks.serialize(list.map(([name, attributes]) => wp.blocks.createBlock(name, attributes))), blocks);
	const post = await rest(page, 'POST', '/wp/v2/posts', { title: 'ZZ E2E linked block', status: 'draft', content });
	created.push(`/wp/v2/posts/${post.id}?force=true`);
	await page.goto(`${BASE}/?p=${post.id}&preview=true`);
}

// The link that has the focus, and the links of the styled copy that show an
// outline
function focusState(page) {
	return page.evaluate(() => {
		const active = document.activeElement;
		return {
			href: active.getAttribute('href'),
			hidden: !!active.closest('[aria-hidden="true"]'),
			outlined: Array.from(document.querySelectorAll('.wp-block-typost .typost-styled a'))
				.filter((link) => {
					const style = getComputedStyle(link);
					return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
				})
				.map((link) => link.textContent),
		};
	});
}

test('#613: each link of the block is one Tab stop that screen readers can read, with a visible focus @firefox', async ({ page }) => {
	await openPreview(page, BLOCKS);

	// One heading, with the links in it. Playwright leaves out what is not in
	// the accessibility tree.
	const heading = page.getByRole('heading', { name: 'Read the guide or say bonjour', level: 2 });
	await expect(heading).toHaveCount(1);
	await expect(heading.getByRole('link')).toHaveText(['the guide', 'bonjour']);

	await page.getByRole('link', { name: 'before', exact: true }).focus();
	expect(await focusState(page)).toEqual({ href: '#before', hidden: false, outlined: [] });
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#guide', hidden: false, outlined: ['the guide'] });
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#bonjour', hidden: false, outlined: ['bonjour'] });
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#after', hidden: false, outlined: [] });

	// The focused link works, and so does a click on the styled one
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/#bonjour$/);
	await page.locator('.wp-block-typost .typost-styled a', { hasText: 'the guide' }).click();
	await expect(page).toHaveURL(/#guide$/);
});

test('#613: Tab scrolls to the styled link of a block that is higher than the screen @firefox', async ({ page }) => {
	// The focused link is in the hidden copy, one row at the top of the block.
	// The browser scrolled to that row, and the styled link was below the
	// screen
	const lines = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`);
	const tall = [...lines];
	tall[10] = '<a href="#tall">Line 11</a>';
	await page.setViewportSize({ width: 1100, height: 700 });
	await openPreview(page, [
		BLOCKS[0],
		['typost/block', { content: [...lines.slice(0, 3), '<a href="#short">Line 4</a>'].join('<br>'), fontSize: '96', fontSizeUnit: 'px' }],
		['typost/block', { content: tall.join('<br>'), fontSize: '96', fontSizeUnit: 'px' }],
		BLOCKS[2],
	]);

	// How far the first row of the styled link is outside the screen, in px
	const outside = (href) => page.evaluate((address) => {
		const box = document.querySelector(`.wp-block-typost .typost-styled a[href="${address}"]`).getClientRects()[0];
		return Math.max(0, Math.round(-box.top), Math.round(box.bottom - window.innerHeight));
	}, href);
	const block = await page.locator('.wp-block-typost', { has: page.locator('a[href="#tall"]') }).boundingBox();
	expect(block.height).toBeGreaterThan(700);

	await page.getByRole('link', { name: 'before', exact: true }).focus();
	for (const [key, href] of [['Tab', '#short'], ['Tab', '#tall'], ['Tab', '#after'], ['Shift+Tab', '#tall'], ['Shift+Tab', '#short']]) {
		await page.keyboard.press(key);
		expect((await focusState(page)).href).toBe(href);
		if (href !== '#after') {
			await expect.poll(() => outside(href), { message: `${key} to ${href}: the styled link is on the screen` }).toBe(0);
		}
	}
});

test('#613: a link that Bold splits is one Tab stop, and all of it shows the focus', async ({ page }) => {
	await openPreview(page, [
		BLOCKS[0],
		// What RichText saves when Bold is on "Read the gu"
		['typost/block', { content: '<strong>Read the <a href="#guide">gu</a></strong><a href="#guide">ide</a>' }],
		BLOCKS[2],
	]);

	await expect(page.getByRole('heading', { name: 'Read the guide' }).getByRole('link')).toHaveText(['guide']);
	await page.getByRole('link', { name: 'before', exact: true }).focus();
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#guide', hidden: false, outlined: ['gu', 'ide'] });
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#after', hidden: false, outlined: [] });
});

test('#613: a link over two fit-to-width lines is one Tab stop, and both lines show the focus', async ({ page }) => {
	await openPreview(page, [
		BLOCKS[0],
		['typost/block', { content: '<a href="#sale">Big summer<br>sale today</a>', fontSize: 'fit' }],
		BLOCKS[2],
	]);

	await expect(page.locator('.wp-block-typost .typost-styled .typost-line a')).toHaveText(['Big summer', 'sale today']);
	await expect(page.getByRole('heading', { name: 'Big summer sale today' }).getByRole('link')).toHaveText(['Big summer sale today']);

	await page.getByRole('link', { name: 'before', exact: true }).focus();
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#sale', hidden: false, outlined: ['Big summer', 'sale today'] });
	await page.keyboard.press('Tab');
	expect(await focusState(page)).toEqual({ href: '#after', hidden: false, outlined: [] });
});
