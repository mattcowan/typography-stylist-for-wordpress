/**
 * #555: theme rules that style part of a heading do not change what fit to
 * width measures.
 *
 * The measuring copy is the heading's tag, so a theme's h2::first-letter
 * styled the first letter of every line it measured. The heading shows the
 * first letter on line 1 only, so lines 2 and later were measured too wide
 * and filled less than their width (68px short in a 760px box). Line 1 must
 * still be measured with the first letter, as it renders. A theme's
 * word-break: break-all or overflow-wrap: anywhere let the widest-word
 * measurement break inside a word, so the word sizes (the zoom floor cap,
 * #235) were four to six times too large; on the frontend, break-all also
 * broke a wrapped fit line inside a word.
 *
 * The rules are written into the page (the editor canvas and the frontend
 * preview), never into the theme. Each test inserts a block without the rule
 * first, then adds the rule and inserts the same block again, so the two
 * measurements differ only by the rule. The post is deleted afterwards.
 *
 * The frontend part runs in Chromium: Firefox does not carry a heading's
 * ::first-letter into the first block-level fit line, so there line 1 shows
 * no first letter on the frontend (it does in the editor).
 */
const { test, expect } = require('@playwright/test');
const { BASE, canvas, openNewPost, deleteWithoutPage } = require('./helpers');

test.setTimeout(240000);

const TOLERANCE = 0.01;
const CONTENT = 'Moonlit garden<br>party tonight<br>under silver stars';
const FIT = { fontSize: 'fit', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64 };
const FIRST_LETTER_CSS = 'h2::first-letter { font-size: 2em; }';
const BREAK_CSS = 'h2 { word-break: break-all; overflow-wrap: anywhere; }';

// The right edge of each line's text against the right edge of the
// heading's content box (as in fit-letter-spacing.spec.js)
function measureLines(heading) {
	const view = heading.ownerDocument.defaultView;
	const style = view.getComputedStyle(heading);
	const rect = heading.getBoundingClientRect();
	const right = rect.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
	const left = rect.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
	return {
		width: right - left,
		lines: Array.from(heading.querySelectorAll('.typost-line'), (line) => {
			const range = heading.ownerDocument.createRange();
			range.selectNodeContents(line);
			return { text: line.textContent, over: range.getBoundingClientRect().right - right };
		}),
	};
}

// The row breaks of each line, and the ones that fall inside a word. A new
// row starts back at the left edge (the text is left to right); the top is
// no test, because a ::first-letter box is taller than the rest of its row.
function lineBreaks(heading) {
	const doc = heading.ownerDocument;
	return Array.from(heading.querySelectorAll('.typost-line'), (line) => {
		const chars = [];
		const walker = doc.createTreeWalker(line, NodeFilter.SHOW_TEXT);
		let node;
		while ((node = walker.nextNode())) {
			for (let i = 0; i < node.data.length; i++) {
				const range = doc.createRange();
				range.setStart(node, i);
				range.setEnd(node, i + 1);
				const box = range.getClientRects()[0];
				chars.push({ ch: node.data[i], left: box ? box.left : null });
			}
		}
		let rows = 1;
		const insideWord = [];
		for (let i = 1; i < chars.length; i++) {
			if (chars[i].left !== null && chars[i - 1].left !== null && chars[i].left < chars[i - 1].left - 1) {
				rows++;
				if (chars[i].ch !== ' ' && chars[i - 1].ch !== ' ') {
					insideWord.push(`${chars[i - 1].ch}|${chars[i].ch}`);
				}
			}
		}
		return { text: line.textContent, rows, insideWord };
	});
}

// Open a new post and wait for the canvas fonts. A font that loads later
// makes every block measure again, the reference block then with the rule.
async function openCanvas(page) {
	await openNewPost(page);
	await page.waitForFunction(() => {
		const frame = document.querySelector('iframe[name="editor-canvas"]');
		return !!(frame && frame.contentDocument && frame.contentDocument.head && frame.contentDocument.body);
	});
	await page.evaluate(() => document.querySelector('iframe[name="editor-canvas"]').contentDocument.fonts.ready.then(() => true));
}

async function addCanvasStyle(page, css) {
	await page.evaluate((text) => {
		const doc = document.querySelector('iframe[name="editor-canvas"]').contentDocument;
		const style = doc.createElement('style');
		style.textContent = text;
		doc.head.appendChild(style);
	}, css);
}

async function insertFitBlocks(page, list) {
	return page.evaluate(({ list, CONTENT, FIT }) => list.map((attributes) => {
		const block = wp.blocks.createBlock('typost/block', Object.assign({ content: CONTENT }, FIT, attributes));
		wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}), { list, CONTENT, FIT });
}

// The stored ratios of each block, once every block has measured its three
// lines and the values have stopped changing (fonts can load late)
async function measuredSizes(page, clientIds) {
	const read = () => page.evaluate((ids) => ids.map((id) => {
		const attributes = wp.data.select('core/block-editor').getBlockAttributes(id);
		return { lines: attributes.fitLineSizes, words: attributes.fitWordSizes };
	}), clientIds);
	await expect.poll(async () => (await read()).every((s) => Array.isArray(s.lines) && s.lines.length === 3 && Array.isArray(s.words) && s.words.length === 3), { timeout: 60000 }).toBe(true);
	let previous = null;
	await expect.poll(async () => {
		const now = JSON.stringify(await read());
		const stable = now === previous;
		previous = now;
		return stable;
	}, { timeout: 30000, intervals: [1500] }).toBe(true);
	return read();
}

async function savedPostId(page, title) {
	const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
	await page.evaluate((t) => wp.data.dispatch('core/editor').editPost({ title: t, status: 'draft' }), title);
	await page.evaluate(() => wp.data.dispatch('core/editor').savePost());
	expect(await page.evaluate(() => wp.data.select('core/editor').didPostSaveRequestSucceed()), 'the save succeeded').toBe(true);
	return postId;
}

test('a theme ::first-letter rule changes line 1 only, as it renders', async ({ page, playwright, browserName }) => {
	const cleanup = [];
	try {
		await openCanvas(page);
		cleanup.push(`/wp/v2/posts/${await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId())}?force=true`);
		const [reference] = await measuredSizes(page, await insertFitBlocks(page, [{}]));

		await addCanvasStyle(page, FIRST_LETTER_CSS);
		const ids = await insertFitBlocks(page, [{}, { initialHang: 0.12 }]);
		const [plain, hung] = await measuredSizes(page, ids);

		// Control: the rule reaches the heading, so line 1 is wider and its ratio smaller
		expect(plain.lines[0], 'line 1 is measured with the larger first letter').toBeLessThan(reference.lines[0]);
		expect(plain.lines.slice(1), 'lines 2 and 3 are measured as with no first-letter rule').toEqual(reference.lines.slice(1));
		expect(plain.words.slice(1), 'the words of lines 2 and 3 are measured as with no first-letter rule').toEqual(reference.words.slice(1));
		expect(hung.lines.slice(1), 'a block with a hang: lines 2 and 3 too').toEqual(reference.lines.slice(1));

		const editorLines = async (id) => canvas(page).locator(`[data-block="${id}"] .typost-block-content.typost-fit`).evaluate(measureLines);
		for (const [label, id] of [['no hang', ids[0]], ['hang', ids[1]]]) {
			const measured = await editorLines(id);
			measured.lines.forEach((line, i) => {
				expect.soft(Math.abs(line.over), `editor, ${label}: line ${i + 1} ("${line.text}") ends ${line.over.toFixed(1)}px from the edge of the ${measured.width.toFixed(1)}px box`).toBeLessThanOrEqual(measured.width * TOLERANCE);
			});
		}

		if (browserName !== 'chromium') {
			return;
		}
		// The reference block was measured without the rule: remove it, so
		// the frontend shows only blocks measured with the rule
		await page.evaluate(() => {
			const first = wp.data.select('core/block-editor').getBlockOrder()[0];
			wp.data.dispatch('core/block-editor').removeBlock(first);
		});
		const postId = await savedPostId(page, 'ZZ #555 fit first letter');
		await page.goto(`${BASE}/?p=${postId}&preview=true`, { waitUntil: 'load' });
		await page.addStyleTag({ content: FIRST_LETTER_CSS });
		await page.evaluate(() => document.fonts.ready.then(() => true));
		const headings = page.locator('.wp-block-typost .typost-styled.typost-fit');
		await expect(headings, 'frontend: both blocks are on the page').toHaveCount(2);
		for (let h = 0; h < 2; h++) {
			const measured = await headings.nth(h).evaluate(measureLines);
			expect(measured.lines.length).toBe(3);
			measured.lines.forEach((line, i) => {
				expect.soft(Math.abs(line.over), `frontend, block ${h + 1}: line ${i + 1} ("${line.text}") ends ${line.over.toFixed(1)}px from the edge of the ${measured.width.toFixed(1)}px box`).toBeLessThanOrEqual(measured.width * TOLERANCE);
			});
		}
	} finally {
		const failures = await deleteWithoutPage(playwright, cleanup);
		expect(failures, 'the test deleted its post').toEqual([]);
	}
});

test('a theme word-break or overflow-wrap rule does not change the word sizes, and no wrapped line breaks inside a word', async ({ page, playwright, browserName }) => {
	const cleanup = [];
	try {
		await openCanvas(page);
		cleanup.push(`/wp/v2/posts/${await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId())}?force=true`);
		const [reference] = await measuredSizes(page, await insertFitBlocks(page, [{}]));

		await addCanvasStyle(page, BREAK_CSS);
		const [withRule] = await measuredSizes(page, await insertFitBlocks(page, [{}]));
		expect(withRule.words, 'the word ratios are the same as with no such rule').toEqual(reference.words);
		expect(withRule.lines, 'the line ratios are the same as with no such rule').toEqual(reference.lines);

		if (browserName !== 'chromium') {
			return;
		}
		// The frontend wraps a fit line only at the zoom floor: a landscape
		// viewport under 782px and a container under 32rem (style.css)
		const postId = await savedPostId(page, 'ZZ #555 fit word break');
		await page.setViewportSize({ width: 520, height: 320 });
		await page.goto(`${BASE}/?p=${postId}&preview=true`, { waitUntil: 'load' });
		await page.addStyleTag({ content: BREAK_CSS });
		await page.evaluate(() => document.fonts.ready.then(() => true));
		const heading = page.locator('.wp-block-typost .typost-styled.typost-fit').last();
		const width = await heading.evaluate((el) => el.getBoundingClientRect().width);
		const rootSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
		expect(width, 'the container is under 32rem, so the zoom floor applies').toBeLessThan(32 * rootSize);
		const breaks = await heading.evaluate(lineBreaks);
		// Control: at the floor, at least one line wraps
		expect(breaks.some((line) => line.rows > 1), `a line wraps: ${JSON.stringify(breaks)}`).toBe(true);
		breaks.forEach((line) => {
			expect.soft(line.insideWord, `"${line.text}" breaks only at its spaces`).toEqual([]);
		});
	} finally {
		const failures = await deleteWithoutPage(playwright, cleanup);
		expect(failures, 'the test deleted its post').toEqual([]);
	}
});
