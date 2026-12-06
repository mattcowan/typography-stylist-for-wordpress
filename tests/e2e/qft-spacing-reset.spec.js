/**
 * The Reset button of the Letter Spacing and Line Height sliders in the
 * Typography Stylist block's Quick Feature Toggles removes the value from
 * the selected text, in the content and in the canvas.
 *
 * Before the fix the slider's own Reset (RangeControl allowReset) set the
 * control to 0 and called nothing else: the span kept its letter-spacing or
 * line-height, and the text in the canvas kept its look. Only the "Clear"
 * button under the slider removed it. The Jest test
 * (blocks/typography-stylist/__tests__/qft-spacing-reset.test.js) holds the
 * onChange wiring; this test holds the user's steps in a real editor.
 *
 * Each test works on its own draft post; afterEach deletes it without the
 * test's page, so it goes also after a time-out.
 */
const { test, expect } = require('@playwright/test');
const { openNewPost, select, canvas, deleteWithoutPage } = require('./helpers');

test.setTimeout(120000);

const TEXT = 'Hello Beautiful World';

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

// The computed value of a CSS property on the letter at `offset` in the canvas
function letterStyle(page, clientId, offset, property) {
	return canvas(page).locator(`[data-block="${clientId}"]`).first().evaluate((root, [at, prop]) => {
		const editable = root.matches('[contenteditable]') ? root : root.querySelector('[contenteditable="true"]');
		const walker = editable.ownerDocument.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
		let pos = 0;
		let node;
		while ((node = walker.nextNode())) {
			if (at < pos + node.data.length) {
				return editable.ownerDocument.defaultView.getComputedStyle(node.parentElement)[prop];
			}
			pos += node.data.length;
		}
		return null;
	}, [offset, property]);
}

// A new draft with one Typography Stylist block, `start`-`end` selected with
// the keyboard, and the Quick Feature Toggles open
async function blockWithModal(page, start, end, content = TEXT) {
	await openNewPost(page);
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	created.push(`/wp/v2/posts/${postId}?force=true`);
	const clientId = await page.evaluate((html) => {
		const block = wp.blocks.createBlock('typost/block', { content: html });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, content);
	await select(page, clientId, start, end);
	await page.getByRole('button', { name: 'Typography Stylist Features' }).click();
	const modal = page.locator('.typost-block-modal');
	await expect(modal).toBeVisible();
	return { clientId, modal };
}

for (const { name, slider, attribute, property } of [
	{ name: 'Letter Spacing', slider: 'Letter Spacing (for selected text)', attribute: 'data-letterspacing', property: 'letterSpacing' },
	{ name: 'Line Height', slider: 'Line Height (for selected text)', attribute: 'data-lineheight', property: 'lineHeight' },
]) {
	test(`${name}: the slider's Reset removes the value from the second letter of a word`, async ({ page }) => {
		// "e" in "Hello"
		const { clientId, modal } = await blockWithModal(page, 1, 2);
		const initial = await letterStyle(page, clientId, 1, property);

		const control = modal.locator('.components-base-control').filter({ has: page.getByRole('slider', { name: slider, exact: true }) });
		await control.getByRole('slider').focus();
		await page.keyboard.press('End');
		await expect.poll(() => blockContent(page, clientId)).toContain(attribute);
		expect(await letterStyle(page, clientId, 1, property)).not.toBe(initial);

		await control.getByRole('button', { name: 'Reset', exact: true }).click();

		await expect.poll(() => blockContent(page, clientId)).not.toContain(attribute);
		expect(await blockContent(page, clientId)).toBe(TEXT);
		// Back to the letter's own value before the change: the theme's
		// (Twenty Twenty-Five gives headings letter-spacing -0.1px, the test
		// site normal), not a fixed "normal"
		expect(await letterStyle(page, clientId, 1, property)).toBe(initial);
		// The debounced apply that waited must not write the value back
		await page.waitForTimeout(800);
		expect(await blockContent(page, clientId)).toBe(TEXT);
	});
}

// Letter spacing on all of "Hello", then only the "e" selected: the reset
// removes it from the "e" only. Before the #573 review fix,
// removePropertyFromSelection() removed it from the whole span.
const LS = 'class="typost-styled" data-letterspacing="100" style="letter-spacing: 0.1em"';
const SPACED = `<span ${LS}>Hello</span> Beautiful World`;
for (const how of [ 'Reset', 'Clear' ]) {
	test(`Letter Spacing on a whole word: ${how} with the second letter selected removes it from that letter only`, async ({ page }) => {
		const { clientId, modal } = await blockWithModal(page, 1, 2, SPACED);
		const spaced = await letterStyle(page, clientId, 0, 'letterSpacing');
		// A letter with no span of its own ("B")
		const plain = await letterStyle(page, clientId, 6, 'letterSpacing');
		expect(spaced).not.toBe(plain);

		const control = modal.locator('.components-base-control').filter({ has: page.getByRole('slider', { name: 'Letter Spacing (for selected text)', exact: true }) });
		// The control shows the value of the selected letter
		await expect(control.getByRole('spinbutton')).toHaveValue('100');
		if (how === 'Reset') {
			await control.getByRole('button', { name: 'Reset', exact: true }).click();
		} else {
			// "Clear" is the button right after the slider's control
			await control.locator('xpath=following-sibling::button[normalize-space()="Clear"]').click();
		}

		await expect.poll(() => blockContent(page, clientId)).toBe(`<span ${LS}>H</span>e<span ${LS}>llo</span> Beautiful World`);
		expect(await letterStyle(page, clientId, 0, 'letterSpacing')).toBe(spaced);
		expect(await letterStyle(page, clientId, 1, 'letterSpacing')).toBe(plain);
		expect(await letterStyle(page, clientId, 2, 'letterSpacing')).toBe(spaced);
		expect(await letterStyle(page, clientId, 4, 'letterSpacing')).toBe(spaced);
	});
}
