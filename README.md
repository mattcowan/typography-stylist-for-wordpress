# Typography Stylist

[![CI](https://github.com/mattcowan/typography-stylist-for-wordpress/actions/workflows/ci.yml/badge.svg)](https://github.com/mattcowan/typography-stylist-for-wordpress/actions/workflows/ci.yml)

Typography Stylist is a WordPress plugin. It adds OpenType features, variable font controls, a Glyphs Panel, and paragraph styles to the block editor. You select text, choose the settings, and see the result in the editor at once.

- **Install it:** [WordPress.org plugin directory](https://wordpress.org/plugins/typography-stylist/).
- **Stable and beta downloads:** [GitHub Releases](https://github.com/mattcowan/typography-stylist-for-wordpress/releases). Each release has an installable ZIP. Betas are marked as pre-releases, and they do not go to WordPress.org.
- **Extend the plugin:** [HOOKS.md](HOOKS.md). **Release process:** [RELEASING.md](RELEASING.md).

> **Note:** The GitHub “Download ZIP” of this repository is **not** an installable plugin. The release process makes the minified assets and the block build. Use a release ZIP or WordPress.org, or build from source (see [BUILD.txt](BUILD.txt)).

## Requirements

- WordPress 6.2 or later. The WordPress Font Library features need WordPress 6.5 or later.
- Users without the “unfiltered_html” capability (Authors and Contributors) need WordPress 7.0.1 or later to save OpenType features and variable font axes. On earlier versions, WordPress removes them from the post when such a user saves it.
- PHP 7.4 or later.
- Fonts that contain OpenType features, for the OpenType controls. Size, spacing, and weight work with any font.

## Features

### Typography Control (51 OpenType Features)

- **Ligatures:** Standard (liga), Discretionary (dlig), Contextual Alternates (calt), Contextual Ligatures (clig), Historical Ligatures (hlig).
- **Stylistic Sets:** ss01–ss20.
- **Swashes and Alternates:** Swashes (swsh), Contextual Swashes (cswh), Stylistic Alternates (salt), Titling (titl), Historical Forms (hist).
- **Decorative:** Ornaments (ornm).
- **Numerals and Figures:** Proportional (pnum), Tabular (tnum), Lining (lnum), Oldstyle (onum), Fractions (frac), Slashed Zero (zero).
- **Capitals and Case:** Small Capitals (smcp), Capitals to Small Caps (c2sc), Petite Capitals (pcap), Case-Sensitive Forms (case).
- **Positional Forms:** Initial (init), Medial (medi), Terminal (fina), Isolated (isol).
- **Superscript and Ordinals:** Superscript (sups), Subscript (subs), Ordinals (ordn).
- **Other:** Kerning (kern), Localized Forms (locl), Randomize (rand).

### User Interface

- Select text in the block editor, then change its typography in a panel.
- Changes apply to the selected text at once. Use Ctrl+Z (Cmd+Z on Mac) to undo a change.
- The panel groups the features by category. Each feature has its own preview.
- You can search the font menus. Type any part of a font name to make the list shorter. This works in the sidebar, the Quick Feature Toggles, and the inline editor.

### First Letter Hang (v2.3.2+)

- In the Typography Stylist block, move the first letter into the margin by a value in em. A swash capital then hangs outside the text edge, and the main shape of the letter aligns with the edge.
- Only the first line hangs. In fit-to-width mode, each line has its own value.
- The plugin does not wrap the letter in an element, so screen readers read the word as one word.
- A paragraph style can keep the value. A core Paragraph or Heading block that uses the style hangs too, unless it is centered, aligned to the end, or has a drop cap or a text indent.
- A theme can turn off all hangs, the outlines of paragraph styles, and the OpenType features of the plugin for a reader who wants plain text. Add the `typost-plain` class to an element. All plugin content in that element changes at once. Fit-to-width lines stay inside the block. See [HOOKS.md](HOOKS.md#plain-typography-switch).

### Font Sizes in rem (v2.3.2+)

- You enter font sizes in px. New content writes them in rem (the px value divided by 16): new Typography Stylist blocks, new inline font sizes, and new paragraph styles.
- A reader who sets a larger default font size in the browser gets larger headings, together with larger body text.
- Content saved before version 2.3.2 keeps px and looks the same. A block saved before then keeps px after you edit it.
- If the theme changes the root font size (for example `html { font-size: 62.5% }`), rem sizes change with it. The editor uses the theme styles, so you see the result while you edit.
- To write new sizes in px instead, turn on **Write new font sizes in px** in Settings → Typography Stylist → Options. Content saved before you change the setting keeps its unit, in either direction.

### Font Sizes That Grow with Browser Zoom (v2.3.2+)

- A new responsive size is at least twice its size at 500% browser zoom, in windows from 320 to 1920px (WCAG 1.4.4 Resize Text). This assumes the default root font size of 16px.
- When the Mobile / Intermediate / Large values you set would not double, the size grows more slowly, and a note under the sliders says what size it reaches in a 1920px window. For example, 16 / 16 / 120 reaches 64px.
- A new fit-to-width heading grows with zoom too. When zoom makes its container narrower than 32rem (512px), a line of two or more words grows and wraps between its words. It stops growing at the size it has in a 32rem container, or when its widest word fills the container. Thus no word is broken. A line of one word cannot wrap, so it keeps filling its container.
- Content saved before version 2.3.2 looks the same.
- This applies to sizes written in rem. When the Options setting "Write new font sizes in px" is on, new sizes do not grow with zoom this way.

### Case (v2.3.3+)

- In the Typography Stylist block, set the case: All Caps, Lowercase, Title Case, Small Caps, or All Small Caps. “Normal” removes a case the theme sets.
- To change the case of part of the block (v2.3.5+), select the text and use “Case (for selected text)” in the Quick Feature Toggles. The block’s own Case setting does not change.
- In other text blocks, select text and set the case in the inline format panel.
- The stored text keeps the case you typed. Only the look changes.
- Small caps use the font’s own small caps. “Allow fake small caps” lets the browser shrink capitals when the font has none.
- A paragraph style can keep the setting, for example a “Kicker” style in All Caps with wide letter spacing.

### Boldguard: No Fake Bold or Italic (v2.4.0+)

- When a font has no face for a weight or for italic, the browser draws a fake bold or a fake italic. Boldguard stops this for the text that the plugin styles. The page shows the nearest real face of the font.
- It is on by default. To turn it off, clear “Boldguard: show only the real faces of a font” in Settings → Typography Stylist → Options.
- The weight controls show a message when the font has no face for the weight that you choose. The message names the weight that the page shows. A font with no list of weights gets no message.
- The Font Style controls say that a font with no italic face shows the upright face. For an uploaded font or a WordPress Font Library font with no italic face, the message says so when you choose Italic.
- Boldguard never hides a real face. Text in a theme font, or in a fallback font for another script (for example Chinese, Japanese or Korean), shows the regular face for Bold when the page has no bold face for that font. Turn off Boldguard to let the browser draw a fake bold there again.
- Saved content does not change. The plugin adds the CSS when the page shows, so the setting applies to old and new content.

### Glyphs Panel (built in)

- The Glyphs Panel shows every character and every OpenType feature of a font.
- Search by character, by `U+` codepoint, or by glyph name. Filter by Unicode block or by OpenType feature. The feature filter includes the stylistic sets.
- Click “Glyphs…” in the inline editor or in the Typography Stylist block to insert a glyph into your text. The Glyphs tab in the settings lets you browse a font and copy glyphs. “Glyph size” makes the glyphs larger or smaller, and the panel keeps that size in your browser.
- The block toolbar has a Glyphs button. To remove it, turn off “Glyphs Toolbar Button” in Options.
- The panel reads the font in the browser, only when you open it, and it reads only the metadata. It does not extract or store glyph outlines.

### Variable Fonts (built in, v2.1+)

- The plugin detects the axes when you upload a font. It reads the `fvar` table of TTF and OTF files. For WOFF2 files, click “Detect Axes from Font File” to read the axes in the browser.
- The plugin supports the registered axes (wght, wdth, slnt, opsz, ital) and custom axes. Each font has its own minimum, maximum, and default for each axis.
- Each axis gets a slider in the inline editor and in the Typography Stylist block. The output is `font-variation-settings` CSS.
- If the font has a weight axis, a slider replaces the weight list.

### Paragraph Styles (built in, v2.3+)

- Save the current typography as a named style, like a paragraph style in page layout software. A style holds the font, weight, italic, size, letter spacing, line height, OpenType features, variable font axes, case, and the First Letter Hang. In the Edit form on the Paragraph Styles tab, a style can also set its alignment (start, center, end, or justify, with the last line of justified text), word spacing, line breaking (“Balance lines” for headings, “Avoid short last lines” for body text), left, right and first line indents (a negative first line indent is a hanging indent; the first line indent can apply only after a paragraph with the same style, as in books), and the space before and after a paragraph (indents and spacing in em or px). A block's own alignment overrides the style's. On a core Paragraph or Heading block, the block's own spacing also It can also set a text color from the theme palette (it follows the theme when the palette changes) or a custom color, and an outline (width, color, and whether it is behind or on top of the letters; a transparent fill gives outline-only display type). The form warns when the colors fall below WCAG contrast, and a block's own text color overrides the style's. It can also turn on hyphenation (v2.4.0+), with the shortest word to hyphenate, the fewest letters before and after a hyphen, and the hyphen character; hyphenation is off unless the style turns it on, and it needs the page language and a browser dictionary for it.
- Fit-to-width blocks can also go into a style. The style keeps the fit mode, its maximum size, and the fallback sizes. If you apply the style to a block, the block changes to fit mode. Inline text uses the fluid fallback size of the style.
- To apply a style in the inline editor, click “Browse styles…”. In the Quick Feature Toggles and in the block sidebar, use the Paragraph Style list.
- The style browser shows each style in its own typeface, with your selected words as the sample text. It has a search field and a “Group by” control (font family, size mode, or recently used). You can move through the list with the keyboard and type a first letter to jump to a style. The Paragraph Styles button in the block toolbar also opens the browser. To remove the button, turn off “Paragraph Styles Toolbar Button” in Options.
- Styled text uses a shared CSS class (`.typost-ps-{id}`, with `data-style-id`). Thus “Edit Style” and then “Save Style…” change every use of the style at one time. “Detach Style” changes the text back to independent inline settings.
- **Core Paragraph and Heading blocks (v2.3.3+):** a style can apply to the whole block. Open Paragraph Style in the block sidebar and click “Browse styles…”, or use the toolbar button with no text selected. The style goes into the block’s className as `typost-styled typost-ps-{id}`, so the block stays valid and renders from the same CSS class. The block’s own sidebar settings (size, color, spacing) override the style, and the theme’s block styles such as “Outline” keep working. “Detach Style” removes the class. With text selected, a style still wraps only that text. A style’s First Letter Hang reaches these blocks too.
- **Based On:** a style can be based on another style. It uses the parent's value for every setting it does not set itself, and a change to the parent changes every style based on it, with no change to post content (the child's CSS rule is generated from the merged values). Choose it in the Edit form on the Paragraph Styles tab. Each card marks values as “Inherited” or “Override”, “Reset to Base” removes all overrides, and deleting a parent copies its values into the children. Chains can hold up to 10 styles.
- **Delete and replace (v2.5.0+):** when you delete a style, you can choose another style to replace it. All text that uses the deleted style then shows in the replacement, with no change to post content. GREP and nested rules that apply the deleted style apply the replacement. Only an administrator can replace a style.
- **GREP styles (v2.4.0+, WordPress 6.9+):** in the Edit form on the Paragraph Styles tab, a style can have a list of rules. Each rule applies another style to the text that matches a pattern: acronyms, fractions that are not part of a date, ordinals, numbers, the ampersand, or (administrators only) a custom regular expression. The rules run when the page renders, so post content does not change, and the frontend still loads no JavaScript. A match can cross an inline element, a pattern never matches inside a tag or attribute, and the screen reader copy of a Typography Stylist block does not change. Where two rules match the same text, the higher rule wins. The block editor does not preview the rules yet; the style card on the settings page does.
- **Nested styles (v2.4.0+, WordPress 6.9+):** in the same Edit form, a style can apply other styles to the start of the text: for example Bold through the first colon, then Small caps up to 3 words. Each rule counts words, characters, a character you type (such as `:` or `—`), or takes the first line, and starts where the rule before it stopped. The rules run when the page renders, so post content does not change and the frontend still loads no JavaScript; “First line” is CSS (`::first-line`), so it follows every screen width and must be the last rule. The block editor shows the result in every block you are not editing, and removes it before you edit, so it never reaches the saved content. Export and import keep the rules and the styles they apply.
- **Export & Import (v2.3.5+):** Settings → Typography Stylist → Export & Import downloads the styles (all or a selection, plus the styles they are based on and the styles their GREP and nested rules apply) as a JSON file and imports it on another site. Fonts are named by family and source, not by font ID, and matched on import (Adobe Fonts project and family, then Font Library slug and family, then family, then name); when more than one font matches, the author picks. Adobe Fonts projects and custom font definitions can be added from the file. Import previews every font and style first; a style whose name exists is skipped unless the author chooses a new name or overwrite. Imported styles get new IDs. The file can also hold presets (skip, add with a free name, or overwrite), every setting on the Options and Accessibility tabs (for each option with another value on this site, the author must choose which value to keep), and the Feature Visibility and variable font axes of each font, mapped through the same font matching. The font order is not exported. Extensions can add their own sections (`typost_export_sections`, see HOOKS.md).
- Edit, rename and delete styles on the Paragraph Styles tab in Settings → Typography Stylist. Edit changes every setting of a style: font, weight, font style, size (fixed, responsive or fit to width), letter spacing, line height, First Letter Hang, case, OpenType features and variable font axes. Every post that uses the style shows the change on its next load. Each style shows sample text in that style. The page loads the font files of a style only when you open that tab. An Adobe Fonts kit loads when a sample that uses it comes into view.

### WordPress Font Library Integration (WP 6.5+)

- Register uploaded font kits in the Font Library, one font at a time or all together. Registration is optional, and you can remove it again. Existing content does not change. The `--font-N` variables of the plugin point to the WordPress presets, with the font name as a fallback.
- Fonts from the Font Library show in the font menus of the editor. When you pick one, the plugin gives it a numeric font ID.
- WordPress serves the files of registered fonts, so the fonts do not load two times.

### Accessibility Features

- If you style part of a word, a notice tells you that a screen reader can read the word in pieces. The notice has a button that converts the block to a Typography Stylist block. The notice does not stop your change. If the block cannot be converted (for example, in a locked pattern), the notice says why. You can turn off the notice in Settings → Typography Stylist → Accessibility.
- The Typography Stylist block keeps correct heading semantics. It writes a plain heading for screen readers and a styled copy for the screen.
- The styled copy has `aria-hidden="true"`.
- A link in the block works with screen readers and with the keyboard. Tab stops on each link one time.
- Text that you mark with the Language format keeps its language for screen readers.
- The block lets you choose the class that hides the plain heading: `visually-hidden`, `sr-only`, `screen-reader-text`, or your own class.

### Font Management

- Upload webfont kits from MyFonts, Fontspring, Font Squirrel, or other providers. A ZIP with only font files also works.
- Connect Adobe Fonts (Typekit) projects with their embed code.
- Define fonts that a different source already loads, for example your theme.
- Set fallback fonts for each font.
- Preview each OpenType feature in a font on the Font Features tab.
- By default, a font loads only on the pages that use it. Each font has a “Load on all pages” option.

## Installation

### From WordPress.org or a release ZIP

1. Install the plugin from Plugins → Add New, or upload a release ZIP from Plugins → Add New → Upload Plugin.
2. Activate the plugin.
3. Go to Settings → Typography Stylist to add your fonts and set the options.

### From source

1. Clone this repository into `wp-content/plugins/`:

   ```bash
   cd wp-content/plugins/
   git clone https://github.com/mattcowan/typography-stylist-for-wordpress.git typography-stylist
   ```

2. Install the dependencies and build the assets:

   ```bash
   cd typography-stylist
   npm install
   npm run build
   ```

3. Activate the plugin on the Plugins screen.

## Usage

### Adding Custom Fonts

Go to Settings → Typography Stylist → Custom Fonts, then open “Add Font”. There are three sections: “Upload Font Kit”, “Add Adobe Fonts Project”, and “Add Custom Font Definition”. Fonts from the WordPress Font Library (WordPress 6.5+) show in the editor without this step.

#### Option 1: Upload Webfont Kits

1. Download your webfont kit from MyFonts, Fontspring, or a different provider, or download a family from Google Fonts.
2. Open “Upload Font Kit”.
3. Click “Choose ZIP File” and select the ZIP file.
4. Click “Upload Font Kit”. The plugin reads the font names from the kit.

The plugin extracts the ZIP, reads the CSS and the font files, and stores the files in your uploads directory. The fonts then show in the editor and in the preview list.

**The contents of the ZIP:**

- **Font files:** WOFF, WOFF2, TTF, OTF, or EOT.
- **A CSS file (optional, v2.1.0+):** A kit CSS file with @font-face rules (for example `MyWebfontsKit.css`) is best. Its paths must match the folders in the ZIP. If the ZIP has only font files, such as a Google Fonts download, the plugin makes the stylesheet from the metadata of each font. The metadata gives the family name, the weight, italic, and the weight range of a variable font. The server cannot read WOFF2 metadata. For a ZIP with only WOFF2 files, the plugin gets the family and the weight from the file names, and a warning asks you to check the result.
- **Available weights (v2.1.2+):** The plugin detects the weights that the @font-face rules of each font declare. It checks only those weights in “Available Font Weights”, so the weight list in the editor shows real weights. You can change the checkboxes at any time. For fonts added before v2.1.2, click “Auto-detect weights for existing fonts” on the Custom Fonts tab.

#### Option 2: Add Adobe Fonts (Typekit)

1. Go to [fonts.adobe.com](https://fonts.adobe.com) and create or open a web project.
2. Add the fonts that you want to the project.
3. Copy the embed code of the project (the `<link>` tag). The older `<script>` embed code also works.
4. In the plugin, open “Add Adobe Fonts Project”.
5. Paste the embed code into “Adobe Fonts Embed Code”.
6. In “Font Family Names”, enter the font family names from your project, with commas between them (for example `proxima-nova, futura-pt`). This field is necessary.
7. Click “Add Adobe Fonts Project”.

The fonts then show in the preview list and in the block editor.

**Note:** Make sure that your domain is authorized in your Adobe Fonts project settings.

#### Option 3: Define Custom Fonts

Use this for a font that your theme, a different plugin, or a CDN (for example Google Fonts) already loads.

1. Make sure that your site already loads the font.
2. Open “Add Custom Font Definition”.
3. In “Font Name”, enter a display name for the font (for example `Playfair Display`).
4. In “CSS Font Family”, enter the CSS font-family value as your theme writes it (for example `'Playfair Display', serif`). You can include fallback fonts in this value.
5. Click “Add Custom Font”.

The font then shows in the font list of the block editor.

**Examples of CSS font-family values:**

- **Google Fonts:** `'Playfair Display', serif`
- **System fonts:** `-apple-system, BlinkMacSystemFont, sans-serif`
- **Theme fonts:** `'My Theme Font', Georgia, serif`

**Note:** A custom font definition does not load the font. It only lets the plugin apply OpenType features to a font that your site already loads.

### Managing Font Fallbacks

Each font (uploaded, Adobe Fonts, or custom) can have fallback fonts. The browser uses them if the main font does not load.

1. On the Custom Fonts tab, click the name of the font to open its settings.
2. In “Fallback Fonts (optional)”, enter the fallback fonts, with commas between them.
3. Click “Save Changes”.

The fallbacks go into the CSS variable of the font. Content refers to the font through this variable, so the change also applies to existing content. For example, `Playfair Display` with the fallbacks `Georgia, serif` gives this CSS:

```css
font-family: 'Playfair Display', Georgia, serif;
```

### Applying Typography Features

#### Method 1: Inline Format (for complete words/phrases)

1. Add a heading block (H1–H6) or a paragraph block.
2. Type your text.
3. Select the text that you want to style. Select whole words or phrases.
4. Click “Typography Stylist Features” (the swash “T”) in the block toolbar.
5. Choose the font settings, turn on features, or click a preset in “Quick Presets”.
6. The changes apply at once. Use Ctrl+Z (Cmd+Z on Mac) to undo.
7. Click “Clear” to remove the styling from the selection, or click “Close” to close the panel.

**Note:** If you select part of a word, an accessibility notice tells you that styled parts of a word can affect screen readers. Your changes still apply. The notice has a “Manage accessibility settings” link. To turn off the notice, use “Disable Word Boundary Warning” in Settings → Typography Stylist → Accessibility.

The panel always offers “Convert to Typography Stylist Block” for a heading or paragraph, with or without the notice. Two conditions can stop the conversion. The panel tells you which one applies:

- The block is **locked**, or it is in a locked template or pattern.
- The **parent block limits its inner blocks** and does not list `typost/block`. Some container blocks have an `allowedBlocks` list. Move the block out of the container, or add `typost/block` to the list of the container. An extension can change this decision with the `typost_can_convert_to_block` filter (see [HOOKS.md](HOOKS.md)).

#### Method 2: Typography Stylist Block (for complex typography)

1. Add a Typography Stylist block from the block inserter.
2. Choose the heading level (H1–H6, Paragraph, or Div) with “Change heading level” in the block toolbar. The button shows the current level.
3. Type your text in the block.
4. Set the typography for the whole block in the sidebar. The sidebar has panels for these settings:
   - Font family
   - Font weight (“Theme default” uses the weight that the theme gives the tag; a new block starts with it)
   - Font style
   - Font size (inherit, responsive (fluid), or fit to width)
   - Line height
   - Letter spacing
   - OpenType features
   - Accessibility (the screen reader class)
5. To style only part of the text, select it and click “Typography Stylist Features” in the block toolbar. The Quick Feature Toggles then change only the selected text.

The editor shows each change at once.

**Heading level of new blocks:** A new block from the block inserter starts with the heading level that you chose last. The editor does not keep Heading 1. Until you choose a level, a new block is Heading 2. The browser keeps the choice for the site.

**Remove all styling:** “Remove all styling” in the block toolbar shows the block as the theme shows its tag. It removes the text formats (such as bold and italic), the Typography Stylist features, the block settings, the paragraph style, the colors, the spacing, the text alignment, and the additional CSS class. The text stays, with its links, line breaks, footnotes, images, subscript, and superscript. Press Ctrl+Z (Cmd+Z on Mac) to undo. If “Clear Button Confirmation” is on in Settings → Typography Stylist → Options, a dialog asks first. “Reset Entire Block” in the sidebar does the same.

**Empty blocks:** When you convert an empty Paragraph or Heading block to a Typography Stylist block, the new block gets only the heading level. It does not get the paragraph style, the colors, or the CSS class of the empty block.

**Line breaks:** In a Typography Stylist block, Enter adds a line break and keeps you in the same block. Thus a headline with many lines has one set of typography settings. If you want Enter to start a new block (as in a core heading), turn off “Enter adds a line break inside the block” in Settings → Typography Stylist → Options. Shift+Enter always adds a line break. The setting does not change existing content.

In a core heading, Enter splits the heading. To join the two parts again, put the cursor at the start of the paragraph below the heading and press Backspace. WordPress joins the text with no line break. Then press Shift+Enter where you want the line break.

**Accessibility:**

- The block keeps the semantic HTML structure.
- Screen readers get a plain copy of the text.
- You can choose the class that hides the plain copy.
- The styled copy has `aria-hidden="true"`.
- The plain copy keeps the links and the language marks of the text.

### Recommended Fonts

The OpenType controls need fonts that contain OpenType features. Many script fonts and professional typefaces do.

**Examples of fonts with OpenType features:**

- Script fonts by Alejandro Paul (Sudtipos), such as Chocolate OT, Affair, and Gratitude Script (with Kathy Milici)
- Bookmania by Mark Simonson
- ITC Avant Garde
- Orpheus Pro

**Note:** Read the documentation or the specimen of the font to see which OpenType features it has. Feature support is different for each font.

### Example: Wedding Invitation Headline

```html
<!-- Before -->
<h1>Sarah & Michael</h1>

<!-- After (calt + ss02 + swsh on the first letter) -->
<h1><span class="typost-styled" data-features="calt,ss02,swsh" style="font-feature-settings: 'calt' 1, 'ss02' 1, 'swsh' 1">S</span>arah & Michael</h1>
```

## Technical Details

### File Structure

```
typography-stylist/
├── typography-stylist.php            # Main plugin file
├── includes/
│   ├── admin-page.php                # Settings page
│   ├── admin-export-tab.php          # Export & Import tab
│   ├── class-typost-export.php       # Export file, sections, import
│   ├── class-typost-export-fonts.php # Fonts in export files (descriptors, matching)
│   ├── class-typost-export-settings.php # Presets, options, Feature Visibility in export files
│   ├── class-typost-admin-options.php   # Options tab settings and their one sanitizer
│   ├── class-typost-font-sources.php # Font storage and font IDs
│   ├── class-typost-font-library-bridge.php  # WordPress Font Library integration
│   └── class-typost-font-metadata.php        # Font file metadata
├── assets/
│   ├── js/
│   │   ├── block-editor.js           # Inline editor
│   │   ├── admin-page.js             # Settings page
│   │   ├── admin-export.js           # Export & Import tab
│   │   └── ...                       # Shared editor modules
│   ├── css/
│   │   ├── block-editor.css          # Editor styles
│   │   ├── admin-page.css            # Settings page styles
│   │   └── frontend.css              # Front-end styles
│   └── images/icons/                 # Toolbar and block icons
├── blocks/typography-stylist/        # Typography Stylist block (source and build/)
├── glyphs-panel/                     # Bundled Glyphs Panel module
├── variable-fonts/                   # Bundled Variable Fonts module
├── paragraph-styles/                 # Bundled Paragraph Styles module
├── languages/                        # Translation files
├── readme.txt                        # WordPress.org readme
└── README.md                         # This file
```

### WordPress Integration

**Block editor**

- The inline editor uses `@wordpress/format-api`.
- It registers the format type `typost/features`.
- The block is `typost/block`.
- The interface uses React components from WordPress.

**REST API endpoints**

All endpoints are at `/wp-json/typost/v1/`. These are the main ones:

*Presets:*

- `GET /presets`: Get all presets.
- `POST /presets`: Save a new preset.
- `DELETE /presets/{id}`: Delete a preset.

*Uploaded fonts:*

- `GET /fonts`: Get the uploaded font kits.
- `POST /fonts`: Upload a font kit (multipart/form-data).
- `DELETE /fonts/{id}`: Delete a font kit and its files.
- `PATCH /fonts/{id}/fallback`: Update the fallback fonts.

*Adobe Fonts:*

- `GET /adobe-fonts`: Get the Adobe Fonts projects.
- `POST /adobe-fonts`: Add an Adobe Fonts project.
- `DELETE /adobe-fonts/{id}`: Delete an Adobe Fonts project.
- `PATCH /adobe-fonts/{id}/fallback`: Update the fallback fonts.

*Custom font definitions:*

- `GET /manual-fonts`: Get the custom font definitions.
- `POST /manual-fonts`: Add a custom font.
- `PATCH /manual-fonts/{id}`: Update a custom font.
- `DELETE /manual-fonts/{id}`: Delete a custom font.

*WordPress Font Library (WordPress 6.5+):*

- `POST /fonts/{id}/wp-library`: Register an uploaded font.
- `DELETE /fonts/{id}/wp-library`: Remove the registration.
- `POST /fonts/wp-library/bulk`: Register all unregistered uploaded fonts.
- `POST /wp-fonts/adopt`: Give a Library font a numeric font ID for the editor.

*Bundled modules:*

- `/variable-font-axes`: Axis definitions of variable fonts.
- `/paragraph-styles`: Paragraph styles.

Other endpoints serve the settings page (font order, font replacements, feature visibility, and options).

**Data storage**

- **Presets:** `wp_options` (`typost_presets`)
- **Uploaded fonts:** `wp_options` (`typost_custom_fonts`)
- **Adobe Fonts:** `wp_options` (`typost_adobe_fonts`)
- **Custom font definitions:** `wp_options` (`typost_manual_fonts`)
- **Adopted Font Library fonts:** `wp_options` (`typost_adopted_wp_fonts`)
- **Font replacements:** `wp_options` (`typost_font_replacements`)
- **Paragraph styles:** `wp_options` (`typost_paragraph_styles`)
- **Font files:** `wp-content/uploads/typography-stylist/fonts/`
- **Feature settings:** inline in the post content (data attributes and styles)

### CSS Implementation

The plugin applies features with the `font-feature-settings` CSS property:

```css
.typost-styled {
    font-feature-settings: "calt" 1, "ss02" 1, "swsh" 1;
}
```

### Browser Support

The plugin uses the CSS `font-feature-settings` property. These browsers support it:

- Chrome 48+
- Firefox 34+
- Safari 9.1+
- Edge 79+

The result also depends on the font. A feature shows only if the font file contains it.

## Frequently Asked Questions

### Do I need special fonts?

For the OpenType features, yes. The font must contain the features. Many script fonts and professional typefaces do. You can:

- Upload webfont kits from MyFonts, Fontspring, or other providers.
- Connect Adobe Fonts (Typekit) projects.
- Use any font that your theme loads with @font-face.

### Is this plugin accessible?

The plugin has these accessibility features:

**For the inline format:**

- A notice shows when you style part of a word. It has a button that converts the block to a Typography Stylist block.
- If the block cannot be converted (for example, in a locked pattern), the notice says why. If a conversion fails, the plugin applies the features directly.
- “Disable Word Boundary Warning” in Settings → Typography Stylist → Accessibility turns off the notice.

**For the Typography Stylist block:**

- Screen readers get a plain copy of the text, and the screen shows a styled copy.
- The styled copy has `aria-hidden="true"`.
- You can choose the screen reader class (`visually-hidden`, `sr-only`, `screen-reader-text`, or your own class). A new block uses `screen-reader-text`, which WordPress also hides.
- You can choose the HTML element (H1–H6, P, or DIV).

**Recommended use:**

- Use the inline format for whole words and phrases.
- Use the Typography Stylist block for complex or letter-by-letter typography.
- If you often style parts of words and know the effect on screen readers, turn off the word boundary warning in Settings → Typography Stylist → Accessibility.
- Test your content with a screen reader, such as NVDA (Windows) or VoiceOver (macOS).

### How does the Typography Stylist block keep text accessible?

The block writes two copies of your content:

```html
<div class="wp-block-typost">
  <!-- For screen readers: keeps the semantic heading structure -->
  <h2 class="screen-reader-text">Beautiful Typography</h2>

  <!-- For the screen -->
  <h2 class="typost-styled" aria-hidden="true">
    [Styled content with OpenType features]
  </h2>
</div>
```

Screen readers read the plain text in a semantic heading. Thus the document outline and heading navigation stay correct. Sighted readers see the styled copy.

If the text has a link, the page also has the link in the plain heading. Screen readers announce it there, and Tab stops on it one time. The styled copy of the link shows the focus. If you mark a part of the text with the Language format, the plain heading has that language too. The plugin adds this when WordPress shows the page, so the posts that you published before get it without a new save. When the plugin is not active, the links and the languages are only in the styled copy.

### Will my text show two times if I deactivate the plugin?

Not for blocks that you add in version 2.4.1 or later. A new Typography Stylist block hides its plain heading with the class `screen-reader-text`. This is also true for a block that you make with “Convert to Typography Stylist Block” or with a block transform. WordPress hides this class, also when the plugin is not active.

A block that you added before version 2.4.1 keeps its class, usually `visually-hidden`. Only the plugin hides `visually-hidden` and `sr-only`. When you deactivate the plugin, these blocks show their text two times. To prevent this, add this CSS to your site before you deactivate the plugin. In a block theme, use Appearance → Editor → Styles → Additional CSS. In a classic theme, use Appearance → Customize → Additional CSS.

```css
.wp-block-typost {
	position: relative;
}
.wp-block-typost .visually-hidden,
.wp-block-typost .sr-only,
.wp-block-typost > .custom {
	position: absolute;
	top: 0;
	left: 0;
	width: 100%;
	height: 100%;
	padding: 0;
	margin: 0;
	overflow: hidden;
	clip: rect(0, 0, 0, 0);
	clip-path: inset(50%);
	white-space: nowrap;
	border-width: 0;
	pointer-events: none;
}
```

If a block uses a custom class, make sure that your theme defines that class.

### How do I know if a font supports OpenType features?

Open the font in the Glyphs Panel. It lists the OpenType features of the font. You can also read the documentation or the specimen of the font. A feature that the font does not have has no effect on the text.

### Can I use this with Google Fonts?

Some Google Fonts have OpenType features. Read the specimen page of each font to see which ones. Most Google Fonts have fewer OpenType features than commercial fonts.

### What happens to uploaded fonts?

The plugin stores them in `wp-content/uploads/typography-stylist/fonts/`:

- An `.htaccess` file stops PHP from running in the directory. Apache reads this file. On nginx, add the same rule to the server configuration.
- Each kit has its own directory.
- The plugin changes the paths in the kit CSS to work with WordPress.

### Do Adobe Fonts load from my server or from Adobe?

Adobe Fonts load from Adobe’s servers. Make sure that your domain is authorized in your Adobe Fonts project settings.

### Can I delete uploaded fonts?

Yes. On the Custom Fonts tab, click the name of the font to open its settings, then click “Delete”. For an uploaded kit, this also removes the font files from your server. You can choose a replacement font for content that used the deleted font.

### Will this work with page builders?

The plugin is for the WordPress block editor. It works in a page builder only if the page builder uses block editor rich text.

### Does this slow down my site?

The front end gets CSS only, with no JavaScript. A font loads only on the pages that use it. Font file size is the main cost, as with any web font. The plugin JavaScript loads only in the block editor.

Exception: when you select “Show text first” for Adobe Fonts (Options tab, “Adobe Fonts Loading”), each Adobe Fonts link that does not wait has a one-line `onload` attribute. Then a page shows its text before the Adobe Fonts stylesheets load.

A page preloads the font files that it uses first (at most 3), and connects early to Adobe Fonts when it uses a project. You can turn this off in Settings → Typography Stylist → Options → Font Preloading.

## Changelog

### Version 2.4.2

- **Changed: the Glyphs Panel reads font files with opentype.js 2.0.2 (was 1.3.4).** The panel shows the same characters, glyph names, OpenType features and variable font axes as before.
- **Fixed: the Glyphs Panel stops reading a font file after 30 seconds.** The panel then says that the file may be very large or damaged, and the editor keeps working. Before, the panel read the same file again in the editor page, and the editor stopped responding for that time. A font that you open next gets its own 30 seconds.
- **Fixed: after an update, the browser loads the new Glyphs Panel scripts.** Before, it could keep an old copy of the font reader.
- Full details are in [changelog.txt](changelog.txt).

### Version 2.4.1

- **Fixed: a new Typography Stylist block shows its text one time when the plugin is deactivated.** A new block hides its copy for screen readers with the class `screen-reader-text`, which WordPress hides. Blocks that you added before keep their class. The FAQ gives the CSS that keeps them correct when you deactivate the plugin.
- **Fixed: Escape closes the inline editor and the Quick Feature Toggles** when focus is in the Font Family field or the Paragraph Style field. When the list of the field is open, the first Escape closes only the list.
- **Fixed: the inline editor no longer shows a deprecation warning in the browser console.**
- **Fixed: a font kit upload makes sure that the fonts folder has its .htaccess file**, and leaves out a file whose name has a server page extension, such as .php, before the font extension.
- **Fixed: search results, feeds and lists in random order no longer store a font detection answer.** The pages still load their fonts.
- **Changed for extension code:** the REST routes that add, change or delete a font replacement need the Manage options capability. The editor state that extensions read reports only valid font weights.
- Full details are in [changelog.txt](changelog.txt).

### Version 2.4.0

- **New: Boldguard.** On by default. Text that Typography Stylist styles shows the nearest real face of the font, not a fake bold or a fake italic. The weight controls tell you when a font has no face for the weight that you choose.
- **New in paragraph styles:** GREP styles and nested styles (WordPress 6.9 or later), hyphenation, indents and paragraph spacing, text color and outline, and a search field that finds a style while you type.
- **New: update a paragraph style from the editor**, and "Edit Style" in the Paragraph Style panels. A new option lets only administrators change paragraph styles.
- **New: "Detach Style" keeps the look of the style** on the block: its color, spacing and indents. On WordPress 7.0 or later it also keeps a positive first line indent on a core Paragraph or Typography Stylist block. A core Heading block and a hanging (negative) indent lose the first line indent, as before.
- **New on the Typography Stylist block:** "Remove all styling" in the block toolbar. The heading level button shows the current level with a swash icon, and a new block starts with the level that you chose last. A new block starts at the font weight of the theme ("Theme default"). Line indent (WordPress 7.0 or later). The block keeps the settings that you change on top of its paragraph style.
- **New: font preloading.** A page preloads the font files that it uses first: one file for each font whose weights are all in one file, at most 3 files. A page that uses Adobe Fonts connects to Adobe Fonts early. You can turn this off on the Options tab.
- **New: "Adobe Fonts loading" option.** "Show text first" shows a page before its Adobe Fonts stylesheets load.
- **New: "Detect from font file"** in the Feature Visibility settings of an uploaded font.
- **Changed: the plugin needs WordPress 6.2 or later.**
- **Changed: "Reset Entire Block" removes more than before.** It now does the same as "Remove all styling".
- **Changed: bold, italic and the inline editor's settings win over a paragraph style** on the same text.
- **Changed: a published page prints the font variables only for the fonts that it uses.**
- **Changed: the "Most used" count of the Typography Stylist block starts again one time.**
- **Changed for extension code:** the REST routes for uploaded fonts need the Manage options capability, as the Custom Fonts tab does. A Typography Stylist block now has an active block variation.
- **Fixed:** the slider Reset and "Clear" in the Quick Feature Toggles now remove a value from the selected text only. In Firefox, focus stays on the heading level button after a keyboard pick. Also fixed: fit to width text, "Convert to Typography Stylist Block", fonts in the template parts, synced patterns and query loops of a block theme, the object cache, and screen reader names of the block sidebar controls, with many other fixes.
- Tested with WordPress 7.2.
- Full details are in changelog.txt.

### Version 2.3.6

- **Fixed: NVDA said each settings tab twice.** With NVDA in Firefox, each arrow key on the tabs at Settings → Typography Stylist announced the tab two times. Each tab is now announced one time. The arrow keys, Home and End work as before (#349).

### Version 2.3.5

- **New: Export & Import.** Settings → Typography Stylist → Export & Import moves paragraph styles, presets, the settings on the Options and Accessibility tabs, and the Feature Visibility and variable font axes of each font to another site. The file names each font by its family, and import matches it to a font on the other site. You see every font, style, preset, and option before anything is saved, and you choose what to do with each conflict. Imported styles get new IDs and keep their "Based on" links.
- **New: Case for selected text** in the Quick Feature Toggles of the Typography Stylist block. For example, a headline in Title Case can have its first word in All Small Caps.
- **New: alignment, word spacing, and line breaking in paragraph styles.** Set them in the Edit form on the Paragraph Styles tab. "Balance lines" gives a short heading lines of similar length, and "Avoid short last lines" keeps a single word off the last line of body text.
- **New: a Glyph size control in the Glyphs panel**, so similar alternates are easier to tell apart. The panel keeps the size in your browser.
- **New for theme developers: a plain typography switch.** The `typost-plain` class removes First Letter Hangs and resets the plugin's OpenType features in an element, for example from a "Simplify typography" toggle in a reader panel. See [HOOKS.md](HOOKS.md#plain-typography-switch).
- **Changed: the Glyphs and Paragraph Styles toolbar buttons are on by default.** The update turns both buttons on one time. If you do not want a button, turn it off in Options again. It then stays off.
- **Improved: the Paragraph Styles tab shows the rem value of a style that writes rem**, for example "20px (1.25rem)".
- **Fixed: the settings page scrolled sideways in a narrow window.**
- **Fixed: the font list on the settings page could show old values after two quick font actions.**
- Full details are in changelog.txt.

### Version 2.3.4

- **New: edit every setting of a paragraph style on the Paragraph Styles tab.** Edit on a style card opens a form with the font, weight, font style, size, letter spacing, line height, First Letter Hang, case, OpenType features, and variable font axes. Save changes the style on every post that uses it.
- **New: a paragraph style can be based on another style**. The style uses the values of the other style for each setting that it does not set itself, and follows later changes to that style. "Reset to Base" removes the settings of the style itself, and tells you when the Edit form has changes that are not saved.
- **Fixed: with text selected, the Paragraph Style panel in the Quick Feature Toggles applied a style to the whole Typography Stylist block.** It now works on the selected text only, and "Detach Style" on selected text keeps the look of the style.
- **Fixed: fonts that the plugin registered in the WordPress Font Library had no family name in the Library.** When an administrator opens the dashboard after the update, the plugin repairs these fonts one time.
- **Fixed: on the settings page, some messages showed HTML codes instead of apostrophes and quotation marks, and some parts used the site language instead of your profile language.**
- **Improved: the Edit and Delete buttons on each Paragraph Styles card include the name of the style for screen readers.**
- **Before you go back to an earlier version,** choose "None" in "Based on" for each style that is based on another style. Earlier versions show such a style with only its own settings.
- Full details are in changelog.txt.

### Version 2.3.3

- **New: a Case setting** in the Typography Stylist block, in the inline format panel, and in paragraph styles. Choose All Caps, Lowercase, Title Case, Small Caps, All Small Caps, or Normal to remove a case the theme sets. The text keeps the case you typed. Only the look changes.
- **New: paragraph styles on whole core Paragraph and Heading blocks.** Use the Paragraph Style panel in the block sidebar, or the Paragraph Styles toolbar button with no text selected. The block's own sidebar settings override the style, and the theme's block styles (such as "Outline") keep working.
- **Fixed: Authors and Contributors lost OpenType features, variable font axes, and small caps when they saved a post.** On WordPress 7.0.1 and later, all of them are kept. On earlier versions, only small caps are kept.
- **Fixed: paragraph styles used the font and weight of the theme as if you had set them.** A style showed "(modified)" at once, and "Detach Style" and "Save Current Settings as Style" stored the font of the theme. "Detach Style" in the inline format panel now also keeps the weight of the style.
- **Fixed: italic text lost its italic** in the inline format panel after the post was reloaded.
- **Fixed: a toolbar button in the inline format, such as Glyphs or Paragraph Styles, read the settings that the format panel last showed**, not the settings of the selected text.
- Full details are in changelog.txt.

### Version 2.3.2

- **Improved: new font sizes follow the default font size of the reader.** New blocks, new inline sizes and new paragraph styles write their sizes in rem. You still enter sizes in px. Content saved before keeps px and looks the same.
- **Improved: new font sizes grow with browser zoom.** At 500% zoom, a new responsive size is at least two times its size at 100%. A note under the size sliders tells you when a size grows more slowly than set. New fit-to-width lines of two or more words also grow and wrap when a reader zooms in.
- **New: Options setting to write new font sizes in px.** Use it when the theme changes the root font size. With this setting on, new sizes do not grow with browser zoom.
- **New: First Letter Hang in the Typography Stylist block.** A swash capital can hang into the margin, while the main shape of the letter aligns with the text edge. A paragraph style keeps the value.
- **Removed: the "Inline Format: Add aria-label Attributes" setting.** NVDA ignores the label, and the label made NVDA read a styled part of a word in pieces.
- **Improved: all plugin REST API write requests share one limit** of 50 a minute for each user. Before, most write routes had no limit.
- **Fixed: fit-to-width blocks.** A block with no font of its own was too wide for its column. A block in a theme that makes the content area only as wide as its content had a width of 0.
- **Fixed: a fixed inline font size showed at the size of the sliders**, for example 64 from a paragraph style showed at 32px. The font size menu now shows "Fixed" and the size.
- **Fixed: presets, glyphs and the settings page.** A preset that names a font now applies that font. A glyph from the Glyphs panel gets the weight of the text around it. About 250 strings that had no French or Spanish translation are translated.
- Full details are in changelog.txt.

### Version 2.3.1

- **NEW: the Paragraph Styles tab shows a preview of each style.** Each card shows sample text in the style's own font, weight, spacing and OpenType features, and says when a style's font was deleted and replaced.
- **Improved: the settings page loads only the fonts it shows.** Fonts load only for the open tab, and on the Custom Fonts tab only when a card comes into view. On a test site with 148 fonts, the Custom Fonts tab went from 133 font downloads to 12, and the page HTML from 5.97 MB to 1.84 MB.
- **Improved: the block editor loads only the Adobe Fonts kits that the post uses.** Another kit loads when you use or preview its font. On a test site with 77 kits, opening a post went from 154 kit requests to 9.
- **Improved: a single post or page prints CSS only for the paragraph styles it uses.** Archive pages, the blog page and search results still print every style, so posts that a "load more" button adds keep their styles. The block editor still gets every style.
- **Fixed: translations did not load on WordPress 5.8 to 6.4**, and French used the plural form for zero.
- **Fixed: a fixed font size showed in the editor but not on the page.** The Typography Stylist block now saves the size. For a block saved before this fix, edit any block in the post and save the post.
- **Fixed: the weight checkboxes came back for variable fonts** after you saved, added or deleted a font, and **the settings page printed its data two times.**
- **Developers:** the new `typost_force_enqueue_paragraph_style_ids` filter prints the CSS and loads the fonts of the styles you name on every page. See HOOKS.md.
- Full details are in changelog.txt.

### Version 2.3.0

- **NEW: Paragraph Styles are built in.** Save the current typography as a named style and apply it anywhere. Styled text renders through a shared CSS class, so "Update Style" changes every use at once. Fit-to-width blocks save as styles too.
- **NEW: a visual style browser.** "Browse styles…" in the inline editor (and an optional block toolbar button) shows every style rendered in its own typeface, with your selected words as the sample. Search, group by font family, size mode or recently used, and move through the list with the keyboard.
- **NEW: optional Glyphs and Paragraph Styles buttons in the block toolbar, and a choice of what Enter does in a Typography Stylist block.** All three settings are in Options. The toolbar buttons are off by default, and Enter keeps its line-break behavior until you change it.
- **Improved: the settings page updates in place.** Uploading, adding, editing, deleting and registering fonts, and every settings form, no longer reload the page. Buttons keep keyboard focus while a request runs.
- **Improved: the font menus are searchable.** Type any part of a font name to narrow the list, in the sidebar, the Quick Feature Toggles and the inline editor.
- **Improved: screen-reader and keyboard use of the editor panels.** Dialog names are read first, every control is named, the panels have fewer Tab stops, focus stays inside an open panel, and contrast meets WCAG AA.
- **Fixed: styled text kept the wrong weight or font.** A feature toggle no longer makes a bold heading light; text styled only by the theme keeps its weight; a Font Library font that is installed but not activated now prints its @font-face; a font installed in the Library appears in the pickers on the next editor load.
- **Fixed: conversion, nesting and sizing in the editors.** "Convert to Typography Stylist Block" keeps the selection's styling on the selection only; the block reports when styling cannot nest deeper; the inline editor warns when responsive sizes are out of order; "Responsive (fluid)" applies at once in the Quick Feature Toggles.
- **Fixed: the Glyphs Panel** swapped or duplicated the wrong glyph, opened on the wrong font for theme-styled text, and refused `U+XXXX` input.
- **Fixed: paragraph styles** dropped italic, went stale after in-session saves, lost to theme heading CSS, and did not load fonts for class-only content.
- Full details are in changelog.txt.

### Version 2.2.3

- **NEW: Relative size and vertical shift for selected text in Fit-to-width blocks.** Select part of a fitted line and scale it relative to the line's fitted size or nudge it up and down; the line still fills the block width at every screen size, with no frontend JavaScript. The two sliders appear in the Quick Feature Toggles when the block uses Fit to width sizing.

### Version 2.2.2

- **NEW: Fit-to-width sizing.** A third font-size mode on the Typography Stylist block: each line is sized so its text spans the full block width. Editing is WYSIWYG, the frontend uses CSS container queries with an optional maximum-size cap and a responsive fallback. Existing blocks are untouched.
- **Fixed: variable-font axis sliders in the Quick Feature Toggles change only the selected text**, and an axis change no longer leaks into other blocks.
- **Fixed: fonts registered in the WP Font Library keep their webfont on the frontend.** The plugin prints its own @font-face whenever WordPress does not.

### Version 2.2.1

- **Fixed: fonts uploaded together in one ZIP no longer share each other's variable-font axes.** Every font family extracted from a kit points at the same kit directory, and axis detection scanned that whole directory — so each family was assigned the axes of whichever font file happened to parse first. A ZIP containing EB Garamond (weight axis only) and Fraunces (optical size, SOFT, WONK, weight) gave Fraunces a lone weight slider and hid its custom axes, and gave non-variable fonts in the same ZIP a phantom weight slider in place of their real weight dropdown. Detection is now scoped to the font files each family's own `@font-face` rules reference, with the resolved path confined to the kit directory (kit CSS arrives inside an uploaded ZIP, so it is untrusted input). Fonts uploaded on their own were never affected.
- **Improved: "Detect Axes from Font File" repairs fonts in place.** It now falls back to a server-side re-read when the browser parsing pipeline is unavailable, so it works either way — use it on any font whose axes were mis-detected before this fix. It states up front that it replaces every axis row and discards hand-set axis names, ranges, and defaults, and asks for confirmation before overwriting axes that are already defined. Detecting axes for the first time is still a single click, and nothing is stored until you save.
- **Changed: variable-font axis sliders now sit directly beneath the weight control** in the inline editor and the Quick Feature Toggles, matching the block sidebar. Font Style previously came between them, separating the axis sliders from the weight they extend.

### Version 2.2.0

- **New: Font Style (visual italic) controls** on all three editing surfaces — block-level, Quick Feature Toggles, and the inline editor. Deliberately style-only: it selects the font's italic face without adding emphasis semantics; the editor's own Italic button remains the way to emphasize text for screen readers.
- **Italic-aware previews and Glyphs Panel** — feature previews render with the italic face when the selection is italic, and the Glyphs Panel loads the face variant actually rendering at your selection (no toggle; the selection decides). Italic-only glyph sets like EB Garamond's swash italic capitals are finally browsable.
- **Glyphs Panel opens to your selection** — a selected letter pre-fills the alternates view; short combinations ("Th") show their exact ligature alternates.
- **Fixed: converting a styled heading or paragraph to a Typography Stylist block no longer destroys inline styling.** The convert button rebuilt the block from plain text whenever the selection crossed styled-span boundaries — exactly the selections that surface the convert option — wiping per-letter glyph alternates, swashes, fonts, and weights.
- **A large editor-robustness batch**: Quick Feature Toggle changes always land on the selected text; mixed-selection edits change only the setting you touched; glyph alternates survive font and feature changes; variable-font axis sliders no longer alter untouched axes (and the QFT weight slider works); font changes clear stale axis values; multi-span font changes actually take effect; quote-bearing attribute values survive span splits; the span-nesting limit is enforced everywhere.
- Full details for every fix are in [changelog.txt](changelog.txt).

### Version 2.1.2

- **New: automatic font-weight detection.** Newly uploaded font kits and newly added Adobe Fonts get their "Available Font Weights" checkboxes pre-set to only the weights the font actually ships, instead of all nine weights enabled by default. Uploaded kits derive the weights from their parsed (or generated) @font-face rules; Adobe Fonts from the kit stylesheet, fetched server-side at add time and matched per family; WordPress Font Library fonts adopted from the editor picker derive theirs from the family's font-face declarations. Variable fonts covering the full 100–900 range keep all weights enabled (the weight slider replaces the dropdown anyway). Detection only narrows when confident — a failed stylesheet fetch or unreadable kit leaves all weights enabled — and the checkboxes remain fully editable.
- **New: one-click "Auto-detect weights for existing fonts"** on the Custom Fonts tab. Shown only when fonts predate weight detection and were never manually configured (their entries lack the `available_weights` key); processes uploaded and Adobe fonts in one pass (one stylesheet fetch per Adobe kit) and disappears once every font is covered. Fonts whose stylesheet can't be fetched stay eligible for retry; manual font definitions are skipped — there is no font file to read.
- **Fixed: Glyphs Panel support for variable fonts from font-only ZIPs.** The generated `format('truetype-variations')` hint was not recognized by the panel's file picker; variable-font format hints now normalize to their base format.

### Version 2.1.1

- **Packaging: re-release of the 2.1.0 feature set under a fresh version number.** The 2.1.0 tag's downloadable ZIP on WordPress.org was cached against stale contents and never delivered the new files (Variable Fonts core integration, font metadata/sources modules, WordPress Font Library integration); 2.1.1 ships them correctly. All 2.1.0 changes below are included.

### Version 2.1.0

**Font kit uploads**

- **Fixed: deleting an uploaded font now unregisters it from the WordPress Font Library.** Previously `delete_font_endpoint` removed the plugin entry and font files but left the plugin-created `wp_font_family` post behind — WordPress kept printing @font-face rules pointing at deleted files, and the orphaned Library row made the font look like it survived the delete. The removal is ownership-guarded (`_typost_font_id` meta), so user-created Library families are never touched.
- **Fixed: no more double listing of registered fonts on the Custom Fonts tab.** Fonts the plugin registered in the Font Library appeared twice — as their uploaded card (with the "In WP Library" badge) and again as a read-only "WP Library" row. The Library rows now exclude plugin-registered families via a new `get_wp_font_library_fonts_for_display()` bridge method; validity checks and the editor picker (which already deduped client-side via `pluginRegisteredSlugs`) are unchanged, and orphaned registrations stay visible so they can be cleaned up.
- **Removed: the "Font Kit Name" field from the upload form.** The name was required, auto-filled from the ZIP filename, stored as `kit_name` — and never displayed anywhere (font cards show family names read from the kit). Mirrors the Adobe "Project Name" removal: the REST `name` param is now optional and defaults to the ZIP filename, and `kit_name` is still stored on entries for back-compat.
- **New: font-only ZIPs (no CSS) are now accepted.** Uploading a ZIP that contains just font files — e.g. a Google Fonts download like `SpaceGrotesk[wght].ttf` — no longer fails with "No CSS file found in the font kit". The plugin reads each font's binary metadata (`name`, `OS/2`, `head`, and `fvar` tables, for TTF/OTF and WOFF) and generates the @font-face stylesheet automatically: correct family names, weights, italics, `font-display: swap`, and for variable fonts a `font-weight: min max` range with the matching `format('…-variations')`. Generated kits flow through the existing pipeline unchanged, including variable-font axis auto-detection, the Variable card badge, and the editor weight slider. WOFF2 metadata cannot be read server-side (no Brotli in PHP), so WOFF2-only ZIPs fall back to Google Fonts filename conventions and the upload response carries a "review the generated CSS" warning shown in the admin. Kits whose CSS files contain no @font-face rules (e.g. only a specimen/demo stylesheet) get the same fallback.

**WordPress Font Library integration (WP 6.5+)**

- **Register uploaded fonts in the WordPress Font Library** (Appearance → Fonts in WordPress 7.1; the Site Editor's Styles → Typography in earlier versions). New uploads register automatically (toggle in Options); existing fonts register per font or in bulk from the Custom Fonts tab — opt-in and fully reversible. Registered fonts keep their numeric IDs: `--font-N` variables alias to `--wp--preset--font-family--{slug}` presets with a literal fallback, so existing content and extension integrations keep rendering forever. The font files stay in the plugin's upload directory, and the Library references them. Adobe Fonts and custom definitions stay plugin-managed by design.
- **Library fonts in the editor pickers** - both editors now offer WordPress Font Library fonts in a dedicated group; picking one adopts it with a numeric font ID, leaving the save format and extensions unchanged.
- **Variable font support** - automatic axis detection on upload, per-font axis configuration, and axis sliders in both editors.
- **`typost_force_enqueue_font_ids` filter** for theme-driven font loading, `waitUntil()` on `typost:font-saved`, a font-CSS cache-key fix, and `animationConfigId`/`data-animation-id` integration points for the upcoming Animations extension.

**Editor and Glyphs Panel fixes**

- **Fixed: fonts not rendering in the iframed editor canvas.** The `--font-N` CSS variables now load inside the block editor canvas iframe (WP 6.3+) even when no uploaded webfont kits exist. Previously the variables were only attached alongside uploaded-kit `@font-face` CSS, so sites using only Adobe Fonts, custom font definitions, or Font Library fonts saw the system font in the editor while the frontend rendered correctly.
- **Fixed: Glyphs Panel vendor libraries missing from git deploys.** `glyphs-panel/assets/js/vendor/` (opentype.js, wawoff2 — both MIT, bundled unmodified) was accidentally excluded from the repository by an unanchored `vendor/` ignore meant for Composer, breaking the Glyphs Panel on git-based deploys with a misleading "font could not be read" error. The libraries are now committed, the ignore is anchored to `/vendor/`, and `npm run package` fails hard if they are ever missing. Release ZIPs built from a complete tree were never affected.
- **Improved: honest Glyphs Panel error reporting.** Vendor-library load failures and WOFF2 decompression failures now surface as their own error messages (with technical detail) instead of the generic "font could not be read", a server-side precheck flags missing vendor files up front (editor data + a notice on the Glyphs settings tab), and every error state offers a "Try again" button that resets failed loader state and retries without a page reload. Worker-internal vendor failures now also fall back to main-thread parsing instead of being reported as font defects.
- **Fixed: `npm run package` now ships the bundled Variable Fonts module.** The packaging script did not copy `variable-fonts/`, which core loads unconditionally — a ZIP built from it would have fataled on activation. The module is now packaged like the Glyphs Panel, with a preflight check for both bundled modules' main files.

**Variable Fonts improvements**

- **New: "Detect Axes from Font File" button.** Each font's Variable Font settings can now read the axis definitions (tag, name, min/max/default) straight from the font binary in the browser — reusing the Glyphs Panel's metadata-only parsing pipeline — instead of typing them by hand. Works for uploaded kits, Adobe Fonts, and custom font definitions, including WOFF2 files that server-side upload-time detection can't parse. Detected axes fill the form for review; nothing is stored until you save.
- **Improved: weight dropdown suppressed for wght-less variable fonts.** Variable fonts without a weight (`wght`) axis no longer show the standard Font Weight dropdown in the inline editor, Quick Feature Toggles, or the block sidebar — the variable axis sliders take its place. The per-font "Hide weight selection" admin setting now reaches the editors (previously it only affected the admin form's weight checkboxes).
- **Fixed: "Variable Font Axes" section padding in the inline editor pop-up** now matches the other sections' left/right inset.
- **Developer:** the `typost_weight_control` JS filter recognizes a new `'hidden'` return value (suppress the weight control entirely, no wrapper rendered — works even for the sidebar's PanelBody), and the `typost_qft_after_font_controls` hook state now includes `inlineFontFamilyAtSelection`. See HOOKS.md.
- **Added: automatic variable-font detection on add.** When fonts are added — a webfont kit ZIP upload or an Adobe Fonts kit — the Variable Fonts module now runs its metadata-only fvar detection on each new entry in the browser (the same pipeline as the Detect Axes button), saves axes where found, and marks those fonts variable before the page reloads. Each family in a kit is checked individually, so mixed variable/static kits work correctly, and the client-side pipeline covers woff2 (which the server-side upload parser skips). A notice reports how many of the new fonts were detected as variable. Built on a new `typost:fonts-added` jQuery admin event (documented in HOOKS.md) that carries the new entries and a `waitUntil()` collector — core holds its reload (15 s cap) until listeners finish.
- **Fixed: inconsistent weight control for wght fonts with "Hide weight selection" unchecked.** `resolveWeightControlType()` previously returned `'variable'` whenever a wght axis existed, so the slider appeared on open — but editor state churn during edits re-evaluated the filter and flipped it to the dropdown. The `hideWeights` flag now gates everything: checked → wght slider (or fully hidden without a wght axis); unchecked (explicit admin choice, or missing flag data) → the standard weight dropdown, consistently, with non-wght axes still rendering in their own panel.
- **Changed: variable fonts hide the discrete weight UI by default.** "Hide weight selection" now auto-checks for every variable font (admin checkbox, weight checkboxes visibility, and the server-resolved `hideWeights` flag the editor receives). Rationale: with a wght axis the slider replaces the weight dropdown; without one the weight is fixed by the binary — the discrete weight controls are redundant in both cases. An explicit admin toggle always wins over the auto rule. Previously the auto rule was inverted (hide only when *no* wght axis existed).
- **Changed: module version constants bumped** — Variable Fonts 1.2.1, Glyphs Panel 1.1.2 — so browsers cache-bust the updated module scripts (these ship unminified; the constants are their only cache-buster).
- **Changed: Variable Fonts admin tab replaced by a card badge.** The read-only overview tab (a font → axes table duplicating information available on each card) is gone; `variable-fonts/includes/admin-tab.php` was deleted. Variable fonts now get a "Variable" pill next to their source badge on the Custom Fonts tab, with the configured axis tags in the tooltip. Built on a new core `typost_font_card_badges` PHP filter (documented in HOOKS.md) that any extension can use to append card badges — the VF module hooks it exactly as an external extension would.
- **Accessibility: settings-page audit fixes.** (1) The Variable Fonts axis Tag/Name inputs gained `aria-label`s (they were placeholder-only — 10 WAVE "missing form label" errors). (2) Full contrast audit of the admin color-scheme system, verified programmatically per scheme: Alice Blue's `--typost-color-primary` (#4a90c4 → #2a689e) and `--typost-text-muted` (#5a7a94 → #44647c) now hold ≥4.5:1 on every panel tint, including white badge text on primary; Dark's `--typost-text-on-primary` became #0f1729 (white on #6db3e8 was 2.27:1) and its danger red lightened to #f58080; High Contrast's danger darkened to #b00000; the derived Admin Colors scheme now runs its WP-palette colors through a new `darken_to_contrast()` helper until they meet 4.5:1 vs white. Alice Blue also gained secondary-button overrides (WP's default #007cba button text fell below 4.5:1 on tinted panels). (3) Heading hierarchy: font cards h4 → h3 (h2 → h4 skip). (4) WP Library card titles render in their own font-family with `wp_print_font_faces()` printed on the tab (progressive enhancement — theme.json-only families without registered files fall back to the name in the stack), and `.typost-wpl-family` gained right margin plus scheme-variable colors.
- **Changed: QFT popover tips notice unified with the inline modal's.** The Quick Feature Toggles notice now renders the same two msgids as the inline modal (single source in the translation catalog) and is dismissible via the same `typography_stylist_hide_modal_tips` localStorage key — dismissing either notice hides both, persisted per browser. Previously it showed only the drag tip, with a stale untranslated msgid, and could not be dismissed.
- **Changed: info-icon tooltips converted to plain help text (and audited).** The `InfoTip` component (edit.js) and `renderInfoTip()` (block-editor.js) are gone, along with the now-unused `Tooltip` imports. Per tip: the Font Family "fonts only load on pages where they are used" claim was **removed as inaccurate** — it holds for plugin-managed fonts but not WP Font Library-registered ones, which WordPress prints site-wide; the Font Size clamp() explanation moved to the SelectControl `help` prop, shown only when Responsive mode is active; the OpenType features overview became a plain paragraph above the existing block-level note in the features panel.
- **Removed: the Adobe Fonts "Project Name" field.** Since Adobe kits create one plugin entry per family (named by the family), the project name was stored as `kit_name` but never displayed — the field (and its required validation) was vestigial. The REST endpoint still accepts an optional `name` and defaults to "Adobe Fonts {kit_id}", so nothing breaks for API callers. The dead `$kit_label` assignment in the admin page went with it.
- **Fixed: inline-popover Glyphs button alignment.** The button (injected at the bare `typost_inline_before_features` hook point) sat flush against the popover edge; it now carries the same horizontal inset as the native sections.
- **Changed: inline popover Tips consolidated into the top notice.** The collapsible four-item Tips list at the bottom is gone. The top notice now shows the drag-to-reposition tip first, then "Changes apply instantly, press Ctrl+Z (Cmd+Z on Mac) to undo." (there is no Apply button, so live preview + undo is worth surfacing). The notice is dismissible; dismissal persists per browser via `localStorage` (`typography_stylist_hide_modal_tips`), mirroring the sessionStorage pattern used for the clear-confirmation warning. The other removed tips duplicated InfoTips and admin help content. Both tip strings gained pot/po entries (the drag tip was previously untranslatable).
- **Fixed: multi-font kits could lose the first font's detected axes.** The auto-detect sweep saves each family's axes via `POST /typost/v1/variable-font-axes/{id}`, whose handler does a read-modify-write on the shared `typost_variable_font_axes` (and flags) options. With several families detected near-simultaneously, the concurrent saves raced and the earliest write was clobbered by later requests that had read the option before it landed — reliably losing the first family in a three-font kit. `saveAxesRequest()` in the Variable Fonts admin JS now funnels all saves through a single promise chain so they execute sequentially.
- **Fixed: Adobe multi-family kits resolved the wrong font file.** The Glyphs Panel font loader matched Adobe faces against the legacy `font_families` array only; modern per-family entries store `font_family` (singular), so detection and glyph loading in a multi-family kit always grabbed the first face in the kit CSS. The loader now honors both shapes.
- **Improved: custom-axis quick-select buttons.** For custom variable-font axes, quick buttons were generated as offsets of the axis minimum (a 1–1000 axis produced 1, 101, 201… plus the default spliced in, yielding near-duplicates like 400/401 and 12 buttons wrapping to two rows). Stops now snap to round 1–2–5 multiples, skip values that crowd the min/max/default, and cap at 7 buttons so the row doesn't wrap — a 1–1000 axis with default 400 now yields 1, 200, 400, 600, 800, 1000. Registered axes (wght, wdth, opsz, slnt, ital) keep their standard typographic stops.
- **Fixed: stale extension panels on font switch.** Hook containers for the font-dependent hook points (`typost_weight_control`, `typost_inline_after_font_controls`, `typost_qft_after_font_controls`, `typost_inspector_after_font_weight`) previously fired their action only once per editor session, so extension UI (e.g. Variable Font axis sliders) kept showing the previous font's controls after a font change — or never appeared when switching from a static to a variable font. These containers are now keyed to the active font and remount with fresh state whenever it changes. Documented in HOOKS.md under "Container lifecycle".

### Version 2.0.0

**Flagship feature: the Glyphs Panel (built into core)**

A full-font glyph browser, now bundled into the core plugin (previously a separate add-on):

- **Browse & search every glyph** - Explore every character and OpenType feature in a font. Search by character, `U+` codepoint, or glyph name; filter by Unicode block, stylistic set, or OpenType feature; view all alternates for a single character.
- **Insert anywhere** - Click or press Enter to insert any glyph (including indexed feature alternates) into your content. Available as a "Glyphs…" button in the inline rich-text toolbar, in the Typography Stylist block's Quick Feature Toggles, and as a dedicated **Glyphs** admin tab (browse + copy to clipboard). Closing the panel returns you to the editor popover you launched it from.
- **Accessible by design (ATAG-conscious)** - The glyph grid is a fully keyboard-navigable ARIA grid (arrow keys, Home/End, Page Up/Down, Enter/Space to insert) with row/column semantics. Insertions, copies, and result counts are announced to screen readers. Inserted glyphs use the real Unicode character plus CSS `font-feature-settings`, so assistive technology always reads the underlying text.
- **Broad font support, privacy-first** - Works with uploaded webfont kits, Adobe Fonts, custom font definitions, and WordPress Font Library fonts. Font files are parsed in your browser, on demand, for metadata only — no glyph outlines are ever extracted or stored, and nothing font-derived is written to your server. Parsing runs in a Web Worker with IndexedDB caching.

**Inline editor: live preview overhaul**

The inline text editor (richtext toolbar) reaches feature parity with the Typography Stylist block by implementing live preview and removing the Apply button paradigm.

- **Removed: Apply button** - All controls now apply changes immediately as you adjust them.
- **Removed: "Apply Anyway" and "Discard Changes" buttons** - These word-boundary-warning actions are obsolete; the warning no longer blocks editing.
- **Removed: Internal Undo system** - The in-modal "Undo" button is gone; use native WordPress undo (Ctrl+Z), which now records each debounced change as its own step. The internal `changeHistory` state machine is removed.
- **Removed: Redundant preview panel** - The separate preview panel with device toggles is removed; live preview on the actual selected text makes it unnecessary (per-feature checkbox previews remain).
- **Live preview with smart debouncing** - OpenType features apply instantly; letter-spacing/line-height sliders at 400ms; font-family/weight dropdowns at 300ms; responsive font-size (3 sliders) at 600ms.
- **Non-blocking accessibility warning** - Word boundary warnings are persistent, non-blocking notices at the top of the modal instead of blocking popups.

**Other 2.0 highlights**

- **Extensibility hook system** - Comprehensive PHP and JavaScript hooks (`window.typostHooks`, admin-tab registration, REST route hooks) enabling third-party extensions.
- **Unified font management** - All font sources (uploaded, Adobe, custom, WP Font Library) in one drag-to-reorder list, with per-font OpenType feature visibility (detected from the font files for uploaded fonts).

See [readme.txt](readme.txt) for the complete 2.0.0 changelog.

### Version 1.2.2

**Apply Anyway & Smart Conversion Detection:**
- **Added: Re-introduced "Apply Anyway" button** - The word boundary accessibility warning when applying features to partial words in core blocks now offers an "Apply Anyway" option, giving users the choice to proceed despite potential screen reader fragmentation.
- **Added: Smart conversion detection** - The "Convert to Typography Stylist Block" button is automatically hidden when conversion is not possible (e.g., the block is inside a locked pattern). The warning message adjusts to reflect the available options.
- **Added: Safety fallback** - If block conversion fails despite the pre-check, features are applied directly with a snackbar notice informing the user.
- **Added: "Disable Word Boundary Warning" option** - New setting in Settings → Typography Stylist → Accessibility that skips the partial word warning entirely for users who frequently style partial words and understand the implications.
- **Added: "Manage this setting" deep-link** - The warning message includes a link to the admin accessibility settings page that auto-switches to the Accessibility tab and highlights the relevant setting with a fade animation.

**Bug Fix:**
- **Fixed: Nonce mismatch in admin settings forms** - The Accessibility and Options settings forms used mismatched nonce names between `wp_nonce_field()` and `check_admin_referer()`, causing "The link you followed has expired" errors when saving settings.

### Version 1.2.1

**New Feature: Per-Font Weight Restrictions:**
- **Added: Per-font weight configuration** - Configure which font weights are available for each font in the admin panel (Settings → Typography Stylist → Custom Fonts). All weights are enabled by default for variable font compatibility. Uncheck weights a font doesn't include to prevent users from selecting unavailable weights.
- **Added: Single-weight auto-apply** - When a font has only one available weight, the weight selector is hidden and the weight is automatically applied.
- **Added: Weight validation on font change** - Switching fonts automatically adjusts the weight to the closest available option if the current weight isn't supported by the new font.
- **Changed: "Edit Fallbacks" renamed to "Edit Settings"** - Admin font management buttons now reflect the expanded functionality (fallbacks + weight configuration).

**Bug Fixes:**
- **Fixed: CSS variable trailing comma broke font loading** - Fonts without fallbacks produced invalid CSS variables (e.g. `--font-20: "EsmeraldaPro", ;` with a trailing comma), causing browsers to silently reject the `font-family` declaration on both frontend and block editor. Changed `isset()` to `!empty()` for fallback string checks.
- **Fixed: Screen reader text missing spaces at line breaks** - When using Shift+Enter in Typography Stylist blocks, the visually-hidden screen reader text concatenated words without a space (e.g. "MILANOCORTINA" instead of "MILANO CORTINA"). Line breaks are now replaced with spaces in the accessible text output.
- **Fixed: Inline editor modal lost font selection on close/reopen** - Selecting a font family, closing the modal without applying, then reopening and clicking Apply would silently fail. The root cause was `selectedFontId` not being reset in `togglePopover()`, leaving stale state that caused `applyFeatures()` to enter the `removeFormat` branch instead of `applyFormat`.
- **Fixed: Missing `data-lineheight` in format type registration** - Line-height values were silently dropped when reading back existing formatted content because the attribute wasn't registered with WordPress's `registerFormatType`.

**UX Improvement:**
- **Improved: Convert-to-block link in apply notice** - The "Click Apply below the preview to confirm changes" notice now includes a "Convert to a Typography Stylist block" link that converts the current block with features applied, guiding users toward the block type that supports real-time preview.

**Preview Enhancement:**
- **Improved: Cumulative OpenType feature previews** - Feature preview windows now show all currently-checked features combined, not just the individual feature in isolation. This accurately represents how features interact in fonts like Bookmania, where combining stylistic sets (e.g., ss10 + ss16) produces different glyphs than either set alone. Each preview always includes its own feature plus all other active features, updating in real time as features are toggled. Applies to both the inline editor popover and the Typography Stylist block's Quick Features Toggle.

**Accessibility UX:**
- **Changed: "Cancel" renamed to "Discard Changes"** - Clearer labeling for the action that dismisses the warning without applying styles.

### Version 1.2.0

**Quick Features Toggle Auto-Apply & UX Improvements:**
- **Improved: Auto-apply functionality** - Letter spacing, line height, font family, font weight, and font size now apply automatically with intelligent debouncing (400ms for sliders, 300ms for dropdowns, 600ms for responsive font-size with 3 sliders)
- **Improved: Consistent UX** - All Quick Features controls now auto-apply like OpenType features, eliminating confusion about which controls need Apply buttons
- **Improved: Functional Reset buttons** - Clear/Reset buttons now actually remove properties from content spans instead of just resetting UI state
- **Improved: UI reorganization** - Active Features section moved above feature panels for better visibility
- **Added: Individual Reset buttons** - Font family, font weight, and font size now have dedicated Reset buttons with undo icons for clear visual feedback

**Critical Bug Fixes:**
- **Fixed: TreeWalker document context bug** - TreeWalkers are now created from the correct document object (DOMParser `doc` instead of global `document`), preventing cross-context errors in 3 locations
- **Fixed: Responsive font-size Reset** - Now removes all related attributes (data-fontsize-min, data-fontsize-preferred, data-fontsize-max) instead of leaving orphaned attributes
- **Fixed: Memory leak** - Debounced auto-apply functions now properly clean up and cancel pending calls on component unmount
- **Fixed: Preview span removal** - Now preserves nested elements instead of flattening to text, maintaining complex formatting structure
- **Fixed: Stale closure bug** - Debounced wrappers now call latest version of apply functions via refs, resolving issue where controls wouldn't work when styles were already applied

**Bug Fix: Line Break Offset Misalignment**
- Fixed: Inline styles applied to wrong character when content contains line breaks (Shift+Enter). WordPress RichText counts `<br>` as 1 character position, but the plugin's offset calculations skipped them entirely, causing a cumulative off-by-one error per line break.
- All 12 TreeWalker-based offset calculations across the inline editor, Typography Stylist block, and shared utilities now correctly handle multi-line content.

**New Utilities:**
- Added `buildTextOffsetMap()` - builds a text node offset map that accounts for `<br>` elements, matching WordPress RichText's offset system
- Added `getEffectiveTextLength()` - measures text length including `<br>` elements as 1 character
- Added `debounce()` - utility function with cancel method for performance optimization during rapid slider adjustments
- Added `removePropertyFromSpan()` - removes specific properties and unwraps empty spans
- Added `removePropertyFromSelection()` - finds and removes properties from all spans in selection

**Testing:**
- Added comprehensive test suite with 24 tests for property removal utilities
- Tests cover edge cases including responsive font-size with other properties, nested spans, and span preservation logic
- All 252 unit tests passing

**Code Quality:**
- Extracted `classifyAtomicNode()` helper within `splitSpanAndApply` to reduce duplication in segment classification logic
- Debounced functions use refs to avoid stale closures and maintain access to current state across renders

### Version 1.1.9

**Cache & Font Loading Improvements:**
- Fixed: Archive page font loading - fonts now load correctly on blog home, category pages, tag pages, and all archive types
- Fixed: WordPress hook timing issue - font detection now runs on `template_redirect` hook (after main query) instead of `wp_enqueue_scripts` (before query) for archive pages
- Added: Manual cache clear button in Settings → Typography Stylist → Options tab
- Added: Admin setting to control archive page full content checking (enabled by default)
- Improved: Font detection caches now automatically clear when posts or pages are saved, so typography changes appear on the frontend immediately
- Improved: Cache clearing when options are changed to ensure settings take effect immediately

### Version 1.1.6

**Control Order Improvements:**
- Standardized control order across all interfaces for better consistency
- Reordered controls to: Font Family → Font Weight → Font Size → Line Height → Letter Spacing → OpenType Features
- Updated inline editor popover control order to match sidebar and quick toggles
- Updated Typography Stylist block sidebar inspector controls order
- Updated Typography Stylist block quick feature toggles popover control order

**Bug Fixes:**
- Fixed font size persistence bug where changes wouldn't persist after closing Quick Features Toggle popover
- Fixed all inline controls (font weight, font family, font size, letter spacing, line height) now correctly apply only to selected text instead of entire block
- Fixed sequential feature application bug where applying multiple inline features would incorrectly affect entire block
- Fixed state management issue where inline control values wouldn't reset after successful apply
- **Fixed inline font-family attribute preservation** - applying line-height or letter-spacing no longer loses previously applied inline fonts
- **Fixed inline fonts not loading on frontend** - inline fonts now properly enqueue @font-face rules (previously only block-level fonts loaded)
- **Fixed Quick Feature Toggle preview** - now displays in correct inline font instead of block-level font
- **Fixed block-level fonts incorrectly included** in unrelated inline operations (line-height, letter-spacing, OpenType features)

**Architecture Improvements:**
- **Inline fonts now use CSS variable system** - Changed from literal font names (e.g., `font-family: please-vf`) to CSS variables (e.g., `font-family: var(--font-12)`) matching block-level architecture
- **Standardized data attribute naming** - Inline fonts now use `data-font-id` instead of `data-fontfamily` for consistency with block-level `fontId`
- **Enhanced attribute preservation system** - Prevents style conflicts during sequential inline edits with improved logic
- **Separated concerns** - Inline styling functions now only apply their specific property without side effects
- **Unified font loading chain** - Both block and inline fonts follow same path: fontId → CSS variable → PHP detection → @font-face enqueueing

**New Utilities:**
- Added `parseInlineFontFamilyAtCursor()` utility for detecting inline fonts at cursor position
- Added memoized inline font detection for improved preview performance

**Improvements:**
- Added comprehensive validation and fallback mechanisms for all inline text styling functions
- Inline controls now work reliably when applied sequentially to different selections
- Inline state variables now reset after successful apply to prevent UI/content desync

**Testing:**
- Added comprehensive test coverage for CSS variable implementation and attribute preservation
- Added tests for `parseInlineFontFamilyAtCursor()` utility function
- Added Playwright E2E testing infrastructure for inline features
- Added comprehensive E2E test suite covering font size, font weight, letter spacing, line height, font family, and sequential application
- Added secure credential management for E2E tests with .env files (git-ignored)
- E2E tests included in repository but excluded from npm package distribution
- All 167 unit tests passing

**Developer Notes:**
- Inline font CSS now uses `var(--font-ID)` for automatic PHP detection and @font-face enqueueing
- Consistent data attribute naming: `data-font-id`, `data-fontsize`, `data-fontweight`, `data-features`

### Version 1.1.4

**Bug Fixes:**
- Fixed mixed content warnings on HTTPS sites when loading custom fonts
- Font URLs now use relative paths for protocol-agnostic loading
- Legacy fonts with absolute URLs are automatically converted at render time

### Version 1.1.3

See readme.txt for full version 1.1.3 changelog (initial public release).

### Version 1.0.0

**Accessibility Features:**
- Typost custom block with ARIA support
- Smart selection validation with warnings for partial word selections
- Conversion from inline format to accessible block
- Optional aria-label support for inline formatted text
- Accessibility settings tab with screen reader configuration
- Screen reader class options (visually-hidden, sr-only, custom)
- Accessibility documentation

**Font Management:**
- Upload custom fonts from webfont kits (MyFonts, Fontspring, etc.)
- Adobe Fonts (Typekit) integration with embed code support
- Custom font definitions for fonts loaded through themes, plugins, or CDN
- Font fallback support
- Secure font file handling and storage with .htaccess protection
- Font preview system with size controls

**Core Typography Features:**
- Ligatures: Standard (liga), Discretionary (dlig), Contextual Alternates (calt)
- Stylistic Sets: ss01 through ss20
- Swashes: Regular (swsh) and Contextual (cswh)
- Alternates: Stylistic alternates (salt), Titling (titl), Ornaments (ornm)
- Quick presets for common typography styles
- Custom presets with save functionality

**UI/UX:**
- Inline text selection in block editor
- Live preview before applying changes
- Visual popover interface with organized feature categories
- Spanish (es_ES) and French (fr_FR) translations

**Technical:**
- Native CSS font-feature-settings
- WordPress block editor API integration
- REST API endpoints for plugin features
- Custom block with JSX/React components
- Integrated @wordpress/scripts build process
- Transient caching
- Rate limiting on REST API endpoints

## Development

### Prerequisites

- WordPress 6.2 or later
- PHP 7.4 or later
- Node.js 22.22.2 or a later 22.x, 24.15.0 or a later 24.x, or 26 or later (for the build and the tests)

### Building the Plugin

```bash
# Install the dependencies
npm install

# Build everything (the block and the minified assets)
npm run build

# Build only the Typography Stylist block
npm run build:block

# Rebuild the JavaScript and CSS assets when a file changes
npm run watch
```

The inline editor and the block both contain JSX, so run `npm run build` before you use a clone of the repository. `npm run watch` does not rebuild the block. Run `npm run build:block` after you change the block. [BUILD.txt](BUILD.txt) has the full build instructions and the map from each compiled file to its source files.

### Extending the Plugin

[HOOKS.md](HOOKS.md) has the full reference of the PHP and JavaScript hooks. Two examples:

**Add a custom feature**

```php
// In the functions.php file of your theme
add_filter('typost_available_features', function($features) {
    $features[] = array(
        'id' => 'cv01',
        'name' => __('Character Variant 1', 'your-textdomain'),
        'category' => 'other',
        'description' => __('Alternative character design', 'your-textdomain')
    );
    return $features;
});
```

**Add a preset**

```php
add_filter('typost_presets', function($presets) {
    $presets[] = array(
        'id' => 'my-custom-preset',
        'name' => __('My Custom Style', 'your-textdomain'),
        'features' => array('calt', 'ss03', 'dlig'),
        'description' => __('Custom combination', 'your-textdomain')
    );
    return $presets;
});
```

## Security

### Font Upload Security

- **File type validation:** The plugin extracts only CSS, WOFF, WOFF2, TTF, OTF, and EOT files.
- **ZIP extraction:** The plugin checks all extracted files and removes dangerous file types.
- **Path traversal protection:** Files cannot go outside the font directory.
- **CSS sanitization:** The plugin removes dangerous CSS expressions, JavaScript protocols, and unwanted @ rules. In each @font-face rule, the plugin keeps only the font descriptors and removes all other declarations.
- **Size limits:** A ZIP file can be 10 MB at most, and a CSS file 1 MB at most.
- **Storage:** The plugin stores uploaded fonts in `wp-content/uploads/typography-stylist/fonts/`, with `.htaccess` protection.
- **Kit cleanup:** The plugin also removes files whose names start with a dot. It does not keep kit CSS that contains angle brackets, and a url() in kit CSS must point to a file in the kit folder.

### Adobe Fonts Security

- **URL validation:** The plugin accepts only HTTPS URLs from `use.typekit.net`.
- **Duplicate check:** The plugin does not add a project that already exists.
- **Embed code sanitization:** The plugin validates and sanitizes the embed code.

### General Security

- **Nonce verification:** A REST API request that uses the WordPress login cookie needs a valid `wp_rest` nonce. WordPress checks it. Requests that use Application Passwords do not need a nonce.
- **Capability checks:** Each endpoint checks the WordPress capability of the user. For example, uploading or deleting a font kit, changing its fallbacks or “Load on all pages”, and Font Library registration need `manage_options`, Adobe Fonts changes need `upload_files`, and custom font definitions and presets need `edit_posts`.
- **Rate limits:** Each user can send at most 50 write requests (POST, PUT, PATCH, DELETE) per minute to the plugin’s REST API. Read requests are not limited.
- **Input sanitization:** The plugin sanitizes all user input with WordPress functions.

## License

GPL v2 or later. See [the GNU General Public License v2](https://www.gnu.org/licenses/gpl-2.0.html).

## Credits

**Developer:** Matthew Neil Cowan (GitHub: mattcowan)

**Bundled third-party libraries** (Glyphs Panel, `glyphs-panel/assets/js/vendor/`). They load only when you open the Glyphs Panel, and they run only in the browser.

- [opentype.js](https://github.com/opentypejs/opentype.js) v2.0.2: TTF, OTF, and WOFF font parsing (MIT License)
- [wawoff2](https://github.com/fontello/wawoff2): WOFF2 decompression, a WebAssembly build of Google’s woff2 (MIT License)

**Special thanks:**

- The WordPress community
- Type designers who make fonts with OpenType features
