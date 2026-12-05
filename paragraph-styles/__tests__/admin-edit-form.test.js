/**
 * Tests for the admin edit form in paragraph-styles/assets/js/admin.js
 * (#221): fill from a stored style, read back, and build the PATCH body
 * with ps-utils' buildPropertiesForStyleSave(). The jQuery wiring is inert
 * here: no jQuery global.
 *
 * The fixture mirrors the <template> in includes/admin-tab.php; the PHP
 * test ParagraphStylesAdminEditFormTest checks the template carries the
 * same data-field names (FORM_FIELDS).
 */

const {
	suffixIds,
	sizeModeOf,
	updateConditionalFields,
	fillEditForm,
	updateResetToBase,
	readEditForm,
	validateEditValues,
	buildEditPayload,
	resolveEditFontSizeUnit,
	showFormError,
	clearFormError,
	withUserLocale,
	replaceCardParts,
	replaceStyleCss,
} = require('../assets/js/admin.js');

const FEATURES = ['liga', 'dlig', 'ss01', 'swsh', 'smcp'];

function buildTemplate() {
	const template = document.createElement('template');
	template.id = 'typost-ps-edit-form-template';
	template.innerHTML = `
		<form class="typost-ps-edit-form-inner" novalidate>
			<label for="typost-ps-edit-name">Name:</label>
			<input type="text" id="typost-ps-edit-name" class="typost-ps-edit-name" data-field="name" />
			<select id="typost-ps-edit-font" data-field="fontId">
				<option value="0">Default (theme font)</option>
				<option value="12">Bookmania</option>
				<option value="36">Fraunces</option>
			</select>
			<select data-field="fontWeight">
				<option value="">Default</option>
				${['100', '200', '300', '400', '500', '600', '700', '800', '900'].map((w) => `<option value="${w}">${w}</option>`).join('')}
			</select>
			<select data-field="fontStyle">
				<option value="">Default</option><option value="normal">Normal</option>
				<option value="italic">Italic</option><option value="oblique">Oblique</option>
			</select>
			<select data-field="sizeMode">
				<option value="inherit">Default</option><option value="fixed">Fixed</option>
				<option value="responsive">Responsive</option><option value="fit">Fit</option>
			</select>
			<div data-show-for-size="fixed"><input type="number" data-field="fontSize" /></div>
			<div data-show-for-size="responsive fit">
				<input type="number" data-field="fontSizeMin" />
				<input type="number" data-field="fontSizePreferred" />
				<input type="number" data-field="fontSizeMax" />
			</div>
			<div data-show-for-size="fit"><input type="number" data-field="fitMaxSize" /></div>
			<input type="number" data-field="letterSpacing" />
			<input type="number" data-field="lineHeight" />
			<input type="number" data-field="initialHang" />
			<select data-field="textCase">
				<option value="">Default</option>
				${['none', 'uppercase', 'lowercase', 'capitalize', 'small-caps', 'all-small-caps'].map((c) => `<option value="${c}">${c}</option>`).join('')}
			</select>
			<p data-show-for-case="small-caps all-small-caps">
				<input type="checkbox" id="typost-ps-edit-fake" data-field="fakeSmallCaps" />
				<label for="typost-ps-edit-fake">Allow fake small caps</label>
			</p>
			<p data-show-for-size="fit">Fit uses no alignment</p>
			<div data-show-for-size="inherit fixed responsive">
				<select id="typost-ps-edit-alignment" data-field="alignment" aria-describedby="typost-ps-edit-alignment-help">
					<option value="">Default</option>
					${['start', 'center', 'end', 'justify'].map((a) => `<option value="${a}">${a}</option>`).join('')}
				</select>
				<span id="typost-ps-edit-alignment-help">Start and End follow the text direction.</span>
				<p data-show-for-align="justify">
					<select data-field="alignLast">
						${['', 'center', 'end', 'justify'].map((a) => `<option value="${a}">${a || 'start'}</option>`).join('')}
					</select>
				</p>
			</div>
			<p class="typost-ps-edit-justify-note" id="typost-ps-edit-justify-note" data-show-for-align="justify">Justified text is harder to read</p>
			<div data-show-for-size="inherit fixed responsive">
				<input type="number" data-field="wordSpacing" />
				<select data-field="textWrap">
					<option value="">Normal</option><option value="balance">Balance lines</option><option value="pretty">Avoid short last lines</option>
				</select>
			</div>
			<p data-show-for-size="fit">Fit uses no hyphenation</p>
			<div data-show-for-size="inherit fixed responsive">
				<input type="checkbox" id="typost-ps-edit-hyphens" data-field="hyphens" aria-describedby="typost-ps-edit-hyphens-help" />
				<label for="typost-ps-edit-hyphens">Hyphenate</label>
				<span id="typost-ps-edit-hyphens-help">Browsers hyphenate only when they know the page language</span>
				<div data-show-for-hyphens="auto">
					<input type="number" data-field="hyphenateLimitWord" min="1" max="20" step="1" />
					<input type="number" data-field="hyphenateLimitBefore" min="1" max="20" step="1" />
					<input type="number" data-field="hyphenateLimitAfter" min="1" max="20" step="1" />
					<input type="text" data-field="hyphenateCharacter" maxlength="8" />
				</div>
			</div>
			${['indentStart', 'indentEnd', 'firstLineIndent', 'spaceBefore', 'spaceAfter'].map((key) => `
				<p${key.indexOf('space') === 0 ? '' : ' data-show-for-size="inherit fixed responsive"'}>
					<input type="number" id="typost-ps-edit-${key}" data-field="${key}" step="any" />
					<select data-field="${key}Unit"><option value="em">em</option><option value="px">px</option></select>
				</p>`).join('')}
			<p data-show-for-size="inherit fixed responsive">
				<input type="checkbox" id="typost-ps-edit-indent-after-same" data-field="indentAfterSame" />
				<label for="typost-ps-edit-indent-after-same">Indent the first line only after a paragraph with the same style</label>
			</p>
			<div role="group" aria-labelledby="typost-ps-edit-features-ligatures">
				<p id="typost-ps-edit-features-ligatures">Ligatures</p>
				${FEATURES.map((f) => `<input type="checkbox" data-feature value="${f}" />`).join('')}
			</div>
			<div data-extra-features hidden></div>
			<input type="text" id="typost-ps-edit-axes" data-field="fontVariationSettings" aria-describedby="typost-ps-edit-axes-help" />
			<span id="typost-ps-edit-axes-help">help</span>
			<p class="typost-ps-edit-error" id="typost-ps-edit-error" role="alert" hidden></p>
			<button type="submit" class="typost-ps-save-edit-btn">Save</button>
		</form>`;
	return template;
}

function openForm(style, fontLabel = '', unit) {
	const fragment = buildTemplate().content.cloneNode(true);
	suffixIds(fragment, style.id);
	const container = document.createElement('div');
	container.appendChild(fragment);
	document.body.appendChild(container);
	const form = container.querySelector('form');
	fillEditForm(form, style, fontLabel, unit);
	return { form, baseline: readEditForm(form) };
}

function setField(form, name, value) {
	const el = form.querySelector(`[data-field="${name}"]`);
	if (el.type === 'checkbox') {
		el.checked = value;
	} else {
		el.value = String(value);
	}
}

function setFeature(form, tag, checked) {
	form.querySelector(`input[data-feature][value="${tag}"]`).checked = checked;
}

const RICH_STYLE = {
	id: 4,
	name: 'Pull quote',
	properties: {
		fontId: 36,
		fontWeight: '600',
		fontStyle: 'italic',
		fontSize: 'responsive',
		fontSizeUnit: 'rem',
		fontSizeMin: 18,
		fontSizePreferred: 24,
		fontSizeMax: 48,
		letterSpacing: 25,
		lineHeight: 1.4,
		features: ['swsh', 'liga'],
		fontVariationSettings: '"wght" 650, "wdth" 80',
		initialHang: 0.5,
		textCase: 'small-caps',
		fakeSmallCaps: false,
	},
};

afterEach(() => {
	document.body.innerHTML = '';
	document.head.innerHTML = '';
});

describe('suffixIds', () => {
	test('suffixes ids and every reference to them', () => {
		const fragment = buildTemplate().content.cloneNode(true);
		suffixIds(fragment, 7);
		expect(fragment.querySelector('#typost-ps-edit-name-7')).not.toBeNull();
		expect(fragment.querySelector('label[for="typost-ps-edit-name-7"]')).not.toBeNull();
		expect(fragment.querySelector('[aria-describedby="typost-ps-edit-axes-help-7"]')).not.toBeNull();
		expect(fragment.querySelector('[aria-labelledby="typost-ps-edit-features-ligatures-7"]')).not.toBeNull();
		expect(fragment.querySelector('#typost-ps-edit-name')).toBeNull();
	});
});

describe('sizeModeOf', () => {
	test.each([
		['responsive', 'responsive'],
		['fit', 'fit'],
		['24', 'fixed'],
		[36.5, 'fixed'],
		['0', 'inherit'],
		['inherit', 'inherit'],
		[undefined, 'inherit'],
		['', 'inherit'],
	])('%p → %s', (fontSize, mode) => {
		expect(sizeModeOf(fontSize)).toBe(mode);
	});
});

describe('fill and read', () => {
	test('the form shows every stored property', () => {
		const { form, baseline } = openForm(RICH_STYLE, 'Fraunces');
		expect(baseline).toMatchObject({
			name: 'Pull quote',
			fontId: 36,
			fontWeight: '600',
			fontStyle: 'italic',
			sizeMode: 'responsive',
			fontSizeMin: 18,
			fontSizePreferred: 24,
			fontSizeMax: 48,
			letterSpacing: 25,
			lineHeight: 1.4,
			initialHang: 0.5,
			textCase: 'small-caps',
			fakeSmallCaps: false,
			features: ['swsh', 'liga'],
			fontVariationSettings: '"wght" 650, "wdth" 80',
		});
		// Small caps shows the fake small caps toggle; responsive hides fixed and fit
		expect(form.querySelector('[data-show-for-case]').hidden).toBe(false);
		expect(form.querySelector('[data-show-for-size="fixed"]').hidden).toBe(true);
		expect(form.querySelector('[data-show-for-size="responsive fit"]').hidden).toBe(false);
		expect(form.querySelector('[data-show-for-size="fit"]').hidden).toBe(true);
	});

	test('a deleted font and an off-list weight are offered, labeled by the card', () => {
		const { form, baseline } = openForm(
			{ id: 2, name: 'Old', properties: { fontId: 99, fontWeight: '350' } },
			'Deleted font, shown in the default font'
		);
		const font = form.querySelector('[data-field="fontId"]');
		expect(font.value).toBe('99');
		expect(font.selectedOptions[0].textContent).toBe('Deleted font, shown in the default font');
		expect(baseline.fontId).toBe(99);
		expect(baseline.fontWeight).toBe('350');
	});

	test('a feature the list does not offer stays checked', () => {
		const { form, baseline } = openForm({ id: 3, name: 'X', properties: { features: ['cv01', 'liga'] } });
		const extra = form.querySelector('[data-extra-features]');
		expect(extra.hidden).toBe(false);
		expect(extra.querySelector('input[value="cv01"]').checked).toBe(true);
		expect(baseline.features).toEqual(['cv01', 'liga']);
	});

	test('a style without a size gets default slider values for a later switch', () => {
		const { form } = openForm({ id: 5, name: 'Plain', properties: {} });
		expect(form.querySelector('[data-field="sizeMode"]').value).toBe('inherit');
		expect(form.querySelector('[data-field="fontSizeMin"]').value).toBe('16');
		expect(form.querySelector('[data-field="fontSizePreferred"]').value).toBe('24');
		expect(form.querySelector('[data-field="fontSizeMax"]').value).toBe('32');
		expect(form.querySelector('[data-show-for-case]').hidden).toBe(true);
	});

	test('the fixed size takes whole steps for px and any step for rem', () => {
		const sizeInput = (unit) => openForm({ id: 15, name: 'S', properties: {} }, '', unit).form.querySelector('[data-field="fontSize"]');
		expect(sizeInput('px').getAttribute('step')).toBe('1');
		expect(sizeInput('rem').getAttribute('step')).toBe('any');
	});

	test('changing the size mode shows its fields', () => {
		const { form } = openForm({ id: 5, name: 'Plain', properties: {} });
		setField(form, 'sizeMode', 'fit');
		updateConditionalFields(form);
		expect(form.querySelector('[data-show-for-size="responsive fit"]').hidden).toBe(false);
		expect(form.querySelector('[data-show-for-size="fit"]').hidden).toBe(false);
		expect(form.querySelector('[data-show-for-size="fixed"]').hidden).toBe(true);
	});
});

describe('resolveEditFontSizeUnit', () => {
	test.each([
		[{ fontSize: '24' }, 'rem', 'px'],
		[{ fontSize: 'fit', fontSizeUnit: 'px' }, 'rem', 'px'],
		[{ fontSize: '24', fontSizeUnit: 'rem' }, 'px', 'rem'],
		[{ fontSize: 'responsive', fontSizeUnit: 'rem' }, 'px', 'rem'],
		[{}, 'rem', 'rem'],
		[{}, 'px', 'px'],
		[{ fontSize: '0', fontSizeUnit: 'px' }, 'rem', 'rem'],
		[undefined, undefined, 'rem'],
	])('%p with new-content unit %p → %s', (properties, newUnit, unit) => {
		// The rule buildPropertiesForStyleSave() applies on an update
		expect(resolveEditFontSizeUnit(properties, newUnit)).toBe(unit);
	});
});

describe('buildEditPayload', () => {
	test('an untouched form sends only the name (a rename stays a rename)', () => {
		const { form, baseline } = openForm(RICH_STYLE);
		setField(form, 'name', 'Pull quote large');
		const payload = buildEditPayload(readEditForm(form), baseline, RICH_STYLE, 'rem');
		expect(payload).toEqual({ name: 'Pull quote large' });
	});

	test('one change sends the full set, every other property unchanged', () => {
		const { form, baseline } = openForm(RICH_STYLE);
		setField(form, 'lineHeight', '1.8');
		const payload = buildEditPayload(readEditForm(form), baseline, RICH_STYLE, 'px');
		expect(payload.name).toBe('Pull quote');
		expect(payload.properties).toEqual({ ...RICH_STYLE.properties, lineHeight: 1.8 });
	});

	test('a pre-#233 px size keeps px, whatever the site setting', () => {
		const style = { id: 6, name: 'Legacy', properties: { fontSize: '24', lineHeight: 1.2 } };
		const { form, baseline } = openForm(style);
		setField(form, 'lineHeight', '1.5');
		const payload = buildEditPayload(readEditForm(form), baseline, style, 'rem');
		expect(payload.properties).toEqual({ fontSize: '24', fontSizeUnit: 'px', lineHeight: 1.5 });
	});

	test('a rem size keeps rem under the px setting when its size changes', () => {
		const style = { id: 7, name: 'Rem', properties: { fontSize: 'responsive', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64 } };
		const { form, baseline } = openForm(style);
		setField(form, 'fontSizeMax', '72');
		const payload = buildEditPayload(readEditForm(form), baseline, style, 'px');
		expect(payload.properties).toEqual({ fontSize: 'responsive', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 72 });
	});

	test.each([['px'], ['rem']])('a size added to a style without one takes the new-content unit (%s)', (unit) => {
		const style = { id: 8, name: 'Plain', properties: { lineHeight: 1.4 } };
		const { form, baseline } = openForm(style);
		setField(form, 'sizeMode', 'responsive');
		const payload = buildEditPayload(readEditForm(form), baseline, style, unit);
		expect(payload.properties).toEqual({
			fontSize: 'responsive',
			fontSizeUnit: unit,
			fontSizeMin: 16,
			fontSizePreferred: 24,
			fontSizeMax: 32,
			lineHeight: 1.4,
		});
	});

	test('a fit style keeps its cap and fallback clamp', () => {
		const style = { id: 9, name: 'Fit', properties: { fontSize: 'fit', fontSizeUnit: 'rem', fitMaxSize: 120, fontSizeMin: 20, fontSizePreferred: 40, fontSizeMax: 80 } };
		const { form, baseline } = openForm(style);
		setFeature(form, 'dlig', true);
		const payload = buildEditPayload(readEditForm(form), baseline, style, 'rem');
		expect(payload.properties).toEqual({ ...style.properties, features: ['dlig'] });
	});

	test('switching to a fixed size drops the trio', () => {
		const { form, baseline } = openForm(RICH_STYLE);
		setField(form, 'sizeMode', 'fixed');
		setField(form, 'fontSize', '36.5');
		const { properties } = buildEditPayload(readEditForm(form), baseline, RICH_STYLE, 'rem');
		expect(properties.fontSize).toBe('36.5');
		expect(properties.fontSizeUnit).toBe('rem');
		expect(properties).not.toHaveProperty('fontSizeMin');
		expect(properties).not.toHaveProperty('fontSizePreferred');
		expect(properties).not.toHaveProperty('fontSizeMax');
	});

	test('a fixed px size is stored as the whole number the CSS writes', () => {
		// The px generators write intval() of the size, so 24.9 renders 24px
		const style = { id: 12, name: 'Legacy', properties: { fontSize: '24' } };
		const { form, baseline } = openForm(style, '', 'px');
		setField(form, 'fontSize', '30.9');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem').properties).toEqual({ fontSize: '30', fontSizeUnit: 'px' });
		// 24.9 renders as the stored 24, so nothing changes
		setField(form, 'fontSize', '24.9');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem')).toEqual({ name: 'Legacy' });
	});

	test('a stored decimal px size keeps its rendered size when another value changes', () => {
		const style = { id: 13, name: 'Legacy', properties: { fontSize: '24.5', lineHeight: 1.2 } };
		const { form, baseline } = openForm(style, '', 'px');
		// Untouched, nothing is rewritten
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem')).toEqual({ name: 'Legacy' });
		setField(form, 'lineHeight', '1.5');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem').properties).toEqual({ fontSize: '24', fontSizeUnit: 'px', lineHeight: 1.5 });
	});

	test('a fixed size added to a sizeless style under the px setting is whole', () => {
		const style = { id: 14, name: 'Plain', properties: {} };
		const { form, baseline } = openForm(style, '', 'px');
		setField(form, 'sizeMode', 'fixed');
		setField(form, 'fontSize', '18.5');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'px').properties).toEqual({ fontSize: '18', fontSizeUnit: 'px' });
		// Under the rem setting the decimal stays
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem').properties).toEqual({ fontSize: '18.5', fontSizeUnit: 'rem' });
	});

	test('clearing values removes them (Default font, weight, style, hang, case, axes)', () => {
		const { form, baseline } = openForm(RICH_STYLE);
		setField(form, 'fontId', '0');
		setField(form, 'fontWeight', '');
		setField(form, 'fontStyle', '');
		setField(form, 'sizeMode', 'inherit');
		setField(form, 'letterSpacing', '0');
		setField(form, 'lineHeight', '');
		setField(form, 'initialHang', '0');
		setField(form, 'textCase', '');
		setField(form, 'fontVariationSettings', '');
		setFeature(form, 'swsh', false);
		setFeature(form, 'liga', false);
		const payload = buildEditPayload(readEditForm(form), baseline, RICH_STYLE, 'rem');
		expect(payload.properties).toEqual({});
	});

	test('features keep their stored order; new ones follow', () => {
		const { form, baseline } = openForm(RICH_STYLE);
		setFeature(form, 'ss01', true);
		const { properties } = buildEditPayload(readEditForm(form), baseline, RICH_STYLE, 'rem');
		expect(properties.features).toEqual(['swsh', 'liga', 'ss01']);
	});

	test('fake small caps is stored only when off with a small caps value', () => {
		const style = { id: 10, name: 'Caps', properties: { textCase: 'uppercase' } };
		const { form, baseline } = openForm(style);
		setField(form, 'textCase', 'all-small-caps');
		setField(form, 'fakeSmallCaps', false);
		let { properties } = buildEditPayload(readEditForm(form), baseline, style, 'rem');
		expect(properties).toEqual({ textCase: 'all-small-caps', fakeSmallCaps: false });

		setField(form, 'fakeSmallCaps', true);
		({ properties } = buildEditPayload(readEditForm(form), baseline, style, 'rem'));
		expect(properties).toEqual({ textCase: 'all-small-caps' });
	});

	test('the hang is normalized like the editors (capped at 1, three decimals)', () => {
		const style = { id: 11, name: 'Hang', properties: {} };
		const { form, baseline } = openForm(style);
		setField(form, 'initialHang', '1.5');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem').properties).toEqual({ initialHang: 1 });
		setField(form, 'initialHang', '0.12345');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem').properties).toEqual({ initialHang: 0.123 });
	});
});

describe('validateEditValues', () => {
	function valuesFor(style, edits = {}) {
		const { form } = openForm(style);
		Object.keys(edits).forEach((key) => setField(form, key, edits[key]));
		return validateEditValues(readEditForm(form));
	}

	test('a filled form is valid', () => {
		expect(valuesFor(RICH_STYLE)).toBeNull();
	});

	test('the name is required', () => {
		expect(valuesFor(RICH_STYLE, { name: '  ' })).toMatchObject({ field: 'name' });
	});

	test('a fixed size must be above 0', () => {
		expect(valuesFor(RICH_STYLE, { sizeMode: 'fixed', fontSize: '' })).toMatchObject({ field: 'fontSize' });
		expect(valuesFor(RICH_STYLE, { sizeMode: 'fixed', fontSize: '0' })).toMatchObject({ field: 'fontSize' });
		expect(valuesFor(RICH_STYLE, { sizeMode: 'fixed', fontSize: '24' })).toBeNull();
	});

	test('responsive and fit need all three sizes', () => {
		expect(valuesFor(RICH_STYLE, { fontSizePreferred: '' })).toMatchObject({ field: 'fontSizePreferred' });
		expect(valuesFor(RICH_STYLE, { sizeMode: 'fit', fontSizeMax: '0' })).toMatchObject({ field: 'fontSizeMax' });
		// Hidden trio values do not block a style with no size
		expect(valuesFor(RICH_STYLE, { sizeMode: 'inherit', fontSizeMin: '' })).toBeNull();
	});

	test('axis settings must be pairs the CSS generators keep', () => {
		expect(valuesFor(RICH_STYLE, { fontVariationSettings: '"wght" 650,"opsz" 12.5' })).toBeNull();
		expect(valuesFor(RICH_STYLE, { fontVariationSettings: 'wght 650' })).toMatchObject({ field: 'fontVariationSettings' });
		expect(valuesFor(RICH_STYLE, { fontVariationSettings: '"wght" 650, ' })).toMatchObject({ field: 'fontVariationSettings' });
		expect(valuesFor(RICH_STYLE, { fontVariationSettings: '"weight" 650' })).toMatchObject({ field: 'fontVariationSettings' });
	});

	test('a stored axis value the check rejects does not block other changes', () => {
		// Single quotes and exponents come from the editor; the form keeps them
		const style = { id: 16, name: 'Axes', properties: { fontVariationSettings: "'wght' 450, \"opsz\" 1e-7" } };
		const { form, baseline } = openForm(style);
		setField(form, 'name', 'Axes renamed');
		expect(validateEditValues(readEditForm(form), { baseline })).toBeNull();
		// Once the author edits the field, it must be valid
		setField(form, 'fontVariationSettings', "'wght' 500");
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'fontVariationSettings' });
	});

	test('a fixed px size must be at least 1 once made whole', () => {
		const { form } = openForm({ id: 17, name: 'Px', properties: { fontSize: '24' } }, '', 'px');
		setField(form, 'fontSize', '0.5');
		expect(validateEditValues(readEditForm(form), { unit: 'px' })).toMatchObject({ field: 'fontSize' });
		expect(validateEditValues(readEditForm(form), { unit: 'rem' })).toBeNull();
	});
});

describe('fixed size and letter spacing ranges (#542)', () => {
	const fs = require('fs');
	const path = require('path');
	const { stateFromEditValues } = require('../assets/js/admin.js');
	const utils = require('../assets/js/lib/ps-utils.js');
	const php = fs.readFileSync(path.join(__dirname, '../paragraph-styles.php'), 'utf8');
	const adminSource = fs.readFileSync(path.join(__dirname, '../assets/js/admin.js'), 'utf8');

	const SIZE_MESSAGE = 'Enter a size greater than 0 and up to 1000000.';
	const SPACING_MESSAGE = 'Enter a value from -10000 to 10000.';
	const ABOVE_ZERO = 'Enter a size greater than 0.';

	// A fixed-size style with letter spacing, in rem or px
	function check(edits, unit = 'rem') {
		const { form, baseline } = openForm({ id: 31, name: 'Ranges', properties: { fontSize: '24', fontSizeUnit: unit, letterSpacing: 25 } }, '', unit);
		Object.keys(edits).forEach((key) => setField(form, key, edits[key]));
		const values = readEditForm(form);
		return { error: validateEditValues(values, { baseline, unit }), values };
	}

	test('the limits are the server\'s: the PHP constants equal the ps-utils exports', () => {
		expect(Number(/const FONT_SIZE_MAX = (\d+);/.exec(php)[1])).toBe(utils.FONT_SIZE_MAX);
		expect(Number(/const LETTER_SPACING_MAX = (\d+);/.exec(php)[1])).toBe(utils.LETTER_SPACING_MAX);
		expect(utils.FONT_SIZE_MAX).toBe(1000000);
		expect(utils.LETTER_SPACING_MAX).toBe(10000);
	});

	test('admin.js reads the limits from ps-utils and keeps no copy of its own', () => {
		expect(adminSource).toContain('getUtils().LETTER_SPACING_MAX');
		expect(adminSource).toContain('getUtils().isStorableFixedSize(');
		expect(adminSource).not.toMatch(/(FONT_SIZE_MAX|LETTER_SPACING_MAX)\s*=/);
	});

	test('the messages name the limits', () => {
		expect(SIZE_MESSAGE).toContain(String(utils.FONT_SIZE_MAX));
		expect(SPACING_MESSAGE).toContain('-' + utils.LETTER_SPACING_MAX + ' to ' + utils.LETTER_SPACING_MAX);
		expect(adminSource).toContain("__('" + SIZE_MESSAGE + "', 'typost-paragraph-styles')");
		expect(adminSource).toContain("__('" + SPACING_MESSAGE + "', 'typost-paragraph-styles')");
	});

	test('letter spacing: -10000 to 10000 save, one more either way does not', () => {
		['10000', '-10000', '0', '', '25', '-200', '10000.4', '-10000.5'].forEach((value) => {
			expect([value, check({ letterSpacing: value }).error]).toEqual([value, null]);
		});
		['10001', '-10001', '10000.5', '1000000', '-1e9'].forEach((value) => {
			expect([value, check({ letterSpacing: value }).error]).toEqual([value, { field: 'letterSpacing', message: SPACING_MESSAGE }]);
		});
	});

	test('fixed size: up to 1000000 saves, above it does not', () => {
		['1000000', '10000', '10001', '24', '18.5', '0.5', '1e3'].forEach((value) => {
			expect([value, check({ fontSize: value }).error]).toEqual([value, null]);
		});
		['1000000.5', '1000001', '2e6', '0.0000001'].forEach((value) => {
			expect([value, check({ fontSize: value }).error]).toEqual([value, { field: 'fontSize', message: SIZE_MESSAGE }]);
		});
	});

	test('fixed size: empty, 0, negative and text keep the "greater than 0" message', () => {
		['', '0', '-5', 'abc'].forEach((value) => {
			expect([value, check({ fontSize: value }).error]).toEqual([value, { field: 'fontSize', message: ABOVE_ZERO }]);
		});
	});

	test('fixed px size: the whole number is what is checked, as it is what is saved', () => {
		expect(check({ fontSize: '1000000.5' }, 'px').error).toBeNull();
		expect(check({ fontSize: '1000001' }, 'px').error).toEqual({ field: 'fontSize', message: SIZE_MESSAGE });
	});

	test('a style with no size is not checked', () => {
		expect(check({ sizeMode: 'inherit', fontSize: '5000000' }).error).toBeNull();
		expect(check({ sizeMode: 'responsive', fontSize: '5000000' }).error).toBeNull();
	});

	test('every size and spacing the check lets through is stored by the server as sent', () => {
		// sanitize_properties(): a fixed size matches this pattern, is above 0 and up to the limit
		const pattern = /preg_match\( '\/(.+?)\/D', \$size \) && \$size > 0 && \$size <= self::FONT_SIZE_MAX/.exec(php);
		expect(pattern).not.toBeNull();
		const serverKeeps = (size) => new RegExp(pattern[1]).test(size) && Number(size) > 0 && Number(size) <= utils.FONT_SIZE_MAX;
		const sizes = ['1000000', '1000000.5', '1000001', '24', '18.5', '0.5', '1e3', '2e6', '0.0000001', '0.000001', '.5', '5.'];
		['rem', 'px'].forEach((unit) => {
			sizes.forEach((value) => {
				const { error, values } = check({ fontSize: value }, unit);
				const sent = stateFromEditValues(values, unit).fontSize;
				if (error === null) {
					expect([unit, value, sent, serverKeeps(sent)]).toEqual([unit, value, sent, true]);
				} else {
					expect([unit, value, sent, serverKeeps(sent)]).toEqual([unit, value, sent, false]);
				}
			});
		});
		['10000', '-10000', '10000.4', '10001', '-10001'].forEach((value) => {
			const { error, values } = check({ letterSpacing: value });
			const sent = stateFromEditValues(values, 'rem').letterSpacing;
			// The server holds the value to the range: in range, it stores what is sent
			expect([value, error === null]).toEqual([value, Math.abs(sent) <= utils.LETTER_SPACING_MAX]);
		});
	});

	test('isStorableFixedSize is the server\'s rule', () => {
		const pattern = /preg_match\( '\/(.+?)\/D', \$size \)/.exec(php)[1];
		['1000000', '1000000.5', '24', '0', '0.0', '.5', '5.', '+5', '-5', '1e3', '0x1A', ' 5', '5 ', '1,5', 'abc', '', '00012'].forEach((value) => {
			const server = new RegExp(pattern).test(value) && Number(value) > 0 && Number(value) <= 1000000;
			expect([value, utils.isStorableFixedSize(value)]).toEqual([value, server]);
		});
		expect(utils.isStorableFixedSize(null)).toBe(false);
		expect(utils.isStorableFixedSize(undefined)).toBe(false);
		expect(utils.isStorableFixedSize(24)).toBe(true);
	});

	test('a value stored before #387 that the author did not change does not block a save', () => {
		// The server already holds these: the size renders nothing and the
		// spacing renders as 10em, so saving other changes changes no output
		const { form, baseline } = openForm({ id: 32, name: 'Old', properties: { fontSize: '2000000', letterSpacing: 20000 } }, '', 'rem');
		setField(form, 'name', 'Old renamed');
		expect(validateEditValues(readEditForm(form), { baseline, unit: 'rem' })).toBeNull();
		setField(form, 'letterSpacing', '20001');
		expect(validateEditValues(readEditForm(form), { baseline, unit: 'rem' })).toEqual({ field: 'letterSpacing', message: SPACING_MESSAGE });
		setField(form, 'letterSpacing', '20000');
		setField(form, 'fontSize', '2000001');
		expect(validateEditValues(readEditForm(form), { baseline, unit: 'rem' })).toEqual({ field: 'fontSize', message: SIZE_MESSAGE });
	});

	test('the error is shown like the indent errors: on the field, described by the alert box, focused', () => {
		const { form, baseline } = openForm({ id: 33, name: 'Shown', properties: { fontSize: '24', letterSpacing: 25 } }, '', 'rem');
		setField(form, 'letterSpacing', '10001');
		const error = validateEditValues(readEditForm(form), { baseline, unit: 'rem' });
		showFormError(form, error);
		const input = form.querySelector('[data-field="letterSpacing"]');
		const box = form.querySelector('.typost-ps-edit-error');
		expect(box.getAttribute('role')).toBe('alert');
		expect(box.hidden).toBe(false);
		expect(box.textContent).toBe(SPACING_MESSAGE);
		expect(input.getAttribute('aria-invalid')).toBe('true');
		expect(input.getAttribute('aria-describedby')).toBe(box.id);
		expect(document.activeElement).toBe(input);
	});

	test('the first invalid field in the form is the one reported', () => {
		// Size comes before letter spacing in the form
		expect(check({ fontSize: '2e6', letterSpacing: '10001' }).error).toMatchObject({ field: 'fontSize' });
		// Letter spacing comes before the indents
		expect(check({ letterSpacing: '10001', indentStart: '-1' }).error).toMatchObject({ field: 'letterSpacing' });
	});
});

describe('text a number field cannot read (#552)', () => {
	const NUMBER_MESSAGE = 'Enter a number.';
	const STYLE = {
		id: 41,
		name: 'Body',
		properties: {
			fontSize: '24', fontSizeUnit: 'rem', letterSpacing: 25, lineHeight: 1.4, initialHang: 0.5, wordSpacing: 50,
			indentStart: '1em', indentEnd: '2em', firstLineIndent: '-1em', spaceBefore: '0.5em', spaceAfter: '12px',
		},
	};
	const FIT_STYLE = {
		id: 42,
		name: 'Fit',
		properties: { fontSize: 'fit', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fitMaxSize: 120, letterSpacing: 25 },
	};
	// Every field the form reads with numberOf() or lengthOf() and shows
	// outside fit mode, in form order
	const SHOWN = ['letterSpacing', 'lineHeight', 'initialHang', 'wordSpacing', 'indentStart', 'indentEnd', 'firstLineIndent', 'spaceBefore', 'spaceAfter'];

	// What Firefox does with "abc" in a number field: the value is empty
	// and validity.badInput is true. jsdom has no badInput, so it is set.
	function typeText(form, name) {
		const input = form.querySelector(`[data-field="${name}"]`);
		input.value = '';
		Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } });
		return input;
	}

	function check(style, edits = {}, bad = []) {
		const { form, baseline } = openForm(style, '', 'rem');
		Object.keys(edits).forEach((key) => setField(form, key, edits[key]));
		bad.forEach((name) => typeText(form, name));
		const values = readEditForm(form);
		return { form, baseline, values, error: validateEditValues(values, { baseline, unit: 'rem' }) };
	}

	test('each shown field with text it cannot read shows a message on that field', () => {
		SHOWN.forEach((name) => {
			expect([name, check(STYLE, {}, [name]).error]).toEqual([name, { field: name, message: NUMBER_MESSAGE }]);
		});
		expect(check(FIT_STYLE, {}, ['fitMaxSize']).error).toEqual({ field: 'fitMaxSize', message: NUMBER_MESSAGE });
	});

	test('the form reads such text as NaN, not as 0 or none', () => {
		const { values } = check(STYLE, {}, ['letterSpacing', 'indentStart']);
		expect(values.letterSpacing).toBeNaN();
		expect(values.indentStart).toBeNaN();
		expect(values.lineHeight).toBe(1.4);
		expect(values.indentEnd).toBe('2em');
	});

	test('an empty field saves as before: 0 or none, with no message', () => {
		const { values, baseline, error } = check(STYLE, { letterSpacing: '', lineHeight: '', initialHang: '', wordSpacing: '', indentStart: '', spaceAfter: '' });
		expect(error).toBeNull();
		expect(values.letterSpacing).toBe(0);
		expect(values.indentStart).toBe('');
		const props = buildEditPayload(values, baseline, STYLE, 'rem').properties;
		['letterSpacing', 'lineHeight', 'initialHang', 'wordSpacing', 'indentStart', 'spaceAfter'].forEach((key) => {
			expect([key, props[key]]).toEqual([key, undefined]);
		});
		expect(props.indentEnd).toBe('2em');
	});

	test('a field the size mode hides is not saved, so its text does not block Save', () => {
		// Fit hides word spacing and the indents; fitOwnValues() drops them
		expect(check(FIT_STYLE, {}, ['wordSpacing', 'indentStart', 'indentEnd', 'firstLineIndent']).error).toBeNull();
		// Space before and after stay in fit mode
		expect(check(FIT_STYLE, {}, ['spaceBefore']).error).toEqual({ field: 'spaceBefore', message: NUMBER_MESSAGE });
		// The fit maximum shows only in fit mode
		expect(check(STYLE, {}, ['fitMaxSize']).error).toBeNull();
	});

	test('the size fields keep their own messages for such text', () => {
		expect(check(STYLE, {}, ['fontSize']).error).toEqual({ field: 'fontSize', message: 'Enter a size greater than 0.' });
		expect(check(FIT_STYLE, {}, ['fontSizePreferred']).error).toEqual({ field: 'fontSizePreferred', message: 'Enter all three sizes, each greater than 0.' });
	});

	test('the first field in the form is the one reported', () => {
		expect(check(STYLE, { fontSize: '0' }, ['letterSpacing']).error).toMatchObject({ field: 'fontSize' });
		expect(check(STYLE, {}, ['spaceAfter', 'lineHeight']).error).toMatchObject({ field: 'lineHeight' });
		expect(check(FIT_STYLE, {}, ['letterSpacing', 'fitMaxSize']).error).toMatchObject({ field: 'fitMaxSize' });
	});

	test('the error is shown like the other field errors: on the field, described by the alert box, focused', () => {
		const { form, error } = check(STYLE, {}, ['letterSpacing']);
		showFormError(form, error);
		const input = form.querySelector('[data-field="letterSpacing"]');
		const box = form.querySelector('.typost-ps-edit-error');
		expect(box.getAttribute('role')).toBe('alert');
		expect(box.hidden).toBe(false);
		expect(box.textContent).toBe(NUMBER_MESSAGE);
		expect(input.getAttribute('aria-invalid')).toBe('true');
		expect(input.getAttribute('aria-describedby')).toBe(box.id);
		expect(document.activeElement).toBe(input);
	});

	test('the message is translatable in the module\'s text domain', () => {
		const source = require('fs').readFileSync(require('path').resolve(__dirname, '../assets/js/admin.js'), 'utf8');
		expect(source).toContain("__('" + NUMBER_MESSAGE + "', 'typost-paragraph-styles')");
	});
});

describe('form errors', () => {
	test('a field error is shown, tied to the field, and focuses it', () => {
		const { form } = openForm(RICH_STYLE);
		showFormError(form, { field: 'fontVariationSettings', message: 'Bad axes' });
		const box = form.querySelector('.typost-ps-edit-error');
		const axes = form.querySelector('[data-field="fontVariationSettings"]');
		expect(box.hidden).toBe(false);
		expect(box.textContent).toBe('Bad axes');
		expect(document.activeElement).toBe(axes);
		expect(axes.getAttribute('aria-invalid')).toBe('true');
		// The help text stays; the error is added
		expect(axes.getAttribute('aria-describedby').split(' ')).toEqual(['typost-ps-edit-axes-help-4', box.id]);
	});

	test('a second error moves the marks to the new field', () => {
		const { form } = openForm(RICH_STYLE);
		showFormError(form, { field: 'name', message: 'Name needed' });
		showFormError(form, { field: 'fontSize', message: 'Size needed' });
		const name = form.querySelector('[data-field="name"]');
		expect(name.hasAttribute('aria-invalid')).toBe(false);
		expect(name.hasAttribute('aria-describedby')).toBe(false);
		expect(form.querySelector('[data-field="fontSize"]').getAttribute('aria-invalid')).toBe('true');
	});

	test('a server error marks no field and focuses Save', () => {
		const { form } = openForm(RICH_STYLE);
		showFormError(form, { field: null, message: 'Too many requests' });
		expect(form.querySelectorAll('[aria-invalid]')).toHaveLength(0);
		expect(document.activeElement).toBe(form.querySelector('.typost-ps-save-edit-btn'));
		expect(form.querySelector('.typost-ps-edit-error').textContent).toBe('Too many requests');
	});

	test('clearFormError restores the fields and hides the box', () => {
		const { form } = openForm(RICH_STYLE);
		showFormError(form, { field: 'fontVariationSettings', message: 'Bad axes' });
		clearFormError(form);
		const box = form.querySelector('.typost-ps-edit-error');
		const axes = form.querySelector('[data-field="fontVariationSettings"]');
		expect(box.hidden).toBe(true);
		expect(box.textContent).toBe('');
		expect(axes.hasAttribute('aria-invalid')).toBe(false);
		expect(axes.getAttribute('aria-describedby')).toBe('typost-ps-edit-axes-help-4');
	});
});

describe('withUserLocale', () => {
	test.each([
		['http://example.test/wp-json/typost/v1/paragraph-styles/4/admin-card', 'http://example.test/wp-json/typost/v1/paragraph-styles/4/admin-card?_locale=user'],
		['http://example.test/?rest_route=/typost/v1/paragraph-styles/4/admin-card', 'http://example.test/?rest_route=/typost/v1/paragraph-styles/4/admin-card&_locale=user'],
	])('%s', (url, expected) => {
		// The REST request otherwise renders in the site language
		expect(withUserLocale(url)).toBe(expected);
	});
});

describe('REST requests ask for the user\'s language (#296)', () => {
	// determine_locale() reads _locale=user only on a JSON request, so every
	// call needs the URL parameter and dataType: 'json' (the Accept header).
	// The save, Reset to Base and delete error messages are shown in the form.
	const source = require('fs').readFileSync(require('path').resolve(__dirname, '../assets/js/admin.js'), 'utf8');
	const calls = source.split('$.ajax({').slice(1).map((rest) => rest.slice(0, rest.indexOf('});')));

	test('the file makes its five REST calls', () => {
		expect(calls).toHaveLength(5);
	});

	test.each(calls.map((call) => [call.match(/url: (.*),/)[1], call]))('%s', (url, call) => {
		expect(url).toMatch(/^withUserLocale\(restUrl \+ .*\)$/);
		expect(call).toMatch(/\bdataType: 'json',/);
	});
});

describe('card refresh', () => {
	test('replaceCardParts swaps the details and the preview', () => {
		const card = document.createElement('div');
		card.innerHTML =
			'<h3>Name</h3>' +
			'<div class="typost-ps-style-card-details" data-font-label="Old"><span>old</span></div>' +
			'<div class="typost-ps-preview"><p>old</p></div>' +
			'<div class="typost-ps-edit-form"></div>';
		replaceCardParts(card, {
			details: '<div class="typost-ps-style-card-details" data-font-label="New"><span>new</span></div>',
			preview: '<div class="typost-ps-preview"><p class="typost-ps-4">new</p></div>',
		});
		expect(card.querySelector('.typost-ps-style-card-details').getAttribute('data-font-label')).toBe('New');
		expect(card.querySelector('.typost-ps-preview p').className).toBe('typost-ps-4');
		expect(card.querySelectorAll('.typost-ps-preview')).toHaveLength(1);
		expect(card.querySelector('.typost-ps-edit-form')).not.toBeNull();
	});

	test('replaceStyleCss replaces the printed rules, not appends to them', () => {
		const printed = document.createElement('style');
		printed.id = 'typost-paragraph-styles-admin-inline-css';
		printed.textContent = '.typost-ps-4 { line-height: 1.4; }';
		document.head.appendChild(printed);

		replaceStyleCss(document, '.typost-ps-4 { font-weight: 700; }');

		expect(document.querySelectorAll('#typost-paragraph-styles-admin-inline-css')).toHaveLength(1);
		expect(printed.textContent).toBe('.typost-ps-4 { font-weight: 700; }');
	});

	test('replaceStyleCss adds the element when the page printed none', () => {
		const el = replaceStyleCss(document, '.typost-ps-1 { font-style: italic; }');
		expect(el.parentNode).toBe(document.head);
		expect(el.textContent).toBe('.typost-ps-1 { font-style: italic; }');
		expect(replaceStyleCss(document, undefined)).toBeNull();
	});
});

describe('Based On (#200)', () => {
	const { resolveStyleList } = require('../assets/js/lib/ps-utils.js');
	const { replaceRelatedCards } = require('../assets/js/admin.js');

	// Client shape, as typostPSAdmin.styles carries it
	const STYLES = resolveStyleList([
		{ id: 1, name: 'Body', properties: { fontId: 36, fontWeight: '400', lineHeight: 1.6, features: ['liga'] } },
		{ id: 2, name: 'Caption', basedOn: 1, properties: { fontSize: '14', fontSizeUnit: 'rem', letterSpacing: 20 } },
		{ id: 3, name: 'Small Caption', basedOn: 2, properties: { fontSize: '12', fontSizeUnit: 'rem' } },
		{ id: 4, name: 'Display', properties: { fontId: 12, fontWeight: '700' } },
	]);

	function openChildForm(style) {
		const template = buildTemplate();
		const name = template.content.querySelector('[data-field="name"]');
		const select = document.createElement('select');
		select.setAttribute('data-field', 'basedOn');
		select.innerHTML = '<option value="0">None</option>';
		name.after(select);
		const reset = document.createElement('button');
		reset.className = 'typost-ps-reset-base-btn';
		reset.hidden = true;
		template.content.querySelector('form').appendChild(reset);

		const container = document.createElement('div');
		container.appendChild(template.content.cloneNode(true));
		document.body.appendChild(container);
		const form = container.querySelector('form');
		fillEditForm(form, style, '', 'rem', STYLES);
		return { form, baseline: readEditForm(form) };
	}

	const optionValues = (form) => Array.from(form.querySelector('[data-field="basedOn"]').options).map((o) => o.value);

	test('lists every style except the style itself and the styles based on it', () => {
		const { form } = openChildForm(STYLES[0]);
		expect(optionValues(form)).toEqual(['0', '4']);
		const caption = openChildForm(STYLES[1]).form;
		expect(optionValues(caption)).toEqual(['0', '1', '4']);
		expect(caption.querySelector('[data-field="basedOn"]').value).toBe('1');
	});

	test('a child shows its resolved values, and Reset to Base only when it has overrides', () => {
		const { form } = openChildForm(STYLES[1]);
		expect(form.querySelector('[data-field="fontId"]').value).toBe('36');
		expect(form.querySelector('.typost-ps-reset-base-btn').hidden).toBe(false);
		expect(openChildForm(STYLES[0]).form.querySelector('.typost-ps-reset-base-btn').hidden).toBe(true);
		const bare = resolveStyleList([STYLES[0], { id: 5, name: 'Same as Body', basedOn: 1, properties: {} }])[1];
		expect(openChildForm(bare).form.querySelector('.typost-ps-reset-base-btn').hidden).toBe(true);
	});

	test('an untouched child form sends only the name', () => {
		const { form, baseline } = openChildForm(STYLES[1]);
		expect(buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES)).toEqual({ name: 'Caption' });
	});

	test('a change to a child sends only what differs from the parent', () => {
		const { form, baseline } = openChildForm(STYLES[1]);
		setField(form, 'letterSpacing', 40);
		expect(buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES)).toEqual({
			name: 'Caption',
			properties: { fontSize: '14', fontSizeUnit: 'rem', letterSpacing: 40 },
		});
	});

	test('a value set back to the parent\'s becomes inherited', () => {
		const { form, baseline } = openChildForm(STYLES[1]);
		setField(form, 'letterSpacing', 0);
		expect(buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES).properties)
			.toEqual({ fontSize: '14', fontSizeUnit: 'rem' });
	});

	test('a Based On change alone sends basedOn and no properties (the server rebases)', () => {
		const { form, baseline } = openChildForm(STYLES[1]);
		setField(form, 'basedOn', 4);
		expect(buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES)).toEqual({ name: 'Caption', basedOn: 4 });
		setField(form, 'basedOn', 0);
		expect(buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES)).toEqual({ name: 'Caption', basedOn: 0 });
	});

	// A Based On change with edits sends the edits relative to the current
	// parent, so the server's rebase treats it like a change alone (review
	// of #200: the client used to store the whole look against the new
	// parent, and the result depended on whether another field changed)
	test('a new parent and a changed value send the change relative to the current parent', () => {
		const { form, baseline } = openChildForm(STYLES[1]);
		setField(form, 'basedOn', 4);
		setField(form, 'fontWeight', '700');
		expect(buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES)).toEqual({
			name: 'Caption',
			basedOn: 4,
			properties: { fontSize: '14', fontSizeUnit: 'rem', letterSpacing: 20, fontWeight: '700' },
		});
	});

	test('None with a changed value sends the change relative to the current parent', () => {
		const { form, baseline } = openChildForm(STYLES[1]);
		setField(form, 'basedOn', 0);
		setField(form, 'letterSpacing', 40);
		const payload = buildEditPayload(readEditForm(form), baseline, STYLES[1], 'rem', STYLES);
		expect(payload.basedOn).toBe(0);
		expect(payload.properties).toEqual({ fontSize: '14', fontSizeUnit: 'rem', letterSpacing: 40 });
	});

	test('a first parent with a changed value sends the whole look (the server keeps it)', () => {
		const { form, baseline } = openChildForm(STYLES[3]);
		setField(form, 'basedOn', 1);
		setField(form, 'lineHeight', 1.25);
		const payload = buildEditPayload(readEditForm(form), baseline, STYLES[3], 'rem', STYLES);
		expect(payload.basedOn).toBe(1);
		expect(payload.properties).toEqual({ fontId: 12, fontWeight: '700', lineHeight: 1.25 });
	});

	test('Reset to Base shows only while the select names the saved parent', () => {
		const { form } = openChildForm(STYLES[1]);
		const reset = form.querySelector('.typost-ps-reset-base-btn');
		setField(form, 'basedOn', 0);
		updateResetToBase(form, STYLES[1]);
		expect(reset.hidden).toBe(true);
		setField(form, 'basedOn', 4);
		updateResetToBase(form, STYLES[1]);
		expect(reset.hidden).toBe(true);
		setField(form, 'basedOn', 1);
		updateResetToBase(form, STYLES[1]);
		expect(reset.hidden).toBe(false);
	});

	test('a style without a parent gets no Reset to Base when a parent is chosen', () => {
		const { form } = openChildForm(STYLES[3]);
		setField(form, 'basedOn', 1);
		updateResetToBase(form, STYLES[3]);
		expect(form.querySelector('.typost-ps-reset-base-btn').hidden).toBe(true);
	});

	test('replaceRelatedCards swaps the saved card and the cards based on it', () => {
		const list = document.createElement('div');
		list.innerHTML = [1, 2, 3].map((id) =>
			`<div class="typost-ps-style-card" data-style-id="${id}"><div class="typost-ps-style-card-details">old ${id}</div><div class="typost-ps-preview">p${id}</div></div>`
		).join('');
		document.body.appendChild(list);
		replaceRelatedCards(list, {
			details: '<div class="typost-ps-style-card-details">new 1</div>',
			preview: '<div class="typost-ps-preview">np1</div>',
			related: [{ id: 3, details: '<div class="typost-ps-style-card-details">new 3</div>', preview: '<div class="typost-ps-preview">np3</div>' }],
		}, 1);
		const texts = Array.from(list.querySelectorAll('.typost-ps-style-card-details')).map((el) => el.textContent);
		expect(texts).toEqual(['new 1', 'old 2', 'new 3']);
	});

	describe('hasUnsavedEditChanges (#300: Reset to Base asks about unsaved changes)', () => {
		const { hasUnsavedEditChanges } = require('../assets/js/admin.js');
		const unsaved = (form, baseline) => hasUnsavedEditChanges(readEditForm(form), baseline, STYLES[1], 'rem', STYLES);

		test('an untouched form has none', () => {
			const { form, baseline } = openChildForm(STYLES[1]);
			expect(unsaved(form, baseline)).toBe(false);
		});

		test('a property change counts', () => {
			const { form, baseline } = openChildForm(STYLES[1]);
			setField(form, 'letterSpacing', 40);
			expect(unsaved(form, baseline)).toBe(true);
		});

		test('a change typed and then undone counts as none', () => {
			const { form, baseline } = openChildForm(STYLES[1]);
			setField(form, 'letterSpacing', 40);
			setField(form, 'letterSpacing', 20);
			setFeature(form, 'swsh', true);
			setFeature(form, 'swsh', false);
			expect(unsaved(form, baseline)).toBe(false);
		});

		test('a value written differently but built the same counts as none', () => {
			const { form, baseline } = openChildForm(STYLES[1]);
			setField(form, 'lineHeight', '1.60');
			expect(unsaved(form, baseline)).toBe(false);
		});

		test('a typed name counts, because the reset closes the form', () => {
			const { form, baseline } = openChildForm(STYLES[1]);
			setField(form, 'name', 'Caption small');
			expect(unsaved(form, baseline)).toBe(true);
			setField(form, 'name', 'Caption ');
			expect(unsaved(form, baseline)).toBe(false);
		});

		test('no baseline counts as a change', () => {
			const { form } = openChildForm(STYLES[1]);
			expect(hasUnsavedEditChanges(readEditForm(form), undefined, STYLES[1], 'rem', STYLES)).toBe(true);
		});
	});
});

describe('Reset to Base confirm (#300, source scan)', () => {
	// The handler is jQuery wiring, so its choice of question is checked in
	// the source: the unsaved-changes question when the form has changes.
	const source = require('fs').readFileSync(require('path').resolve(__dirname, '../assets/js/admin.js'), 'utf8');
	const start = source.indexOf("on('click', '.typost-ps-reset-base-btn'");
	const end = source.indexOf('// Delete Style');
	const handler = source.slice(start, end);

	test('finds the handler between its markers', () => {
		// A renamed marker gives -1, and the slice would scan the wrong text
		expect(start).toBeGreaterThan(-1);
		expect(end).toBeGreaterThan(start);
	});

	test('the handler asks hasUnsavedEditChanges() with the form\'s baseline before it confirms', () => {
		expect(handler).toMatch(/hasUnsavedEditChanges\(readEditForm\(form\), \$\(form\)\.data\('baseline'\)/);
		expect(handler.indexOf('hasUnsavedEditChanges(')).toBeLessThan(handler.indexOf('confirm('));
		expect(handler).toContain('The changes in this form are not saved, and Reset to Base discards them.');
	});
});

describe('alignment, word spacing and line breaking (#207)', () => {
	const STYLE = {
		id: 7,
		name: 'Body',
		properties: { fontWeight: '400', alignment: 'justify', alignLast: 'center', wordSpacing: 40, textWrap: 'pretty' },
	};

	test('the form fills from the style and an untouched form sends no properties', () => {
		const { form, baseline } = openForm(STYLE);
		const values = readEditForm(form);
		expect(values.alignment).toBe('justify');
		expect(values.alignLast).toBe('center');
		expect(values.wordSpacing).toBe(40);
		expect(values.textWrap).toBe('pretty');
		expect(buildEditPayload(values, baseline, STYLE, 'rem')).toEqual({ name: 'Body' });
	});

	test('changing a setting sends the whole set with the new value', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'textWrap', 'balance');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({
			fontWeight: '400', alignment: 'justify', alignLast: 'center', wordSpacing: 40, textWrap: 'balance',
		});
	});

	test('Default alignment, 0 and Normal remove the settings', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'alignment', '');
		setField(form, 'wordSpacing', '0');
		setField(form, 'textWrap', '');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({ fontWeight: '400' });
	});

	test('a last line is not stored once the text is no longer justified', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'alignment', 'center');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({
			fontWeight: '400', alignment: 'center', wordSpacing: 40, textWrap: 'pretty',
		});
	});

	test('the last line and the justify note show only for Justify, and the note joins the description', () => {
		const { form } = openForm(STYLE);
		const select = form.querySelector('[data-field="alignment"]');
		const note = form.querySelector('.typost-ps-edit-justify-note');
		expect(note.hidden).toBe(false);
		expect(form.querySelector('[data-field="alignLast"]').closest('[data-show-for-align]').hidden).toBe(false);
		expect(select.getAttribute('aria-describedby')).toBe('typost-ps-edit-alignment-help-7 typost-ps-edit-justify-note-7');

		setField(form, 'alignment', 'start');
		updateConditionalFields(form);
		expect(note.hidden).toBe(true);
		expect(form.querySelector('[data-field="alignLast"]').closest('[data-show-for-align]').hidden).toBe(true);
		expect(select.getAttribute('aria-describedby')).toBe('typost-ps-edit-alignment-help-7');
	});

	test('switching to fit to width stops storing the hidden settings (PR #329 review)', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'sizeMode', 'fit');
		const props = buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties;
		expect(props.fontSize).toBe('fit');
		['alignment', 'alignLast', 'wordSpacing', 'textWrap'].forEach((key) => {
			expect(props).not.toHaveProperty(key);
		});
	});

	test('a fit style based on another stores no override for a hidden setting (PR #329 review)', () => {
		const { resolveStyleList } = require('../assets/js/lib/ps-utils.js');
		const styles = resolveStyleList([
			{ id: 1, name: 'Body', properties: { fontWeight: '400', alignment: 'center', textWrap: 'pretty' } },
			{ id: 2, name: 'Fit head', basedOn: 1, properties: { fontSize: 'fit', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fitMaxSize: 0 } },
		]);
		// Client shape: properties are already resolved through the parent
		const { form, baseline } = openForm(styles[1]);
		// The hidden field changed (it held a value from before fit)
		setField(form, 'alignment', 'end');
		setField(form, 'fontWeight', '700');
		const props = buildEditPayload(readEditForm(form), baseline, styles[1], 'rem', styles).properties;
		expect(props.fontWeight).toBe('700');
		['alignment', 'alignLast', 'wordSpacing', 'textWrap'].forEach((key) => {
			expect(props).not.toHaveProperty(key);
		});
	});

	test('an untouched fit form is not an unsaved change (PR #329 review)', () => {
		const fitStyle = { id: 7, name: 'Fit', properties: { fontSize: 'fit', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fitMaxSize: 0, alignment: 'center' } };
		const { form, baseline } = openForm(fitStyle);
		const { hasUnsavedEditChanges } = require('../assets/js/admin.js');
		expect(hasUnsavedEditChanges(readEditForm(form), baseline, fitStyle, 'rem')).toBe(false);
	});

	test('fit to width hides the settings and the justify note', () => {
		const { form } = openForm(STYLE);
		setField(form, 'sizeMode', 'fit');
		updateConditionalFields(form);
		form.querySelectorAll('[data-show-for-size="inherit fixed responsive"]').forEach((el) => {
			expect(el.hidden).toBe(true);
		});
		expect(form.querySelector('.typost-ps-edit-justify-note').hidden).toBe(true);
	});
});

describe('indents and paragraph spacing (#199)', () => {
	const STYLE = {
		id: 9,
		name: 'Body',
		properties: {
			fontWeight: '400',
			indentStart: '24px',
			indentEnd: '1em',
			firstLineIndent: '1.5em',
			indentAfterSame: true,
			spaceBefore: '0.5em',
			spaceAfter: '12px',
		},
	};

	test('the form fills each number and unit, and an untouched form sends no properties', () => {
		const { form, baseline } = openForm(STYLE);
		expect(form.querySelector('[data-field="indentStart"]').value).toBe('24');
		expect(form.querySelector('[data-field="indentStartUnit"]').value).toBe('px');
		expect(form.querySelector('[data-field="firstLineIndent"]').value).toBe('1.5');
		expect(form.querySelector('[data-field="firstLineIndentUnit"]').value).toBe('em');
		expect(form.querySelector('[data-field="indentAfterSame"]').checked).toBe(true);
		const values = readEditForm(form);
		expect(values.spaceAfter).toBe('12px');
		expect(buildEditPayload(values, baseline, STYLE, 'rem')).toEqual({ name: 'Body' });
	});

	test('an empty style opens with empty numbers in em', () => {
		const { form } = openForm({ id: 3, name: 'Plain', properties: {} });
		expect(form.querySelector('[data-field="spaceBefore"]').value).toBe('');
		expect(form.querySelector('[data-field="spaceBeforeUnit"]').value).toBe('em');
		expect(readEditForm(form).spaceBefore).toBe('');
	});

	test('changing a unit or a number saves the whole set', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'spaceBeforeUnit', 'px');
		setField(form, 'spaceBefore', '8');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({
			fontWeight: '400', indentStart: '24px', indentEnd: '1em', firstLineIndent: '1.5em', indentAfterSame: true,
			spaceBefore: '8px', spaceAfter: '12px',
		});
	});

	test('0 or an empty number removes a value, and a hanging indent drops "only after the same style"', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'indentStart', '0');
		setField(form, 'indentEnd', '');
		setField(form, 'firstLineIndent', '-2');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({
			fontWeight: '400', firstLineIndent: '-2em', spaceBefore: '0.5em', spaceAfter: '12px',
		});
	});

	test('a negative indent or spacing and a value past the cap are refused', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'spaceAfter', '-4');
		expect(validateEditValues(readEditForm(form), { baseline })).toEqual({ field: 'spaceAfter', message: 'Enter 0 or more.' });
		setField(form, 'spaceAfter', '4');
		setField(form, 'indentStartUnit', 'em');
		setField(form, 'indentStart', '60');
		expect(validateEditValues(readEditForm(form), { baseline })).toEqual({ field: 'indentStart', message: 'Enter a value up to 1000px or 50em.' });
		setField(form, 'indentStart', '2');
		setField(form, 'firstLineIndent', '-3');
		expect(validateEditValues(readEditForm(form), { baseline })).toBeNull();
	});

	test('switching to fit to width keeps the spacing and stops storing the indents', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'sizeMode', 'fit');
		updateConditionalFields(form);
		expect(form.querySelector('[data-field="indentStart"]').closest('[data-show-for-size]').hidden).toBe(true);
		expect(form.querySelector('[data-field="spaceBefore"]').closest('p').hidden).toBe(false);
		const props = buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties;
		expect(props.fontSize).toBe('fit');
		['indentStart', 'indentEnd', 'firstLineIndent', 'indentAfterSame'].forEach((key) => {
			expect(props).not.toHaveProperty(key);
		});
		expect(props.spaceBefore).toBe('0.5em');
		expect(props.spaceAfter).toBe('12px');
	});

	test('fit to width does not check the hidden indents, and still checks the spacing (#199 review)', () => {
		const { form, baseline } = openForm(STYLE);
		// Bad values left in the fields before the switch to fit
		setField(form, 'indentStart', '-4');
		setField(form, 'indentEnd', '-4');
		setField(form, 'firstLineIndentUnit', 'px');
		setField(form, 'firstLineIndent', '5000');
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'indentStart' });

		setField(form, 'sizeMode', 'fit');
		setField(form, 'fontSizeMin', '16');
		setField(form, 'fontSizePreferred', '32');
		setField(form, 'fontSizeMax', '64');
		updateConditionalFields(form);
		['indentStart', 'indentEnd', 'firstLineIndent'].forEach((key) => {
			expect(form.querySelector(`[data-field="${key}"]`).closest('[data-show-for-size]').hidden).toBe(true);
		});
		expect(validateEditValues(readEditForm(form), { baseline })).toBeNull();

		setField(form, 'spaceAfter', '-4');
		expect(validateEditValues(readEditForm(form), { baseline })).toEqual({ field: 'spaceAfter', message: 'Enter 0 or more.' });
	});

	test('the caps come from ps-utils, with no copy in admin.js (#199 review)', () => {
		const source = require('fs').readFileSync(require('path').resolve(__dirname, '../assets/js/admin.js'), 'utf8');
		expect(source).toContain('getUtils().LENGTH_MAX');
		expect(source).not.toMatch(/LENGTH_MAX\s*=/);
	});

	test('a style based on another can unset an inherited value', () => {
		const { resolveStyleList } = require('../assets/js/lib/ps-utils.js');
		const styles = resolveStyleList([
			{ id: 1, name: 'Body', properties: { firstLineIndent: '1.5em', indentAfterSame: true, spaceAfter: '1em' } },
			{ id: 2, name: 'Body – First', basedOn: 1, properties: { fontWeight: '700' } },
		]);
		const { form, baseline } = openForm(styles[1]);
		setField(form, 'firstLineIndent', '');
		setField(form, 'spaceAfter', '');
		expect(buildEditPayload(readEditForm(form), baseline, styles[1], 'rem', styles).properties).toEqual({
			fontWeight: '700', firstLineIndent: '', spaceAfter: '',
		});
	});
});

describe('hyphenation (#208)', () => {
	const STYLE = {
		id: 7,
		name: 'Body – Justified',
		properties: { fontWeight: '400', alignment: 'justify', hyphens: 'auto', hyphenateLimitWord: 6, hyphenateLimitAfter: 3, hyphenateCharacter: '=' },
	};

	test('the form fills from the style and an untouched form sends no properties', () => {
		const { form, baseline } = openForm(STYLE);
		expect(form.querySelector('[data-field="hyphens"]').checked).toBe(true);
		expect(form.querySelector('[data-field="hyphenateLimitWord"]').value).toBe('6');
		expect(form.querySelector('[data-field="hyphenateLimitBefore"]').value).toBe('');
		expect(form.querySelector('[data-field="hyphenateCharacter"]').value).toBe('=');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem')).toEqual({ name: 'Body – Justified' });
	});

	test('turning it on stores it, and the limits show only while it is on', () => {
		const style = { id: 7, name: 'Body', properties: { fontWeight: '400' } };
		const { form, baseline } = openForm(style);
		const limits = form.querySelector('[data-show-for-hyphens]');
		expect(limits.hidden).toBe(true);
		setField(form, 'hyphens', true);
		updateConditionalFields(form);
		expect(limits.hidden).toBe(false);
		setField(form, 'hyphenateLimitBefore', '2');
		expect(buildEditPayload(readEditForm(form), baseline, style, 'rem').properties).toEqual({
			fontWeight: '400', hyphens: 'auto', hyphenateLimitBefore: 2,
		});
	});

	test('turning it off removes the whole group, also the limits left in the hidden fields', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'hyphens', false);
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({ fontWeight: '400', alignment: 'justify' });
	});

	test('an empty limit or character is the browser’s own', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'hyphenateLimitWord', '');
		setField(form, 'hyphenateCharacter', '');
		expect(buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties).toEqual({
			fontWeight: '400', alignment: 'justify', hyphens: 'auto', hyphenateLimitAfter: 3,
		});
	});

	test('validation: a limit out of range and a character that could end the CSS string', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'hyphenateLimitWord', '25');
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'hyphenateLimitWord' });
		setField(form, 'hyphenateLimitWord', '2.5');
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'hyphenateLimitWord' });
		// 0 is outside the range, and only an empty field means the browser's own
		setField(form, 'hyphenateLimitWord', '0');
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'hyphenateLimitWord' });
		setField(form, 'hyphenateLimitWord', '');
		expect(validateEditValues(readEditForm(form), { baseline })).toBeNull();
		// Text a number field cannot read: the browser reports an empty value and badInput
		const limit = form.querySelector('[data-field="hyphenateLimitWord"]');
		Object.defineProperty(limit, 'validity', { configurable: true, value: { badInput: true } });
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'hyphenateLimitWord' });
		delete limit.validity;
		setField(form, 'hyphenateLimitWord', '6');
		setField(form, 'hyphenateCharacter', '"');
		expect(validateEditValues(readEditForm(form), { baseline })).toMatchObject({ field: 'hyphenateCharacter' });
		// Off: the hidden fields are not saved, so they do not block Save
		setField(form, 'hyphens', false);
		expect(validateEditValues(readEditForm(form), { baseline })).toBeNull();
	});

	test('fit to width stores no hyphenation (it hides the fields)', () => {
		const { form, baseline } = openForm(STYLE);
		setField(form, 'sizeMode', 'fit');
		setField(form, 'fontSizeMin', '16');
		setField(form, 'fontSizePreferred', '32');
		setField(form, 'fontSizeMax', '64');
		const props = buildEditPayload(readEditForm(form), baseline, STYLE, 'rem').properties;
		expect(props.fontSize).toBe('fit');
		expect(Object.keys(props).filter((key) => /hyphen/i.test(key))).toEqual([]);
	});
});
