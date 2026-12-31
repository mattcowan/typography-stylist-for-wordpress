/**
 * #467: the edit mode of the Paragraph Style panels ("Edit Style").
 *
 * - "Edit Style" shows in the block sidebar, the Quick Feature Toggles and
 *   the inline dialog while a style is active, and not with the lock on.
 * - The banner is focused when the mode starts. The post cannot be saved or
 *   autosaved while the mode is on, so a change in a control does not
 *   change the saved post.
 * - "Save Style…" asks first and sends one request (busy while it runs);
 *   the result is spoken and focus goes to the badge. A style based on
 *   another sends only what differs from its parent. A style that "Clear
 *   All" took off the text while the request ran does not come back (#629),
 *   nor one that "Clear" took off in the inline dialog (#635).
 * - "Cancel", Escape, closing the dialog and selecting another block end
 *   the mode and put the block's attributes (or its content) back.
 *   "Clear" in the inline dialog and "Clear All" in the Quick Feature
 *   Toggles end the mode too, and the text stays clear (#635).
 * - The block sidebar and the Quick Feature Toggles of one block show the
 *   same mode; the status stays in view at the top of a scrolled dialog or
 *   sidebar.
 * - No control that has focus is behind the bar at the top of a dialog, the
 *   panel or the tips bar (#637).
 *
 * The styles are made up in the page (typostData) and the update request is
 * answered by page.route(): no style on the site changes. Each test deletes
 * its draft post. Run it with SCRIPT_DEBUG on as well: the start and end
 * events are counted.
 */
const { test, expect: baseExpect } = require('@playwright/test');
const { openNewPost, deleteDraft, canvas, select } = require('./helpers');

// The sidebar and the dialogs mount their panels after the block renders,
// which a slow test server can take more than the default 5 s for
const expect = baseExpect.configure({ timeout: 15000 });

test.setTimeout(150000);

let styleSeq = 0;

// A style that exists only in this page (client shape). With a parent, the
// properties are the resolved ones and ownProperties what the style sets.
async function fakeStyle(page, name, properties, parent) {
	styleSeq += 1;
	const id = 9467000 + styleSeq;
	await page.evaluate(({ styleId, styleName, props, parentStyle }) => {
		const style = { id: styleId, name: styleName, properties: props };
		if (parentStyle) {
			style.basedOn = parentStyle.id;
			style.ownProperties = props;
			style.properties = Object.assign({}, parentStyle.properties, props);
		}
		window.typostData.paragraphStyles = window.typostData.paragraphStyles.concat([style]);
		document.dispatchEvent(new CustomEvent('typost-paragraph-styles-updated'));
	}, { styleId: id, styleName: `ZZ #467 ${name}`, props: properties, parentStyle: parent || null });
	return { id, name: `ZZ #467 ${name}`, properties: parent ? Object.assign({}, parent.properties, properties) : properties };
}

// Answer the style update with a made-up success, after a delay that lets
// the test see the busy state (milliseconds, or a promise the test resolves).
// Records each request's properties.
async function fakeUpdates(page, delay = 600) {
	const sent = [];
	await page.route(/paragraph-styles(%2F|\/)\d+/, async (route) => {
		const request = route.request();
		const method = (request.headers()['x-http-method-override'] || request.method()).toUpperCase();
		if (method !== 'PATCH') {
			return route.continue();
		}
		const id = parseInt(decodeURIComponent(request.url()).match(/paragraph-styles\/(\d+)/)[1], 10);
		const body = request.postDataJSON() || {};
		sent.push(body.properties);
		const style = await page.evaluate((styleId) => window.typostData.paragraphStyles.find((s) => s.id === styleId), id);
		await (typeof delay === 'number' ? new Promise((resolve) => setTimeout(resolve, delay)) : delay);
		const answer = Object.assign({}, style, { properties: body.properties });
		if (style.basedOn) {
			answer.ownProperties = body.properties;
		}
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) });
	});
	return sent;
}

// Every write to the style routes (routed ones included)
function trackWrites(page) {
	const writes = [];
	page.on('request', (request) => {
		const url = decodeURIComponent(request.url());
		if (/typost\/v1\/paragraph-styles/.test(url) && request.method() !== 'GET') {
			writes.push(request.headers()['x-http-method-override'] || request.method());
		}
	});
	return writes;
}

// Count the module's start and end events
async function countModeEvents(page) {
	await page.evaluate(() => {
		window.__zz467 = { start: 0, end: 0, ends: [] };
		document.addEventListener('typost-paragraph-style-edit-mode', (e) => {
			if (e.detail.active) {
				window.__zz467.start++;
			} else {
				window.__zz467.end++;
				window.__zz467.ends.push(e.detail.reason + ':' + e.detail.restored);
			}
		});
	});
}

const modeEvents = (page) => page.evaluate(() => window.__zz467);

function locks(page) {
	return page.evaluate(() => {
		const editor = wp.data.select('core/editor');
		return { saving: editor.isPostSavingLocked(), autosaving: editor.isPostAutosavingLocked() };
	});
}

function attributesOf(page, clientId) {
	return page.evaluate((id) => {
		const attrs = wp.data.select('core/block-editor').getBlockAttributes(id);
		return JSON.parse(JSON.stringify(Object.assign({}, attrs, { content: String(attrs.content) }), Object.keys(attrs).sort()));
	}, clientId);
}

function focused(page) {
	return page.evaluate(() => String(document.activeElement ? document.activeElement.className : ''));
}

// A Typography Stylist block with the style, its attributes a copy of the
// style's values, selected, with the block sidebar open
async function insertStyledBlock(page, style, text) {
	const clientId = await page.evaluate(({ id, content, props }) => {
		const block = wp.blocks.createBlock('typost/block', Object.assign({ content, styleClass: `typost-ps-${id}` }, props));
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		wp.data.dispatch('core/block-editor').selectBlock(block.clientId);
		wp.data.dispatch('core/edit-post').openGeneralSidebar('edit-post/block');
		return block.clientId;
	}, { id: style.id, content: text, props: { fontWeight: style.properties.fontWeight || '', letterSpacing: style.properties.letterSpacing || 0 } });
	return clientId;
}

function sidebarPanel(page) {
	return page.locator('[data-hook="typost_inspector_top"] .typost-ps-panel');
}

async function setSidebarNumber(page, title, value) {
	const toggle = page.getByRole('button', { name: title, exact: true }).first();
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
		await toggle.click();
	}
	const input = page.locator('.components-panel__body').filter({ has: page.getByRole('button', { name: title, exact: true }) })
		.locator('input[type="number"]').first();
	await input.fill(String(value));
	await input.press('Tab');
}

async function openQuickFeatureToggles(page) {
	const button = page.getByRole('button', { name: 'Typography Stylist Features' });
	if (!(await button.isVisible())) {
		await page.keyboard.press('Alt+F10');
	}
	await button.click();
	const modal = page.locator('.typost-block-modal');
	await expect(modal.locator('.typost-ps-panel')).toBeVisible();
	return modal;
}

async function openInlineDialog(page) {
	const button = page.getByRole('button', { name: 'Typography Stylist Features' });
	if (!(await button.isVisible())) {
		await page.keyboard.press('Alt+F10');
	}
	await button.click();
	const dialog = page.getByRole('dialog', { name: 'Typography Stylist', exact: true });
	await expect(dialog.locator('.typost-ps-panel')).toBeVisible();
	return dialog;
}

// "Clear" at the end of the inline dialog. The site can ask first
// (Settings → Accessibility); the question is off in this page
async function clickClear(page, dialog) {
	await page.evaluate(() => {
		window.typostData.showClearConfirmation = '';
	});
	await dialog.getByRole('button', { name: 'Clear', exact: true }).click();
}

// The hook container's top, relative to the element that scrolls it, after
// that element has scrolled to its end
function stickyOffset(page, hook) {
	return page.evaluate((name) => {
		const container = document.querySelector(`[data-hook="${name}"]`);
		let scroller = container.parentElement;
		while (scroller && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) {
			scroller = scroller.parentElement;
		}
		if (!scroller) {
			return { error: 'nothing scrolls' };
		}
		scroller.scrollTop = scroller.scrollHeight;
		return {
			scrolled: scroller.scrollTop,
			top: Math.round(container.getBoundingClientRect().top - scroller.getBoundingClientRect().top),
			covered: document.elementFromPoint(container.getBoundingClientRect().left + 20, container.getBoundingClientRect().top + 10).closest(`[data-hook="${name}"]`) !== null,
		};
	}, hook);
}

// Press `key` from the dialog's first button until focus is on it again.
// Returns the number of controls in the scrolled part that had focus, and
// each one that was fully or partly behind the bar that sticks to its top:
// the panel in the edit mode, or the tips bar.
async function walkControls(page, key) {
	await page.locator('.typost-modal .typost-modal-move-button').focus();
	const behind = [];
	let stops = 0;
	for (let i = 0; i < 150; i++) {
		await page.keyboard.press(key);
		const stop = await page.evaluate(() => new Promise((resolve) => {
			// After the frame in which the dialog scrolls
			requestAnimationFrame(() => requestAnimationFrame(() => {
				const control = document.activeElement;
				const content = document.querySelector('.typost-modal .typost-modal-content');
				const rect = control.getBoundingClientRect();
				const covered = [...content.querySelectorAll('.typost-sticky-notice-wrapper, .typost-hook-point')].some((bar) => {
					// The panel is above the tips bar, so its own buttons
					// are never behind that
					if (bar.contains(control) || getComputedStyle(bar).position !== 'sticky' ||
						(control.closest('.typost-hook-point') && bar.matches('.typost-sticky-notice-wrapper'))) {
						return false;
					}
					const box = bar.getBoundingClientRect();
					return Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 0.5;
				});
				resolve({
					first: control.matches('.typost-modal-move-button'),
					inside: content.contains(control),
					covered,
					name: `${control.tagName} ${control.getAttribute('aria-label') || control.id || control.textContent}`,
				});
			}));
		}));
		if (stop.first) {
			return { stops, behind };
		}
		if (stop.inside) {
			stops += 1;
			if (stop.covered) {
				behind.push(stop.name);
			}
		}
	}
	throw new Error(`${key} did not come back to the first button`);
}

async function expectNoControlBehindTheBar(page) {
	for (const key of ['Tab', 'Shift+Tab']) {
		const walk = await walkControls(page, key);
		expect(walk.stops, `${key}: controls that had focus`).toBeGreaterThan(15);
		expect(walk.behind, `${key}: controls behind the bar`).toEqual([]);
	}
}

// Drag the dialog's bottom edge until the dialog has this height
async function resizeDialog(page, dialog, height) {
	const box = await dialog.boundingBox();
	const edge = await page.locator('.typost-modal .typost-resize-handle-s').boundingBox();
	const x = edge.x + edge.width / 2;
	const y = edge.y + edge.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x, y + height - box.height, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => Math.round((await dialog.boundingBox()).height)).toBe(height);
}

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
	await deleteDraft(page);
});

test('Block sidebar: Edit Style starts the mode; a change does not reach the saved post; Cancel puts the block back @firefox', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const writes = trackWrites(page);
	const style = await fakeStyle(page, 'sidebar', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Pull quote in the sidebar');
	const panel = sidebarPanel(page);
	await expect(panel.locator('.typost-ps-badge-name')).toHaveText(style.name);
	await expect(panel.getByRole('button', { name: 'Update Style…' })).toHaveCount(0);
	await expect(panel.locator('.typost-ps-help')).toHaveCount(0);
	const before = await attributesOf(page, clientId);
	const savedBefore = await page.evaluate(() => wp.data.select('core/editor').getCurrentPost().content);

	await panel.getByRole('button', { name: 'Edit Style' }).click();
	const banner = panel.locator('.typost-ps-edit-banner');
	await expect(banner).toHaveText(`Editing the style “${style.name}”. Changes apply to all pages when you save.`);
	await expect.poll(() => focused(page)).toContain('typost-ps-edit-banner');
	expect(await locks(page)).toEqual({ saving: true, autosaving: true });
	await expect(panel.getByRole('button', { name: 'Detach Style' })).toHaveCount(0);
	await expect(panel.getByRole('button', { name: 'Save as New Style…' })).toHaveCount(0);

	await setSidebarNumber(page, 'Letter Spacing', 60);
	await expect(panel.locator('.typost-ps-status')).toHaveText('This block is different from the style.');
	// Ctrl+S does nothing while the mode is on
	await page.keyboard.press('ControlOrMeta+s');
	await page.waitForTimeout(800);
	expect(await page.evaluate(() => wp.data.select('core/editor').isSavingPost())).toBe(false);
	expect(await page.evaluate(() => wp.data.select('core/editor').getCurrentPost().content)).toBe(savedBefore);

	// The block sidebar does not pin the panel: its own tab bar is sticky
	// there, and the container holds other extensions' panels too
	expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-hook="typost_inspector_top"]')).position)).toBe('static');

	await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(panel.getByRole('button', { name: 'Edit Style' })).toBeVisible();
	await expect.poll(() => focused(page)).toContain('typost-ps-edit-btn');
	expect(await attributesOf(page, clientId)).toEqual(before);
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });
	expect(writes).toEqual([]);
	expect(await modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['cancel:true'] });
});

test('Block sidebar: Save Style… asks, sends one request with a busy state, speaks the result and focuses the badge @firefox', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const writes = trackWrites(page);
	const sent = await fakeUpdates(page);
	const style = await fakeStyle(page, 'save', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Pull quote to save');
	const panel = sidebarPanel(page);
	await panel.getByRole('button', { name: 'Edit Style' }).click();
	await setSidebarNumber(page, 'Letter Spacing', 60);
	await expect(panel.locator('.typost-ps-status')).toHaveText('This block is different from the style.');

	await panel.getByRole('button', { name: 'Save Style…' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');
	await page.keyboard.press('Enter');
	await expect.poll(() => focused(page)).toContain('typost-ps-update-btn');
	expect(writes).toEqual([]);

	await panel.getByRole('button', { name: 'Save Style…' }).click();
	const yes = panel.getByRole('button', { name: 'Yes, Update Style' });
	await yes.click();
	await expect(yes).toHaveAttribute('aria-disabled', 'true');
	const result = `“${style.name}” is updated. All text that uses this style changed.`;
	await expect(panel.locator('.typost-ps-status')).toHaveText(result);
	await expect.poll(() => page.evaluate(() => document.getElementById('a11y-speak-polite').textContent)).toContain(result);
	await expect.poll(() => focused(page)).toContain('typost-ps-badge');
	expect(writes).toHaveLength(1);
	expect(sent[0].letterSpacing).toBe(60);
	await expect(panel.locator('.typost-ps-edit-banner')).toHaveCount(0);
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });
	expect(await modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['saved:false'] });
	// The block follows the style again: the saved setting is no override
	await expect.poll(async () => (await attributesOf(page, clientId)).overrideKeys || []).toEqual([]);
});

test('A style based on another saves only what differs from its parent', async ({ page }) => {
	await openNewPost(page);
	const sent = await fakeUpdates(page);
	const parent = await fakeStyle(page, 'parent', { fontWeight: '300', letterSpacing: 20 });
	const child = await fakeStyle(page, 'child', { letterSpacing: 40 }, parent);
	await insertStyledBlock(page, child, 'Child style block');
	const panel = sidebarPanel(page);
	await panel.getByRole('button', { name: 'Edit Style' }).click();
	await setSidebarNumber(page, 'Line Height', 2);
	await panel.getByRole('button', { name: 'Save Style…' }).click();
	await panel.getByRole('button', { name: 'Yes, Update Style' }).click();
	await expect.poll(() => sent.length).toBe(1);
	expect(sent[0]).toEqual({ letterSpacing: 40, lineHeight: 2 });
});

test('Block sidebar: Escape on the Save Style… confirmation closes only the confirmation @firefox', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const writes = trackWrites(page);
	const style = await fakeStyle(page, 'confirm escape', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Confirmation escape block');
	const panel = sidebarPanel(page);
	await panel.getByRole('button', { name: 'Edit Style' }).click();
	await setSidebarNumber(page, 'Letter Spacing', 60);
	await expect.poll(async () => (await attributesOf(page, clientId)).letterSpacing).toBe(60);
	await panel.getByRole('button', { name: 'Save Style…' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');

	await page.keyboard.press('Escape');
	await expect(panel.locator('.typost-ps-confirm')).toHaveCount(0);
	await expect.poll(() => focused(page)).toContain('typost-ps-update-btn');
	await expect(panel.locator('.typost-ps-edit-banner')).toBeVisible();
	expect((await attributesOf(page, clientId)).letterSpacing).toBe(60);
	expect(await locks(page)).toEqual({ saving: true, autosaving: true });
	expect(await modeEvents(page)).toEqual({ start: 1, end: 0, ends: [] });
	expect(writes).toEqual([]);

	// A second Escape, now on "Save Style…", ends the mode as before
	await page.keyboard.press('Escape');
	await expect(panel.getByRole('button', { name: 'Edit Style' })).toBeVisible();
	expect(await modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['escape:true'] });
});

test('Block sidebar: Escape while the save request runs changes nothing, and the save completes', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const writes = trackWrites(page);
	const sent = await fakeUpdates(page, 3000);
	const style = await fakeStyle(page, 'busy escape', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Busy escape block');
	const panel = sidebarPanel(page);
	await panel.getByRole('button', { name: 'Edit Style' }).click();
	await setSidebarNumber(page, 'Letter Spacing', 70);
	await panel.getByRole('button', { name: 'Save Style…' }).click();
	// The confirmation moves focus to "Cancel" with a timer, which can run
	// after the next step on a busy computer (#624)
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');
	const yes = panel.getByRole('button', { name: 'Yes, Update Style' });
	await yes.click();
	await expect(yes).toHaveAttribute('aria-disabled', 'true');
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-yes');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await expect(yes).toHaveAttribute('aria-disabled', 'true');
	expect(await modeEvents(page)).toEqual({ start: 1, end: 0, ends: [] });

	await expect(panel.locator('.typost-ps-status')).toHaveText(`“${style.name}” is updated. All text that uses this style changed.`, { timeout: 15000 });
	expect(writes).toHaveLength(1);
	expect(sent[0].letterSpacing).toBe(70);
	expect(await modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['saved:false'] });
	expect((await attributesOf(page, clientId)).letterSpacing).toBe(70);
});

test('Quick Feature Toggles: Escape on the confirmation closes only it; a second Escape closes the dialog and ends the mode @firefox', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const style = await fakeStyle(page, 'qft confirm', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Quick toggles confirmation');
	const before = await attributesOf(page, clientId);
	await canvas(page).locator(`[data-block="${clientId}"]`).click();
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { lineHeight: 2.2, overrideKeys: ['lineHeight'] }), clientId);
	await modal.getByRole('button', { name: 'Save Style…' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');

	await page.keyboard.press('Escape');
	await expect(modal.locator('.typost-ps-confirm')).toHaveCount(0);
	await expect(modal).toBeVisible();
	await expect(modal.locator('.typost-ps-edit-banner')).toBeVisible();
	await expect.poll(() => focused(page)).toContain('typost-ps-update-btn');
	expect(await modeEvents(page)).toEqual({ start: 1, end: 0, ends: [] });

	await page.keyboard.press('Escape');
	await expect(modal).toHaveCount(0);
	await expect.poll(() => modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['closed:true'] });
	expect(await attributesOf(page, clientId)).toEqual(before);
});

test('Inline dialog: Escape on the confirmation closes only it; a second Escape closes the dialog and ends the mode', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const style = await fakeStyle(page, 'inline confirm', { fontWeight: '300' });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const before = await attributesOf(page, clientId);
	const dialog = await openInlineDialog(page);
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	await dialog.getByRole('button', { name: 'Save Style…' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');

	await page.keyboard.press('Escape');
	await expect(dialog.locator('.typost-ps-confirm')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect.poll(() => focused(page)).toContain('typost-ps-update-btn');
	expect((await attributesOf(page, clientId)).content).toContain('uppercase');
	expect(await modeEvents(page)).toEqual({ start: 1, end: 0, ends: [] });

	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect.poll(() => modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['closed:true'] });
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toBe(before.content);
});

test('Block sidebar: Escape and selecting another block end the mode and put the block back', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const style = await fakeStyle(page, 'escape', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Escape block');
	const before = await attributesOf(page, clientId);
	const panel = sidebarPanel(page);

	await panel.getByRole('button', { name: 'Edit Style' }).click();
	await setSidebarNumber(page, 'Letter Spacing', 70);
	await expect.poll(async () => (await attributesOf(page, clientId)).letterSpacing).toBe(70);
	await panel.locator('.typost-ps-update-btn').focus();
	await page.keyboard.press('Escape');
	await expect(panel.getByRole('button', { name: 'Edit Style' })).toBeVisible();
	await expect.poll(() => focused(page)).toContain('typost-ps-edit-btn');
	expect(await attributesOf(page, clientId)).toEqual(before);

	await panel.getByRole('button', { name: 'Edit Style' }).click();
	await setSidebarNumber(page, 'Letter Spacing', 80);
	await expect.poll(async () => (await attributesOf(page, clientId)).letterSpacing).toBe(80);
	await page.evaluate(() => {
		const other = wp.blocks.createBlock('core/paragraph', { content: 'Another block' });
		wp.data.dispatch('core/block-editor').insertBlocks(other);
		wp.data.dispatch('core/block-editor').selectBlock(other.clientId);
	});
	await expect.poll(() => modeEvents(page)).toEqual({ start: 2, end: 2, ends: ['escape:true', 'deselected:true'] });
	expect(await attributesOf(page, clientId)).toEqual(before);
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });
});

test('Quick Feature Toggles: one mode with the sidebar; Escape closes the dialog and puts the block back @firefox', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const style = await fakeStyle(page, 'qft', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Quick toggles block');
	const before = await attributesOf(page, clientId);
	await canvas(page).locator(`[data-block="${clientId}"]`).click();
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	await expect(modal.locator('.typost-ps-edit-banner')).toBeVisible();
	await expect.poll(() => focused(page)).toContain('typost-ps-edit-banner');
	// The sidebar shows the same mode
	await expect(sidebarPanel(page).locator('.typost-ps-edit-banner')).toBeVisible();
	await expect(sidebarPanel(page).getByRole('button', { name: 'Edit Style' })).toHaveCount(0);

	// A change of the block while the mode is on
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { lineHeight: 2.2, overrideKeys: ['lineHeight'] }), clientId);
	await expect(modal.locator('.typost-ps-status')).toHaveText('This block is different from the style.');

	// The status stays in view at the top of the scrolled dialog, above the tips bar
	const sticky = await stickyOffset(page, 'typost_qft_modal_top');
	expect(sticky.scrolled).toBeGreaterThan(0);
	expect(Math.abs(sticky.top)).toBeLessThanOrEqual(1);
	expect(sticky.covered).toBe(true);

	await page.keyboard.press('Escape');
	await expect(modal).toHaveCount(0);
	await expect.poll(() => modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['closed:true'] });
	expect(await attributesOf(page, clientId)).toEqual(before);
	await expect(sidebarPanel(page).getByRole('button', { name: 'Edit Style' })).toBeVisible();
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });
});

test('Quick Feature Toggles with text selected: the text changes in the mode; Cancel puts the content back', async ({ page }) => {
	await openNewPost(page);
	const style = await fakeStyle(page, 'qft text', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('typost/block', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const before = await attributesOf(page, clientId);
	const modal = await openQuickFeatureToggles(page);
	await expect(modal.locator('.typost-ps-badge-name')).toHaveText(style.name);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	await modal.getByLabel('Case (for selected text)').selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	await expect(modal.locator('.typost-ps-status')).toHaveText('This text is different from the style.');
	await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(modal.getByRole('button', { name: 'Edit Style' })).toBeVisible();
	expect(await attributesOf(page, clientId)).toEqual(before);
	// The control shows the restored text
	await expect(modal.getByLabel('Case (for selected text)')).toHaveValue('');

	// A change that still waits for its debounce (400 ms) when the mode ends
	// is dropped: it does not land after the restore
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	const spacing = modal.getByRole('spinbutton', { name: 'Letter Spacing (for selected text)' });
	await spacing.fill('90');
	// Cancel in the same task as the change, before its debounce
	await page.evaluate(() => document.querySelector('.typost-block-modal .typost-ps-edit-cancel').click());
	await page.waitForTimeout(1200);
	expect(await attributesOf(page, clientId)).toEqual(before);
});

test('Quick Feature Toggles with text selected: a style that the author clears while the save runs does not come back', async ({ page }) => {
	await openNewPost(page);
	let release;
	const sent = await fakeUpdates(page, new Promise((resolve) => {
		release = resolve;
	}));
	const style = await fakeStyle(page, 'qft clear', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('typost/block', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	const category = modal.locator('.typost-feature-category-panel').first();
	await category.getByRole('button').first().click();
	await category.getByRole('checkbox').first().click();
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('data-features');
	await modal.getByRole('button', { name: 'Save Style…' }).click();
	await modal.getByRole('button', { name: 'Yes, Update Style' }).click();
	await expect.poll(() => sent.length).toBe(1);

	// "Clear All" beside the active features takes the span off the text. With
	// the keyboard: every position that a Playwright click scrolls to can put
	// the button below the sticky panel or on the dialog's resize edge
	await modal.getByRole('button', { name: 'Clear All', exact: true }).press('Enter');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	release();
	await expect(modal.getByRole('button', { name: 'Yes, Update Style' })).toHaveCount(0);
	// An apply writes the content a moment after the save ends
	await page.waitForTimeout(800);
	expect((await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	expect(sent[0].features).toHaveLength(1);
});

// The same rule as "Clear" in the inline dialog: the close of the dialog put
// the look back, as if the author had only canceled the style edit
test('Quick Feature Toggles with text selected: Clear All ends the mode, and the text stays clear when the dialog closes (#635)', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const style = await fakeStyle(page, 'qft clear mode', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('typost/block', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	const category = modal.locator('.typost-feature-category-panel').first();
	await category.getByRole('button').first().click();
	await category.getByRole('checkbox').first().click();
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('data-features');
	expect(await locks(page)).toEqual({ saving: true, autosaving: true });

	// With the keyboard, as in the test above
	await modal.getByRole('button', { name: 'Clear All', exact: true }).press('Enter');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	await expect.poll(() => modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['style-changed:false'] });
	await expect(modal.locator('.typost-ps-badge-name, .typost-ps-edit-banner')).toHaveCount(0);
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });

	await modal.getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(modal).toHaveCount(0);
	// A restore comes in the task after the close
	await page.waitForTimeout(500);
	expect((await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	expect((await modeEvents(page)).end).toBe(1);
});

test('Inline dialog: Edit Style, Cancel puts the text back; Save Style… sends one request; Escape closes and puts it back @firefox', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const writes = trackWrites(page);
	const sent = await fakeUpdates(page);
	const style = await fakeStyle(page, 'inline', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const before = await attributesOf(page, clientId);
	let dialog = await openInlineDialog(page);
	await expect(dialog.locator('.typost-ps-badge-name')).toHaveText(style.name);
	await expect(dialog.getByRole('button', { name: 'Browse styles…' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-edit-banner');
	await expect(dialog.getByRole('button', { name: 'Browse styles…' })).toHaveCount(0);
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	await expect(dialog.locator('.typost-ps-status')).toHaveText('This text is different from the style.');

	// Cancel: the text goes back, the dialog stays, its control shows the text again
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-edit-btn');
	expect(await attributesOf(page, clientId)).toEqual(before);
	await expect(dialog.getByLabel('Case', { exact: true })).toHaveValue('');
	expect(writes).toEqual([]);

	// Save Style…: one request, the result
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect(dialog.locator('.typost-ps-status')).toHaveText('This text is different from the style.');
	await dialog.getByRole('button', { name: 'Save Style…' }).click();
	await dialog.getByRole('button', { name: 'Yes, Update Style' }).click();
	await expect(dialog.locator('.typost-ps-status')).toHaveText(`“${style.name}” is updated. All text that uses this style changed.`);
	expect(writes).toHaveLength(1);
	expect(sent[0].textCase).toBe('uppercase');

	// Escape closes the dialog and puts the text back
	const saved = await attributesOf(page, clientId);
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('lowercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('lowercase');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toBe(saved.content);
	expect(await modeEvents(page)).toEqual({ start: 3, end: 3, ends: ['cancel:true', 'saved:false', 'closed:true'] });
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });
	dialog = null;
});

// "Clear" is the author's later action. The mode stayed on, with its banner
// and the locked post, and the close of the dialog put the style back
test('Inline dialog: Clear ends the mode, and the text stays clear when the dialog closes (#635)', async ({ page }) => {
	await openNewPost(page);
	await countModeEvents(page);
	const writes = trackWrites(page);
	const style = await fakeStyle(page, 'inline clear', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const dialog = await openInlineDialog(page);
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	expect(await locks(page)).toEqual({ saving: true, autosaving: true });

	await clickClear(page, dialog);
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	await expect(dialog.locator('.typost-ps-badge-name, .typost-ps-edit-banner')).toHaveCount(0);
	await expect.poll(() => modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['style-changed:false'] });
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });

	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	// A restore comes in the task after the close
	await page.waitForTimeout(500);
	expect((await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	expect((await modeEvents(page)).end).toBe(1);
	expect(writes).toEqual([]);
});

test('Inline dialog: a style that the author clears while the save runs does not come back (#635)', async ({ page }) => {
	await openNewPost(page);
	let release;
	const sent = await fakeUpdates(page, new Promise((resolve) => {
		release = resolve;
	}));
	const style = await fakeStyle(page, 'inline clear in save', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const dialog = await openInlineDialog(page);
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	await dialog.getByRole('button', { name: 'Save Style…' }).click();
	await dialog.getByRole('button', { name: 'Yes, Update Style' }).click();
	await expect.poll(() => sent.length).toBe(1);

	await clickClear(page, dialog);
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	release();
	// The style is saved in the page's list; an apply writes the content a
	// moment after that
	await expect.poll(() => page.evaluate((id) => window.typostData.paragraphStyles.find((s) => s.id === id).properties.textCase, style.id)).toBe('uppercase');
	await page.waitForTimeout(800);
	expect((await attributesOf(page, clientId)).content).toBe('Lead styled words tail');
	await expect(dialog.locator('.typost-ps-badge-name')).toHaveCount(0);
	expect(await locks(page)).toEqual({ saving: false, autosaving: false });
});

test('Inline dialog: the status stays in view; a second dialog that closes it ends the mode and puts the text back', async ({ page }) => {
	// A short window, so the dialog's content scrolls
	await page.setViewportSize({ width: 1280, height: 560 });
	await openNewPost(page);
	await countModeEvents(page);
	const style = await fakeStyle(page, 'glyphs', { fontWeight: '300' });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const before = await attributesOf(page, clientId);
	const dialog = await openInlineDialog(page);
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	// The status stays in view at the top of the scrolled dialog
	const sticky = await stickyOffset(page, 'typost_inline_modal_top');
	expect(sticky.scrolled).toBeGreaterThan(0);
	expect(Math.abs(sticky.top)).toBeLessThanOrEqual(1);
	expect(sticky.covered).toBe(true);
	// A second Modal, as the style browser and the Glyphs panel open one
	await page.evaluate(() => {
		const root = document.createElement('div');
		document.body.appendChild(root);
		window.__zz467second = root;
		const element = wp.element.createElement(wp.components.Modal, { title: 'ZZ 467 second dialog', onRequestClose: () => {} }, 'x');
		if (wp.element.createRoot) {
			wp.element.createRoot(root).render(element);
		} else {
			wp.element.render(element, root);
		}
	});
	await expect(dialog).toHaveCount(0);
	await expect.poll(() => modeEvents(page)).toEqual({ start: 1, end: 1, ends: ['closed:true'] });
	expect(await attributesOf(page, clientId)).toEqual(before);
	await page.evaluate(() => window.__zz467second.remove());
});

test('Inline dialog: no Convert to Typography Stylist Block while the mode is on @firefox', async ({ page }) => {
	await openNewPost(page);
	const style = await fakeStyle(page, 'convert', { fontWeight: '300' });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const dialog = await openInlineDialog(page);
	const convert = dialog.getByRole('button', { name: 'Convert to Typography Stylist Block' });
	await expect(convert).toBeVisible();

	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect.poll(async () => (await attributesOf(page, clientId)).content).toContain('uppercase');
	// Convert would carry the staged values into a new block, and the mode
	// would end with nothing to put back
	await expect(convert).toHaveCount(0);
	await expect(dialog.locator('.typost-convert-blocked')).toHaveText('You can convert the block when you have saved or canceled the style edit.');

	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(convert).toBeVisible();
	await expect(dialog.locator('.typost-convert-blocked')).toHaveCount(0);
});

test('Quick Feature Toggles: Tab and Shift+Tab leave no focused control behind the panel @firefox', async ({ page }) => {
	// Firefox takes about a minute for the four walks
	test.setTimeout(300000);
	await openNewPost(page);
	const style = await fakeStyle(page, 'qft focus', { fontWeight: '300', letterSpacing: 20 });
	const clientId = await insertStyledBlock(page, style, 'Quick toggles focus');
	await canvas(page).locator(`[data-block="${clientId}"]`).click();
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	await page.evaluate((id) => wp.data.dispatch('core/block-editor').updateBlockAttributes(id, { lineHeight: 2.2, overrideKeys: ['lineHeight'] }), clientId);
	await expect(modal.locator('.typost-ps-status')).toHaveText('This block is different from the style.');
	await expectNoControlBehindTheBar(page);

	// The confirmation makes the panel higher
	const hook = modal.locator('[data-hook="typost_qft_modal_top"]');
	const height = (await hook.boundingBox()).height;
	await modal.getByRole('button', { name: 'Save Style…' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');
	expect((await hook.boundingBox()).height).toBeGreaterThan(height);
	await expectNoControlBehindTheBar(page);
});

test('Inline dialog: Tab and Shift+Tab leave no focused control behind the panel @firefox', async ({ page }) => {
	test.setTimeout(300000);
	await openNewPost(page);
	const style = await fakeStyle(page, 'inline focus', { fontWeight: '300' });
	const clientId = await page.evaluate((id) => {
		const block = wp.blocks.createBlock('core/paragraph', { content: `Lead <span class="typost-styled" data-style-id="${id}">styled words</span> tail` });
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, style.id);
	await select(page, clientId, 5, 17);
	const dialog = await openInlineDialog(page);
	await dialog.getByRole('button', { name: 'Edit Style' }).click();
	await dialog.getByLabel('Case', { exact: true }).selectOption('uppercase');
	await expect(dialog.locator('.typost-ps-status')).toHaveText('This text is different from the style.');
	await expectNoControlBehindTheBar(page);
	await dialog.getByRole('button', { name: 'Save Style…' }).click();
	await expect.poll(() => focused(page)).toContain('typost-ps-confirm-cancel');
	await expectNoControlBehindTheBar(page);
});

test('Quick Feature Toggles: the tips bar hides no focused control; without a bar the dialog has no scroll padding', async ({ page }) => {
	await openNewPost(page);
	const style = await fakeStyle(page, 'tips', { fontWeight: '300' });
	const clientId = await insertStyledBlock(page, style, 'Tips bar');
	await canvas(page).locator(`[data-block="${clientId}"]`).click();
	const modal = await openQuickFeatureToggles(page);
	await expect(modal.locator('.typost-sticky-notice-wrapper')).toBeVisible();
	await expectNoControlBehindTheBar(page);

	const inlineStyles = () => modal.evaluate((frame) => [
		frame.querySelector('.typost-modal-content').style.scrollPaddingTop,
		frame.querySelector('.typost-hook-point').style.position,
	]);
	await modal.getByRole('button', { name: 'Dismiss tip' }).press('Enter');
	await expect.poll(inlineStyles).toEqual(['', '']);
	await modal.getByRole('button', { name: 'Edit Style' }).press('Enter');
	await expect.poll(async () => parseInt((await inlineStyles())[0], 10)).toBeGreaterThan(0);
	await modal.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
	await expect.poll(inlineStyles).toEqual(['', '']);
});

test('Quick Feature Toggles in a small dialog: the panel scrolls with the controls, and sticks again when there is room', async ({ page }) => {
	await openNewPost(page);
	const style = await fakeStyle(page, 'small', { fontWeight: '300' });
	const clientId = await insertStyledBlock(page, style, 'Small dialog');
	await canvas(page).locator(`[data-block="${clientId}"]`).click();
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	const position = () => modal.locator('[data-hook="typost_qft_modal_top"]').evaluate((hook) => getComputedStyle(hook).position);
	await expect.poll(position).toBe('sticky');

	// 200 px, the smallest: the panel is higher than the part that scrolls
	await resizeDialog(page, modal, 200);
	await expect.poll(position).toBe('static');
	await expectNoControlBehindTheBar(page);
	// The last control is in view, and not only a part of it
	await modal.getByRole('button', { name: 'Close', exact: true }).focus();
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.press('Shift+Tab');
	await expect.poll(() => page.evaluate(() => {
		const control = document.activeElement.getBoundingClientRect();
		const area = document.querySelector('.typost-modal .typost-modal-content').getBoundingClientRect();
		return control.height > 0 && control.top >= area.top - 0.5 && control.bottom <= area.bottom + 0.5;
	})).toBe(true);

	await resizeDialog(page, modal, 600);
	await expect.poll(position).toBe('sticky');
});

test('Quick Feature Toggles: a mouse click on a control that is partly behind the panel does not scroll the dialog', async ({ page }) => {
	// Core scrolls a section that opens into view, smoothly. That scroll was
	// still running when the test measured the control
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openNewPost(page);
	const style = await fakeStyle(page, 'mouse', { fontWeight: '300' });
	const clientId = await insertStyledBlock(page, style, 'Mouse click');
	await canvas(page).locator(`[data-block="${clientId}"]`).click();
	const modal = await openQuickFeatureToggles(page);
	await modal.getByRole('button', { name: 'Edit Style' }).click();
	const category = modal.locator('.typost-feature-category-panel').first();
	await category.getByRole('button').first().click();
	await expect(category.getByRole('checkbox').first()).toBeVisible();
	// A key turns the padding on again after the clicks above
	await page.keyboard.press('Shift');
	const content = modal.locator('.typost-modal-content');
	await expect.poll(() => content.evaluate((el) => parseInt(el.style.scrollPaddingTop, 10))).toBeGreaterThan(0);

	// Only the lower edge of the label and its checkbox shows below the panel
	const at = await category.getByRole('checkbox').first().evaluate(async (checkbox) => {
		const label = checkbox.closest('label');
		const scroller = checkbox.closest('.typost-modal-content');
		const panel = scroller.querySelector('[data-hook="typost_qft_modal_top"]');
		// The label's place has to be the same for 10 frames
		const still = async () => {
			for (let same = 0, last = null; same < 10;) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
				const now = label.getBoundingClientRect().top;
				same = now === last ? same + 1 : 0;
				last = now;
			}
		};
		await still();
		scroller.scrollTop += label.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom - 7;
		await still();
		const rect = label.getBoundingClientRect();
		return { x: rect.left + 40, y: rect.bottom - 3, top: checkbox.getBoundingClientRect().top };
	});
	await page.mouse.click(at.x, at.y);
	await expect(category.getByRole('checkbox').first()).toBeChecked();
	await expect(category.getByRole('checkbox').first()).toBeFocused();
	// The status line makes the panel higher, and the browser scrolls by the
	// same amount: the control stays at its place on the screen
	await expect(modal.locator('.typost-ps-status')).toBeVisible();
	await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	const top = await category.getByRole('checkbox').first().evaluate((checkbox) => checkbox.getBoundingClientRect().top);
	expect(Math.abs(top - at.top)).toBeLessThan(2);
});

test('With the lock on, no panel offers Edit Style', async ({ page }) => {
	await openNewPost(page);
	const style = await fakeStyle(page, 'lock', { fontWeight: '300' });
	await page.evaluate(() => {
		window.typostData.paragraphStylesOptions.styleChangesLocked = true;
	});
	await insertStyledBlock(page, style, 'Locked block');
	const panel = sidebarPanel(page);
	await expect(panel.locator('.typost-ps-badge-name')).toHaveText(style.name);
	await expect(panel.getByRole('button', { name: 'Edit Style' })).toHaveCount(0);
	await expect(panel.getByRole('button', { name: 'Save Style…' })).toHaveCount(0);
	await expect(panel.getByRole('button', { name: 'Detach Style' })).toBeVisible();
});
