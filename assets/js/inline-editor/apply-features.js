/**
 * Apply and patch paths of the inline editor: the format attributes a full
 * rebuild writes, and the per-run patch a mixed selection gets.
 *
 * Moved out of TypographyFeaturesControl._doApplyFeatures() and
 * _buildPatchFromPending() in block-editor.js (#357). The functions are pure:
 * the component reads its state and instance fields, calls them, and resets
 * its pending changes in the same order as before.
 *
 * @since 2.4.0
 */
const { buildInlineCasePatch } = require('../text-case.js');
const { buildInlineFontSizeValue, buildInlineFontSizeAttributes, getNewFontSizeUnit, findStyleById } = require('../font-size-units.js');
const { sanitizeFontVariationSettings } = require('../font-variation-settings.js');
const { resolveStyleSpanAttributes } = require('../inline-apply-rules.js');
// featuresToCSS() is exported again below, under the same name
const { buildSpanAttributes, INLINE_SPAN_OPTIONS, featuresToCSS } = require('../span-attributes.js');
const { sanitizeCSSValue, sanitizeFontFamilyList } = require('./sanitize.js');

/**
 * Whether the live selection collapsed because the modal took focus, while
 * the bounds saved when it opened still cover a range. The apply, clear and
 * zoom-unit paths then work on the saved bounds.
 *
 * @param {Object}  value               RichText value (start, end)
 * @param {?number} savedSelectionStart Saved start
 * @param {?number} savedSelectionEnd   Saved end
 * @return {boolean} Whether to use the saved bounds
 */
function isSelectionLost(value, savedSelectionStart, savedSelectionEnd) {
    return value.start === value.end && savedSelectionStart !== null && savedSelectionEnd !== null && savedSelectionStart !== savedSelectionEnd;
}

/**
 * The inline format at the selection. When the live selection collapsed
 * due to modal focus, the format must be read at the saved bounds —
 * getActiveFormat() looks at the collapsed caret, which may sit outside the
 * styled span. The saved range is read as a first open on that selection
 * reads it: getActiveFormat() keeps only a format that every character of
 * the range has, so a range over styled and plain text reads none. Before
 * #541 the range's first character decided.
 *
 * @param {Object}   value               RichText value
 * @param {boolean}  selectionLost       From isSelectionLost()
 * @param {?number}  savedSelectionStart Saved start
 * @param {?number}  savedSelectionEnd   Saved end
 * @param {string}   formatType          Format type name
 * @param {Function} getActiveFormat     wp.richText.getActiveFormat
 * @return {Object|undefined} The format, if any
 */
function findSelectionFormat(value, selectionLost, savedSelectionStart, savedSelectionEnd, formatType, getActiveFormat) {
    if (selectionLost) {
        return getActiveFormat(Object.assign({}, value, { start: savedSelectionStart, end: savedSelectionEnd }), formatType);
    }
    return getActiveFormat(value, formatType);
}

/**
 * Raw feature settings (indexed alternates like "salt" 2, set by
 * extensions via data-feature-settings) to keep across re-applies — the
 * comma-tag data-features format cannot express them. The toggles made
 * since the last apply override the raw value's clauses for their tags: a
 * "swsh" 0 written by the Glyphs Panel base cell would otherwise keep
 * winning over the popover toggle.
 *
 * @param {Object|undefined} format          Format at the selection
 * @param {?Object}          pendingChanges  { keys, featureToggles }
 * @param {Object}           shared          window.typostSharedUtils (or {})
 * @return {string} Raw settings, or ''
 */
function resolveRawFeatureSettings(format, pendingChanges, shared) {
    let rawFeatureSettings = (format && format.attributes && format.attributes['data-feature-settings']) || '';
    if (rawFeatureSettings && shared.pruneRawFeatureSettings && pendingChanges) {
        pendingChanges.featureToggles.forEach((toggle) => {
            rawFeatureSettings = shared.pruneRawFeatureSettings(rawFeatureSettings, toggle.tag, toggle.enabled);
        });
    }
    return rawFeatureSettings;
}

/**
 * Whether the popover state describes no styling at all, so the apply
 * removes the format instead of writing an empty span.
 *
 * @param {Object} state Component state
 * @param {Object} opts  { weightToWrite, caseValue, rawFeatureSettings }
 * @return {boolean} Whether nothing is set
 */
function isEmptyFormatState(state, opts) {
    const { selectedFeatures, selectedFont, fontSize, fontStyle, letterSpacing, lineHeight, paragraphStyleId, animationId, fontVariationSettings } = state;
    return selectedFeatures.length === 0 && !selectedFont && fontSize === 'inherit' && !opts.weightToWrite && !fontStyle && !opts.caseValue && letterSpacing === 0 && lineHeight === 0 && !paragraphStyleId && !animationId && !fontVariationSettings && !opts.rawFeatureSettings;
}

/**
 * The attributes of the span a full rebuild writes: data attributes for
 * every set property, and the inline style unless a paragraph style is
 * active (its CSS class renders the span then; the data attributes stay for
 * font detection).
 *
 * Under a style the rebuild runs only when the format is replaced wholesale
 * (a style apply). A change the author makes to text in a style span takes
 * buildStyleSpanAttributes() instead, which writes a declaration for each
 * changed key (#450).
 *
 * The span is built by buildSpanAttributes() (span-attributes.js, #472),
 * which a partial Convert to block shares, with the inline editor's
 * options: the family name in data-font, the paragraph style case, the
 * animation ID, and the case declarations before the letter spacing. Each
 * value is sanitized with the rules Convert uses too (#532).
 *
 * @param {Object} state Component state
 * @param {Object} opts  { weightToWrite, caseValue, rawFeatureSettings, sizeUnit }
 * @return {Object} Format attributes
 */
function buildFormatAttributes(state, opts) {
    const span = buildSpanAttributes(state, {
        weight: opts.weightToWrite,
        textCase: opts.caseValue,
        rawFeatureSettings: opts.rawFeatureSettings,
        sizeUnit: opts.sizeUnit
    }, INLINE_SPAN_OPTIONS);
    const attributes = span.attributes;

    // Only set inline style when no paragraph style is active: the style's
    // CSS class renders the span (the author's own changes go through
    // buildStyleSpanAttributes())
    if (!span.styleActive) {
        attributes['style'] = span.styleString;
    }

    return attributes;
}

/**
 * Translate the pending property changes into a per-run patch for
 * patchTypostFormatAttributes(): data attributes + style declarations
 * to set (or null to remove), plus feature add/remove toggles.
 *
 * Each value is sanitized with the rules of the span builder
 * (buildSpanAttributes() in span-attributes.js, #532), so an apply event on
 * a mixed selection or on a style span writes the same CSS as a rebuild: a
 * font ID is a positive number, a family list quotes a name only when it
 * needs quotes, with single quotes (sanitizeFontFamilyList()), the weight,
 * the font style and the feature tags lose ; < > and quotes, the letter
 * spacing is a number and the line height a positive number. A weight or a
 * family name that sanitizes to nothing removes its declaration. The size
 * builders sanitize the size (#553): a size that is not Inherit, Responsive,
 * Fit or a positive number removes the size, as Inherit does, and a slider
 * value that is not a positive number is its default. Every other value a
 * control gives patches as before.
 *
 * @param {Object}  state       Component state
 * @param {Object}  pending     { keys: Set, featureToggles: [] }
 * @param {boolean} clearWeight An extension asked for the weight to be removed
 * @return {{dataAttrs: Object, styleDecls: Object, featureToggles: Array}} Patch
 */
function buildPatchFromPending(state, pending, clearWeight) {
    const { selectedFont, selectedFontId, fontWeight, fontStyle, fontSize, fontSizeMin, fontSizePreferred, fontSizeMax, fontVariationSettings } = state;
    const dataAttrs = {};
    const styleDecls = {};

    if (pending.keys.has('font')) {
        const fontId = parseInt(selectedFontId, 10) || 0;
        // data-font keeps the name as the state holds it: it is not CSS
        const family = sanitizeFontFamilyList(selectedFont ? String(selectedFont) : '');
        if (fontId > 0) {
            dataAttrs['data-font'] = selectedFont;
            dataAttrs['data-font-id'] = String(fontId);
            styleDecls['font-family'] = `var(--font-${fontId})`;
        } else if (family) {
            dataAttrs['data-font'] = selectedFont;
            dataAttrs['data-font-id'] = null;
            styleDecls['font-family'] = family;
        } else {
            dataAttrs['data-font'] = null;
            dataAttrs['data-font-id'] = null;
            styleDecls['font-family'] = null;
        }
        // Axis values are font-specific — a font change invalidates them
        dataAttrs['data-font-variation-settings'] = null;
        styleDecls['font-variation-settings'] = null;
    }
    if (pending.keys.has('fontWeight')) {
        // An explicit clear removes the weight from every run. Inherit ('')
        // and a weight that sanitizes to nothing ('') remove it too.
        const weight = clearWeight ? null : sanitizeCSSValue(fontWeight);
        dataAttrs['data-fontweight'] = weight;
        styleDecls['font-weight'] = weight;
    }
    if (pending.keys.has('fontStyle')) {
        const safeFontStyle = sanitizeCSSValue(fontStyle);
        dataAttrs['data-fontstyle'] = safeFontStyle || null;
        styleDecls['font-style'] = safeFontStyle || null;
    }
    if (pending.keys.has('textCase')) {
        // Every case attribute and declaration is set or removed, so
        // a run that had another case keeps none of it (#214)
        const casePatch = buildInlineCasePatch(state.textCase, state.fakeSmallCaps);
        Object.assign(dataAttrs, casePatch.dataAttrs);
        Object.assign(styleDecls, casePatch.styleDecls);
    }
    if (pending.keys.has('letterSpacing')) {
        // A number (the controls give numbers, which parseFloat() gives
        // back unchanged); anything else is no spacing
        const letterSpacing = parseFloat(state.letterSpacing) || 0;
        dataAttrs['data-letterspacing'] = letterSpacing !== 0 ? String(letterSpacing) : null;
        styleDecls['letter-spacing'] = letterSpacing !== 0 ? `${letterSpacing / 1000}em` : null;
    }
    if (pending.keys.has('lineHeight')) {
        // A positive number; 0 is the dialog's reset
        const lineHeight = parseFloat(state.lineHeight) || 0;
        dataAttrs['data-lineheight'] = lineHeight > 0 ? String(lineHeight) : null;
        styleDecls['line-height'] = lineHeight > 0 ? String(lineHeight) : null;
    }
    if (pending.keys.has('fontSize')) {
        // 'fit' (from a fit-mode paragraph style) has no inline
        // meaning — spans serialize its fallback clamp as responsive.
        // A fixed size is a length and has no slider values (#255), so
        // those are removed (null) like every attribute of no size. A size
        // that is not one a span can have is no size (#553).
        const sizeValue = buildInlineFontSizeValue(fontSize, fontSizeMin, fontSizePreferred, fontSizeMax, getNewFontSizeUnit());
        const sizeAttrs = (sizeValue && buildInlineFontSizeAttributes(fontSize, fontSizeMin, fontSizePreferred, fontSizeMax)) || {};
        ['data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max'].forEach((key) => {
            dataAttrs[key] = sizeAttrs[key] || null;
        });
        styleDecls['font-size'] = sizeValue;
    }
    if (pending.keys.has('fontVariationSettings')) {
        const safeSettings = sanitizeFontVariationSettings(fontVariationSettings || '');
        dataAttrs['data-font-variation-settings'] = safeSettings || null;
        styleDecls['font-variation-settings'] = safeSettings || null;
    }
    if (pending.keys.has('animationId')) {
        // Recorded only for text in a style span (#468): an extension's
        // animation ID is a data attribute, with no declaration
        dataAttrs['data-animation-id'] = state.animationId ? String(state.animationId) : null;
    }

    // A tag that sanitizes to nothing is dropped, as in the span builder
    const featureToggles = [];
    pending.featureToggles.forEach((toggle) => {
        const tag = sanitizeCSSValue(toggle.tag);
        if (tag) {
            featureToggles.push(tag === toggle.tag ? toggle : Object.assign({}, toggle, { tag: tag }));
        }
    });

    return {
        dataAttrs: dataAttrs,
        styleDecls: styleDecls,
        featureToggles: featureToggles
    };
}

/**
 * Whether an apply changes text in a paragraph style span (#450): the span
 * at the selection carries the style the popover shows, and the author
 * changed something in this popover session. The apply then patches the
 * span (buildStyleSpanAttributes()) instead of rebuilding it.
 *
 * A style apply and Detach reset the pending changes (they replace the
 * format wholesale), so they still take the rebuild.
 *
 * @param {Object}  state      Component state (paragraphStyleId)
 * @param {?Object} spanAttrs  Attributes of the format at the selection
 * @param {boolean} hasPending Whether changes are pending
 * @return {boolean} Whether to patch the style span
 */
function isStyleSpanChange(state, spanAttrs, hasPending) {
    if (!hasPending || !spanAttrs) {
        return false;
    }
    const styleId = spanAttrs['data-style-id'];
    const stateId = state && state.paragraphStyleId;
    return !!styleId && String(styleId) !== '0' && !!stateId && String(stateId) === String(styleId);
}

/**
 * The attributes of a style span after the author's changes (#450).
 *
 * The patch (buildPatchFromPending()) sets a data attribute and an inline
 * declaration for each changed key, or removes both for a key set back to
 * Inherit or Default, so the text follows the style again. The span keeps
 * its data-style-id, and the declarations it had for earlier changes.
 *
 * The patch starts from the span as it renders (resolveStyleSpanAttributes()):
 * the copies of the style's values that a style apply wrote become the
 * style's current values. So a feature toggle builds its list from the
 * features the modal shows, not from an old copy. The feature toggles have
 * no Inherit, so a feature list toggled back to the style's own set drops
 * its declaration: the style renders the features again.
 *
 * @param {Object} spanAttrs Attributes of the style span
 * @param {Object} patch     From buildPatchFromPending()
 * @param {Array}  styles    Stored styles (typostData.paragraphStyles)
 * @param {Object} shared    window.typostSharedUtils (patchTypostFormatAttributes,
 *                           parseStyleString, buildStyleString)
 * @return {Object} Format attributes
 */
function buildStyleSpanAttributes(spanAttrs, patch, styles, shared) {
    const patched = shared.patchTypostFormatAttributes(resolveStyleSpanAttributes(spanAttrs, styles), patch);
    // Never null: the data-style-id is a data attribute the patch keeps
    const attrs = patched || Object.assign({}, spanAttrs);
    if (patch.featureToggles && patch.featureToggles.length > 0 && !attrs['data-feature-settings']) {
        const own = styleFeatures(styles, attrs['data-style-id']);
        const decls = shared.parseStyleString(attrs.style);
        if (sameFeatures(attrs['data-features'], own)) {
            // The feature controls have no Inherit: toggling the features
            // back to the style's own set gives them back to the style
            delete decls['font-feature-settings'];
        } else if (!decls['font-feature-settings'] && own && own.length > 0) {
            // Every feature off, where the style has some: the patch wrote
            // no declaration, and the style's class would still apply them
            decls['font-feature-settings'] = 'normal';
        }
        const style = shared.buildStyleString(decls);
        if (style) {
            attrs.style = style;
        } else {
            delete attrs.style;
        }
    }
    return attrs;
}

/**
 * The features of a stored style, or null when the style is unknown.
 *
 * @param {Array}  styles  Stored styles
 * @param {string} styleId Style id
 * @return {?string[]} Feature tags
 */
function styleFeatures(styles, styleId) {
    const style = findStyleById(styles, styleId);
    if (!style || !style.properties) {
        return null;
    }
    return Array.isArray(style.properties.features) ? style.properties.features.map(String) : [];
}

/**
 * Whether a data-features value holds the same tags as a list, in any order.
 *
 * @param {string}    dataFeatures Comma-separated tags, or undefined
 * @param {?string[]} tags         Tags, or null for an unknown style
 * @return {boolean} Whether they are the same set
 */
function sameFeatures(dataFeatures, tags) {
    if (!tags) {
        return false;
    }
    const own = String(dataFeatures || '').split(',').map((tag) => tag.trim()).filter(Boolean).sort();
    const other = tags.slice().sort();
    return own.length === other.length && own.every((tag, index) => tag === other[index]);
}

/**
 * Whether any property change is pending.
 *
 * @param {?Object} pending { keys: Set, featureToggles: [] }
 * @return {boolean} Whether a key or a feature toggle is recorded
 */
function hasPendingChanges(pending) {
    return !!pending && (pending.keys.size > 0 || pending.featureToggles.length > 0);
}

/**
 * The paragraph style span that a preset, or an extension's features or
 * animation ID, change as the author's own changes (#468): the format at the
 * selection, when it is a style span whose style the popover shows
 * (isStyleSpanChange()) and the selection is not mixed. The apply then takes
 * the style span patch of _doApplyFeatures(), which needs the three shared
 * helpers checked here.
 *
 * A mixed selection, text with no style, and a selection whose style the
 * popover does not show (Detach set it to 0) give null: the caller applies
 * wholesale, as before.
 *
 * @param {?Object}  value           RichText value (formats, start, end)
 * @param {Object}   state           Component state (paragraphStyleId,
 *                                   savedSelectionStart, savedSelectionEnd)
 * @param {string}   formatType      Format type name
 * @param {Function} getActiveFormat wp.richText.getActiveFormat
 * @param {Object}   shared          window.typostSharedUtils (or {})
 * @return {?Object} The span's attributes, or null
 */
function findStyleSpanTarget(value, state, formatType, getActiveFormat, shared) {
    if (!value || !shared || !shared.patchTypostFormatAttributes || !shared.parseStyleString || !shared.buildStyleString) {
        return null;
    }
    const { savedSelectionStart, savedSelectionEnd } = state;
    const selectionLost = isSelectionLost(value, savedSelectionStart, savedSelectionEnd);
    const format = findSelectionFormat(value, selectionLost, savedSelectionStart, savedSelectionEnd, formatType, getActiveFormat);
    const spanAttrs = format && format.attributes;
    if (!isStyleSpanChange(state, spanAttrs, true)) {
        return null;
    }
    // The same test as the mixed patch in _doApplyFeatures(), which runs first
    const start = selectionLost ? savedSelectionStart : value.start;
    const end = selectionLost ? savedSelectionEnd : value.end;
    if (shared.isMixedFormatSelection && Number.isFinite(start) && Number.isFinite(end) && start !== end &&
        shared.isMixedFormatSelection(value.formats, start, end, formatType)) {
        return null;
    }
    return spanAttrs;
}

/**
 * The feature toggles that give a style span a new feature list (#468): off
 * for each feature the span shows now that the list does not have, then on
 * for each feature of the list. A preset, or an extension's features, is a
 * complete list, so it replaces the features; the toggles go through the
 * same patch as the modal's own (buildStyleSpanAttributes()), so the list
 * of the style gives the features back to the style.
 *
 * The features the span shows are read as buildStyleSpanAttributes() reads
 * them (the style's current features, unless the span declares its own),
 * plus the modal's, which hold a toggle not applied yet.
 *
 * @param {Object}    spanAttrs Attributes of the style span
 * @param {Array}     styles    Stored styles (typostData.paragraphStyles)
 * @param {?string[]} features  The new list (a missing list is empty)
 * @param {string[]}  [shown]   The modal's features (state.selectedFeatures)
 * @return {Array<{tag: string, enabled: boolean}>} Toggles, in order
 */
function buildFeatureListToggles(spanAttrs, styles, features, shown) {
    const next = (Array.isArray(features) ? features : []).map(String).filter(Boolean);
    const current = String(resolveStyleSpanAttributes(spanAttrs, styles)['data-features'] || '')
        .split(',').map((tag) => tag.trim()).filter(Boolean)
        .concat((Array.isArray(shown) ? shown : []).map(String));
    const toggles = [];
    const seen = {};
    current.forEach((tag) => {
        if (!seen[tag] && next.indexOf(tag) === -1) {
            seen[tag] = true;
            toggles.push({ tag: tag, enabled: false });
        }
    });
    next.forEach((tag) => {
        if (!seen[tag]) {
            seen[tag] = true;
            toggles.push({ tag: tag, enabled: true });
        }
    });
    return toggles;
}

/**
 * The changes a preset makes on text in a style span (#468): its features
 * replace the span's feature list, and its font is a change only when it
 * differs from the font the text has (resolvePresetFontState() keeps the
 * font and the axes for a preset with no font or the same font, #240). The
 * span keeps its style and every earlier change the preset does not set.
 *
 * @param {Object} preset    Preset ({ features, fontFamily? })
 * @param {Object} current   Component state before the preset
 * @param {Object} fontState From resolvePresetFontState()
 * @param {Object} spanAttrs Attributes of the style span
 * @param {Array}  styles    Stored styles (typostData.paragraphStyles)
 * @return {{keys: string[], featureToggles: Array}} Changes to record
 */
function buildPresetStyleSpanChanges(preset, current, fontState, spanAttrs, styles) {
    const keys = [];
    const currentId = (current && current.selectedFontId) || 0;
    const nextId = fontState.selectedFontId || 0;
    const fontChanged = nextId
        ? nextId !== currentId
        : (!!currentId || (fontState.selectedFont || '') !== ((current && current.selectedFont) || ''));
    if (fontChanged) {
        keys.push('font');
    }
    return {
        keys: keys,
        featureToggles: buildFeatureListToggles(spanAttrs, styles, preset && preset.features, current && current.selectedFeatures)
    };
}

/**
 * Patch each formatting run of a mixed selection: only the properties
 * changed since the last apply, leaving everything else about each run
 * untouched. A run whose patch leaves nothing loses the format. A run in a
 * style span is patched as buildStyleSpanAttributes() patches one (#450),
 * so a feature that the style turns on stays off when the author turns it
 * off, and the run keeps its style.
 *
 * @param {Object} value      RichText value
 * @param {Array}  runs       From computeTypostFormatRuns()
 * @param {Object} patch      From buildPatchFromPending()
 * @param {Object} shared     window.typostSharedUtils (patchTypostFormatAttributes,
 *                            parseStyleString, buildStyleString)
 * @param {Object} richText   { applyFormat, removeFormat }
 * @param {string} formatType Format type name
 * @param {Array}  [styles]   Stored styles (typostData.paragraphStyles)
 * @return {Object} The new value
 */
function applyPatchToRuns(value, runs, patch, shared, richText, formatType, styles) {
    let newValue = value;
    runs.forEach((run) => {
        const styleId = run.attributes && run.attributes['data-style-id'];
        const inStyleSpan = !!styleId && String(styleId) !== '0' && !!shared.parseStyleString && !!shared.buildStyleString;
        const patchedAttrs = inStyleSpan
            ? buildStyleSpanAttributes(run.attributes, patch, styles, shared)
            : shared.patchTypostFormatAttributes(run.attributes, patch);
        if (patchedAttrs) {
            newValue = richText.applyFormat(newValue, {
                type: formatType,
                attributes: patchedAttrs
            }, run.start, run.end);
        } else if (run.attributes) {
            newValue = richText.removeFormat(newValue, formatType, run.start, run.end);
        }
    });
    return newValue;
}

module.exports = {
    isSelectionLost: isSelectionLost,
    findSelectionFormat: findSelectionFormat,
    resolveRawFeatureSettings: resolveRawFeatureSettings,
    featuresToCSS: featuresToCSS,
    isEmptyFormatState: isEmptyFormatState,
    buildFormatAttributes: buildFormatAttributes,
    buildPatchFromPending: buildPatchFromPending,
    isStyleSpanChange: isStyleSpanChange,
    buildStyleSpanAttributes: buildStyleSpanAttributes,
    hasPendingChanges: hasPendingChanges,
    findStyleSpanTarget: findStyleSpanTarget,
    buildFeatureListToggles: buildFeatureListToggles,
    buildPresetStyleSpanChanges: buildPresetStyleSpanChanges,
    applyPatchToRuns: applyPatchToRuns
};
