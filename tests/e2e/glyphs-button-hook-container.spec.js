/**
 * The "Glyphs…" button stays when another extension renders into the same
 * hook container (#508).
 *
 * The Glyphs panel renders its button into the typost_inline_before_features
 * container of the inline dialog and the typost_qft_before_features container
 * of the Quick Feature Toggles. An extension's first render() into a
 * container empties it: when the button's element was already in the
 * container, the button went. Since #508 the button's element goes in after
 * the hook's other actions, as the Paragraph Styles and Variable Fonts panels
 * do since #456 (renderIntoHookContainer(), docs/twins.md).
 *
 * Each test plants a test extension on both containers, before the button's
 * action (priority 5) or after it (20): once with render() into the
 * container itself, and once as the React example in HOOKS.md does
 * (createRoot() on an element of its own). In each dialog the button and the
 * extension both show and stay, React logs nothing about roots that share an
 * element (development build only: SCRIPT_DEBUG, which wp-env turns on), no
 * error reaches the page, and every root the Glyphs panel made is unmounted
 * when its dialog closes.
 *
 * A page script runs before the page's scripts: it records each root a
 * module makes with createRoot(), and lets only this plugin's scripts and the
 * test extension add hook actions, so another extension active on the site
 * takes no part.
 *
 * Each test works on its own draft post; afterEach deletes it without the
 * test's page.
 */
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openNewPost, editable, select, deleteWithoutPage } = require('./helpers');

test.setTimeout(180000);

const TEXT = 'Moonlit garden party';
// "garden" in TEXT
const GARDEN = [ 8, 14 ];

// The hook containers the button renders into
const HOOKS = [ 'typost_inline_before_features', 'typost_qft_before_features' ];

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

// Runs in the page before its scripts (page.addInitScript)
function pageScript() {
	Error.stackTraceLimit = 80;
	const record = { roots: [], mixing: [], skippedActions: 0 };
	window.__zz508 = record;
	// A module's script, or the test extension's (zz508ext.js)
	const MODULE = /\/(paragraph-styles|variable-fonts|glyphs-panel)\/assets\/js\/|(zz508ext)\.js/;
	const moduleOf = (stack) => {
		const match = MODULE.exec(stack);
		return match ? (match[1] || match[2]) : null;
	};

	// What React logs when two roots share an element
	const consoleError = console.error;
	console.error = function(...args) {
		const text = args.map(String).join(' ');
		if (/Replacing React-rendered children|previously passed to ReactDOM\.render|already been passed to createRoot|removed without using React|another copy of React/.test(text)) {
			record.mixing.push(text.slice(0, 160));
		}
		return consoleError.apply(this, args);
	};

	// A copy of wp.element (its exports are getters that cannot be changed)
	// that records each createRoot() root a module makes
	function wrap(element) {
		const copy = {};
		Object.keys(element).forEach((key) => {
			copy[key] = element[key];
		});
		const createRoot = element.createRoot;
		if (typeof createRoot === 'function') {
			copy.createRoot = function(container, options) {
				const root = createRoot(container, options);
				const module = moduleOf(String(new Error().stack));
				if (module) {
					const entry = { module, container, unmounted: false };
					record.roots.push(entry);
					const unmount = root.unmount.bind(root);
					root.unmount = function() {
						entry.unmounted = true;
						return unmount();
					};
				}
				return root;
			};
		}
		return copy;
	}

	// Only this plugin's scripts, and the test extension (window.__zz508planting
	// while the test adds it), add hook actions
	const OWN = /\/(paragraph-styles|variable-fonts|glyphs-panel)\/assets\/js\/|\/assets\/js\/block-editor(\.min)?\.js|\/blocks\/typography-stylist\/build\//;
	let hooks;
	Object.defineProperty(window, 'typostHooks', {
		configurable: true,
		enumerable: true,
		get: () => hooks,
		set(value) {
			hooks = value;
			if (hooks && typeof hooks.addAction === 'function' && !hooks.addAction.zz508) {
				const addAction = hooks.addAction;
				hooks.addAction = function() {
					if (!window.__zz508planting && !OWN.test(String(new Error().stack))) {
						record.skippedActions++;
						return undefined;
					}
					return addAction.apply(this, arguments);
				};
				hooks.addAction.zz508 = true;
			}
		},
	});

	// wp-element runs `(window.wp ||= {}).element = …`
	let wp;
	Object.defineProperty(window, 'wp', {
		configurable: true,
		enumerable: true,
		get: () => wp,
		set(value) {
			wp = value;
			if (wp && !Object.prototype.hasOwnProperty.call(wp, '__zz508')) {
				Object.defineProperty(wp, '__zz508', { value: true });
				let element;
				Object.defineProperty(wp, 'element', {
					configurable: true,
					enumerable: true,
					get: () => element,
					set(next) {
						element = next ? wrap(next) : next;
					},
				});
			}
		},
	});
}

// The roots and messages the page script recorded
function recorded(page) {
	return page.evaluate(() => ({
		roots: window.__zz508.roots.map((entry) => {
			const hook = entry.container.closest('[data-hook]');
			return {
				module: entry.module,
				where: hook ? hook.getAttribute('data-hook') : entry.container.className,
				// Made on a hook container itself, not on an element in it
				onHookContainer: entry.container.hasAttribute('data-hook'),
				connected: entry.container.isConnected,
				unmounted: entry.unmounted,
			};
		}),
		mixing: window.__zz508.mixing,
		skippedActions: window.__zz508.skippedActions,
	}));
}

// Runs in the page: an extension that renders into each container itself
// with render(), and counts its mounts and unmounts
function plantRenderExtension({ hooks, priority }) {
	const el = wp.element.createElement;
	const counts = { mounts: 0, unmounts: 0 };
	window.__zz508ext = counts;
	function Extension() {
		wp.element.useEffect(() => {
			counts.mounts++;
			return () => {
				counts.unmounts++;
			};
		}, []);
		return el('p', { className: 'zz-508-ext' }, 'ZZ 508 extension');
	}
	hooks.forEach((hook) => {
		window.typostHooks.addAction(hook, (container) => {
			wp.element.render(el(Extension), container);
		}, priority);
	});
}

// The React example in HOOKS.md, with its actions on the button's containers
// at a priority. Run as zz508ext.js, so its roots are recorded.
function hooksExample(priority) {
	const source = fs.readFileSync(path.join(__dirname, '..', '..', 'HOOKS.md'), 'utf8');
	const blocks = source.split('```javascript\n').slice(1).map((block) => block.split('```')[0])
		.filter((block) => /^\/\/ editor\.js\n/.test(block) && /function renderPanel\(containerEl\)/.test(block));
	expect(blocks, 'the React example in HOOKS.md').toHaveLength(1);
	const registration = /\n\s*window\.typostHooks\.addAction\('typost_inline_modal_top', renderPanel, 10\);\n\s*window\.typostHooks\.addAction\('typost_qft_modal_top', renderPanel, 10\);\n/;
	expect(blocks[0], 'the example\'s two actions').toMatch(registration);
	const actions = HOOKS.map((hook) => `window.typostHooks.addAction('${hook}', renderPanel, ${priority});`).join('\n');
	return blocks[0].replace(registration, `\n${actions}\n`) + '\n//# sourceURL=zz508ext.js\n';
}

// The test extension's content in a container
function extensionIn(container, extension) {
	return extension === 'render'
		? container.locator('.zz-508-ext')
		: container.getByText('My Extension is active!');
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

async function openEditorButton(page) {
	const button = page.getByRole('button', { name: 'Typography Stylist Features' });
	if (!(await button.isVisible())) {
		await page.keyboard.press('Alt+F10');
	}
	await button.click();
}

// The button and the extension show in a container, once each and visible,
// and both stay. Soft: a failure in the inline dialog still lets the test
// check the Quick Feature Toggles.
async function expectBoth(container, extension, where) {
	const button = container.locator('.typost-glyphs-open-button');
	const ext = extensionIn(container, extension);
	await expect.soft(button, `${where}: the Glyphs button`).toHaveCount(1);
	await expect.soft(button, `${where}: the Glyphs button is visible`).toBeVisible();
	await expect.soft(ext, `${where}: the extension`).toHaveCount(1);
	await expect.soft(ext, `${where}: the extension is visible`).toBeVisible();
	// Nothing empties or hides the container after the first look
	await container.page().waitForTimeout(500);
	await expect.soft(button, `${where}: the Glyphs button stays`).toHaveCount(1);
	await expect.soft(button, `${where}: the Glyphs button stays visible`).toBeVisible();
	await expect.soft(ext, `${where}: the extension stays`).toHaveCount(1);
	await expect.soft(ext, `${where}: the extension stays visible`).toBeVisible();
}

async function closeDialog(page, dialog) {
	await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(dialog).toHaveCount(0);
	// The unmount waits for the end of the close's commit
	await page.waitForTimeout(300);
}

for (const extension of [ 'render', 'createRoot' ]) {
	for (const priority of [ 5, 20 ]) {
		const name = extension === 'render' ? 'render() into the container' : 'the HOOKS.md example (createRoot() on its own element)';
		test(`An extension that renders with ${name} at priority ${priority} and the Glyphs button both show, without conflict, and unmount`, async ({ page }) => {
			const errors = [];
			page.on('pageerror', (error) => errors.push(error.message));
			await page.addInitScript(pageScript);
			await openNewPost(page);
			const postId = await page.evaluate(() => wp.data.select('core/editor').getCurrentPostId());
			created.push(`/wp/v2/posts/${postId}?force=true`);
			test.skip(await page.evaluate(() => typeof wp.element.createRoot !== 'function'), 'This WordPress has no createRoot() (before 6.2)');

			await page.evaluate(() => {
				window.__zz508planting = true;
			});
			if (extension === 'render') {
				await page.evaluate(plantRenderExtension, { hooks: HOOKS, priority });
			} else {
				// eslint-disable-next-line no-eval
				await page.evaluate((code) => (0, eval)(code), hooksExample(priority));
			}
			const { skippedActions } = await page.evaluate(() => {
				window.__zz508planting = false;
				return window.__zz508;
			});
			if (skippedActions) {
				test.info().annotations.push({ type: 'other extensions', description: `${skippedActions} hook actions of other scripts left out` });
			}

			// The inline dialog on a core Paragraph
			const paragraph = await insertBlock(page, 'core/paragraph', { content: TEXT });
			await select(page, paragraph, ...GARDEN);
			await openEditorButton(page);
			const dialog = page.getByRole('dialog', { name: 'Typography Stylist', exact: true });
			await expectBoth(dialog.locator('[data-hook="typost_inline_before_features"]'), extension, 'inline dialog');
			await closeDialog(page, dialog);

			// The Quick Feature Toggles of a Typography Stylist block
			const block = await insertBlock(page, 'typost/block', { content: TEXT });
			await select(page, block, ...GARDEN);
			await openEditorButton(page);
			const modal = page.locator('.typost-block-modal');
			await expectBoth(modal.locator('[data-hook="typost_qft_before_features"]'), extension, 'Quick Feature Toggles');
			await closeDialog(page, modal);

			const { roots, mixing } = await recorded(page);
			const glyphRoots = roots.filter((root) => root.module === 'glyphs-panel');
			expect(glyphRoots.length, 'Glyphs button roots').toBeGreaterThanOrEqual(2);
			expect(roots.filter((root) => !root.connected && !root.unmounted), 'roots left mounted').toEqual([]);
			// The roots of the button and the extension never share an element
			expect(roots.filter((root) => root.onHookContainer), 'a root made on a hook container itself').toEqual([]);
			if (extension === 'render') {
				const counts = await page.evaluate(() => window.__zz508ext);
				expect(counts.mounts, 'the extension mounted in both dialogs').toBeGreaterThanOrEqual(2);
				expect(counts.unmounts, 'every mount of the extension unmounted').toBe(counts.mounts);
			}
			expect(mixing, 'React messages about roots that share an element').toEqual([]);
			expect(errors).toEqual([]);
		});
	}
}
