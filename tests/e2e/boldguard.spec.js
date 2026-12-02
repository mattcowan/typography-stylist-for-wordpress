/**
 * Boldguard (#466): the weight controls warn when the font has no face for
 * the chosen weight, name the weight the page shows, and a screen reader
 * reads the warning with the control (its accessible description). The
 * Font Style controls say that a font with no italic face shows the upright
 * face, and warn when italic is chosen in a font known to have none.
 *
 * The font is a manual font that the test adds to typostData before it
 * inserts a block, so the test runs on any site: "TEMP Boldguard", Georgia,
 * with the weights 400 and 700. The editors build their font lists from
 * typostData when they render. Each test works on its own draft post, which
 * afterEach deletes. Nothing else is saved.
 *
 * The tests tagged @firefox check the CSS that Boldguard applies, as the
 * computed font-synthesis-weight and font-synthesis-style of the element
 * (Chromium 97+, Firefox 111+): the Typography Stylist block wrapper (render
 * time), a span in a core Paragraph (the printed span rule), an element
 * with only a paragraph style class (the style CSS), and the block and a
 * span in the editor canvas (the canvas rule). The frontend tests make a
 * private post and a paragraph style through REST, which afterEach deletes.
 * Each check has a control element that keeps `auto`, so a rule that
 * reached everything would fail.
 *
 * With the option off nothing is added. That is proved in PHPUnit, not here
 * (a test here would have to save the option): BlockSupportsRenderTest
 * (the wrapper), BoldguardOptionTest (the printed rule) and the shared style
 * CSS fixture's cases with boldguard false (both generators).
 */
const { test, expect } = require('@playwright/test');
const { openNewPost, editable, select, rest, deleteWithoutPage, addAuthCookies, BASE } = require('./helpers');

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

// A draft with the test font in typostData. boldguard: the value to set
// (true by default, so the editor-only tests do not depend on the site's
// saved option; PR #538 review), or null to keep what the server sent.
// Returns the value the server sent.
async function openDraft(page, boldguard = true) {
	await openNewPost(page);
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	created.push(`/wp/v2/posts/${postId}?force=true`);
	return page.evaluate(({ id, value }) => {
		const sent = window.typostData.boldguard;
		window.typostData.manualFonts = (window.typostData.manualFonts || []).concat([{
			font_id: id, name: 'TEMP Boldguard', font_family: 'Georgia', fallbacks: 'serif', available_weights: [ '400', '700' ],
		}]);
		if (value !== null) {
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

// Whether the site's Boldguard option is on, read from the Options tab
// (a GET; the test never saves the option). null when the box is not there.
async function serverBoldguard(page) {
	await addAuthCookies(page);
	const response = await page.request.get(`${ BASE }/wp-admin/options-general.php?page=typography-stylist&tab=options`);
	const box = /<input[^>]*id="typost_boldguard"[^>]*>/.exec(await response.text());
	return box ? / checked=['"]checked['"]/.test(box[0]) : null;
}

const SERVER_OFF = 'the site saved Boldguard as off; these checks need the option on (the test never saves it)';

test('the option is on by default: the editor data carries it', async ({ page }) => {
	const sent = await openDraft(page, null);
	test.skip(sent === '' || sent === false, SERVER_OFF);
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

// The Font Style help (italic). The test font says it has no italic face
// (`has_italic: false`, as PHP sends it for an uploaded kit with upright
// faces only).

const STYLE_BASE = 'Visual style only. This uses the font’s italic face and does not add emphasis. To add semantic emphasis that screen readers can announce, use the editor’s Italic button instead.';
const STYLE_GENERAL = 'While Boldguard is on, a font with no italic face shows the upright face.';
const STYLE_WARNING = 'This font has no italic face. The page shows the upright face.';
// With the warning, only the emphasis part of STYLE_BASE (which says the
// font's italic face is used)
const STYLE_EMPHASIS = 'To add semantic emphasis that screen readers can announce, use the editor’s Italic button instead.';

async function markFontUpright(page) {
	await page.evaluate((id) => {
		window.typostData.manualFonts.forEach((font) => {
			if (font.font_id === id) {
				font.has_italic = false;
			}
		});
	}, FONT_ID);
}

function sidebarFontStyle(page) {
	return page.locator('.components-panel__body').filter({ has: page.getByRole('button', { name: 'Font Style', exact: true }) }).locator('select');
}

test('the block sidebar: italic in a font with no italic face says the page shows the upright face', async ({ page }) => {
	await openDraft(page);
	await markFontUpright(page);
	const clientId = await insertBlock(page, 'typost/block', { content: 'Boldguard', fontId: FONT_ID, fontStyle: 'italic' });
	await selectBlock(page, clientId);
	await openPanel(page, 'Font Style');
	await expect(sidebarFontStyle(page)).toHaveAccessibleDescription(`${ STYLE_WARNING } ${ STYLE_EMPHASIS }`);

	// Upright: the general line only
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { fontStyle: 'normal' }), clientId);
	await expect(sidebarFontStyle(page)).toHaveAccessibleDescription(`${ STYLE_BASE } ${ STYLE_GENERAL }`);
});

test('the Quick Feature Toggles and the inline editor: the same Font Style help', async ({ page }) => {
	await openDraft(page);
	await markFontUpright(page);
	const blockId = await insertBlock(page, 'typost/block', { content: 'Boldguard', fontId: FONT_ID, fontStyle: 'italic' });
	await selectBlock(page, blockId);
	const button = page.getByRole('button', { name: 'Typography Stylist Features' });
	if (!(await button.isVisible())) {
		await page.keyboard.press('Alt+F10');
	}
	await button.click();
	const modal = page.locator('.typost-block-modal');
	await expect(modal).toBeVisible();
	// Inherit: the block's italic
	await expect(modal.getByRole('combobox', { name: 'Font Style (for selected text)' })).toHaveAccessibleDescription(`${ STYLE_WARNING } ${ STYLE_EMPHASIS }`);
	await page.keyboard.press('Escape');
	await expect(modal).toHaveCount(0);

	const paragraphId = await insertBlock(page, 'core/paragraph', {
		content: `Moonlit <span class="typost-styled" data-font-id="${FONT_ID}" data-fontstyle="italic" style="font-family: var(--font-${FONT_ID}), serif; font-style: italic">garden</span> party`,
	});
	await select(page, paragraphId, 8, 14);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const dialog = page.getByRole('dialog', { name: 'Typography Stylist', exact: true });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('combobox', { name: 'Font Style', exact: true })).toHaveAccessibleDescription(`${ STYLE_WARNING } ${ STYLE_EMPHASIS }`);
});

test('Boldguard off: the Font Style help is the sentence as before', async ({ page }) => {
	await openDraft(page, '');
	await markFontUpright(page);
	const clientId = await insertBlock(page, 'typost/block', { content: 'Boldguard', fontId: FONT_ID, fontStyle: 'italic' });
	await selectBlock(page, clientId);
	await openPanel(page, 'Font Style');
	await expect(sidebarFontStyle(page)).toHaveAccessibleDescription(STYLE_BASE);
});

// The CSS that Boldguard applies

const ON = [ 'none', 'none' ];
const OFF = [ 'auto', 'auto' ];

// [font-synthesis-weight, font-synthesis-style] of the first element that
// `locator` finds
function synthesis(locator) {
	return locator.first().evaluate((el) => {
		const style = el.ownerDocument.defaultView.getComputedStyle(el);
		return [ style.getPropertyValue('font-synthesis-weight'), style.getPropertyValue('font-synthesis-style') ];
	});
}

// A private post with a Typography Stylist block, a styled span in a core
// Paragraph, and a core Paragraph that has only a paragraph style's class,
// each next to a control element. Returns the post's link.
async function makeFrontendPost(page) {
	const style = await rest(page, 'POST', '/typost/v1/paragraph-styles', {
		name: `TEMP #466 Boldguard ${Date.now()}`,
		properties: { fontWeight: '700' },
	});
	created.push(`/typost/v1/paragraph-styles/${style.id}`);
	const content = [
		'<!-- wp:typost/block {"content":"Wrapper"} --><div class="wp-block-typost"><h2 class="bg466-block-text">Wrapper</h2></div><!-- /wp:typost/block -->',
		'<!-- wp:paragraph {"className":"bg466-span-parent"} --><p class="bg466-span-parent">Plain <span class="typost-styled bg466-span" data-features="liga" style="font-feature-settings: &quot;liga&quot; 1">styled</span> text</p><!-- /wp:paragraph -->',
		`<!-- wp:paragraph {"className":"typost-ps-${style.id}"} --><p class="typost-ps-${style.id}">Styled by class</p><!-- /wp:paragraph -->`,
		'<!-- wp:paragraph {"className":"bg466-control"} --><p class="bg466-control">Control</p><!-- /wp:paragraph -->',
	].join('\n\n');
	const post = await rest(page, 'POST', '/wp/v2/posts', { title: `TEMP #466 Boldguard ${Date.now()}`, status: 'private', content });
	created.push(`/wp/v2/posts/${post.id}?force=true`);
	return { link: post.link, styleId: style.id };
}

async function checkFrontend(page, link, styleId, expected) {
	await page.goto(link, { waitUntil: 'load' });
	// (a) the block wrapper, at render time
	expect(await synthesis(page.locator('.wp-block-typost:has(.bg466-block-text)')), 'the Typography Stylist block wrapper').toEqual(expected);
	// (b) a span in a core Paragraph, from the printed span rule; its
	// Paragraph is outside the rule
	expect(await synthesis(page.locator('.bg466-span')), 'a .typost-styled span').toEqual(expected);
	expect(await synthesis(page.locator('p.bg466-span-parent')), 'the Paragraph around the span (control)').toEqual(OFF);
	// (c) an element with only a paragraph style class, from the style CSS
	expect(await synthesis(page.locator(`p.typost-ps-${styleId}`)), 'an element with a paragraph style class').toEqual(expected);
	// Control: an unstyled Paragraph keeps the browser default
	expect(await synthesis(page.locator('p.bg466-control')), 'an unstyled Paragraph (control)').toEqual(OFF);
}

test('the frontend: the block wrapper, a styled span and a paragraph style class draw no fake bold or italic @firefox', async ({ page }) => {
	test.skip(await serverBoldguard(page) === false, SERVER_OFF);
	const { link, styleId } = await makeFrontendPost(page);
	await checkFrontend(page, link, styleId, ON);
});

test('the editor canvas: the block and a styled span draw no fake bold or italic @firefox', async ({ page }) => {
	// The canvas rule comes from the server, not from typostData
	const sent = await openDraft(page, null);
	test.skip(sent === '' || sent === false, SERVER_OFF);
	const blockId = await insertBlock(page, 'typost/block', { content: 'Boldguard' });
	const paragraphId = await insertBlock(page, 'core/paragraph', {
		content: 'Plain <span class="typost-styled" data-features="liga" style="font-feature-settings: &quot;liga&quot; 1">styled</span> text',
	});
	const canvas = page.frameLocator('iframe[name="editor-canvas"]');
	await expect.poll(() => synthesis(canvas.locator(`[data-block="${blockId}"]`)), 'the Typography Stylist block').toEqual(ON);
	await expect.poll(() => synthesis(canvas.locator(`[data-block="${paragraphId}"] .typost-styled`)), 'a .typost-styled span').toEqual(ON);
	expect(await synthesis(canvas.locator(`[data-block="${paragraphId}"]`)), 'the Paragraph around the span (control)').toEqual(OFF);
});
