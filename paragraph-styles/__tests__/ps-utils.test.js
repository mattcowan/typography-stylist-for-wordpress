/**
 * Tests for the Paragraph Styles module's pure utilities
 * (paragraph-styles/assets/js/lib/ps-utils.js).
 */

const {
	findFontName,
	isStyleModified,
	roundLineHeight,
	normalizeHang,
	resolveBrowserActiveStyleId,
	filterParagraphStyles,
	BROWSER_PAGE_SIZE,
	buildPropertiesFromState,
	buildPropertiesForStyleSave,
	buildApplyEventDetail,
	normalizeApplyProperties,
	buildStylePreviewStyle,
	buildStyleCssBlock,
} = require('../assets/js/lib/ps-utils.js');

describe('findFontName', () => {
	const fonts = [
		{ id: 12, name: 'Fraunces' },
		{ id: '15', name: 'EB Garamond' },
	];

	test('finds a font by numeric id', () => {
		expect(findFontName(12, fonts)).toBe('Fraunces');
	});

	test('matches the canonical numeric font_id, which is what styles store', () => {
		// Shape of window.typostData.fonts / adobeFonts: `id` is the string
		// kit/project slug, `font_id` is the numeric identity.
		const localized = [
			{ id: 'kit-1785099086-nviis0sm-fraunces', font_id: 36, name: 'Fraunces' },
			{ id: 'adobe-wkp4oav-bookmania', font_id: 1, name: 'bookmania' },
		];
		expect(findFontName(36, localized)).toBe('Fraunces');
		expect(findFontName(1, localized)).toBe('bookmania');
		expect(findFontName(99, localized)).toBeNull();
	});

	test('does not confuse a string slug for a numeric id', () => {
		const localized = [{ id: 'kit-abc', font_id: 7, name: 'Kit Font' }];
		expect(findFontName('kit-abc', localized)).toBe('Kit Font');
		expect(findFontName(7, localized)).toBe('Kit Font');
	});

	test('skips null entries', () => {
		expect(findFontName(7, [null, { font_id: 7, name: 'Kit Font' }])).toBe('Kit Font');
	});

	test('matches loosely across string/number ids', () => {
		expect(findFontName('12', fonts)).toBe('Fraunces');
		expect(findFontName(15, fonts)).toBe('EB Garamond');
	});

	test('returns null for missing id or empty fonts', () => {
		expect(findFontName(99, fonts)).toBeNull();
		expect(findFontName(0, fonts)).toBeNull();
		expect(findFontName(12, undefined)).toBeNull();
	});
});

describe('isStyleModified', () => {
	const baseProps = {
		fontId: 12,
		fontWeight: '700',
		features: ['liga', 'ss01'],
	};

	test('returns false when state matches the style', () => {
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['ss01', 'liga'] },
			baseProps
		)).toBe(false);
	});

	test('returns false for missing state or props', () => {
		expect(isStyleModified(null, baseProps)).toBe(false);
		expect(isStyleModified({ fontId: 12 }, null)).toBe(false);
	});

	test('detects a changed font', () => {
		expect(isStyleModified(
			{ fontId: 15, fontWeight: '700', features: ['liga', 'ss01'] },
			baseProps
		)).toBe(true);
	});

	test('detects a changed weight, treating 400 as the default for a provider without explicitFontWeight', () => {
		expect(isStyleModified({ fontId: 12, fontWeight: '400', features: ['liga', 'ss01'] }, baseProps)).toBe(true);
		expect(isStyleModified({ fontId: 0, fontWeight: '400' }, {})).toBe(false);
		expect(isStyleModified({}, {})).toBe(false);
	});

	test('an explicit weight: \'\' is no weight, 400 is a weight (#614)', () => {
		expect(isStyleModified({ explicitFontWeight: '' }, {})).toBe(false);
		expect(isStyleModified({ explicitFontWeight: '400' }, {})).toBe(true);
		expect(isStyleModified({ explicitFontWeight: '' }, { fontWeight: '400' })).toBe(true);
	});

	test('reads legacy selectedFontId/selectedFontWeight/selectedFeatures state keys', () => {
		expect(isStyleModified(
			{ selectedFontId: 12, selectedFontWeight: '700', selectedFeatures: ['liga', 'ss01'] },
			baseProps
		)).toBe(false);
	});

	test('detects added/removed features regardless of order', () => {
		expect(isStyleModified({ fontId: 12, fontWeight: '700', features: ['liga'] }, baseProps)).toBe(true);
		expect(isStyleModified({ fontId: 12, fontWeight: '700', features: ['liga', 'ss01', 'dlig'] }, baseProps)).toBe(true);
	});

	test('compares responsive sizes only in responsive mode', () => {
		const responsive = {
			fontId: 12, fontWeight: '700', features: ['liga', 'ss01'],
			fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32,
		};
		const props = Object.assign({}, baseProps, {
			fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32,
		});
		expect(isStyleModified(responsive, props)).toBe(false);
		expect(isStyleModified(Object.assign({}, responsive, { fontSizeMax: 64 }), props)).toBe(true);
	});

	test('compares fallback sizes and fitMaxSize in fit mode', () => {
		const fit = {
			fontId: 12, fontWeight: '700', features: ['liga', 'ss01'],
			fontSize: 'fit', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32,
			fitMaxSize: 120,
		};
		const props = Object.assign({}, baseProps, {
			fontSize: 'fit', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32,
			fitMaxSize: 120,
		});
		expect(isStyleModified(fit, props)).toBe(false);
		expect(isStyleModified(Object.assign({}, fit, { fontSizeMax: 64 }), props)).toBe(true);
		expect(isStyleModified(Object.assign({}, fit, { fitMaxSize: 200 }), props)).toBe(true);
		// 0 and absent both mean uncapped
		expect(isStyleModified(
			Object.assign({}, fit, { fitMaxSize: 0 }),
			Object.assign({}, props, { fitMaxSize: undefined })
		)).toBe(false);
	});

	test('ignores fitMaxSize outside fit mode', () => {
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fitMaxSize: 90 },
			baseProps
		)).toBe(false);
	});

	test('detects letterSpacing, lineHeight and fontVariationSettings changes', () => {
		expect(isStyleModified({ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], letterSpacing: 50 }, baseProps)).toBe(true);
		expect(isStyleModified({ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], lineHeight: 1.4 }, baseProps)).toBe(true);
		expect(isStyleModified({ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontVariationSettings: '"wght" 650' }, baseProps)).toBe(true);
	});

	test('detects fontStyle changes, treating empty (inherit) as the default', () => {
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontStyle: 'italic' },
			baseProps
		)).toBe(true);
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontStyle: 'italic' },
			Object.assign({}, baseProps, { fontStyle: 'italic' })
		)).toBe(false);
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontStyle: '' },
			Object.assign({}, baseProps, { fontStyle: 'italic' })
		)).toBe(true);
		// '' (inherit) and forced 'normal' are different declarations
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontStyle: 'normal' },
			baseProps
		)).toBe(true);
	});

	test('rendered <em>-italic does not flag "(modified)" — explicit state wins', () => {
		// Caret inside <em>: fontStyle reports rendered italic, explicit is unset
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontStyle: 'italic', explicitFontStyle: '' },
			baseProps
		)).toBe(false);
		// A real explicit italic against a style without one still flags
		expect(isStyleModified(
			{ fontId: 12, fontWeight: '700', features: ['liga', 'ss01'], fontStyle: 'italic', explicitFontStyle: 'italic' },
			baseProps
		)).toBe(true);
	});
});

describe('buildPropertiesFromState', () => {
	test('returns empty object for empty/missing state', () => {
		expect(buildPropertiesFromState({})).toEqual({});
		expect(buildPropertiesFromState(null)).toEqual({});
	});

	test('collects set properties and skips unset ones', () => {
		expect(buildPropertiesFromState({
			fontId: 12,
			fontWeight: '700',
			letterSpacing: 50,
			lineHeight: 1.4,
			features: ['liga'],
			fontVariationSettings: '"wght" 650',
		})).toEqual({
			fontId: 12,
			fontWeight: '700',
			letterSpacing: 50,
			lineHeight: 1.4,
			features: ['liga'],
			fontVariationSettings: '"wght" 650',
		});
	});

	test('skips fontSize when inherit, keeps explicit and responsive sizes', () => {
		expect(buildPropertiesFromState({ fontSize: 'inherit' })).toEqual({});
		// #233: a sized style is new content and stores its unit as rem
		expect(buildPropertiesFromState({ fontSize: '24' })).toEqual({ fontSize: '24', fontSizeUnit: 'rem' });
		expect(buildPropertiesFromState({
			fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64,
		})).toEqual({
			fontSize: 'responsive', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64,
		});
	});

	test('keeps fit mode with its fallback sizes and fitMaxSize cap', () => {
		expect(buildPropertiesFromState({
			fontSize: 'fit', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64,
			fitMaxSize: 120,
		})).toEqual({
			fontSize: 'fit', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64,
			fitMaxSize: 120,
		});
	});

	test('stores fitMaxSize as 0 (uncapped) when unset in fit mode', () => {
		expect(buildPropertiesFromState({ fontSize: 'fit' })).toEqual({
			fontSize: 'fit', fontSizeUnit: 'rem', fitMaxSize: 0,
		});
	});

	test('does not store fitMaxSize outside fit mode', () => {
		expect(buildPropertiesFromState({
			fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64,
			fitMaxSize: 120,
		})).not.toHaveProperty('fitMaxSize');
	});

	test('falls back to legacy selected* state keys', () => {
		expect(buildPropertiesFromState({
			selectedFontId: 12,
			selectedFontWeight: '700',
			selectedFeatures: ['liga'],
		})).toEqual({ fontId: 12, fontWeight: '700', features: ['liga'] });
	});

	test('prefers features over selectedFeatures when both set', () => {
		expect(buildPropertiesFromState({
			features: ['dlig'],
			selectedFeatures: ['liga'],
		})).toEqual({ features: ['dlig'] });
	});

	test('captures fontStyle when set, skips inherit', () => {
		expect(buildPropertiesFromState({ fontStyle: 'italic' })).toEqual({ fontStyle: 'italic' });
		// Forced upright is a real choice, distinct from inherit
		expect(buildPropertiesFromState({ fontStyle: 'normal' })).toEqual({ fontStyle: 'normal' });
		expect(buildPropertiesFromState({ fontStyle: '' })).toEqual({});
	});

	test('prefers explicitFontStyle: rendered <em>-italic is never captured', () => {
		// Caret inside <em>: rendered fontStyle is 'italic' but nothing was
		// explicitly set — the style must not bake that italic in.
		expect(buildPropertiesFromState({ fontStyle: 'italic', explicitFontStyle: '' })).toEqual({});
		// An explicit choice rides through
		expect(buildPropertiesFromState({ fontStyle: 'italic', explicitFontStyle: 'italic' }))
			.toEqual({ fontStyle: 'italic' });
		// Providers without the key (extensions, older states) keep old behavior
		expect(buildPropertiesFromState({ fontStyle: 'italic' })).toEqual({ fontStyle: 'italic' });
	});
});

describe('normalizeApplyProperties', () => {
	test('fills defaults for omitted style-owned keys so stale editor state is reset', () => {
		expect(normalizeApplyProperties({ fontId: 12, fontWeight: '700' })).toEqual({
			fontId: 12,
			fontWeight: '700',
			fontStyle: '',
			fontSize: 'inherit',
			letterSpacing: 0,
			lineHeight: 0,
			features: [],
			fontVariationSettings: '',
			initialHang: 0,
			textCase: '',
			fakeSmallCaps: true,
		});
	});

	test('fontStyle is style-owned: a stored italic rides through, an omitted one resets', () => {
		expect(normalizeApplyProperties({ fontStyle: 'italic' }).fontStyle).toBe('italic');
		// A style saved without fontStyle must reset a lingering italic on
		// apply — the applied result has to look like the style.
		expect(normalizeApplyProperties({ fontId: 12 }).fontStyle).toBe('');
	});

	test('stored values always win over defaults', () => {
		expect(normalizeApplyProperties({
			fontId: 15,
			fontWeight: 'bold',
			fontStyle: 'italic',
			fontSize: 'responsive',
			fontSizeMin: 16,
			fontSizePreferred: 24,
			fontSizeMax: 64,
			letterSpacing: 50,
			lineHeight: 1.4,
			features: ['liga', 'ss01'],
			fontVariationSettings: '"wght" 650',
			initialHang: 0.2,
			textCase: 'small-caps',
			fakeSmallCaps: false,
		})).toEqual({
			fontId: 15,
			fontWeight: 'bold',
			fontStyle: 'italic',
			fontSize: 'responsive',
			fontSizeMin: 16,
			fontSizePreferred: 24,
			fontSizeMax: 64,
			letterSpacing: 50,
			lineHeight: 1.4,
			features: ['liga', 'ss01'],
			fontVariationSettings: '"wght" 650',
			initialHang: 0.2,
			textCase: 'small-caps',
			fakeSmallCaps: false,
		});
	});

	test('never introduces keys styles cannot express (fit/extension keys)', () => {
		const normalized = normalizeApplyProperties({});
		expect(normalized).not.toHaveProperty('fitMaxSize');
		expect(normalized).not.toHaveProperty('layeredConfigId');
		expect(normalized).not.toHaveProperty('animationConfigId');
	});

	test('handles null/undefined input as all-defaults', () => {
		// fontWeight '' = no weight of its own (#614; it was '400', which the
		// block wrote as font-weight: 400 after Detach)
		expect(normalizeApplyProperties(null)).toEqual({
			fontId: 0,
			fontWeight: '',
			fontStyle: '',
			fontSize: 'inherit',
			letterSpacing: 0,
			lineHeight: 0,
			features: [],
			fontVariationSettings: '',
			initialHang: 0,
			textCase: '',
			fakeSmallCaps: true,
		});
	});

	test('returns a fresh features array each call (no shared mutable default)', () => {
		const a = normalizeApplyProperties({});
		const b = normalizeApplyProperties({});
		expect(a.features).not.toBe(b.features);
	});
});

describe('buildApplyEventDetail', () => {
	const style = { id: 3, properties: { fontId: 12, fontWeight: '700' } };

	test('builds a normalized apply payload with class + style id', () => {
		expect(buildApplyEventDetail(style, 'inline')).toEqual({
			properties: {
				fontId: 12,
				fontWeight: '700',
				fontStyle: '',
				fontSize: 'inherit',
				letterSpacing: 0,
				lineHeight: 0,
				features: [],
				fontVariationSettings: '',
				initialHang: 0,
				textCase: '',
				fakeSmallCaps: true,
			},
			paragraphStyleId: 3,
			styleClass: 'typost-ps-3',
			source: 'inline',
		});
	});

	test('passes stored responsive sizes through in the normalized payload', () => {
		const responsive = {
			id: 7,
			properties: { fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64 },
		};
		const detail = buildApplyEventDetail(responsive, 'qft');
		expect(detail.properties.fontSize).toBe('responsive');
		expect(detail.properties.fontSizeMin).toBe(16);
		expect(detail.properties.fontSizePreferred).toBe(24);
		expect(detail.properties.fontSizeMax).toBe(64);
	});

	test('maps inspector source through unchanged (inspector applies block-level)', () => {
		expect(buildApplyEventDetail(style, 'inspector').source).toBe('inspector');
		expect(buildApplyEventDetail(style, 'qft').source).toBe('qft');
	});

	test('builds a detach payload without normalization (re-applies current state as-is)', () => {
		expect(buildApplyEventDetail(null, 'qft', { fontId: 12 })).toEqual({
			properties: { fontId: 12 },
			paragraphStyleId: 0,
			styleClass: '',
			source: 'qft',
		});
	});

	test('detach payload defaults properties to empty object', () => {
		expect(buildApplyEventDetail(null, 'inline').properties).toEqual({});
	});

	test('omits applyTo by default, so a style stays block-level', () => {
		expect(buildApplyEventDetail(style, 'inspector')).not.toHaveProperty('applyTo');
		expect(buildApplyEventDetail(null, 'inspector', {})).not.toHaveProperty('applyTo');
	});

	test('applyTo "selection" scopes the style to the selected text', () => {
		expect(buildApplyEventDetail(style, 'inspector', undefined, 'selection').applyTo).toBe('selection');
		expect(buildApplyEventDetail(null, 'inspector', {}, 'selection').applyTo).toBe('selection');
	});

	test('an unrecognized scope is ignored rather than passed through', () => {
		// Guards against a typo silently reaching the host as an unknown mode
		expect(buildApplyEventDetail(style, 'inspector', undefined, 'block')).not.toHaveProperty('applyTo');
		expect(buildApplyEventDetail(style, 'inspector', undefined, 'whatever')).not.toHaveProperty('applyTo');
	});

	test('scoping does not disturb the rest of the payload', () => {
		const detail = buildApplyEventDetail(style, 'inspector', undefined, 'selection');
		expect(detail.paragraphStyleId).toBe(style.id);
		expect(detail.styleClass).toBe('typost-ps-' + style.id);
		expect(detail.source).toBe('inspector');
	});
});

describe('buildStylePreviewStyle', () => {
	const size = (properties, bounds) => parseFloat(buildStylePreviewStyle(properties, bounds).style.fontSize);

	test('clamps an oversized display style into the preview band', () => {
		expect(size({ fontSize: '64' })).toBe(40);
	});

	test('raises a tiny style to the band floor', () => {
		expect(size({ fontSize: '8' })).toBe(12);
	});

	test('keeps a size that already sits inside the band', () => {
		expect(size({ fontSize: '24' })).toBe(24);
	});

	test('preserves relative order between styles, which is the point of the band', () => {
		expect(size({ fontSize: '18' })).toBeLessThan(size({ fontSize: '30' }));
	});

	test('honours a custom band', () => {
		expect(size({ fontSize: '64' }, { min: 10, max: 20 })).toBe(20);
		expect(size({ fontSize: '4' }, { min: 10, max: 20 })).toBe(10);
	});

	test('responsive styles preview at their preferred size and label the range', () => {
		const result = buildStylePreviewStyle({
			fontSize: 'responsive',
			fontSizeMin: 16,
			fontSizePreferred: 32,
			fontSizeMax: 64,
		});
		expect(parseFloat(result.style.fontSize)).toBe(32);
		expect(result.sizeLabel).toBe('Fluid 16–64');
	});

	test('fit styles preview at their cap and say so', () => {
		const capped = buildStylePreviewStyle({ fontSize: 'fit', fitMaxSize: 120 });
		expect(parseFloat(capped.style.fontSize)).toBe(40);
		expect(capped.sizeLabel).toBe('Fit ≤ 120px');

		// 0 means uncapped, so there is no number to show
		expect(buildStylePreviewStyle({ fontSize: 'fit', fitMaxSize: 0 }).sizeLabel).toBe('Fit');
	});

	test('a style with no size of its own previews mid-band with no label', () => {
		const result = buildStylePreviewStyle({ fontSize: 'inherit' });
		expect(parseFloat(result.style.fontSize)).toBe(26);
		expect(result.sizeLabel).toBe('');
	});

	test('tolerates missing or unparseable properties', () => {
		expect(parseFloat(buildStylePreviewStyle(undefined).style.fontSize)).toBe(26);
		expect(parseFloat(buildStylePreviewStyle({ fontSize: 'wat' }).style.fontSize)).toBe(26);
	});

	test('neutralizes line-height so a tall style cannot stretch its row', () => {
		expect(buildStylePreviewStyle({ fontSize: '64', lineHeight: 3 }).style.lineHeight).toBe(1.25);
	});

	test('sets only size properties, leaving family/weight/features to the style class', () => {
		expect(Object.keys(buildStylePreviewStyle({ fontSize: '24' }).style).sort())
			.toEqual(['fontSize', 'lineHeight']);
	});

	describe('size labels are translatable', () => {
		afterEach(() => {
			delete global.wp;
		});

		test('falls back to English when no wp.i18n is present (as under test)', () => {
			expect(global.wp).toBeUndefined();
			expect(buildStylePreviewStyle({ fontSize: '64' }).sizeLabel).toBe('64px');
		});

		test('runs labels through wp.i18n when WordPress is present', () => {
			const translations = {
				'Fluid %1$s–%2$s': 'Fluide %1$s–%2$s',
				'Fit ≤ %spx': 'Ajusté ≤ %spx',
				Fit: 'Ajusté',
				'%spx': '%spx',
			};
			global.wp = {
				i18n: {
					__: (text, domain) => {
						expect(domain).toBe('typost-paragraph-styles');
						return translations[text] || text;
					},
					// Stand-in for the real sprintf, covering the forms used here
					sprintf: (template, ...args) => {
						let index = 0;
						return template.replace(/%(\d+\$)?s/g, (m, pos) =>
							String(pos ? args[parseInt(pos, 10) - 1] : args[index++]));
					},
				},
			};

			expect(buildStylePreviewStyle({
				fontSize: 'responsive', fontSizeMin: 20, fontSizeMax: 48, fontSizePreferred: 30,
			}).sizeLabel).toBe('Fluide 20–48');
			expect(buildStylePreviewStyle({ fontSize: 'fit', fitMaxSize: 120 }).sizeLabel).toBe('Ajusté ≤ 120px');
			expect(buildStylePreviewStyle({ fontSize: 'fit', fitMaxSize: 0 }).sizeLabel).toBe('Ajusté');
			expect(buildStylePreviewStyle({ fontSize: '64' }).sizeLabel).toBe('64px');
		});

		test('placeholders are ordered, not positional-by-accident', () => {
			// A translation that swaps the two placeholders must still map to
			// the right numbers — that is the point of %1$s / %2$s.
			global.wp = {
				i18n: {
					__: () => '%2$s down to %1$s',
					sprintf: (template, ...args) =>
						template.replace(/%(\d+\$)?s/g, (m, pos) => String(args[parseInt(pos, 10) - 1])),
				},
			};
			expect(buildStylePreviewStyle({
				fontSize: 'responsive', fontSizeMin: 20, fontSizeMax: 48, fontSizePreferred: 30,
			}).sizeLabel).toBe('48 down to 20');
		});
	});
});

describe('buildStyleCssBlock', () => {
	// The JS twin of PHP generate_style_css(): the editor injects this for
	// styles created/updated in-session, so its output must match what the
	// server will print on the next full load.

	test('emits the dual selector and all set properties, PHP-formatted', () => {
		expect(buildStyleCssBlock({
			id: 3,
			properties: {
				fontId: 12,
				fontWeight: '700',
				fontStyle: 'italic',
				features: ['liga', 'ss01'],
				letterSpacing: 50,
				lineHeight: 1.4,
				fontSize: '24',
			},
		})).toBe(
			'.typost-ps-3,\n.typost-styled.typost-ps-3.typost-ps-3.typost-ps-3.typost-ps-3.typost-ps-3,\n.typost-styled[data-style-id="3"][data-style-id][data-style-id][data-style-id][data-style-id] {\n' +
			'    font-family: var(--font-12);\n' +
			'    font-weight: 700;\n' +
			'    font-style: italic;\n' +
			'    font-feature-settings: "liga" 1, "ss01" 1;\n' +
			'    letter-spacing: 0.05em;\n' +
			'    --typost-fit-letter-spacing: 0.05em;\n' +
			'    line-height: 1.4;\n' +
			'    font-size: 24px;\n' +
			'}\n\n' +
			// Bold text in the style: max(700, bolder(700)) (#450)
			'.typost-styled.typost-ps-3.typost-ps-3.typost-ps-3.typost-ps-3.typost-ps-3:not([style*="font-weight"]) :is(strong, b):not(.typost-styled.typost-ps-3.typost-ps-3.typost-ps-3.typost-ps-3.typost-ps-3 [style*="font-weight"] *),\n' +
			'.typost-styled[data-style-id="3"][data-style-id][data-style-id][data-style-id][data-style-id][data-style-id]:not([style*="font-weight"]) :is(strong, b):not(.typost-styled[data-style-id="3"][data-style-id][data-style-id][data-style-id][data-style-id][data-style-id] [style*="font-weight"] *),\n' +
			':is(strong, b) .typost-styled[data-style-id="3"][data-style-id][data-style-id][data-style-id][data-style-id] {\n' +
			'    font-weight: 900;\n' +
			'}'
		);
	});

	test('responsive sizes emit the same clamp() the server does', () => {
		const css = buildStyleCssBlock({
			id: 7,
			properties: { fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64 },
		});
		expect(css).toContain('font-size: clamp(16px, 1.5rem + 3vw, 64px)');
	});

	test('fit styles emit the fallback clamp, like the server', () => {
		const css = buildStyleCssBlock({
			id: 7,
			properties: { fontSize: 'fit', fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 64, fitMaxSize: 120 },
		});
		expect(css).toContain('font-size: clamp(16px, 1.5rem + 3vw, 64px)');
	});

	test('keyword weights pass, invalid weights are dropped', () => {
		expect(buildStyleCssBlock({ id: 1, properties: { fontWeight: 'bold' } }))
			.toContain('font-weight: bold');
		expect(buildStyleCssBlock({ id: 1, properties: { fontWeight: '5000', fontId: 2 } }))
			.not.toContain('font-weight');
	});

	test('only whitelisted font-style values are emitted', () => {
		expect(buildStyleCssBlock({ id: 1, properties: { fontStyle: 'normal' } }))
			.toContain('font-style: normal');
		expect(buildStyleCssBlock({ id: 1, properties: { fontStyle: 'oblique' } }))
			.toContain('font-style: oblique');
		expect(buildStyleCssBlock({ id: 1, properties: { fontStyle: 'expression(alert(1))', fontId: 2 } }))
			.not.toContain('font-style');
	});

	test('font-variation-settings pairs are re-validated like the server regex', () => {
		expect(buildStyleCssBlock({ id: 1, properties: { fontVariationSettings: '"wght" 650, "opsz" 14.5' } }))
			.toContain('font-variation-settings: "wght" 650, "opsz" 14.5');
		expect(buildStyleCssBlock({ id: 1, properties: { fontVariationSettings: 'url(x); "wght" 650' } }))
			.not.toContain('font-variation-settings');
	});

	test('feature tags that fail sanitize_key-style validation are dropped', () => {
		expect(buildStyleCssBlock({ id: 1, properties: { features: ['liga', 'bad"tag'] } }))
			.toBe('.typost-ps-1,\n.typost-styled.typost-ps-1.typost-ps-1.typost-ps-1.typost-ps-1.typost-ps-1,\n.typost-styled[data-style-id="1"][data-style-id][data-style-id][data-style-id][data-style-id] {\n    font-feature-settings: "liga" 1;\n}');
	});

	test('legacy IDs get their selector variants', () => {
		const css = buildStyleCssBlock({
			id: 4,
			legacyId: 'ps_1709312345_123',
			properties: { fontId: 2 },
		});
		expect(css).toContain('.typost-ps-4,');
		expect(css).toContain('.typost-ps-ps_1709312345_123,');
		expect(css).toContain('.typost-styled.typost-ps-ps_1709312345_123.typost-ps-ps_1709312345_123.typost-ps-ps_1709312345_123.typost-ps-ps_1709312345_123.typost-ps-ps_1709312345_123,');
		expect(css).toContain('.typost-styled[data-style-id="ps_1709312345_123"][data-style-id][data-style-id][data-style-id][data-style-id]');
	});

	test('block and span selectors outrank a specific theme heading rule (PS-6)', () => {
		// Specificity of a selector as (ids, classes+attrs+pseudo-classes, elements).
		const specificity = (sel) => {
			const ids = (sel.match(/#[\w-]+/g) || []).length;
			const classes = (sel.match(/\.[\w-]+|\[[^\]]+\]|:not\(|:[\w-]+(?!\()/g) || []).length;
			const elements = (sel.match(/(^|[\s>+~,(])[a-z][\w-]*/g) || []).length;
			return [ids, classes, elements];
		};
		const css = buildStyleCssBlock({ id: 7, properties: { fontId: 1 } });
		const selectors = css.split(' {')[0].split(',\n');
		expect(selectors).toHaveLength(3);
		// The preview selector stays a plain class.
		expect(specificity(selectors[0])).toEqual([0, 1, 0]);
		// Block-level and inline-span forms reach (0,6,0).
		expect(specificity(selectors[1])).toEqual([0, 6, 0]);
		expect(specificity(selectors[2])).toEqual([0, 6, 0]);
		// Rules seen in the wild that beat the old (0,1,0)/(0,2,0) selectors.
		expect(specificity('.entry-content h2')).toEqual([0, 1, 1]);
		expect(specificity('.wp-site-blocks .wp-block-heading h2')).toEqual([0, 2, 1]);
		expect(specificity('.typost-styled[data-style-id="7"]')).toEqual([0, 2, 0]);
	});

	test('returns empty string for empty or invalid styles', () => {
		expect(buildStyleCssBlock({ id: 5, properties: {} })).toBe('');
		expect(buildStyleCssBlock({ id: 5 })).toBe('');
		expect(buildStyleCssBlock(null)).toBe('');
	});

	test('exponent-notation numerics cast like PHP intval, not parseInt', () => {
		// PHP intval('1e2') is 100; parseInt('1e2') is 1 — the server would
		// print 100px, so the injected CSS must too
		expect(buildStyleCssBlock({ id: 1, properties: { fontSize: '1e2' } }))
			.toContain('font-size: 100px');
		expect(buildStyleCssBlock({ id: 1, properties: { letterSpacing: '1e2' } }))
			.toContain('letter-spacing: 0.1em');
	});

	test('suffixed numerics parse their leading number like PHP intval', () => {
		// intval('50px') is 50 (verified against PHP 8.4) — Number() would
		// say NaN and silently drop the rule the server will print
		expect(buildStyleCssBlock({ id: 1, properties: { letterSpacing: '50px' } }))
			.toContain('letter-spacing: 0.05em');
		expect(buildStyleCssBlock({ id: 1, properties: { fontId: '12abc' } }))
			.toContain('font-family: var(--font-12)');
		expect(buildStyleCssBlock({
			id: 1,
			properties: { fontSize: 'responsive', fontSizeMin: '16px', fontSizePreferred: '24px', fontSizeMax: '64px' },
		})).toContain('font-size: clamp(16px, 1.5rem + 3vw, 64px)');
		// The px branch is guarded by is_numeric() in PHP, which rejects
		// suffixes — neither side emits for a suffixed fontSize
		expect(buildStyleCssBlock({ id: 1, properties: { fontSize: '50px', fontId: 2 } }))
			.not.toContain('font-size');
	});

	test('PHP !empty guard semantics: garbage emits zero-valued rules, "0" is empty', () => {
		// PHP guards these with !empty only, then casts — so the server prints
		// letter-spacing: 0em / line-height: 0 for junk, and an explicit 0
		// resets inherited values where absence would not. Match it.
		expect(buildStyleCssBlock({ id: 1, properties: { letterSpacing: 'abc' } }))
			.toContain('letter-spacing: 0em');
		expect(buildStyleCssBlock({ id: 1, properties: { lineHeight: 'abc' } }))
			.toContain('line-height: 0;');
		// absint() also abs()es: the server prints var(--font-5) and, for
		// junk, the harmless var(--font-0)
		expect(buildStyleCssBlock({ id: 1, properties: { fontId: '-5' } }))
			.toContain('font-family: var(--font-5)');
		expect(buildStyleCssBlock({ id: 1, properties: { fontId: 'abc' } }))
			.toContain('font-family: var(--font-0)');
		// empty('0') is true in PHP — the string '0' must not emit
		expect(buildStyleCssBlock({ id: 1, properties: { letterSpacing: '0', fontId: 2 } }))
			.not.toContain('letter-spacing');
		expect(buildStyleCssBlock({ id: 1, properties: { lineHeight: '0', fontId: 2 } }))
			.not.toContain('line-height');
	});

	test('floats print at PHP precision (14 significant digits)', () => {
		// PHP echoes floats at precision=14; JS at up to 17 — the long tail
		// must be trimmed identically
		expect(buildStyleCssBlock({ id: 1, properties: { lineHeight: 1.2345678901234567 } }))
			.toContain('line-height: 1.2345678901235;');
		expect(buildStyleCssBlock({ id: 1, properties: { lineHeight: 1.4 } }))
			.toContain('line-height: 1.4;');
		expect(buildStyleCssBlock({ id: 1, properties: { fontVariationSettings: '"opsz" 14.5' } }))
			.toContain('font-variation-settings: "opsz" 14.5');
	});
});

describe('PS-3: size trio only stored for responsive/fit sizes', () => {
	test('a fixed px style does not store the responsive trio', () => {
		// Every editor state carries the trio at its defaults; a fixed size
		// must not persist them (they rendered nothing and spread on update)
		expect(buildPropertiesFromState({
			fontSize: '16', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64,
		})).toEqual({ fontSize: '16', fontSizeUnit: 'rem' });
	});

	test('an inherit-size style does not store the trio either', () => {
		expect(buildPropertiesFromState({
			fontSize: 'inherit', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fontWeight: '600',
		})).toEqual({ fontWeight: '600' });
	});

	test('responsive and fit sizes keep the trio', () => {
		expect(buildPropertiesFromState({
			fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64,
		})).toEqual({ fontSize: 'responsive', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64 });
		expect(buildPropertiesFromState({
			fontSize: 'fit', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fitMaxSize: 0,
		})).toEqual({ fontSize: 'fit', fontSizeUnit: 'rem', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64, fitMaxSize: 0 });
	});
});

describe('PS-8: line-height float hardening', () => {
	test('roundLineHeight stores three decimals and maps junk to 0', () => {
		// 0.1 + 0.2 is 0.30000000000000004 in IEEE doubles — a real witness;
		// the literal 1.6000000000000001 the REST response showed parses to
		// exactly 1.6 and cannot exercise anything.
		expect(0.1 + 0.2).not.toBe(0.3);
		expect(roundLineHeight(0.1 + 0.2)).toBe(0.3);
		expect(roundLineHeight(1.23456)).toBe(1.235);
		// Exact half-steps round up like PHP's round(); a naive n * 1000
		// gives 1000.4999… and would round 1.0005 down to 1.0
		expect(roundLineHeight(1.0005)).toBe(1.001);
		expect(roundLineHeight(2.0015)).toBe(2.002);
		expect(roundLineHeight('1.5')).toBe(1.5);
		expect(roundLineHeight('abc')).toBe(0);
		expect(roundLineHeight(undefined)).toBe(0);
	});

	test('buildPropertiesFromState rounds the line-height it stores', () => {
		expect(buildPropertiesFromState({ lineHeight: 0.1 + 0.2 })).toEqual({ lineHeight: 0.3 });
		expect(buildPropertiesFromState({ lineHeight: 1.23456 })).toEqual({ lineHeight: 1.235 });
	});

	test('isStyleModified tolerates float noise in the stored line-height', () => {
		expect(isStyleModified({ lineHeight: 0.3 }, { lineHeight: 0.1 + 0.2 })).toBe(false);
		expect(isStyleModified({ lineHeight: 1.6 }, { lineHeight: 1.6002 })).toBe(false);
		expect(isStyleModified({ lineHeight: 1.6 }, { lineHeight: 1.6004 })).toBe(false);
	});

	test('isStyleModified still sees a real line-height change', () => {
		expect(isStyleModified({ lineHeight: 1.6 }, { lineHeight: 1.601 })).toBe(true);
		expect(isStyleModified({ lineHeight: 1.5 }, { lineHeight: 1.6 })).toBe(true);
		expect(isStyleModified({ lineHeight: 0 }, { lineHeight: 1.6 })).toBe(true);
	});
});

describe('resolveBrowserActiveStyleId (browser scope indicator)', () => {
	test('with a selection, reports the selection\'s style, not the block\'s', () => {
		expect(resolveBrowserActiveStyleId({ paragraphStyleId: 4, selectionParagraphStyleId: 0 }, true)).toBe(0);
		expect(resolveBrowserActiveStyleId({ paragraphStyleId: 4, selectionParagraphStyleId: 7 }, true)).toBe(7);
		expect(resolveBrowserActiveStyleId({ paragraphStyleId: 4, selectionParagraphStyleId: '7' }, true)).toBe(7);
	});

	test('with a selection and a state that predates the key, reports none', () => {
		expect(resolveBrowserActiveStyleId({ paragraphStyleId: 4 }, true)).toBe(0);
	});

	test('without a selection, reports the block\'s style', () => {
		expect(resolveBrowserActiveStyleId({ paragraphStyleId: 4, selectionParagraphStyleId: 7 }, false)).toBe(4);
		expect(resolveBrowserActiveStyleId({}, false)).toBe(0);
		expect(resolveBrowserActiveStyleId(null, false)).toBe(0);
	});
});

describe('resolvePanelScope (#303)', () => {
	const { resolvePanelScope } = require('../assets/js/lib/ps-utils.js');
	const selectionState = { fontWeight: '700', explicitFontWeight: '700' };
	const withSelection = {
		paragraphStyleId: 4,
		selectionParagraphStyleId: 7,
		explicitFontWeight: '400',
		hasSelection: true,
		selection: selectionState,
	};

	test('the Quick Feature Toggles panel with text selected works on the selection', () => {
		expect(resolvePanelScope('qft', withSelection)).toEqual({
			applyTo: 'selection',
			state: selectionState,
			activeStyleId: 7,
		});
	});

	test('the Quick Feature Toggles panel with only a caret is block-level', () => {
		const caret = { paragraphStyleId: 4, selectionParagraphStyleId: 0, hasSelection: false, selection: null };
		expect(resolvePanelScope('qft', caret)).toEqual({ applyTo: undefined, state: caret, activeStyleId: 4 });
	});

	test('the Inspector panel is block-level with text selected', () => {
		expect(resolvePanelScope('inspector', withSelection)).toEqual({ applyTo: undefined, state: withSelection, activeStyleId: 4 });
	});

	test('the inline panel keeps its host state and needs no flag', () => {
		const inline = { paragraphStyleId: 5, selectionParagraphStyleId: 5, hasSelection: true };
		expect(resolvePanelScope('inline', inline)).toEqual({ applyTo: undefined, state: inline, activeStyleId: 5 });
	});

	test('a selection without a selection state captures nothing, never the block', () => {
		const scope = resolvePanelScope('qft', { paragraphStyleId: 4, explicitFontWeight: '400', hasSelection: true });
		expect(scope.applyTo).toBe('selection');
		expect(scope.state).toEqual({});
		expect(scope.activeStyleId).toBe(0);
	});

	test('a state that predates the keys is block-level', () => {
		expect(resolvePanelScope('qft', { paragraphStyleId: 4 })).toEqual({ applyTo: undefined, state: { paragraphStyleId: 4 }, activeStyleId: 4 });
		expect(resolvePanelScope('qft', null).applyTo).toBeUndefined();
	});

	test('block-level in the block takes the block\'s own font, weight and font style', () => {
		const state = {
			paragraphStyleId: 4,
			explicitFontId: 40,
			explicitFontWeight: '700',
			explicitFontStyle: 'italic',
			letterSpacing: 20,
			hasSelection: false,
			block: { explicitFontId: 12, explicitFontWeight: '300', explicitFontStyle: '' },
		};
		['qft', 'inspector'].forEach((source) => {
			const scope = resolvePanelScope(source, state);
			expect([scope.state.explicitFontId, scope.state.explicitFontWeight, scope.state.explicitFontStyle]).toEqual([12, '300', '']);
			expect(scope.state.letterSpacing).toBe(20);
		});
		// The state itself is not changed
		expect(state.explicitFontWeight).toBe('700');
		// The inline editor has no block of its own
		expect(resolvePanelScope('inline', state).state.explicitFontWeight).toBe('700');
	});
});

describe('keepsSavedLook (#635)', () => {
	const { keepsSavedLook, resolvePanelScope } = require('../assets/js/lib/ps-utils.js');
	// The inline editor's state, as typost_current_editor_state reports it
	const none = {
		explicitFontId: 0, explicitFontWeight: '', explicitFontStyle: '', fontStyle: '', fontSize: 'inherit',
		fontSizeMin: 16, fontSizePreferred: 24, fontSizeMax: 32, letterSpacing: 0, lineHeight: 0,
		selectedFeatures: [], fontVariationSettings: '', textCase: '', fakeSmallCaps: true, paragraphStyleId: 0,
	};
	const scope = (state) => resolvePanelScope('inline', Object.assign({}, none, state));

	test('is true while the text has the look that was saved', () => {
		const look = scope({ explicitFontId: 3, letterSpacing: 50 });
		expect(keepsSavedLook(look, scope({ explicitFontId: 3, letterSpacing: 50 }))).toBe(true);
	});

	test('is false after "Clear", with or without a change after it', () => {
		const look = scope({ explicitFontId: 3, letterSpacing: 50, fontSize: '24' });
		expect(keepsSavedLook(look, scope({}))).toBe(false);
		expect(keepsSavedLook(look, scope({ textCase: 'uppercase' }))).toBe(false);
	});

	test('is true when the author changed one of the values meanwhile', () => {
		const look = scope({ explicitFontId: 3, letterSpacing: 50 });
		expect(keepsSavedLook(look, scope({ explicitFontId: 3, letterSpacing: 80 }))).toBe(true);
		// Also when it is the only one: a change is no "Clear"
		expect(keepsSavedLook(scope({ letterSpacing: 50 }), scope({ letterSpacing: 80 }))).toBe(true);
		expect(keepsSavedLook(scope({ fontSize: '24' }), scope({ fontSize: '40' }))).toBe(true);
	});

	test('is false when the style that the text had is gone', () => {
		const look = scope({ paragraphStyleId: 7, letterSpacing: 50 });
		expect(keepsSavedLook(look, scope({ paragraphStyleId: 7, letterSpacing: 50 }))).toBe(true);
		expect(keepsSavedLook(look, scope({ letterSpacing: 50 }))).toBe(false);
		// A style with no value that the editor reports
		expect(keepsSavedLook(scope({ paragraphStyleId: 7 }), scope({}))).toBe(false);
	});

	test.each([
		['a size', { fontSize: '24' }],
		['a responsive size', { fontSize: 'responsive' }],
		['a case', { textCase: 'small-caps', fakeSmallCaps: false }],
		['features', { selectedFeatures: ['dlig', 'ss01'] }],
		['axes', { fontVariationSettings: '"wdth" 80' }],
		['italic', { explicitFontStyle: 'italic', fontStyle: 'italic' }],
		['a weight', { explicitFontWeight: '600' }],
		['a line height', { lineHeight: 1.4 }],
	])('sees %s on its own', (label, state) => {
		expect(keepsSavedLook(scope(state), scope(state))).toBe(true);
		expect(keepsSavedLook(scope(state), scope({}))).toBe(false);
	});

	test('text with no values has nothing to lose', () => {
		expect(keepsSavedLook(scope({}), scope({}))).toBe(true);
		expect(keepsSavedLook(scope({}), scope({ textCase: 'uppercase' }))).toBe(true);
		expect(keepsSavedLook(null, null)).toBe(true);
	});
});

describe('buildApplyEventDetail: savedFromSelection (#303)', () => {
	const { buildApplyEventDetail } = require('../assets/js/lib/ps-utils.js');
	const style = { id: 9, properties: { fontWeight: '700' } };

	test('marks a style just saved from the selection', () => {
		expect(buildApplyEventDetail(style, 'qft', undefined, 'selection', true).savedFromSelection).toBe(true);
		expect(buildApplyEventDetail(style, 'inline', undefined, undefined, true).savedFromSelection).toBe(true);
	});

	test('a picked style and a detach carry no mark', () => {
		expect(buildApplyEventDetail(style, 'qft', undefined, 'selection')).not.toHaveProperty('savedFromSelection');
		expect(buildApplyEventDetail(null, 'qft', {}, 'selection', true)).not.toHaveProperty('savedFromSelection');
	});
});

describe('filterParagraphStyles (browser search)', () => {
	const styles = [
		{ id: 2, name: 'Display Swash', properties: { fontId: 1 } },
		{ id: 3, name: 'Body Garamond', properties: { fontId: 37 } },
		{ id: 5, name: 'Script Accent', properties: { fontId: 40 } },
	];
	const fontNameOf = (style) => ({ 1: 'bookmania', 37: 'EB Garamond', 40: 'Style Script' })[style.properties.fontId];

	test('an empty query returns every style, as a copy', () => {
		const all = filterParagraphStyles(styles, '', fontNameOf);
		expect(all).toEqual(styles);
		expect(all).not.toBe(styles);
		expect(filterParagraphStyles(styles, '   ')).toHaveLength(3);
	});

	test('matches the style name, case-insensitively, anywhere in the name', () => {
		expect(filterParagraphStyles(styles, 'swash').map((s) => s.id)).toEqual([2]);
		expect(filterParagraphStyles(styles, 'ACCENT').map((s) => s.id)).toEqual([5]);
	});

	test('matches the font name through the lookup', () => {
		expect(filterParagraphStyles(styles, 'garamond', fontNameOf).map((s) => s.id)).toEqual([3]);
		expect(filterParagraphStyles(styles, 'script', fontNameOf).map((s) => s.id)).toEqual([5]);
	});

	test('returns nothing for a query that matches neither', () => {
		expect(filterParagraphStyles(styles, 'fraktur', fontNameOf)).toEqual([]);
		expect(filterParagraphStyles(null, 'x')).toEqual([]);
	});

	test('the page size is 24', () => {
		expect(BROWSER_PAGE_SIZE).toBe(24);
	});
});

describe('hanging initial (#242)', () => {
	test('normalizeHang matches the core helper and PHP is_numeric()/round()', () => {
		expect(normalizeHang(0.12)).toBe(0.12);
		expect(normalizeHang(0.1235)).toBe(0.124);
		expect(normalizeHang('0.25')).toBe(0.25);
		expect(normalizeHang(5)).toBe(1);
		[undefined, null, '', 0, -1, 'abc', '0x1A', true, 1e-7].forEach((value) => {
			expect(normalizeHang(value)).toBe(0);
		});
	});

	test('capture stores a hang and leaves out 0', () => {
		expect(buildPropertiesFromState({ initialHang: 0.15 }).initialHang).toBe(0.15);
		expect(buildPropertiesFromState({ initialHang: 0 })).not.toHaveProperty('initialHang');
		expect(buildPropertiesFromState({})).not.toHaveProperty('initialHang');
	});

	test('a different hang marks the style modified', () => {
		expect(isStyleModified({ initialHang: 0.2 }, { initialHang: 0.1 })).toBe(true);
		expect(isStyleModified({ initialHang: 0 }, { initialHang: 0.1 })).toBe(true);
		expect(isStyleModified({ initialHang: 0.1 }, { initialHang: 0.1 })).toBe(false);
	});

	test('an editor that does not report a hang (the inline editor) is not modified by it', () => {
		expect(isStyleModified({}, { initialHang: 0.1 })).toBe(false);
	});

	test('apply resets a lingering hang when the style has none', () => {
		expect(normalizeApplyProperties({}).initialHang).toBe(0);
		expect(normalizeApplyProperties({ initialHang: 0.3 }).initialHang).toBe(0.3);
	});

	test('the CSS block carries the hang as a custom property, PHP-formatted', () => {
		// Expected string shared with ParagraphStylesCssSelectorTest.php
		expect(buildStyleCssBlock({ id: 5, properties: { fontId: 9, initialHang: 0.12 } })).toBe(
			'.typost-ps-5,\n.typost-styled.typost-ps-5.typost-ps-5.typost-ps-5.typost-ps-5.typost-ps-5,\n.typost-styled[data-style-id="5"][data-style-id][data-style-id][data-style-id][data-style-id] {\n' +
			'    font-family: var(--font-9);\n' +
			'    --typost-hang: 0.12;\n' +
			'}' +
			// Core Paragraph/Heading rules (#219), only for a style with a hang
			// No hang with an inline text-indent (core Text indent, #219 QA)
			'\n\n.typost-styled.typost-ps-5:is(p, h1, h2, h3, h4, h5, h6):not(.wp-block-typost *, .has-drop-cap, .block-editor-rich-text__editable, [style*="text-indent"])::first-letter {\n' +
			// The plain typography switch turns the frontend hang off (#315)
			'    margin-inline-start: calc(var(--typost-hang, 0) * var(--typost-hang-on, 1) * (1 - var(--typost-plain, 0)) * -1em);\n}' +
			'\n\n.typost-styled.typost-ps-5.block-editor-rich-text__editable:is(p, h1, h2, h3, h4, h5, h6):not(.wp-block-typost *, .has-drop-cap, [style*="text-indent"]) {\n' +
			'    text-indent: calc(var(--typost-hang, 0) * var(--typost-hang-on, 1) * -1em);\n}' +
			'\n\n.typost-styled.typost-ps-5.has-text-align-center {\n    --typost-hang-on: 0;\n}' +
			'\n\n.typost-styled.typost-ps-5.has-text-align-right:dir(ltr) {\n    --typost-hang-on: 0;\n}' +
			'\n\n.typost-styled.typost-ps-5.has-text-align-left:dir(rtl) {\n    --typost-hang-on: 0;\n}' +
			// The editor's inline direction decides the end edge (#219 QA)
			'\n\n.typost-styled.typost-ps-5.has-text-align-right:is([style*="direction: ltr"], [style*="direction:ltr"]) {\n    --typost-hang-on: 0;\n}' +
			'\n\n.typost-styled.typost-ps-5.has-text-align-left:is([style*="direction: rtl"], [style*="direction:rtl"]) {\n    --typost-hang-on: 0;\n}' +
			'\n\n.typost-styled.typost-ps-5.has-text-align-right:is([style*="direction: rtl"], [style*="direction:rtl"]) {\n    --typost-hang-on: 1;\n}' +
			'\n\n.typost-styled.typost-ps-5.has-text-align-left:is([style*="direction: ltr"], [style*="direction:ltr"]) {\n    --typost-hang-on: 1;\n}'
		);
		expect(buildStyleCssBlock({ id: 5, properties: { initialHang: 1 } })).toContain('--typost-hang: 1;');
		expect(buildStyleCssBlock({ id: 5, properties: { fontId: 9, initialHang: 0 } })).not.toContain('--typost-hang');
	});
});

describe('buildPropertiesForStyleSave (Update Style / Save as New, #242 review)', () => {
	const base = { fontId: 1, fontWeight: '400', initialHang: 0.2 };

	test('an editor without the key (inline) keeps the style hang', () => {
		const props = buildPropertiesForStyleSave({ fontId: 1, fontWeight: '700' }, base);
		expect(props.initialHang).toBe(0.2);
		expect(props.fontWeight).toBe('700');
	});

	test('an editor that reports the key wins, including 0', () => {
		expect(buildPropertiesForStyleSave({ fontId: 1, initialHang: 0.35 }, base).initialHang).toBe(0.35);
		expect(buildPropertiesForStyleSave({ fontId: 1, initialHang: 0 }, base)).not.toHaveProperty('initialHang');
	});

	test('no base style, or a base without a hang, adds nothing', () => {
		expect(buildPropertiesForStyleSave({ fontId: 1 }, null)).not.toHaveProperty('initialHang');
		expect(buildPropertiesForStyleSave({ fontId: 1 }, { fontId: 1 })).not.toHaveProperty('initialHang');
	});
});

describe('case (#214)', () => {
	const {
		normalizeTextCase,
		isSmallCapsCase,
	} = require('../assets/js/lib/ps-utils.js');

	test('helpers accept only the known values', () => {
		expect(normalizeTextCase('all-small-caps')).toBe('all-small-caps');
		expect(normalizeTextCase('Uppercase')).toBe('');
		expect(normalizeTextCase(undefined)).toBe('');
		expect(isSmallCapsCase('small-caps')).toBe(true);
		expect(isSmallCapsCase('uppercase')).toBe(false);
	});

	test('capture stores a case and leaves out Default', () => {
		expect(buildPropertiesFromState({ textCase: 'uppercase', fakeSmallCaps: true }).textCase).toBe('uppercase');
		expect(buildPropertiesFromState({ textCase: '' })).not.toHaveProperty('textCase');
		expect(buildPropertiesFromState({})).not.toHaveProperty('textCase');
		expect(buildPropertiesFromState({ textCase: 'junk' })).not.toHaveProperty('textCase');
	});

	test('capture stores fakeSmallCaps only when it is off for a small caps value', () => {
		expect(buildPropertiesFromState({ textCase: 'small-caps', fakeSmallCaps: false }).fakeSmallCaps).toBe(false);
		expect(buildPropertiesFromState({ textCase: 'small-caps', fakeSmallCaps: true })).not.toHaveProperty('fakeSmallCaps');
		expect(buildPropertiesFromState({ textCase: 'uppercase', fakeSmallCaps: false })).not.toHaveProperty('fakeSmallCaps');
	});

	test('a different case marks the style modified', () => {
		expect(isStyleModified({ textCase: 'uppercase' }, { textCase: 'lowercase' })).toBe(true);
		expect(isStyleModified({ textCase: '' }, { textCase: 'uppercase' })).toBe(true);
		expect(isStyleModified({ textCase: 'uppercase' }, {})).toBe(true);
		expect(isStyleModified({ textCase: 'uppercase', fakeSmallCaps: true }, { textCase: 'uppercase' })).toBe(false);
		expect(isStyleModified({ textCase: '', fakeSmallCaps: true }, {})).toBe(false);
	});

	test('a fake small caps change marks a small caps style modified', () => {
		expect(isStyleModified({ textCase: 'small-caps', fakeSmallCaps: false }, { textCase: 'small-caps' })).toBe(true);
		expect(isStyleModified({ textCase: 'small-caps', fakeSmallCaps: true }, { textCase: 'small-caps', fakeSmallCaps: false })).toBe(true);
		expect(isStyleModified({ textCase: 'small-caps', fakeSmallCaps: false }, { textCase: 'small-caps', fakeSmallCaps: false })).toBe(false);
		// No effect without small caps, so not a modification
		expect(isStyleModified({ textCase: 'uppercase', fakeSmallCaps: false }, { textCase: 'uppercase' })).toBe(false);
	});

	test('an editor that does not report case (the inline editor) is not modified by it', () => {
		expect(isStyleModified({}, { textCase: 'uppercase' })).toBe(false);
	});

	test('apply resets a lingering case when the style has none', () => {
		const normalized = normalizeApplyProperties({});
		expect(normalized.textCase).toBe('');
		expect(normalized.fakeSmallCaps).toBe(true);
		const smallCaps = normalizeApplyProperties({ textCase: 'small-caps', fakeSmallCaps: false });
		expect(smallCaps.textCase).toBe('small-caps');
		expect(smallCaps.fakeSmallCaps).toBe(false);
	});

	test('Update Style from an editor without the key keeps the style case', () => {
		const base = { fontId: 1, textCase: 'all-small-caps', fakeSmallCaps: false };
		const props = buildPropertiesForStyleSave({ fontId: 1, fontWeight: '700' }, base);
		expect(props.textCase).toBe('all-small-caps');
		expect(props.fakeSmallCaps).toBe(false);
		// An editor that reports the key wins, including Default
		expect(buildPropertiesForStyleSave({ fontId: 1, textCase: '' }, base)).not.toHaveProperty('textCase');
		expect(buildPropertiesForStyleSave({ fontId: 1, textCase: 'uppercase' }, base).textCase).toBe('uppercase');
	});

	test('the CSS block carries the case declarations, PHP-formatted', () => {
		// Expected strings shared with ParagraphStylesCssSelectorTest.php
		const head = '.typost-ps-5,\n.typost-styled.typost-ps-5.typost-ps-5.typost-ps-5.typost-ps-5.typost-ps-5,\n.typost-styled[data-style-id="5"][data-style-id][data-style-id][data-style-id][data-style-id] {\n';
		expect(buildStyleCssBlock({ id: 5, properties: { fontId: 9, letterSpacing: 100, textCase: 'uppercase' } })).toBe(
			head +
			'    font-family: var(--font-9);\n' +
			'    letter-spacing: 0.1em;\n' +
			'    --typost-fit-letter-spacing: 0.1em;\n' +
			'    text-transform: uppercase;\n' +
			'    font-variant-caps: normal;\n' +
			'}'
		);
		expect(buildStyleCssBlock({ id: 5, properties: { textCase: 'all-small-caps', fakeSmallCaps: false } })).toBe(
			head +
			'    text-transform: none;\n' +
			'    font-variant-caps: all-small-caps;\n' +
			'    font-synthesis-small-caps: none;\n' +
			'}'
		);
		expect(buildStyleCssBlock({ id: 5, properties: { fontId: 9 } })).not.toContain('text-transform');
		expect(buildStyleCssBlock({ id: 5, properties: { fontId: 9, textCase: 'bogus' } })).not.toContain('text-transform');
	});

	test('a small caps style with feature toggles keeps its font-feature-settings', () => {
		const css = buildStyleCssBlock({ id: 5, properties: { features: ['c2sc'], textCase: 'small-caps' } });
		expect(css).toContain('font-feature-settings: "c2sc" 1;');
		expect(css).toContain('font-variant-caps: small-caps;');
	});
});

describe('font size unit (#233)', () => {
	const { pxToRem } = require('../assets/js/lib/ps-utils.js');
	const fixture = require('./fixtures/font-size-unit-css.json');
	// The same strings tests/Unit/ParagraphStylesFontSizeUnitTest.php holds
	// generate_style_css() to, so the two generators cannot drift apart.
	const selector = '.typost-ps-8,\n.typost-styled.typost-ps-8.typost-ps-8.typost-ps-8.typost-ps-8.typost-ps-8,\n.typost-styled[data-style-id="8"][data-style-id][data-style-id][data-style-id][data-style-id]';

	test.each(fixture.cases)('buildStyleCssBlock writes $rule for $label', ({ properties, rule }) => {
		expect(buildStyleCssBlock({ id: 8, properties })).toBe(`${selector} {\n    ${rule};\n}`);
	});

	test('a new style stores rem only when it has a size', () => {
		expect(buildPropertiesFromState({ fontSize: '24' }).fontSizeUnit).toBe('rem');
		expect(buildPropertiesFromState({ fontSize: 'inherit', fontWeight: '700' })).not.toHaveProperty('fontSizeUnit');
	});

	test('Update Style keeps px on a sized style saved before #233', () => {
		const base = { fontSize: 'responsive', fontSizeMin: 16, fontSizePreferred: 32, fontSizeMax: 64 };
		const state = { fontSize: 'responsive', fontSizeMin: 18, fontSizePreferred: 32, fontSizeMax: 64 };
		expect(buildPropertiesForStyleSave(state, base, true).fontSizeUnit).toBe('px');
		// An explicit px stays px too
		expect(buildPropertiesForStyleSave(state, { ...base, fontSizeUnit: 'px' }, true).fontSizeUnit).toBe('px');
	});

	test('Update Style keeps rem on a rem style', () => {
		const base = { fontSize: '24', fontSizeUnit: 'rem' };
		expect(buildPropertiesForStyleSave({ fontSize: '28' }, base, true).fontSizeUnit).toBe('rem');
	});

	test('Update Style writes rem when the older style had no size', () => {
		// It wrote no size before, so the size it gets now is new
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, { fontWeight: '700' }, true).fontSizeUnit).toBe('rem');
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, { fontSize: 'inherit' }, true).fontSizeUnit).toBe('rem');
	});

	test('Update Style treats a "0" size as no size, like the CSS generators', () => {
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, { fontSize: '0' }, true).fontSizeUnit).toBe('rem');
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, { fontSize: 0 }, true).fontSizeUnit).toBe('rem');
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, { fontSize: 'abc' }, true).fontSizeUnit).toBe('rem');
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, { fontSize: 'fit' }, true).fontSizeUnit).toBe('px');
	});

	test('Update Style that removes the size stores no unit', () => {
		expect(buildPropertiesForStyleSave({ fontSize: 'inherit' }, { fontSize: '24' }, true)).not.toHaveProperty('fontSizeUnit');
	});

	test('Save as New is a new style and writes rem, even from a px style', () => {
		const base = { fontSize: '24' };
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, base, false).fontSizeUnit).toBe('rem');
		expect(buildPropertiesForStyleSave({ fontSize: '24' }, base).fontSizeUnit).toBe('rem');
	});

	test('the unit is not a style-modified difference (the editors never report it)', () => {
		expect(isStyleModified({ fontSize: '24' }, { fontSize: '24', fontSizeUnit: 'rem' })).toBe(false);
	});

	test('pxToRem matches the block twin in assets/js/font-size-units.js', () => {
		const core = require('../../assets/js/font-size-units.js');
		for (const px of [0, 1, 8, 13, 16, 17, 24, 36.5, 13.3, 120, 400, 0.001, 0.0016, '24', ' 24', 'abc', '', null, undefined]) {
			expect(pxToRem(px)).toBe(core.pxToRem(px));
		}
	});
});

describe('styles on core blocks (#219)', () => {
	const {
		isCoreStyleBlock,
		getCoreBlockStyleRef,
		applyStyleToClassName,
		removeStyleFromClassName,
		findStyleByRef,
		resolveBrowserLaunch,
	} = require('../assets/js/lib/ps-utils.js');

	test('only Paragraph and Heading take a whole-block style', () => {
		expect(isCoreStyleBlock('core/paragraph')).toBe(true);
		expect(isCoreStyleBlock('core/heading')).toBe(true);
		expect(isCoreStyleBlock('core/list-item')).toBe(false);
		expect(isCoreStyleBlock('core/quote')).toBe(false);
		expect(isCoreStyleBlock('typost/block')).toBe(false);
		expect(isCoreStyleBlock(undefined)).toBe(false);
	});

	test('applying adds the two classes the block-level selector needs', () => {
		expect(applyStyleToClassName(undefined, 5)).toBe('typost-styled typost-ps-5');
		expect(applyStyleToClassName('', '5')).toBe('typost-styled typost-ps-5');
	});

	test('a theme block style variation and the author\'s own classes stay, in order', () => {
		expect(applyStyleToClassName('is-style-outline my-class', 5))
			.toBe('is-style-outline my-class typost-styled typost-ps-5');
	});

	test('applying replaces the style the block had, so it carries one', () => {
		expect(applyStyleToClassName('is-style-outline typost-styled typost-ps-3 extra', 5))
			.toBe('is-style-outline extra typost-styled typost-ps-5');
		expect(applyStyleToClassName('typost-ps-ps_1709312345_123 typost-styled', 7))
			.toBe('typost-styled typost-ps-7');
	});

	test('whitespace in the field is normalized', () => {
		expect(applyStyleToClassName('  a   b ', 2)).toBe('a b typost-styled typost-ps-2');
	});

	test('an id that cannot be a class only strips the old style', () => {
		expect(applyStyleToClassName('a typost-styled typost-ps-3', 'x y')).toBe('a');
		expect(applyStyleToClassName('a', null)).toBe('a');
	});

	test('detach removes only the style classes', () => {
		expect(removeStyleFromClassName('is-style-outline typost-styled typost-ps-5 mine')).toBe('is-style-outline mine');
	});

	test('detach drops the attribute when no class is left', () => {
		expect(removeStyleFromClassName('typost-styled typost-ps-5')).toBeUndefined();
		expect(removeStyleFromClassName(undefined)).toBeUndefined();
	});

	test('an empty prefix is not a style', () => {
		expect(removeStyleFromClassName('typost-ps- mine')).toBe('typost-ps- mine');
	});

	test('reads the style reference from className', () => {
		expect(getCoreBlockStyleRef('is-style-outline typost-styled typost-ps-12')).toBe('12');
		expect(getCoreBlockStyleRef('typost-ps-ps_1709312345_123')).toBe('ps_1709312345_123');
		expect(getCoreBlockStyleRef('my-typost-ps-5')).toBe('');
		expect(getCoreBlockStyleRef(undefined)).toBe('');
	});

	test('a reference finds a style by id or legacy id, not by prefix', () => {
		const styles = [
			{ id: 5, name: 'Five' },
			{ id: 50, name: 'Fifty' },
			{ id: 9, legacyId: 'ps_1709312345_123', name: 'Migrated' },
		];
		expect(findStyleByRef(styles, '5').name).toBe('Five');
		expect(findStyleByRef(styles, 50).name).toBe('Fifty');
		expect(findStyleByRef(styles, 'ps_1709312345_123').name).toBe('Migrated');
		expect(findStyleByRef(styles, '7')).toBeNull();
		expect(findStyleByRef(styles, '')).toBeNull();
		expect(findStyleByRef(null, '5')).toBeNull();
	});

	describe('resolveBrowserLaunch', () => {
		const paragraph = { clientId: 'abc', name: 'core/paragraph' };
		const listItem = { clientId: 'li', name: 'core/list-item' };

		test('a caret in a core Paragraph applies to the whole block', () => {
			expect(resolveBrowserLaunch({ source: 'inline', savedSelectionStart: 3, savedSelectionEnd: 3 }, paragraph))
				.toEqual({ editorSource: 'core-block', hasSelection: false, clientId: 'abc', needsSelection: false });
			expect(resolveBrowserLaunch({ source: 'inline', savedSelectionStart: null, savedSelectionEnd: null }, { clientId: 'h', name: 'core/heading' }).editorSource)
				.toBe('core-block');
		});

		test('selected text in a core block still wraps only that text', () => {
			expect(resolveBrowserLaunch({ source: 'inline', savedSelectionStart: 2, savedSelectionEnd: 6 }, paragraph))
				.toEqual({ editorSource: 'inline', hasSelection: true, clientId: null, needsSelection: false });
		});

		test('a caret in another core block has nothing to apply to', () => {
			expect(resolveBrowserLaunch({ source: 'inline', savedSelectionStart: 1, savedSelectionEnd: 1 }, listItem))
				.toEqual({ editorSource: 'inline', hasSelection: true, clientId: null, needsSelection: true });
			expect(resolveBrowserLaunch({ source: 'inline', savedSelectionStart: 1, savedSelectionEnd: 4 }, listItem).needsSelection)
				.toBe(false);
		});

		test('the Typography Stylist block toolbar keeps the inspector route', () => {
			expect(resolveBrowserLaunch({ source: 'qft', capturedSelection: { start: 1, end: 1 } }, null))
				.toEqual({ editorSource: 'inspector', hasSelection: false, clientId: null, needsSelection: false });
			expect(resolveBrowserLaunch({ source: 'qft', capturedSelection: { start: 1, end: 5 } }, null).hasSelection)
				.toBe(true);
			expect(resolveBrowserLaunch({ hasSelection: true }, null).hasSelection).toBe(true);
		});

		test('a caller that names its editorSource keeps it', () => {
			expect(resolveBrowserLaunch({ editorSource: 'inline', hasSelection: true }, paragraph))
				.toEqual({ editorSource: 'inline', hasSelection: true, clientId: null, needsSelection: false });
			expect(resolveBrowserLaunch({ editorSource: 'core-block', clientId: 'abc' }, null))
				.toEqual({ editorSource: 'core-block', hasSelection: false, clientId: 'abc', needsSelection: false });
		});

		test('no context falls back to the inspector route', () => {
			expect(resolveBrowserLaunch(undefined, undefined).editorSource).toBe('inspector');
		});
	});
});
