/**
 * Boldguard (#466): the weight warning of the Paragraph Styles Edit form on
 * the settings page (paragraph-styles/assets/js/admin.js).
 *
 * The form is a hand-written ES5 script, so it keeps a copy of
 * getMissingWeightFallback() (assets/js/font-weights.js), the weight the
 * browser shows for a weight the font has no face for. Each font option of
 * the form carries the font's weights in data-weights (none: the font has
 * no list, so no warning).
 */

const { missingWeightFallback, updateWeightFaceHelp } = require('../assets/js/admin.js');
const { getMissingWeightFallback } = require('../../assets/js/font-weights.js');

describe('missingWeightFallback matches its twin in assets/js/font-weights.js', () => {
	const LISTS = [
		[],
		['400'],
		['400', '700'],
		['300', '400'],
		['200', '400'],
		['400', '800'],
		['500', '700'],
		['300', '700'],
		['400', '600'],
		['600', '900'],
		['300', '400', '500', '600', '700', '800'],
		[400, 700],
		['x', '', '700'],
		['x', ''],
		undefined,
		null,
		'not a list',
	];
	const WEIGHTS = ['constructor', 'toString', '__proto__', '', 'inherit', 'bolder', 'lighter', 'normal', 'bold', ' Bold ', 'abc', null, undefined, true, 0, 1, 100, '100', '200', '250', '300', '350', '400', '450', '500', '550', '600', '640', '650', '700', '800', '900', '950', '1000', 700, '700.5'];

	test('for every weight and list', () => {
		let compared = 0;
		LISTS.forEach((list) => {
			WEIGHTS.forEach((weight) => {
				expect([weight, list, missingWeightFallback(weight, list)]).toEqual([weight, list, getMissingWeightFallback(weight, list)]);
				compared++;
			});
		});
		expect(compared).toBe(LISTS.length * WEIGHTS.length);
		// Control: the inputs reach both branches
		expect(getMissingWeightFallback('700', ['300', '400'])).toBe('400');
		expect(getMissingWeightFallback('400', ['300', '400'])).toBe('');
	});
});

function buildForm(weights) {
	const form = document.createElement('form');
	form.innerHTML = `
		<select id="typost-ps-edit-font-7" data-field="fontId">
			<option value="0">Default (theme font)</option>
			<option value="12" data-weights="${weights}">Light Regular</option>
			<option value="13">No list</option>
		</select>
		<select id="typost-ps-edit-weight-7" data-field="fontWeight">
			<option value="">Default</option>
			${['100', '200', '300', '400', '500', '600', '700', '800', '900'].map((w) => `<option value="${w}">${w}</option>`).join('')}
		</select>
		<span class="typost-ps-edit-help typost-ps-edit-weight-face" id="typost-ps-edit-weight-face-7" hidden></span>
	`;
	document.body.appendChild(form);
	return form;
}

function pick(form, fontId, weight) {
	form.querySelector('[data-field="fontId"]').value = fontId;
	form.querySelector('[data-field="fontWeight"]').value = weight;
}

describe('updateWeightFaceHelp', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	test('a weight the font has no face for: the help names the weight the page shows, and the select is described by it', () => {
		const form = buildForm('300,400');
		pick(form, '12', '700');
		updateWeightFaceHelp(form, true);
		const help = form.querySelector('.typost-ps-edit-weight-face');
		const select = form.querySelector('[data-field="fontWeight"]');
		expect(help.hidden).toBe(false);
		expect(help.textContent).toBe('This font has no 700 weight. The page shows its nearest weight, 400.');
		expect(select.getAttribute('aria-describedby')).toBe('typost-ps-edit-weight-face-7');
	});

	test('the help goes away when the weight changes to one the font has', () => {
		const form = buildForm('300,400');
		pick(form, '12', '700');
		updateWeightFaceHelp(form, true);
		pick(form, '12', '400');
		updateWeightFaceHelp(form, true);
		const help = form.querySelector('.typost-ps-edit-weight-face');
		expect(help.hidden).toBe(true);
		expect(help.textContent).toBe('');
		expect(form.querySelector('[data-field="fontWeight"]').hasAttribute('aria-describedby')).toBe(false);
	});

	test.each([
		['Boldguard is off', '12', '700', false],
		['the theme font', '0', '700', true],
		['a font with no list of weights', '13', '700', true],
		['no weight (Default)', '12', '', true],
	])('no help for %s', (label, fontId, weight, enabled) => {
		const form = buildForm('300,400');
		pick(form, fontId, weight);
		updateWeightFaceHelp(form, enabled);
		expect(form.querySelector('.typost-ps-edit-weight-face').hidden).toBe(true);
		expect(form.querySelector('[data-field="fontWeight"]').hasAttribute('aria-describedby')).toBe(false);
	});

	test('keeps another description of the select', () => {
		const form = buildForm('300,400');
		const select = form.querySelector('[data-field="fontWeight"]');
		select.setAttribute('aria-describedby', 'other-help');
		pick(form, '12', '700');
		updateWeightFaceHelp(form, true);
		expect(select.getAttribute('aria-describedby')).toBe('other-help typost-ps-edit-weight-face-7');
		pick(form, '12', '300');
		updateWeightFaceHelp(form, true);
		expect(select.getAttribute('aria-describedby')).toBe('other-help');
	});

	test('a form without the help element is left alone', () => {
		const form = buildForm('300,400');
		form.querySelector('.typost-ps-edit-weight-face').remove();
		pick(form, '12', '700');
		expect(() => updateWeightFaceHelp(form, true)).not.toThrow();
		expect(form.querySelector('[data-field="fontWeight"]').hasAttribute('aria-describedby')).toBe(false);
	});
});

describe('updateItalicFaceHelp (Boldguard, #466)', () => {
	const { updateItalicFaceHelp } = require('../assets/js/admin.js');
	const WARNING = 'This font has no italic face. The page shows the upright face.';
	const GENERAL = 'While Boldguard is on, a font with no italic face shows the upright face.';

	function italicForm() {
		const form = document.createElement('form');
		form.innerHTML = `
			<select id="typost-ps-edit-font-7" data-field="fontId">
				<option value="0">Default (theme font)</option>
				<option value="12" data-italic="0">Upright only</option>
				<option value="13" data-italic="1">Has italic</option>
				<option value="14">Unknown</option>
			</select>
			<select id="typost-ps-edit-font-style-7" data-field="fontStyle">
				<option value="">Default</option><option value="normal">Normal</option>
				<option value="italic">Italic</option><option value="oblique">Oblique</option>
			</select>
			<span class="typost-ps-edit-help typost-ps-edit-italic-face" id="typost-ps-edit-italic-face-7" hidden></span>
		`;
		document.body.appendChild(form);
		return form;
	}
	function choose(form, fontId, style) {
		form.querySelector('[data-field="fontId"]').value = fontId;
		form.querySelector('[data-field="fontStyle"]').value = style;
	}
	const help = (form) => form.querySelector('.typost-ps-edit-italic-face');
	const select = (form) => form.querySelector('[data-field="fontStyle"]');

	afterEach(() => {
		document.body.innerHTML = '';
	});

	test.each([
		[ 'italic in a font with no italic face', '12', 'italic', WARNING ],
		[ 'oblique in a font with no italic face', '12', 'oblique', WARNING ],
		[ 'upright in a font with no italic face', '12', 'normal', GENERAL ],
		[ 'italic in a font with an italic face', '13', 'italic', GENERAL ],
		[ 'italic in a font with no face data', '14', 'italic', GENERAL ],
		[ 'italic in the theme font', '0', 'italic', GENERAL ],
	])('Boldguard on, %s', (label, fontId, style, text) => {
		const form = italicForm();
		choose(form, fontId, style);
		updateItalicFaceHelp(form, true);
		expect(help(form).hidden).toBe(false);
		expect(help(form).textContent).toBe(text);
		expect(select(form).getAttribute('aria-describedby')).toBe('typost-ps-edit-italic-face-7');
	});

	test('Boldguard off: no help, and the select is not described by the hidden element', () => {
		const form = italicForm();
		choose(form, '12', 'italic');
		updateItalicFaceHelp(form, true);
		updateItalicFaceHelp(form, false);
		expect(help(form).hidden).toBe(true);
		expect(help(form).textContent).toBe('');
		expect(select(form).hasAttribute('aria-describedby')).toBe(false);
	});

	test('a form without the help element is left alone', () => {
		const form = italicForm();
		help(form).remove();
		expect(() => updateItalicFaceHelp(form, true)).not.toThrow();
		expect(select(form).hasAttribute('aria-describedby')).toBe(false);
	});
});
