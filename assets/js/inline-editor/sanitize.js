/**
 * Escaping, sanitizing and flag helpers of the inline editor.
 *
 * block-editor.js publishes most of them on window.typostUtils (tests read
 * them there). Moved out of block-editor.js unchanged (#357).
 *
 * @since 2.4.0
 */

/**
 * HTML-escape text to prevent XSS
 * @param {string} text - Text to escape
 * @return {string} HTML-escaped text
 */
function escapeHTML(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * Escape a value for a double-quoted HTML attribute. escapeHTML() leaves
 * quotes alone (innerHTML does not escape them in text).
 */
function escapeAttribute(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Check if content contains actual HTML tags (not just < characters)
 * @param {string} content - Content to check
 * @return {boolean} True if content contains HTML tags
 */
function hasHTMLTags(content) {
    if (!content) return false;
    return /<[^>]+>/.test(content);
}

/**
 * Validate selection bounds
 * @param {number} start - Selection start offset
 * @param {number} end - Selection end offset
 * @param {number} textLength - Total text length
 * @return {object} Validation result with valid flag and optional error message
 */
function validateSelectionBounds(start, end, textLength) {
    if (start < 0 || end < 0) {
        return { valid: false, error: 'Selection offsets cannot be negative' };
    }
    if (start > end) {
        return { valid: false, error: 'Start offset cannot be greater than end offset' };
    }
    if (end > textLength) {
        return { valid: false, error: 'Selection end exceeds text length' };
    }
    return { valid: true };
}

/**
 * Read a boolean flag out of typostData.
 *
 * These options are stored as '1'/'0' strings and wp_localize_script()
 * stringifies whatever it is handed, so an uncast '0' arrives as the
 * string "0" — truthy in JavaScript, which silently inverted every such
 * setting. PHP now casts them, but a localized-data transient written
 * before that fix can still hold the old strings for up to an hour, so
 * treat "0" and "false" as off here too.
 *
 * @since 2.3.0
 * @param {*} value Raw value from typostData
 * @return {boolean} Whether the flag is on
 */
function isFlagEnabled(value) {
    if (value === undefined || value === null || value === false) {
        return false;
    }
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        return normalized !== '' && normalized !== '0' && normalized !== 'false';
    }
    return !!value;
}

/**
 * Sanitize font family value to prevent CSS injection
 * Removes characters that could break out of CSS style strings
 * @param {string} font - Font family name
 * @return {string} Sanitized font family name
 */
function sanitizeFontFamily(font) {
    if (!font) return '';
    // Remove quotes, semicolons, and angle brackets that could break style string or inject HTML
    return font.replace(/["';<>]/g, '');
}

/**
 * Sanitize CSS value to prevent injection
 * @param {string|number} value - CSS value
 * @return {string} Sanitized CSS value
 */
function sanitizeCSSValue(value) {
    if (value === null || value === undefined) return '';
    const stringValue = String(value);
    // Remove dangerous characters that could break out of CSS
    return stringValue.replace(/[;<>"']/g, '');
}

// A family list: names separated by commas, each a double-quoted string, a
// single-quoted string (with spaces around it), or a name with no quote and
// no comma. Only the quoted forms take the spaces, so the pattern has no two
// parts that match the same spaces (no slow backtracking).
const FAMILY = '(?:\\s*"[^"]*"\\s*|\\s*\'[^\']*\'\\s*|[^"\',]+)';
const FAMILY_LIST = new RegExp('^' + FAMILY + '(?:,' + FAMILY + ')*$');

// A family name that is valid without quotes: CSS identifiers separated by
// single spaces. An identifier has only letters, digits, '-', '_' and
// non-ASCII characters, and does not start with a digit or with '-' and a
// digit; a lone '-' is no identifier.
const UNQUOTED_IDENT = '(?![0-9])(?!-[0-9])(?!-(?: |$))[A-Za-z0-9_\\-\\u0080-\\uFFFF]+';
const UNQUOTED_FAMILY = new RegExp('^' + UNQUOTED_IDENT + '(?: ' + UNQUOTED_IDENT + ')*$');

// Generic families and CSS keywords: written without quotes they mean the
// keyword, not a family of that name, so a quoted one keeps its quotes
const FAMILY_KEYWORDS = ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong', 'inherit', 'initial', 'unset', 'revert', 'revert-layer', 'default'];

/**
 * The CSS for one quoted family name, with the fewest quotes: none when the
 * name is valid without quotes, single quotes when it needs quotes or is a
 * generic family or CSS keyword, and double quotes when the name has a
 * single quote in it (rare; kses before WordPress 7.0.1 drops it).
 *
 * @param {string} name The name inside its quotes
 * @return {string} The name as CSS
 */
function quoteFamilyName(name) {
    if (name.indexOf("'") !== -1) {
        return '"' + name + '"';
    }
    if (FAMILY_KEYWORDS.indexOf(name.toLowerCase()) === -1 && UNQUOTED_FAMILY.test(name)) {
        return name;
    }
    return "'" + name + "'";
}

/**
 * Sanitize a font family list, and quote a name only when it needs quotes
 * (#532).
 *
 * sanitizeFontFamily() removes every quote. A WordPress Font Library family
 * is a quoted list ('"Inter", system-ui, sans-serif'), and a name such as
 * "Press Start 2P" is not a valid family without its quotes. This removes
 * semicolons, angle brackets and backslashes (a CSS escape could hide a
 * quote). When each quote opens or closes a quoted name of the list, each
 * quoted name is written as quoteFamilyName() writes it: no quotes for a
 * name that is valid without them ("Inter" becomes Inter), single quotes
 * for one that needs them ('Press Start 2P') or that is a generic family or
 * CSS keyword ('serif'), and double quotes only for a name with a single
 * quote in it. Before WordPress 7.0.1, kses drops a double-quoted family
 * from the content of a user without unfiltered_html: the serializer writes
 * the quotes as &quot; (docs/decisions/kses.md). A quoted name with
 * nothing in it after sanitizing ('";"') is left out with its comma, so a
 * list with no name left is '' and writes no declaration. The unquoted
 * names and the separators stay as they are. Otherwise every quote is
 * removed, as sanitizeFontFamily() does: a quote that does not pair up
 * would make the rest of the style string part of the family name.
 *
 * @since 2.4.0
 * @param {string} font Font family list
 * @return {string} Sanitized font family list
 */
function sanitizeFontFamilyList(font) {
    if (!font) return '';
    const value = String(font).replace(/[;<>\\]/g, '');
    if (!FAMILY_LIST.test(value)) {
        return value.replace(/["']/g, '');
    }
    // The list is valid, so each quoted string is a whole name of it. A
    // quoted name with nothing in it (or only spaces) is left out with its
    // comma: font-family: '' is no family
    const EMPTY = '\u0000';
    return value
        .replace(/"([^"]*)"|'([^']*)'/g, (match, doubleQuoted, singleQuoted) => {
            const name = doubleQuoted !== undefined ? doubleQuoted : singleQuoted;
            return name.trim() === '' ? EMPTY : quoteFamilyName(name);
        })
        .replace(/\u0000\s*,\s*/g, '')
        .replace(/\s*,\s*\u0000/g, '')
        .replace(/\u0000/g, '')
        .trim();
}

module.exports = {
    escapeHTML: escapeHTML,
    escapeAttribute: escapeAttribute,
    hasHTMLTags: hasHTMLTags,
    validateSelectionBounds: validateSelectionBounds,
    isFlagEnabled: isFlagEnabled,
    sanitizeFontFamily: sanitizeFontFamily,
    sanitizeCSSValue: sanitizeCSSValue,
    sanitizeFontFamilyList: sanitizeFontFamilyList
};
