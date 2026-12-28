# Inline styling architecture

- **Topic:** how styled text is stored in `<span class="typost-styled">` elements: the data flow from the toolbar to the frontend, the `data-*` attributes, the font CSS variables, attribute preservation, the Quick Feature Toggles preview and nested spans.
- **Issues:** none (v1.1.6, v1.2.0, v2.2.3; the Case attributes are #214)
- **Code:** `assets/js/block-editor.js`, `assets/js/inline-editor/`, `assets/js/span-attributes.js`, `blocks/typography-stylist/utils.js`

Moved from the root [CLAUDE.md](../../CLAUDE.md) by #361. Every `data-*` attribute the inline editor writes must also be registered on the format type: see [text-case.md](text-case.md). The inline editor rebuilds a span's whole style on an apply outside a style span and outside a mixed selection; the unit rules for that rebuild (`resolveSpanFontSizeUnit()`, and reading `pending.keys` before `_resetPendingChanges()`) are in [font-size-units-and-zoom.md](font-size-units-and-zoom.md).

## Data Flow

1. User selects text in heading block → clicks toolbar button
2. A modal shows presets (from `typostData.presets`) and features (from `typostData.features`)
3. User toggles features or selects preset → the change applies at once (sliders, selects and the font size apply after a debounce; closing the dialog first applies a waiting change, with the open dialog's state, #554)
4. JavaScript applies inline format with `data-features` attribute and `font-feature-settings` style
5. Frontend displays with CSS only (no JavaScript required)

**"Clear" is a new session on unstyled text (#635).** An apply outside a style span and outside a mixed selection writes the *whole* state, so a value that "Clear" leaves in the state comes back with the author's next change. "Clear" had a list of its own, without the font ID, the paragraph style, the italic, the axes and the animation. Now the values for text with no styling are in one place, `noStylingValues()` (`assets/js/inline-editor/dialog-values.js`): the start state and `clearFeatures()` both read it, and `assets/js/__tests__/inline-clear-state.test.js` fails when it, `_readSelectionValues()`, the start state or the attributes of the format type have a property that the others do not. What is not in the state counts too: `clearFeatures()` cancels the applies that wait (one brought the styling back up to 600 ms later), drops the pending changes and the weight pick (`_authorPickedWeight` made the next change write `font-weight: 400`), and a Font Library font whose request still runs is not applied (`_clearCount`). The weight shown after "Clear" is the block's rendered weight, as an open shows it; it is written only when picked. **An undo of "Clear" with the dialog open** gives the styling back to the text only, and the next change would write the cleared state over it. `_followClearHistory()` compares the text (`describeStyling()`: characters, runs, attributes in any order) with the text before and after each "Clear" of this dialog session and reads the controls again on a match. RichText gives no signal for an undo, and a new read on every change of the text would drop a change that waits, so only these two states are followed; an undo of any other change leaves the controls as they were.

## Inline Styling Architecture

**Data Attributes (v1.1.6+):**
All inline styles are stored using standardized data attributes in `<span class="typost-styled">` elements:
- `data-font-id` - Font family ID (matches block-level `fontId` naming convention)
- `data-fontsize` - Font size value
- `data-fontweight` - Font weight value
- `data-features` - Comma-separated OpenType feature codes
- `data-textcase` / `data-fakesmallcaps` - Case (v2.3.3+, #214), written by the inline editor; `data-fakesmallcaps="false"` only with a small caps value
- `data-style-id` - Paragraph style ID (v2.0.0+, set by extension). A style apply writes no inline `style`; a CSS class provides rendering. Since #450 a change the author makes in the inline editor on that text writes a declaration for that key only (the apply patches the span, `isStyleSpanChange()` / `buildStyleSpanAttributes()` in `block-editor.js`; a run in a style span inside a mixed selection is patched the same way by `applyPatchToRuns()`), and Inherit removes it, so "Update Style" still restyles every key the author did not change. Since #468 a preset on text in a style span, and an apply event's `features` or `animationId` sent without a style id, are changes on the span too (`findStyleSpanTarget()`, `buildFeatureListToggles()`, `buildPresetStyleSpanChanges()` in `apply-features.js`; `applyPreset()` and `resolveApplyEventChanges(detail, props, onStyleSpan)`). The features replace the span's feature list as toggles, a preset's font is a change only when it differs from the text's font (#240), and an animation ID sets or removes `data-animation-id`; the span keeps its style and its other changes. A mixed selection and text with no style still take the wholesale apply, and a style id (a style apply or Detach) always does. A patch apply consumes every pending change and cancels the other scheduled debounced applies (`_cancelScheduledApplies()`): an apply with nothing pending runs the full rebuild, which writes no declaration under a style and stamps the modal's state over a mixed selection. Under a `data-style-id`, a `data-*` attribute counts as the text's own value only when the span's `style` declares that property; otherwise the editor reads the style's current value (`resolveStyleSpanAttributes()` in `inline-apply-rules.js`). The style CSS adds a bold rule (`max(700, bolder(W))`, for a style with a weight; not for bold under an element inside the style whose `style` sets a weight, which keeps the browser's bolder) and an emphasis rule (for `font-style: normal`), so `<strong>`/`<b>` and `<em>`/`<i>` inside or around styled text still show
- `data-fitscale` - Fit-relative scale factor (v2.2.3+), emitted as `font-size: Nem`. Strictly separate from `data-fontsize` (which fit mode neutralizes): em sizes scale linearly with the fitted line, so scaled spans are INCLUDED in fit measurement and never share a span with `data-fontsize`
- `data-fitshift` - Fit-relative vertical shift in em (v2.2.3+, negative = down), emitted as `vertical-align: Nem`; moves the inline box without changing its advance, so it never affects fit measurement

**CSS Variable System (v1.1.6+):**
Inline fonts use CSS variables for consistent font loading:
- **Inline fonts:** `font-family: var(--font-12)` (uses CSS variable)
- **Block-level fonts:** `font-family: var(--font-12)` (uses CSS variable)
- **Both follow same loading chain:** fontId → CSS variable → PHP detection → @font-face enqueueing

**Attribute Preservation:**
When applying sequential inline styles (e.g., first font-family, then line-height), the preservation system ensures existing attributes aren't lost:
- Functions check for existing `data-font-id`, `data-fontsize`, `data-fontweight` attributes
- Preserved attributes are copied to new styling operations
- Style properties matching preserved attributes aren't overwritten
- See `applyOrMergeStyling()` and `applyStylingSafeStringMethod()` in [utils.js](../../blocks/typography-stylist/utils.js)
- **Escape every attribute a string writer builds (#369):** the span writers set `style` with `setAttribute()`, and the serializer writes quotes as `&quot;`. The one writer that builds the span as a string, the plain-text branch of `buildPartialConvertContent()` (`assets/js/inline-editor/convert-to-block.js`), passes the style through `escapeAttribute()` so a feature's quotes do not end the attribute; its style string is the one the shared applier writes. The saved-markup spec cannot catch a broken style (such a block still loads valid); `assets/js/__tests__/partial-convert-fixture.test.js` does. Since #454 both branches write the span from one attribute map (`buildConvertSpanParts().attributes`): the attributes the Quick Feature Toggles write for the same settings (`data-font-id`, `data-fontweight`, `data-fontstyle`, `data-letterspacing`, `data-lineheight`, `data-font-variation-settings`; no `data-font`, which the Quick Feature Toggles do not write either), and a raw feature value in `data-feature-settings` as the inline editor's apply keeps it. Feature IDs, the raw value and the axes are sanitized, and every value is escaped, in both branches; `assets/js/__tests__/convert-span-attributes.test.js` compares the two branches. Since #472 this builder and the inline editor's `buildFormatAttributes()` (`apply-features.js`) both call `buildSpanAttributes()` (`assets/js/span-attributes.js`), each with its own options (`CONVERT_SPAN_OPTIONS`, `INLINE_SPAN_OPTIONS`): they differ on purpose in `data-font`, the order of the case declarations, the paragraph-style skip and `data-animation-id`. Since #553 a size that is not Inherit, Responsive, Fit or a positive decimal number (bare or px) is no size, and a slider value that is not a positive number is 16, 24 or 32, for both and for the patch (`isInlineFontSize()`, `sanitizeFontSizeSlider()` in `font-size-units.js`; the `sizeSliderDefaults` option is gone). Since #532 both sanitize each value with the same rules, and so does the patch of a mixed selection or a style span (`buildPatchFromPending()`): the weight, the font style and the feature tags lose `;`, `<`, `>` and quotes; a family list with no font ID is written with quotes only where a name needs them, and then with single quotes (`sanitizeFontFamilyList()`: `"Inter", system-ui` → `Inter, system-ui`, `"Press Start 2P"` → `'Press Start 2P'`; a quoted generic family or CSS keyword such as `"serif"` keeps single quotes; a name with a single quote keeps double quotes, and a name with a double quote keeps single quotes; a quoted name with nothing left in it is left out of the list; quotes that do not pair up are all removed), because kses drops a double-quoted family before WordPress 7.0.1 (kses.md); a font ID or a line height that is not a positive number is none; a letter spacing that is not a number is none; a weight or a family name that sanitizes to nothing writes no declaration. `data-font` keeps the family name as read. `assets/js/__tests__/span-builder-twins.test.js` holds the exact output of both (`fixtures/span-builders.json`) and pins each difference. Convert writes no `data-animation-id` because its span carries the attributes the Quick Feature Toggles write, which have no animation ID, and the Animations extension owns that attribute; a selection with an animation ID is already inside a span, so Convert takes the branch for text with tags, where the shared applier keeps that span (`mergeTypostSpanStyling()` only sets attributes, and a new span nests inside the old one) and with it the ID. Since #473, with no setting (no attribute value and no declaration) neither branch writes a span: text with tags keeps its content (after a weight clear), and plain text is the escaped text (`assets/js/__tests__/convert-span-attributes.test.js`, "partial Convert with no setting").

**Preview System:**
Quick Feature Toggle previews detect inline fonts at cursor position:
- `parseInlineFontFamilyAtCursor()` utility function detects `data-font-id` at selection
- Memoized for performance (see `inlineFontFamilyAtSelection` in [hooks/use-qft-selection-styles.js](../../blocks/typography-stylist/hooks/use-qft-selection-styles.js))
- Preview displays in inline font if detected, otherwise falls back to block-level font

**Nested Span Handling (v1.2.0+):**
The plugin uses nested `<span class="typost-styled">` elements to layer multiple typography properties (e.g., font-size wrapping font-weight wrapping OpenType features).

**Maximum Nesting Depth:** 3 levels
- Enforced in `validateNestingDepth()` utility function
- Conservative limit - can be increased if approach proves reliable
- Prevents performance degradation and editing complexity
- Typical usage: 2-3 levels (fontsize → fontweight → features)

**Multi-Node Selections:**
- When selection spans across nested spans, DOM structure is preserved
- Uses DOM Range `extractContents()` to maintain nested elements
- Automatically cleans up empty spans left behind after extraction
- Falls back gracefully if range operations fail

**Edge Cases Handled:**
- Partial selections crossing span boundaries
- Feature spans nested within font property spans
- Multiple sequential styled spans in selection
- Empty spans created during content extraction are automatically removed
