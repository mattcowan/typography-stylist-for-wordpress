/**
 * A preset, and an extension's features, on text in a paragraph style span
 * (#468). The preset is a set of changes on the span, as a single change in
 * the Typography Stylist Features dialog is (#450): its features replace
 * the span's feature list and show, and the span keeps its data-style-id
 * and the earlier change the preset does not set. An apply event with
 * features and no style id gives the same result.
 *
 * The preset is put into window.typostData in the page only: the dialog
 * reads the presets there each time it renders. The test makes its own
 * paragraph style and draft post, and afterEach deletes both.
 */
const { test, expect } = require('@playwright/test');
const { BASE, openPost, select, rest, deleteWithoutPage } = require('./helpers');

test.setTimeout(120000);

const GARDEN = [ 8, 14 ];
const PRESET = { id: 'e2e-468', name: 'E2E 468 preset', features: [ 'dlig' ] };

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

// What the canvas renders for the style span of a block
function computed(page, clientId, styleId) {
	return page.frame({ name: 'editor-canvas' }).evaluate(({ id, sid }) => {
		const el = document.querySelector(`[data-block="${id}"] [data-style-id="${sid}"]`);
		if (!el) {
			return null;
		}
		const cs = getComputedStyle(el);
		return { weight: cs.fontWeight, features: cs.fontFeatureSettings, spacing: cs.letterSpacing };
	}, { id: clientId, sid: styleId });
}

test('A preset and an extension\'s features on text in a style span show, and the span keeps its style and its earlier change (#468)', async ({ page }) => {
	const style = await rest(page, 'POST', '/typost/v1/paragraph-styles', {
		name: `TEMP #468 light ${Date.now()}`,
		properties: { fontWeight: '300', letterSpacing: 50, features: [ 'liga' ] },
	});
	created.push(`/typost/v1/paragraph-styles/${style.id}`);
	// Two style spans, each with an earlier change: weight 700
	const span = `<span data-style-id="${style.id}" data-features="liga" data-letterspacing="50" data-fontweight="700" style="font-weight: 700" class="typost-styled">garden</span>`;
	const content = [
		`<!-- wp:paragraph --><p>Moonlit ${span} party</p><!-- /wp:paragraph -->`,
		`<!-- wp:paragraph --><p>Moonlit ${span} party</p><!-- /wp:paragraph -->`,
	].join('\n\n');
	const post = await rest(page, 'POST', '/wp/v2/posts', { title: 'TEMP #468 preset on a style span', status: 'draft', content });
	created.push(`/wp/v2/posts/${post.id}?force=true`);

	await openPost(page, post.id);
	expect(await page.evaluate(() => wp.data.select('core/editor').isEditedPostDirty())).toBe(false);
	await page.evaluate((preset) => {
		window.typostData.presets = [ preset ];
	}, PRESET);
	const [ first, second ] = await page.evaluate(() => wp.data.select('core/block-editor').getBlockOrder());
	await expect.poll(async () => (await computed(page, first, style.id) || {}).weight).toBe('700');
	const before = await computed(page, first, style.id);
	expect(before.features).toMatch(/"liga"/);

	// The preset: its features replace the style's, as a declaration; the
	// weight change stays; the span keeps its style
	await select(page, first, ...GARDEN);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const modal = page.locator('.components-modal__frame');
	await expect(modal).toBeVisible();
	await modal.getByRole('button', { name: /E2E 468 preset/ }).click();
	await expect.poll(() => blockContent(page, first)).toContain('font-feature-settings: &quot;dlig&quot; 1');
	const afterPreset = await blockContent(page, first);
	expect(afterPreset).toContain(`data-style-id="${style.id}"`);
	expect(afterPreset).toContain('data-features="dlig"');
	expect(afterPreset).toContain('style="font-weight: 700; font-feature-settings: &quot;dlig&quot; 1"');
	// Only the keys the author changed are declared: the style's letter
	// spacing stays with its class, so Update Style still restyles it
	expect(afterPreset).not.toContain('letter-spacing');
	await expect.poll(async () => (await computed(page, first, style.id)).features).toBe('"dlig"');
	const shown = await computed(page, first, style.id);
	expect(shown.weight).toBe('700');
	expect(shown.spacing).toBe(before.spacing);
	await modal.getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(modal).toHaveCount(0);

	// An apply event with the same features and no style id: the same span
	await select(page, second, ...GARDEN);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	await expect(modal).toBeVisible();
	await page.evaluate((features) => {
		document.dispatchEvent(new CustomEvent('typost-apply-block-properties', { detail: { source: 'inline', properties: { features } } }));
	}, PRESET.features);
	await expect.poll(() => blockContent(page, second)).toBe(afterPreset);
	await modal.getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(modal).toHaveCount(0);

	// The frontend shows the same features
	await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
	await expect.poll(() => page.evaluate(() => !wp.data.select('core/editor').isSavingPost() && wp.data.select('core/editor').didPostSaveRequestSucceed())).toBe(true);
	await page.goto(`${BASE}/?p=${post.id}&preview=true`, { waitUntil: 'load' });
	const front = await page.evaluate((sid) => Array.from(document.querySelectorAll(`[data-style-id="${sid}"]`)).map((el) => {
		const cs = getComputedStyle(el);
		return { weight: cs.fontWeight, features: cs.fontFeatureSettings };
	}), style.id);
	expect(front).toEqual([ { weight: '700', features: '"dlig"' }, { weight: '700', features: '"dlig"' } ]);
});
