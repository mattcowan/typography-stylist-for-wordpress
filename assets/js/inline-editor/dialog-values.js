/**
 * The values of the inline dialog that describe the styling of the selected
 * text, as they are for text with no styling (#635).
 *
 * The dialog's start state and "Clear" (clearFeatures() in block-editor.js)
 * both take them from here. "Clear" had a list of its own, which did not have
 * the font ID, the paragraph style, the italic, the font axes and the
 * animation: the next change wrote them back onto the cleared text.
 *
 * A new typography property goes in this list and in the reader of the
 * selection (_readSelectionValues() in block-editor.js).
 * __tests__/inline-clear-state.test.js fails when one of the two, the start
 * state or the attributes of the format type have a property that the others
 * do not.
 *
 * @since 2.5.0
 */
const { INLINE_FONT_SIZE_SLIDER_DEFAULTS } = require('../font-size-units.js');

const NO_STYLING = {
    selectedFeatures: [],
    selectedFont: '',
    selectedFontId: 0,
    fontSize: 'inherit',
    fontSizeMin: INLINE_FONT_SIZE_SLIDER_DEFAULTS.min,
    fontSizePreferred: INLINE_FONT_SIZE_SLIDER_DEFAULTS.preferred,
    fontSizeMax: INLINE_FONT_SIZE_SLIDER_DEFAULTS.max,
    // What the weight select shows when the weight that the block renders
    // at is not known; an open and "Clear" show the rendered weight
    fontWeight: '400',
    fontStyle: '',
    // Case (#214): '' is Default, fake small caps are allowed when unset
    textCase: '',
    fakeSmallCaps: true,
    letterSpacing: 0,
    lineHeight: 0,
    // '' = no axes
    fontVariationSettings: '',
    // Set by extensions through the apply event, 0 = none
    paragraphStyleId: 0,
    animationId: 0
};

/**
 * The state values for text with no styling. A new object, with a new
 * feature list, for each call.
 *
 * @return {Object} State fields
 */
function noStylingValues() {
    return Object.assign({}, NO_STYLING, { selectedFeatures: [] });
}

/**
 * The attributes of a format as text to compare: sorted, without the empty
 * ones and without the class. The attributes that an apply wrote and the ones
 * that RichText parses from the saved HTML (after an undo) differ in these.
 *
 * @param {?Object} attributes Format attributes
 * @return {string} Text to compare
 */
function describeAttributes(attributes) {
    const attrs = attributes || {};
    return JSON.stringify(Object.keys(attrs)
        .filter((key) => key !== 'class' && attrs[key] !== undefined && attrs[key] !== null && attrs[key] !== '')
        .sort()
        .map((key) => [key, String(attrs[key])]));
}

/**
 * A RichText value as text to compare: its characters, and where each format
 * of one type starts and ends with its attributes. Two values with the same
 * characters and the same styling give the same text.
 *
 * @param {?Object} value      RichText value (text, formats)
 * @param {string}  formatType Format type name
 * @return {string} Text to compare
 */
function describeStyling(value, formatType) {
    const text = (value && value.text) || '';
    const formats = (value && value.formats) || [];
    const runs = [];
    let last = '';
    for (let i = 0; i < text.length; i++) {
        const format = (formats[i] || []).find((item) => item && item.type === formatType);
        const current = format ? describeAttributes(format.attributes) : '';
        if (current !== last) {
            runs.push([i, current]);
            last = current;
        }
    }
    return JSON.stringify([text, runs]);
}

module.exports = {
    noStylingValues: noStylingValues,
    describeStyling: describeStyling
};
