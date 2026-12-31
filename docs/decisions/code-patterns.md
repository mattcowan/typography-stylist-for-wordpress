# Code patterns

- **Topic:** sanitization, nonces, localization, the no-logging rule, PHPCS exceptions and the translation catalogs to update.
- **Issues:** none
- **Code:** all shipped PHP and JavaScript; `languages/`, and each module's own `languages/`

Moved from the root [CLAUDE.md](../../CLAUDE.md) by #361. The guide keeps the logging and translation rules as one line each.

## Code Patterns

**Sanitization:** All user input is sanitized using `sanitize_key()` for IDs, `sanitize_text_field()` for text, and `array_map()` for arrays

**Nonce verification:** REST API uses `wp_create_nonce('wp_rest')` and `check_permissions()` method checks `current_user_can('edit_posts')`

**Localization:** All strings use `__()` with text domain `typography-stylist`, except in the bundled modules, which use their own text domains: `typost-glyphs-panel`, `typost-variable-fonts` and `typost-paragraph-styles`

**Debug and Console Logging:**

**JavaScript (Browser Console):**
- **NEVER** use `console.log()`, `console.warn()`, `console.error()`, or `console.debug()` in production code
- WordPress Plugin Directory standards **prohibit** console logging in submitted plugins
- All console statements must be removed before committing
- Browser DevTools and WordPress debug tools provide runtime debugging without polluting production code
- For test files (Jest, Playwright):
  - Use test framework logging mechanisms (e.g., `test.skip()` in Playwright)
  - Never use `console.log()` for conditional test skipping or debugging
  - Test output should integrate with test reporters

**PHP (Server-side Logging):**
- Do NOT add `error_log()` statements to production code
- Only use `error_log()` temporarily when debugging specific issues locally
- Remove all `error_log()` statements before committing changes
- If persistent logging is needed, use WordPress debugging functions with `WP_DEBUG_LOG`

**Rationale:**
- Console/error logging statements violate WordPress Plugin Directory submission standards
- Logging output can expose sensitive information or implementation details
- Production plugins should handle errors gracefully without diagnostic output
- Proper error handling (try/catch, validation) should remain intact without logging side effects

**WordPress Coding Standards Exceptions:**
- Use `// phpcs:disable RuleName -- Reason` to suppress specific PHPCS warnings when justified
- Always provide a clear reason after `--` explaining why the exception is necessary
- Re-enable the rule with `// phpcs:enable RuleName` as soon as possible
- Common valid reasons: performance optimization, security requirements, backward compatibility
- Example: Performance-critical code that reads only 4 bytes vs loading entire multi-MB files

**Translation Management:**
- All user-facing strings MUST be wrapped in translation functions (`__()`, `esc_html__()`, `esc_attr__()`, `sprintf()`)
- After adding, changing or removing a translatable string, update ALL translation files in this order (#374). [languages/README.md](../../languages/README.md) has the steps:
  1. **Templates:** `npm run i18n:pot` makes the four `.pot` files from the code
  2. **French and Spanish translations:** update the fr_FR and es_ES `.po` of each catalog whose `.pot` changed, by hand
  3. **Compiled files:** `npm run i18n:mo`, then `npm run i18n:json`
- A string in a bundled module goes into that module's own catalog, not the core one in `languages/` (`typography-stylist`): `glyphs-panel/languages/` (`typost-glyphs-panel`), `variable-fonts/languages/` (`typost-variable-fonts`) or `paragraph-styles/languages/` (`typost-paragraph-styles`)
- The scripts keep no list of source files (`scripts/i18n-catalogs.js`): the files of a catalog are the ones in its folder that ship (`.distignore`), and the script that gets the strings of a source file comes from the `import` and `require` lines of the two bundles. The strings of the inline editor come from its source files, not from `block-editor.min.js`; the strings of the block come from `build/index.js`, which `npm run i18n:pot` builds first
- `scripts/__tests__/i18n-catalogs.test.js` compares the code with the committed catalogs and needs no WP-CLI and no build. It fails when a string in the code is not in the `.pot` (or the other way round), when a `.po` has other entries than its `.pot`, when a `.mo` or `.json` has an old translation, when a script with strings has no `.json` or no `wp_set_script_translations()`, and when a `.json` has the name of no loaded script. It also fails on a call that no template can have: a text joined with a variable, a text in two parts in JavaScript, or a wrong or missing text domain. A call with only a variable as its text passes, because a function that passes its text on (`__()` in `ps-utils.js`) looks the same
- Format for .pot and .po files:
  ```
  #: path/to/file.php:123
  msgid "String to translate"
  msgstr ""
  ```
- For .po files, the `msgstr` should contain the translation (not empty)
- For strings with placeholders, use `#, php-format` directive and `sprintf()`:
  ```
  #: path/to/file.php:123
  #, php-format
  msgid "Click to apply %s feature"
  msgstr ""
  ```
- `__tests__/po-placeholders.test.js` reads every `.po` file of the four catalogs and fails when a translation does not use the same placeholders as its source string: a dropped or added argument, a plural form that reads an argument `msgid_plural` does not, or a stray `%` in a `php-format` / `js-format` entry (#514). A plural form may leave out an argument ("Un élément"); only an extra one fails. `fuzzy` entries are checked too: WP-CLI (`npm run i18n:mo`) puts them in the `.mo` file, although msgfmt leaves them out. Each translation is read under PHP's `sprintf()` counting and under `wp.i18n.sprintf()`'s, which also counts numbered placeholders (`%2$s / %s` reads argument 2 twice there). A new locale file needs no change to the test.
