# Saved-markup fixtures

These files hold post content as the editor saved it, one file for each save format and feature of the plugin (#373). The spec `tests/e2e/saved-markup.spec.js` stores each file as a draft, opens it in the editor, and checks:

- Every block is valid.
- Every Typography Stylist block validates through the expected `save()`: the current one, or the frozen `v2` or `v1` entry in `blocks/typography-stylist/deprecated.js`.
- The post is not dirty, and a save writes the stored content unchanged.
- After an edit (the blocks are serialized again), the content is the file byte for byte. For a block that loads through a deprecation, the content is the `.after.html` file: the current `save()` with `"fontSizeUnit":"px"` from the entry's `migrate()`.
- The save stores exactly that content.

`manifest.js` lists the files, what each block must load as, and the paragraph style that two files need. `fit-invariants.js` holds the rules the spec checks on the fit-to-width block (see "Fit to width" below).

## The files

| File | What it holds | Loads through |
|---|---|---|
| `v1-fixed-px.html` | A fixed size (24) saved before #218: no `font-size` in the markup. | `v1` |
| `v1-fixed-px.after.html` | The same block after the upgrade: `font-size:24px`, `"fontSizeUnit":"px"`. | current |
| `v2-responsive-px.html` | A responsive size saved before #233: a px `clamp()`. | `v2` |
| `v2-responsive-px.after.html` | The same block after the upgrade: the same `clamp()`, `"fontSizeUnit":"px"`. | current |
| `responsive-rem.html` | A responsive size in rem, 16 / 16 / 120, with the slope limited for zoom (#234). | current |
| `fit-rem-word-sizes.html` | Fit to width in rem with two lines, `fitLineSizes` and `fitWordSizes` (#235). | current |
| `first-letter-hang.html` | First Letter Hang 0.12 (#242). | current |
| `case.html` | Small Caps with fake small caps off (#214). | current |
| `link.html` | Two links, one with a styled word. The saved links are in the visual copy only: a `render_block` filter writes them into the screen reader copy (#613). `tests/Unit/LinkedBlockRenderTest.php` reads this file too. | current |
| `language.html` | A word with core's Language format (`<bdo lang dir>`) and a styled first letter. The saved language is in the visual copy only: the same filter writes it into the screen reader copy (#612). `tests/Unit/LanguageMarkRenderTest.php` reads this file too. | current |
| `style-class.html` | A block with a paragraph style class. | current |
| `style-override.html` | The same block after Font Weight 400 and Discretionary Ligatures off in the sidebar: `"overrideKeys":["features","fontWeight"]`, and the visual copy keeps the class and has `font-feature-settings:normal;font-weight:400` only (#451). | current |
| `after-detach.html` | The same block after Detach Style. | current |
| `inline-spans.html` | Inline spans in a core Heading and Paragraphs: a responsive size in rem, a case, a responsive size in px, a fixed size. | core |
| `inline-style-id.html` | An inline span with a paragraph style ID. | core |
| `inline-style-override.html` | The same span after Font Weight 400 in the inline dialog: the span keeps the style ID and has an inline `font-weight` only (#450). | core |
| `partial-convert.html` | A block made by "Convert to Typography Stylist Block" on part of a plain-text Paragraph, with a feature, a case, a font, weight 700, italic, a letter spacing and a line height: the span has the attributes that the Quick Feature Toggles write for these settings (#454), and its `style` has the feature's quotes as `&quot;` (#369). The font is a font definition for a system font that the script makes and deletes. The file holds font ID 1 in place of the ID the site gave it, because the site's font ID counter only grows. The block's `fontWeight` is the weight at which the theme shows the Paragraph (300 on wp-env). The saved-markup spec does not catch a broken style attribute (such a block still loads valid); the Jest test `assets/js/__tests__/partial-convert-fixture.test.js` does. | current |
| `registered-attributes.json` | The attribute names of each block type on a site with only this plugin (see "Other plugins"). | — |

All content is demo text.

## Notes

- **Paragraph styles.** `style-class.html`, `style-override.html`, `inline-style-id.html` and `inline-style-override.html` refer to a paragraph style. A fixture cannot hold a database row, so the files say `{{STYLE_ID}}`, and the spec creates the style `STYLE` from `manifest.js`, puts its ID in, and deletes the style afterwards. The style must exist: for a missing style the editor removes the class from the block, and the post is dirty. A span keeps a missing style's ID.
- **Screen reader class.** Since #583 every new block stores `"screenReaderClass":"screen-reader-text"`, but the fixtures were made before and keep `visually-hidden` (the block.json default, not stored). `partial-convert.html` therefore pins how a block that Convert to block made before 2.4.1 loads. A regeneration of it now stores the new class: that diff is expected, and the old file must stay as a fixture of its own.
- **Detach.** `after-detach.html` is what Detach Style wrote on the branch of #373, before #364 changed what Detach writes for a block with an inherited size. It pins how a block detached earlier loads.
- **Fit to width.** The editor measures the lines of a fit block when it opens, and stores the ratios. The ratios depend on the fonts the machine has, the browser and the theme: the same block measured 0.1444 on a wp-env site and 0.1484 on a site with another theme. So the spec does not compare the numbers with the file. It checks the rules that tie them together (`fit-invariants.js`): each line's ratio in its `font-size` is `fitLineSizes[i]`, each line's word cap is `fitWordSizes[i]` when that is larger than the ratio and the ratio otherwise, and for these lines of two words the word size is larger than the ratio. It compares the rest of the block byte for byte. When the numbers differ from the file, the test adds a "measured" annotation with both sets.

Where the editor measures the same numbers, nothing changes. Where it measures other numbers, it stores them. That write is marked as not persistent, and the numbers are not in the markup that the editor edits (#388), so the post stays clean: the next real edit saves the new numbers. In both cases the spec requires that the post is not dirty.
- **px inline span.** It was written with the "Write new font sizes in px" setting simulated in the page (`typostData.newFontSizeUnit = 'px'`, the value the setting sends to the editor), so no site option was changed.
- **Other plugins.** Another plugin can add attributes to these block types. On a block that loads through a deprecation, such an attribute can appear in the block comment when the block is serialized again. The spec leaves out of its comparison every attribute that is not in `registered-attributes.json`, and adds a "foreign attributes" annotation when it does. On a site with only this plugin (wp-env in CI) there are none, and the comparison is byte for byte.
- **Users.** The fixtures are for a user with `unfiltered_html` (an administrator on a single site, such as the wp-env admin). For other users, kses filters inline styles on save.

## Regenerating

Generate the files on a fresh wp-env site with only this plugin, after a build:

```bash
npm run build
npx @wordpress/env start
WP_BASE_URL=http://localhost:8888 WP_USERNAME=admin WP_PASSWORD=password \
  node tests/e2e/fixtures/saved-markup/generate.js
```

With no argument the script generates all files, and it also writes `registered-attributes.json`. The script writes nothing unless it generated every file that the command asked for. A run that fails leaves the fixtures as they were.

Give file names to write only those files. The script reads every file from the real editor; nothing is typed by hand:

- `v1` and `v2`: the deprecated entry's own `save()`, run in the editor page, with core's serializer for the block comment. The `.after.html` files: the editor opens the old markup and serializes it again.
- Typography Stylist blocks: inserted with the attribute values that the Inspector controls set, and saved by the editor. Fit to width: the editor measures the lines.
- Paragraph styles, Detach and inline spans: the sidebar Paragraph Style select, the sidebar Font Weight select and OpenType Features toggle on top of a style, Detach Style, and the inline Typography Stylist Features dialog. A style is applied to selected text with the event that the style browser sends, built by the module's `buildApplyEventDetail()`.
- The partial conversion: the inline dialog's "Convert to Typography Stylist Block". The dialog applies each change at once, so the script applies the feature, the case, the font, the weight, the italic, the letter spacing and the line height, undoes them in the editor (the text is plain again, and the dialog keeps the settings), and then converts.

The script makes drafts, paragraph styles and one font definition named "ZZ E2E fixture …" and deletes each one by its ID. Before it makes the font, it deletes a font with the same name that a failed run left. It stops when the site writes new font sizes in px.

After you regenerate, run the spec, and review the diff of each file: a changed fixture is a changed save format.
