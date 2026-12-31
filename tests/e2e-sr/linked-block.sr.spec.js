/**
 * NVDA journey for #613 and #612: links and language marks in a Typography
 * Stylist block, on the frontend (Firefox).
 *
 * Tab goes from a link before the blocks to a link after them. NVDA must
 * announce each link of a block as a link, one time and with all its text,
 * and Enter must follow it. Then browse mode reads the headings: a marked
 * word must be one word.
 *
 * NVDA's speech log has the words and not the voice, so the change of the
 * voice for a marked word is a check by ear.
 */
const { nvdaTest: test } = require('@guidepup/playwright');
const { expect } = require('@playwright/test');
const h = require('./helpers');

test.use({ nvdaStartOptions: { capture: true } });

const TITLE = 'ZZ NVDA linked block';
const FRENCH = '<bdo lang="fr" dir="ltr">';
const BLOCKS = [
	['core/paragraph', { content: '<a href="#before">before</a>' }],
	['typost/block', { content: 'Read <a href="#moon">the <strong>m</strong>oon</a> or say <a href="#hello">hello</a>' }],
	// Bold ends inside the link, so the editor saves the link in two parts
	['typost/block', { content: '<strong>See the <a href="#garden">gar</a></strong><a href="#garden">den</a>' }],
	['typost/block', { content: 'Say <span class="typost-styled">' + FRENCH + 'b</bdo></span>' + FRENCH + 'onjour</bdo> to all' }],
	['core/paragraph', { content: '<a href="#after">after</a>' }],
];

test.describe('Links and language marks in a block, with NVDA (#613, #612)', () => {
	let postId = 0;

	test.afterEach(async ({ page }) => {
		if (postId) {
			await page.goto('/wp-admin/post-new.php');
			await page.waitForFunction(() => window.wp && wp.apiFetch);
			await page.evaluate((id) => wp.apiFetch({ path: `/wp/v2/posts/${id}?force=true`, method: 'DELETE' }), postId);
			await h.deleteCurrentPost(page);
		}
	});

	test('Tab, Enter and the headings', async ({ page, nvda }) => {
		await h.openNewPost(page);
		postId = await page.evaluate(async ({ title, list }) => {
			const content = wp.blocks.serialize(list.map(([name, attributes]) => wp.blocks.createBlock(name, attributes)));
			return (await wp.apiFetch({ path: '/wp/v2/posts', method: 'POST', data: { title, content, status: 'draft' } })).id;
		}, { title: TITLE, list: BLOCKS });
		await h.deleteCurrentPost(page);
		await page.goto(`/?p=${postId}&preview=true`);
		await page.waitForLoadState('load');
		const focusTitles = await h.focusBrowser(page, nvda, /ZZ NVDA linked block.*Nightly\s*$/i);

		const press = async (key) => {
			await nvda.press(key);
			await h.delay(900);
			const focus = await page.evaluate(() => ({
				href: document.activeElement.getAttribute('href'),
				hidden: !!document.activeElement.closest('[aria-hidden="true"]'),
			}));
			return { key, phrase: await nvda.lastSpokenPhrase(), ...focus };
		};

		await page.locator('a[href="#before"]').focus();
		await h.delay(500);
		const tabs = [];
		for (let i = 0; i < 4; i++) {
			tabs.push(await press('Tab'));
		}
		const back = await press('Shift+Tab');
		const enter = await press('Enter');
		const url = page.url();

		// Browse mode from the top of the page, heading by heading
		await nvda.press('Control+Home');
		await h.delay(600);
		const headings = [];
		for (let i = 0; i < 15 && !headings.some((phrase) => /to all/i.test(phrase)); i++) {
			await nvda.press('h');
			await h.delay(900);
			headings.push(await nvda.lastSpokenPhrase());
		}

		await h.saveSpeechLog(nvda, 'linked-block', { focusTitles, tabs, back, enter, url, headings });

		expect(tabs.map((stop) => stop.href), 'one Tab stop for each link').toEqual(['#moon', '#hello', '#garden', '#after']);
		expect(tabs.filter((stop) => stop.hidden), 'no Tab stop in the aria-hidden copy').toEqual([]);
		expect(tabs[0].phrase, 'the first link').toMatch(/the moon/i);
		expect(tabs[1].phrase, 'the second link').toMatch(/hello/i);
		expect(tabs[2].phrase, 'a link in two parts is one link').toMatch(/\bgarden\b/i);
		for (const stop of tabs) {
			expect(stop.phrase, `${stop.href} is announced as a link`).toMatch(/\blink\b/i);
		}
		expect(back.href).toBe('#garden');
		expect(url, 'Enter follows the link').toMatch(/#garden$/);
		expect(headings.join(' | '), 'the heading with the links').toMatch(/Read.*the moon.*or say.*hello/i);
		expect(headings.join(' | '), 'a marked word is one word').toMatch(/Say.*\bbonjour\b.*to all/i);
	});
});
