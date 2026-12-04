/**
 * Empty states of the style browser (#470).
 *
 * With no styles saved, the browser told every user to click "Save Current
 * Settings as Style". With "Only administrators can change paragraph
 * styles" on (#452), a user without manage_options has no such button, so
 * the browser asks that user to ask an administrator instead.
 *
 * The lock flag is per user: the server sends
 * typostData.paragraphStylesOptions.styleChangesLocked = lock on AND no
 * manage_options (tests/Unit/ParagraphStylesLockTest.php pins that an
 * administrator gets false with the lock on). So "lock on, administrator"
 * and "lock off" both reach the browser as locked = false.
 *
 * The browser component is an IIFE over wp.element; the decision is in
 * ps-utils (resolveBrowserEmptyState), and a source scan holds editor.js to
 * it.
 */
const fs = require('fs');
const path = require('path');
const { resolveBrowserEmptyState } = require('../assets/js/lib/ps-utils.js');

const EDITOR = fs.readFileSync(path.join(__dirname, '../assets/js/editor.js'), 'utf8');

const NEW_TEXT = 'No paragraph styles saved yet. Ask an administrator to add one.';
const CURRENT_TEXT = 'No paragraph styles saved yet. Set up the typography you want, and then click “Save Current Settings as Style” in the Paragraph Style panel.';

describe('resolveBrowserEmptyState', () => {
	test('lock on, user without manage_options, no styles: the locked text', () => {
		expect(resolveBrowserEmptyState({ styleCount: 0, matchCount: 0, locked: true })).toBe('no-styles-locked');
	});

	test('lock on, administrator, no styles: the current text (the flag is false for an administrator)', () => {
		expect(resolveBrowserEmptyState({ styleCount: 0, matchCount: 0, locked: false })).toBe('no-styles');
	});

	test('lock off, any user, no styles: the current text', () => {
		expect(resolveBrowserEmptyState({ styleCount: 0, matchCount: 0, locked: false })).toBe('no-styles');
		expect(resolveBrowserEmptyState({ styleCount: 0, matchCount: 0 })).toBe('no-styles');
	});

	test('"Select the text to style first" wins, locked or not, with or without styles', () => {
		[true, false].forEach((locked) => {
			[0, 3].forEach((count) => {
				expect(resolveBrowserEmptyState({ needsSelection: true, styleCount: count, matchCount: count, locked })).toBe('needs-selection');
			});
		});
	});

	test('"No styles match" is unchanged by the lock', () => {
		[true, false].forEach((locked) => {
			expect(resolveBrowserEmptyState({ styleCount: 3, matchCount: 0, locked })).toBe('no-match');
		});
	});

	test('a list to show: no empty state, locked or not', () => {
		[true, false].forEach((locked) => {
			expect(resolveBrowserEmptyState({ styleCount: 3, matchCount: 2, locked })).toBe('');
		});
	});

	test('missing arguments read as no styles and not locked; a non-numeric count reads as no styles', () => {
		expect(resolveBrowserEmptyState()).toBe('no-styles');
		expect(resolveBrowserEmptyState(null)).toBe('no-styles');
		// locked arrives already parsed by styleChangesLocked() (isFlagEnabled)
		expect(resolveBrowserEmptyState({ styleCount: 'x', locked: true })).toBe('no-styles-locked');
	});
});

describe('editor.js shows the text resolveBrowserEmptyState picks', () => {
	// The body of ParagraphStylesBrowser, from its declaration to the next one
	const start = EDITOR.indexOf('function ParagraphStylesBrowser(props)');
	const body = EDITOR.slice(start, EDITOR.indexOf('\n\tfunction ', start + 10));

	test('the browser asks the helper, with the per-user lock flag', () => {
		expect(start).toBeGreaterThan(-1);
		expect(body).toMatch(/utils\.resolveBrowserEmptyState\(\{[^}]*locked:\s*styleChangesLocked\(\)/);
	});

	// The branch of the if/else chain that tests emptyState === key
	function branch(key) {
		const at = body.indexOf("emptyState === '" + key + "'");
		if (at === -1) return '';
		const end = body.indexOf('} else', at);
		return body.slice(at, end === -1 ? undefined : end);
	}

	test('the locked state shows the new text and the open state keeps the current text', () => {
		expect(branch('no-styles-locked')).toContain(NEW_TEXT);
		expect(branch('no-styles-locked')).not.toContain(CURRENT_TEXT);
		expect(branch('no-styles')).toContain(CURRENT_TEXT);
		expect(branch('no-styles')).not.toContain(NEW_TEXT);
	});

	test('the new string is translatable in the module text domain', () => {
		expect(EDITOR).toContain("__('" + NEW_TEXT + "', 'typost-paragraph-styles')");
	});

	test('the other two empty texts are still there, word for word', () => {
		expect(body).toContain("__('Select the text to style first. A style applies to a whole block only in Paragraph and Heading blocks.', 'typost-paragraph-styles')");
		expect(body).toContain("__('No styles match “%s”.', 'typost-paragraph-styles')");
	});
});
