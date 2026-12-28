/**
 * The Delete dialog of the Paragraph Styles tab (#203): the replacement
 * choices, what the dialog says for each choice, the keyboard, and the
 * request. The markup is the real one, read from includes/admin-tab.php.
 * The jQuery wiring is inert here: no jQuery global.
 */

const fs = require('fs');
const path = require('path');
const { deleteEffects, recordReplacement, replacementParam, createDeleteDialog, withUserLocale } = require('../assets/js/admin.js');

/**
 * The dialog's markup from admin-tab.php, with each PHP string call
 * replaced by its string.
 *
 * @return {string} HTML
 */
function dialogMarkup() {
	const source = fs.readFileSync(path.join(__dirname, '..', 'includes', 'admin-tab.php'), 'utf8');
	const start = source.indexOf('<div id="typost-ps-delete-modal"');
	// The closing tag has the indentation of the opening one
	const indent = source.slice(source.lastIndexOf('\n', start) + 1, start);
	const end = source.indexOf('\n' + indent + '</div>', start) + indent.length + 7;
	return source.slice(start, end)
		.replace(/<\?php\s+esc_(?:html|attr)_e\(\s*'([^']*)',\s*'typost-paragraph-styles'\s*\);\s*\?>/g, '$1');
}

const STYLES = [
	{ id: 1, name: 'Old' },
	{ id: 2, name: 'New' },
	{ id: 3, name: 'Body', grepRules: [{ pattern: 'numbers', styleId: 1 }] },
	{ id: 4, name: 'Step', nestedRules: [{ styleId: 1, unit: 'words', count: 1, end: 'through' }] },
];

let modal;
let opener;
let onConfirm;
let dialog;
let spoken;

const $ = (selector) => modal.querySelector(selector);
const select = () => $('#typost-ps-replacement');
const submit = () => $('.typost-ps-delete-confirm');
const effect = () => Array.from($('#typost-ps-delete-effect').children).map((p) => p.textContent);

function choose(value) {
	select().value = value;
	select().dispatchEvent(new Event('change', { bubbles: true }));
}

function press(key, options) {
	const event = new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, options));
	document.activeElement.dispatchEvent(event);
	return event;
}

beforeEach(() => {
	document.body.innerHTML = '<button id="opener">Delete</button>' + dialogMarkup();
	modal = document.getElementById('typost-ps-delete-modal');
	opener = document.getElementById('opener');
	spoken = [];
	window.wp = { a11y: { speak: (message, politeness) => spoken.push([message, politeness]) } };
	onConfirm = jest.fn();
	dialog = createDeleteDialog(modal, onConfirm);
});

afterEach(() => {
	document.body.innerHTML = '';
	delete window.wp;
});

describe('the markup', () => {
	test('is a modal dialog with a name and a description that exist, hidden until it opens', () => {
		expect(dialogMarkup()).not.toContain('<?php');
		expect(modal.getAttribute('role')).toBe('dialog');
		expect(modal.getAttribute('aria-modal')).toBe('true');
		expect(modal.hidden).toBe(true);
		const ids = (modal.getAttribute('aria-labelledby') + ' ' + modal.getAttribute('aria-describedby')).split(' ');
		expect(ids).toHaveLength(3);
		ids.forEach((id) => expect(document.getElementById(id)).not.toBeNull());
		expect($('label[for="typost-ps-replacement"]').textContent).toBe('Replace it with');
	});

	test('has none of the classes that admin-page.js binds the font dialog to', () => {
		const page = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'js', 'admin-page.js'), 'utf8');
		const bound = ['typost-modal-overlay', 'typost-modal-close', 'typost-modal-cancel', 'typost-modal-confirm-delete'];
		bound.forEach((name) => {
			// A control: the font dialog still binds this class
			expect(page).toContain('.' + name);
			expect($('.' + name)).toBeNull();
		});
	});
});

describe('open', () => {
	test('names the style, lists None and the other styles, and focuses the select', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		expect(modal.hidden).toBe(false);
		expect($('#typost-ps-delete-title').textContent).toBe('Delete “Old”');
		expect(Array.from(select().options).map((o) => [o.value, o.textContent])).toEqual([['', 'None'], ['2', 'New'], ['3', 'Body'], ['4', 'Step']]);
		expect(select().value).toBe('');
		expect(document.activeElement).toBe(select());
		// The description says it: nothing is spoken over the dialog's name
		expect(spoken).toEqual([]);
	});

	test('a second open starts again from None, with the other style in the list', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		choose('2');
		dialog.close();
		dialog.open({ id: 2, name: 'New' }, STYLES, opener);
		expect(Array.from(select().options).map((o) => o.value)).toEqual(['', '1', '3', '4']);
		expect(select().value).toBe('');
		expect(effect()).toEqual(['Text that uses this style will lose the look of the style, on every post.']);
	});

	test('with no other style there is nothing to choose: focus goes to Cancel', () => {
		dialog.open({ id: 1, name: 'Old' }, [STYLES[0]], opener);
		expect($('[data-replacement-field]').hidden).toBe(true);
		expect(document.activeElement).toBe($('.typost-ps-delete-cancel'));
	});

	test('a name is text, not HTML, and keeps its % signs', () => {
		const name = '<img src=x> 100%s';
		dialog.open({ id: 1, name }, [STYLES[0], { id: 2, name }], opener);
		choose('2');
		expect($('#typost-ps-delete-title').textContent).toBe('Delete “' + name + '”');
		expect(select().options[1].textContent).toBe(name);
		expect(effect()[0]).toContain('“' + name + '”');
		expect($('img')).toBeNull();
	});
});

describe('what the dialog says', () => {
	test('None: the text loses the look, and nested rules go', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		expect(effect()).toEqual([
			'Text that uses this style will lose the look of the style, on every post.',
			'Nested rules that apply this style will be removed from: Step. The rules after them will start earlier on every post that uses those styles.',
		]);
	});

	test('None on a style that replaces deleted styles: their text loses the look too', () => {
		const list = [{ id: 2, name: 'New', aliases: ['1'] }, { id: 3, name: 'Body' }];
		dialog.open({ id: 2, name: 'New' }, list, opener);
		expect(effect()).toEqual([
			'Text that uses this style will lose the look of the style, on every post.',
			'This style replaces styles that were deleted earlier. Text that used them will lose the look too.',
		]);
		// With a replacement, that text shows in it: nothing is lost
		choose('3');
		expect(effect()).toEqual(['Text that uses this style will show in “Body”, on every post. The saved posts do not change.']);
	});

	test('a delete with a replacement is noted in the list of the page, so the next dialog says it with no reload', () => {
		const list = [{ id: 1, name: 'Old', aliases: ['9'] }, { id: 2, name: 'New', aliases: ['8'] }, { id: 3, name: 'Body' }];
		recordReplacement(list, 1, 2);
		expect(list[1].aliases).toEqual(['8', '1', '9']);
		recordReplacement(list, 2, 3);
		expect(deleteEffects(list, 3, '')).toHaveLength(2);
		// No replacement, or a style that is not in the list: nothing changes
		recordReplacement(list, 3, '');
		recordReplacement(list, 3, 77);
		recordReplacement(null, 3, 2);
		expect(list[1].aliases).toEqual(['8', '1', '9']);
	});

	test('a replacement: the text shows in it, the rules apply it, and the new text is spoken', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		choose('2');
		expect(effect()).toEqual([
			'Text that uses this style will show in “New”, on every post. The saved posts do not change.',
			'GREP rules and nested rules that apply this style will apply “New” instead, in: Body, Step.',
		]);
		expect(spoken).toEqual([[effect().join(' '), 'polite']]);
	});

	test('a replacement whose own nested rule applies the deleted style loses that rule', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		choose('4');
		expect(effect()).toEqual([
			'Text that uses this style will show in “Step”, on every post. The saved posts do not change.',
			'GREP rules and nested rules that apply this style will apply “Step” instead, in: Body.',
			'Nested rules of “Step” that apply this style will be removed, because a style cannot apply itself. The rules after them will start earlier on every post that uses “Step”.',
		]);
	});

	test('no rule applies the style: one paragraph for each choice', () => {
		expect(deleteEffects(STYLES, 2, '')).toHaveLength(1);
		expect(deleteEffects(STYLES, 2, 1)).toHaveLength(1);
		expect(deleteEffects(null, 2, '')).toHaveLength(1);
	});

	test('the dialog never says how many posts use the style', () => {
		STYLES.forEach((style) => {
			['', '1', '2', '3', '4'].forEach((replacement) => {
				expect(deleteEffects(STYLES, style.id, replacement).join(' ')).not.toMatch(/\d/);
			});
		});
	});
});

describe('keyboard', () => {
	beforeEach(() => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
	});

	test('Escape closes the dialog and gives focus back to the Delete button', () => {
		expect(press('Escape').defaultPrevented).toBe(true);
		expect(modal.hidden).toBe(true);
		expect(document.activeElement).toBe(opener);
		expect(onConfirm).not.toHaveBeenCalled();
	});

	test.each([['.typost-ps-delete-cancel'], ['.typost-ps-delete-close'], ['.typost-ps-delete-overlay']])('a click on %s does the same', (selector) => {
		$(selector).click();
		expect(modal.hidden).toBe(true);
		expect(document.activeElement).toBe(opener);
		expect(onConfirm).not.toHaveBeenCalled();
	});

	test('Tab stays in the dialog, in both directions', () => {
		submit().focus();
		expect(press('Tab').defaultPrevented).toBe(true);
		expect(document.activeElement).toBe($('.typost-ps-delete-close'));
		expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(submit());
		// Between the ends the browser moves focus
		select().focus();
		expect(press('Tab').defaultPrevented).toBe(false);
		expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
	});

	test('Shift+Tab from the frame, which a click on the text focuses, stays in the dialog', () => {
		$('.typost-modal-content').focus();
		expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(submit());
	});
});

describe('confirm', () => {
	test('None sends no replacement', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		submit().click();
		expect(onConfirm.mock.calls).toEqual([[{ id: 1, name: 'Old' }, null]]);
	});

	test('a replacement goes with it, once, and the dialog stays while the request runs', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		choose('2');
		// As in Safari, where a click does not focus the button
		expect(document.activeElement).toBe(select());
		submit().click();
		submit().click();
		expect(onConfirm.mock.calls).toEqual([[{ id: 1, name: 'Old' }, STYLES[1]]]);
		expect(submit().getAttribute('aria-disabled')).toBe('true');
		expect(submit().disabled).toBe(false);
		expect(submit().textContent).toBe('Deleting…');
		expect(document.activeElement).toBe(submit());

		press('Escape');
		$('.typost-ps-delete-cancel').click();
		expect(modal.hidden).toBe(false);
	});

	test('an error shows in the dialog, keeps the choice and focus, and the author can try again', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		choose('2');
		submit().focus();
		submit().click();
		dialog.fail('The replacement style does not exist.');
		const error = $('.typost-ps-delete-error');
		expect(error.getAttribute('role')).toBe('alert');
		expect(error.hidden).toBe(false);
		expect(error.textContent).toBe('The replacement style does not exist.');
		expect(document.activeElement).toBe(submit());
		expect(submit().hasAttribute('aria-disabled')).toBe(false);
		expect(submit().textContent).toBe('Delete style');
		expect(select().disabled).toBe(false);
		expect(select().value).toBe('2');

		submit().click();
		expect(error.hidden).toBe(true);
		expect(onConfirm).toHaveBeenCalledTimes(2);
	});

	test('close( true ) leaves focus to the caller', () => {
		dialog.open({ id: 1, name: 'Old' }, STYLES, opener);
		dialog.close(true);
		expect(modal.hidden).toBe(true);
		expect(document.activeElement).not.toBe(opener);
	});
});

describe('the URL of the request', () => {
	test('has the replacement, and only when there is one', () => {
		const pretty = 'https://example.test/wp-json/typost/v1/paragraph-styles/1';
		expect(withUserLocale(pretty) + replacementParam({ id: '2', name: 'New' })).toBe(pretty + '?_locale=user&replacement=2');
		expect(withUserLocale(pretty) + replacementParam(null)).toBe(pretty + '?_locale=user');
		// Plain permalinks
		const plain = 'https://example.test/index.php?rest_route=/typost/v1/paragraph-styles/1';
		expect(withUserLocale(plain) + replacementParam({ id: 2 })).toBe(plain + '&_locale=user&replacement=2');
		const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'admin.js'), 'utf8');
		expect(source).toContain("url: withUserLocale(restUrl + '/' + encodeURIComponent(styleId)) + replacementParam(replacement),");
	});
});
