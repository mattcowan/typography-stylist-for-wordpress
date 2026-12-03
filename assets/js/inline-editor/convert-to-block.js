/**
 * Convert to block: the content and the safety fallback of
 * TypographyFeaturesControl.convertToBlock() in block-editor.js.
 *
 * Moved out of block-editor.js (#357). The component still reads the
 * selection, the weights and the block, and dispatches the block changes;
 * these functions build the new content and schedule the fallback.
 *
 * @since 2.4.0
 */
const { buildSpanAttributes, CONVERT_SPAN_OPTIONS } = require('../span-attributes.js');
const { escapeHTML, escapeAttribute, hasHTMLTags } = require('./sanitize.js');
const { isEmptyBlockContent } = require('../theme-look.js');

/**
 * The tag of the Typography Stylist block a conversion creates or keeps.
 *
 * @param {Object} block The selected block
 * @return {string} 'h1'…'h6' or 'p' (default 'h2')
 */
function resolveConvertTagName(block) {
    // Determine tag from block name (core/heading, core/paragraph, or existing Typographic Stylist block)
    let tagName = 'h2';
    if (block.name === 'typost/block') {
        tagName = block.attributes.tagName || 'h2';
    } else if (block.name === 'core/heading' && block.attributes.level) {
        tagName = `h${block.attributes.level}`;
    } else if (block.name === 'core/paragraph') {
        tagName = 'p';
    }
    return tagName;
}

/**
 * Whether the block a conversion starts from has no text (#412).
 *
 * Tested on the same text the whole-block conversion uses: the block's
 * content attribute, or, when the block has none (a Pullquote, or any block
 * whose text is not in `content`), the text of the RichText that holds the
 * caret. Testing the content attribute alone treated such a block as empty
 * and replaced its text with an empty block (review of #412).
 *
 * @param {*}      blockContent The block's content attribute (string,
 *                              RichTextData or undefined)
 * @param {string} valueText    The text of the RichText value (getTextContent(value))
 * @return {boolean} True when there is no text to convert
 */
function isConvertSourceEmpty(blockContent, valueText) {
    const content = String(blockContent || '');
    if (content) {
        return isEmptyBlockContent(content);
    }
    // getTextContent(value) is plain text, not markup: '<b>' is text
    return isEmptyBlockContent(escapeHTML(String(valueText || '')));
}

/**
 * The attributes and the style of the span a partial conversion wraps the
 * selection in.
 *
 * Both branches of buildPartialConvertContent() write the span from these
 * parts, so text with tags and plain text get the same span (#454). The
 * attributes are the ones the block's Quick Feature Toggles write for the
 * same settings: data-font-id (no data-font family name: the toggles do
 * not write it, and rendering keys off the ID), data-fontweight,
 * data-fontstyle, data-letterspacing, data-lineheight and
 * data-font-variation-settings, so the block reads the selection's
 * settings back from the span. A raw feature value (an indexed alternate
 * such as "salt" 2) is kept in data-feature-settings and leads the
 * font-feature-settings value, as the inline editor's apply writes it
 * (buildFormatAttributes() in apply-features.js).
 *
 * Every value is sanitized here (buildSpanAttributes() with
 * CONVERT_SPAN_OPTIONS, span-attributes.js). The caller escapes the
 * attribute values when it serializes them.
 *
 * @param {Object} state              Component state
 * @param {string} spanWeight         Weight the span gets ('' for none)
 * @param {string} sizeUnit           Unit of the size (getZoomNoticeUnit())
 * @param {string} [rawFeatureSettings] Raw feature value of the selection
 *                                    (resolveRawFeatureSettings()), or ''
 * @return {{attributes: Object, styleString: string, sizeAttributes: ?Object, caseAttributes: Object}} Span parts;
 *         attributes holds every data attribute of the span, in the order
 *         of the style declarations (sizeAttributes and caseAttributes are
 *         also in it)
 */
function buildConvertSpanParts(state, spanWeight, sizeUnit, rawFeatureSettings) {
    // The span builder the inline editor's apply shares (#472), with
    // Convert's options: no data-font, no paragraph style case, no
    // animation ID, each value sanitized, and the case after the size.
    // The size is written as in an apply: a fixed size (64, from a
    // paragraph style) as a length, in the unit the rebuild would use
    // (#255, review)
    const span = buildSpanAttributes(state, {
        weight: spanWeight,
        textCase: state.textCase,
        rawFeatureSettings: rawFeatureSettings,
        sizeUnit: sizeUnit
    }, CONVERT_SPAN_OPTIONS);

    return { attributes: span.attributes, styleString: span.styleString, sizeAttributes: span.sizeAttributes, caseAttributes: span.caseAttributes };
}

/**
 * The block content of a partial conversion: the existing content with the
 * selection wrapped in a span that carries the selection's typography.
 *
 * With no setting (no attribute value and no declaration), the selection is
 * not wrapped (#473): a span with only its class does nothing. The content
 * is then the existing content (after a weight clear, for text with tags),
 * or the escaped text.
 *
 * @param {Object}  args
 * @param {string}  args.existingContent The block's HTML content
 * @param {string}  args.fullText        The block's text
 * @param {number}  args.start           Selection start
 * @param {number}  args.end             Selection end
 * @param {Object}  args.state           Component state
 * @param {string}  args.spanWeight      Weight the span gets ('' for none)
 * @param {string}  args.sizeUnit        Unit of the size
 * @param {boolean} args.clearWeight     An extension asked for the weight to be removed
 * @param {Object}  args.shared          window.typostSharedUtils (or undefined)
 * @param {string}  [args.rawFeatureSettings] Raw feature value of the selection, or ''
 * @return {string} Content for the block
 */
function buildPartialConvertContent(args) {
    const { existingContent, fullText, start, end, state, spanWeight, clearWeight, shared } = args;
    // One attribute map for both branches (#454)
    const { attributes, styleString } = buildConvertSpanParts(state, spanWeight, args.sizeUnit, args.rawFeatureSettings);
    // An empty value is not written (both branches), so a map of empty
    // values and no style string give a span with only its class (#473)
    const hasSetting = !!styleString || Object.keys(attributes).some((key) => attributes[key] !== null && attributes[key] !== undefined && attributes[key] !== '');

    // If we have existing HTML content with spans, we need to preserve it
    if (hasHTMLTags(existingContent)) {
        // A copy: the applier's merge writes into the object it is given
        const spanAttributes = Object.assign({}, attributes);

        // Apply over the existing HTML with the shared span-preserving
        // applier: selections crossing span boundaries are extracted and
        // re-wrapped with every surrounding span intact (the old
        // surroundContents call threw on ANY cross-span selection and
        // fell back to a plain-text rebuild that destroyed all existing
        // styling — exactly the selections the convert button exists for)
        // An explicit clear (a falsy fontWeight from an extension)
        // must reach the enclosing span too: the applier only wraps
        // a new span and never strips a property from the span
        // around it, so the old weight would stay in force
        // (PR #194 re-review)
        let convertSource = existingContent;
        if (clearWeight && shared && shared.removePropertyFromSelection) {
            const cleared = shared.removePropertyFromSelection(existingContent, start, end, 'data-fontweight', 'font-weight');
            if (cleared.success) {
                convertSource = cleared.content;
            }
        }
        // No setting: the clear above is the only change (#473)
        if (!hasSetting) {
            return convertSource;
        }
        const applied = (shared && shared.applyStylingSafeStringMethod)
            ? shared.applyStylingSafeStringMethod(convertSource, start, end, spanAttributes, styleString)
            : { success: false };

        // On failure, convert with the content untouched rather than
        // ever rebuilding from plain text — no styling is worth losing
        return applied.success ? applied.content : convertSource;
    }

    // No existing HTML, use simple text replacement
    if (!hasSetting) {
        return escapeHTML(fullText);
    }
    const beforeText = fullText.substring(0, start);
    const selectedText = fullText.substring(start, end);
    const afterText = fullText.substring(end);
    // The same attributes as the branch above, written in the same way as
    // the shared applier writes a new span (an empty value is left out), so
    // the content is the one the applier would write on the escaped text.
    // Every value is escaped (#369, #454): a feature's quotes ("dlig" 1)
    // ended the style attribute early, and the browser read
    // `font-feature-settings: ` with no value. The quotes are written as
    // &quot;, as the DOM serializer writes them for the block's own controls
    // (applyStylingSafeStringMethod() in the branch above).
    const attributeString = Object.keys(attributes)
        .filter((key) => attributes[key] !== null && attributes[key] !== undefined && attributes[key] !== '')
        .map((key) => ` ${key}="${escapeAttribute(attributes[key])}"`)
        .join('');
    const styleAttribute = styleString ? ` style="${escapeAttribute(styleString)}"` : '';
    return escapeHTML(beforeText) +
        `<span class="typost-styled"${attributeString}${styleAttribute}>${escapeHTML(selectedText)}</span>` +
        escapeHTML(afterText);
}

/**
 * Safety fallback: verify the replacement succeeded.
 *
 * replaceBlocks removes the old block and creates a new one with a different
 * clientId. If the old block is gone, the replacement succeeded (even if the
 * user deselected within the timeout window). Only fall back when the old
 * block still exists, meaning replaceBlocks was silently blocked (e.g., by
 * pattern locking), and the selection is not a Typography Stylist block.
 *
 * @param {string}   clientId   The replaced block's client ID
 * @param {Function} onFallback Called when the conversion did not happen
 */
function scheduleConvertFallback(clientId, onFallback) {
    setTimeout(() => {
        const blockEditorSelect = wp.data.select('core/block-editor');
        const oldBlock = blockEditorSelect.getBlock(clientId);

        if (!oldBlock) {
            return;
        }

        const selectedAfter = blockEditorSelect.getSelectedBlock();
        if (!selectedAfter || selectedAfter.name !== 'typost/block') {
            onFallback();
        }
    }, 100);
}

module.exports = {
    resolveConvertTagName: resolveConvertTagName,
    isConvertSourceEmpty: isConvertSourceEmpty,
    buildConvertSpanParts: buildConvertSpanParts,
    buildPartialConvertContent: buildPartialConvertContent,
    scheduleConvertFallback: scheduleConvertFallback
};
