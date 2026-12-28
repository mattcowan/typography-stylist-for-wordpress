# Translation Files

This directory holds the translation files for the core of the Typography Stylist plugin. The text domain is `typography-stylist`.

## Available translations

- French (France), `fr_FR`
- Spanish (Spain), `es_ES`

More translations are welcome.

## The catalogs

The plugin has four catalogs. Each catalog has its own text domain and its own `languages/` directory.

| Part of the plugin | Text domain | Directory |
| --- | --- | --- |
| Core | `typography-stylist` | `languages/` |
| Glyphs Panel | `typost-glyphs-panel` | `glyphs-panel/languages/` |
| Variable Fonts | `typost-variable-fonts` | `variable-fonts/languages/` |
| Paragraph Styles | `typost-paragraph-styles` | `paragraph-styles/languages/` |

Each directory contains these files:

- **`{domain}.pot`:** The template. It holds all the translatable strings and no translations.
- **`{domain}-{locale}.po`:** The translations for one language, for example `typography-stylist-fr_FR.po`.
- **`{domain}-{locale}.mo`:** The compiled form of the `.po` file. WordPress reads this file for PHP strings.
- **`{domain}-{locale}-{md5}.json`:** The translations for one JavaScript file, in JED format. WordPress reads this file for the strings in that script.

## JavaScript translations

WordPress does not make the `.json` files. The plugin ships them, one file for each script and each language.

The `{md5}` part of the file name is the MD5 hash of the script path, relative to the plugin root. The core catalog has `.json` files for these two scripts:

- `assets/js/block-editor.js` (the inline editor)
- `blocks/typography-stylist/build/index.js` (the Typography Stylist block)

WordPress uses the path without `.min` when it calculates the hash. Thus one `.json` file serves both `block-editor.js` and `block-editor.min.js`.

A module’s `.json` file name also uses the path from the plugin root, for example `paragraph-styles/assets/js/editor.js`.

### A script that is made from many source files

A bundler makes these two scripts of the core catalog from many source files:

- **The inline editor:** `assets/js/block-editor.js`, the files of `assets/js/inline-editor/` and some shared modules in `assets/js/` go into `assets/js/block-editor.min.js`.
- **The Typography Stylist block:** `edit.js`, the other files of `blocks/typography-stylist/` and some shared modules in `assets/js/` go into `blocks/typography-stylist/build/index.js`.

WordPress loads one `.json` file for each of these scripts, and no `.json` file for a source file. Thus a string from a source file must go into the `.json` file of the script that contains it. If it does not, the string shows in English.

`npm run i18n:json` finds the source files of each script from their `import` and `require` lines. If the two scripts contain the same shared module, its strings go into the two `.json` files. When you add a source file, you do not change a list.

## For translators

1. Open the `.pot` file of the catalog in [Poedit](https://poedit.net/) or a different gettext editor.
2. Make a new translation from the template.
3. Translate the strings.
4. Save the file as `{domain}-{locale}.po`, for example `typography-stylist-de_DE.po`.
5. Use the WordPress locale code, for example `de_DE` for German.

Send the `.po` file to the developer. The developer makes the `.mo` and `.json` files.

## For developers

Run all the commands from the plugin root, after `npm install`. Each command does the work for the four catalogs.

| Command | Result | Needs WP-CLI |
| --- | --- | --- |
| `npm run i18n:pot` | Builds the block, then makes the `.pot` files from the code. | Yes |
| `npm run i18n:mo` | Makes the `.mo` files from the `.po` files. | Yes |
| `npm run i18n:json` | Makes the `.json` files from the `.po` files. Removes a `.json` file that no script loads. | Yes |
| `npm run i18n:version` | Writes the version from `package.json` into the headers of the catalogs. This is a step of a release: see `RELEASING.md`. | No |

Install [WP-CLI](https://wp-cli.org/) first. The command `wp --version` must work in your terminal. The commands are tested with WP-CLI 2.12.

Each command prints `new`, `updated`, `removed` or `no change` for each file. If a file has no new content, the command does not write it. If a command stops with "No file was changed.", correct the error and run the command again.

### After you add, change or remove a string

1. Run `npm run i18n:pot`.
2. Open the French and the Spanish `.po` file of the catalog whose `.pot` file changed.
3. Copy each new entry from the `.pot` file into the two `.po` files, with its `#:` lines and its `msgctxt` line. Write the translation in `msgstr`.
4. Remove each entry that is no longer in the `.pot` file.
5. Run `npm run i18n:mo`.
6. Run `npm run i18n:json`.
7. Run `npm test`.

Obey these rules:

- Do not edit a `.pot`, `.mo` or `.json` file by hand. The `.po` files are the only place for a translation, and no command changes a translation in them.
- Keep the `#:` lines correct. `npm run i18n:json` reads the file names in them to find the script of each string. If an entry names a JavaScript file that is not in the catalog, the command stops.
- Keep the `msgctxt` lines. The block title, description and keywords from `block.json` need them.
- The template names `blocks/typography-stylist/build/index.js` for the strings of the block, not `edit.js`. This is correct.

The test `scripts/__tests__/i18n-catalogs.test.js` compares the code with the committed catalogs. It fails when a string of the code is not in the `.pot` file, when a `.po` file does not have the same strings as its `.pot` file, and when a `.mo` or `.json` file does not have a translation from the `.po` file. An entry with an empty `msgstr` does not fail the test: its string shows in English. The test does not need WP-CLI or a build.

To add a language, put its `.po` file into the `languages/` directory of the catalog. Then do steps 5 to 7.

### Write a translatable string

- **PHP:** Use `__()`, `_e()`, `_n()`, `_x()`, `esc_html__()`, `esc_attr__()`, or `esc_html_e()`.
- **JavaScript:** Use `__()`, `_n()`, `_x()`, or `sprintf()` from `wp.i18n`.
- **Text domain:** Use the domain of the part of the plugin that holds the string (see the table above).
- **Text:** Write the text as one literal string. A template cannot contain a text from a variable.

A script that gets its first string must load its translations: call `wp_set_script_translations()` for it in PHP. The test fails if the call is missing.

### Test a translation

1. Put the `.po`, `.mo`, and `.json` files in the correct `languages/` directory.
2. Set the site language in Settings → General.
3. Clear all caches.
4. Open the block editor and the Typography Stylist settings page, and look at the strings.

## Resources

- [WordPress internationalization documentation](https://developer.wordpress.org/apis/internationalization/)
- [Poedit](https://poedit.net/), a translation editor
- [WP-CLI i18n commands](https://developer.wordpress.org/cli/commands/i18n/)
- [WordPress locale codes](https://make.wordpress.org/polyglots/teams/)
