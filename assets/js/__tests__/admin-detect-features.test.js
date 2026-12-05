/**
 * "Detect from font file" in the Feature Visibility section of an uploaded
 * font card (#428): which checkboxes the answer of GET fonts/{id}/features
 * turns on and off, and the message the section shows.
 *
 * The file's jQuery(document).ready block is inert under test: jQuery is
 * stubbed before require so loading the module only registers the exports.
 */

global.jQuery = jest.fn(() => ({ ready: jest.fn(), on: jest.fn() }));

const fs = require('fs');
const path = require('path');
const { detectedFeatureStates, detectFeaturesMessage } = require('../admin-page.js');

describe('detectedFeatureStates', () => {
	test('a listed feature that the font has is on; one that it does not have is off', () => {
		const outcome = detectedFeatureStates(['liga', 'dlig', 'kern', 'ss01'], ['kern', 'liga', 'mark', 'ccmp']);

		expect(outcome.states).toEqual({ liga: true, dlig: false, kern: true, ss01: false });
		expect(outcome.found).toBe(2);
		expect(outcome.total).toBe(4);
	});

	test('a GPOS feature such as kern counts like a GSUB feature', () => {
		expect(detectedFeatureStates(['kern'], ['kern']).states).toEqual({ kern: true });
	});

	test('a feature ID that is not a 4-letter tag is left as it is', () => {
		// An extension can add features through typost_available_features;
		// no table can declare an ID that is not a tag.
		const outcome = detectedFeatureStates(['liga', 'my-feature', 'abc', 'ss01'], ['liga']);

		expect(outcome.states).toEqual({ liga: true, ss01: false });
		expect(outcome.total).toBe(2);
	});

	test('no detected tags turn every tag feature off', () => {
		expect(detectedFeatureStates(['liga', 'kern'], []).states).toEqual({ liga: false, kern: false });
	});

	test('bad input gives no states', () => {
		expect(detectedFeatureStates(null, null)).toEqual({ states: {}, found: 0, total: 0 });
		expect(detectedFeatureStates(['liga'], 'liga').states).toEqual({ liga: false });
	});
});

describe('detectFeaturesMessage', () => {
	const strings = {
		detectFeaturesResult: 'Fonctions : %1$s sur %2$s. Les autres sont d&#039;arrêt.',
		detectFeaturesSkipped: 'Fichiers illisibles : %s.',
		detectFeaturesWoff2: 'WOFF2 seulement.',
		detectFeaturesNoFiles: 'Aucun fichier.',
		detectFeaturesError: 'Lecture impossible.',
	};

	test('a readable answer applies and reports the count, in the encoded form of the strings', () => {
		const message = detectFeaturesMessage({ readable: true, features: ['liga'], files_unreadable: 0 }, { found: 12, total: 51 }, strings);

		expect(message).toEqual({ applied: true, text: 'Fonctions : 12 sur 51. Les autres sont d&#039;arrêt.' });
	});

	test('a partly readable answer also names the files that could not be read', () => {
		const message = detectFeaturesMessage({ readable: true, features: [], files_unreadable: 2 }, { found: 0, total: 51 }, strings);

		expect(message.applied).toBe(true);
		expect(message.text).toBe('Fonctions : 0 sur 51. Les autres sont d&#039;arrêt. Fichiers illisibles : 2.');
	});

	test('an unreadable answer does not apply and says why', () => {
		expect(detectFeaturesMessage({ readable: false, reason: 'woff2' }, null, strings)).toEqual({ applied: false, text: 'WOFF2 seulement.' });
		expect(detectFeaturesMessage({ readable: false, reason: 'no_files' }, null, strings)).toEqual({ applied: false, text: 'Aucun fichier.' });
		expect(detectFeaturesMessage({ readable: false, reason: 'unreadable' }, null, strings)).toEqual({ applied: false, text: 'Lecture impossible.' });
		expect(detectFeaturesMessage(null, null, strings)).toEqual({ applied: false, text: 'Lecture impossible.' });
		expect(detectFeaturesMessage({ readable: true }, null, strings).applied).toBe(false);
	});

	test('English text is used when a string is missing', () => {
		expect(detectFeaturesMessage({ readable: true, features: [], files_unreadable: 1 }, { found: 3, total: 51 }, undefined).text)
			.toBe('Features in the font files: 3 of 51. The other features are turned off. Font files that the plugin cannot read: 1.');
		expect(detectFeaturesMessage({ readable: false, reason: 'woff2' }, null, {}).text)
			.toBe('This font has only WOFF2 files, and the plugin cannot read WOFF2 files. The checkboxes did not change.');
	});

	test('a $ in a count is kept literally', () => {
		expect(detectFeaturesMessage({ readable: true, features: [] }, { found: '$&', total: 1 }, { detectFeaturesResult: '%1$s/%2$s' }).text).toBe('$&/1');
	});
});

describe('the Feature Visibility save indicator color (WCAG 1.4.3)', () => {
	const css = fs.readFileSync(path.resolve(__dirname, '../../css/admin-page.css'), 'utf8');

	function luminance(hex) {
		const rgb = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255)
			.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
		return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
	}
	function contrast(a, b) {
		const x = luminance(a);
		const y = luminance(b);
		return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
	}

	test('the green of "Saved" has at least 4.5:1 on each background it is drawn on', () => {
		const rule = css.match(/\.typost-visibility-save-indicator \{[^}]*\}/);
		expect(rule).not.toBeNull();
		const green = rule[0].match(/color: var\(--typost-color-success, (#[0-9a-fA-F]{6})\)/);
		expect(green).not.toBeNull();
		// Measured in Chromium: a font card (.typost-unified-font-item) is
		// #fafafa, the Font Features tab (.typost-preset-controls) #f0f6fc.
		['#ffffff', '#fafafa', '#f0f6fc'].forEach((background) => {
			expect(contrast(green[1], background)).toBeGreaterThanOrEqual(4.5);
		});
	});

	test('the contrast check fails for the old green (control)', () => {
		expect(contrast('#2ea44f', '#ffffff')).toBeLessThan(4.5);
	});
});

describe('the detect control in admin-page.js (source)', () => {
	const source = fs.readFileSync(path.resolve(__dirname, '../admin-page.js'), 'utf8');
	const start = source.indexOf("on('click', '.typost-form-detect-features'");
	const handler = source.slice(start, source.indexOf('\n    });\n', start));

	test('the click handler exists and asks the read route of the font', () => {
		expect(start).toBeGreaterThan(-1);
		expect(handler).toMatch(/typostWithUserLocale\(typostAdmin\.restUrl \+ 'fonts\/' \+ encodeURIComponent\(fontId\) \+ '\/features'\)/);
		expect(handler).toMatch(/method: 'GET'/);
	});

	test('it changes no checkbox when the answer cannot be applied, and saves through the debounced section save', () => {
		const notApplied = handler.indexOf('!message.applied');
		const setChecked = handler.indexOf(".prop('checked'");
		expect(notApplied).toBeGreaterThan(-1);
		expect(setChecked).toBeGreaterThan(notApplied);
		expect(handler).toMatch(/scheduleFormFeatureVisibilitySave\(\$section\)/);
		expect(handler).not.toMatch(/font-feature-visibility\//);
	});

	test('the translatable strings are localized for the section', () => {
		const assets = fs.readFileSync(path.resolve(__dirname, '../../../includes/class-typost-assets.php'), 'utf8');
		['detectFeaturesBusy', 'detectFeaturesResult', 'detectFeaturesSkipped', 'detectFeaturesWoff2', 'detectFeaturesNoFiles', 'detectFeaturesError'].forEach((key) => {
			expect(assets).toMatch(new RegExp("'" + key + "' => esc_html__\\("));
		});
	});
});
