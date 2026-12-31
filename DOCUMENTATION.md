# Typography Stylist: User Documentation

Typography Stylist adds professional typography to the WordPress block editor. You can apply OpenType features (ligatures, stylistic sets, swashes, and more) to your text, set variable font axes, insert glyphs, and save paragraph styles.

---

## Table of Contents

1. [Getting Started](#getting-started)
2. [Font Management](#font-management)
3. [Applying Typography Features](#applying-typography-features)
4. [Admin Interface Guide](#admin-interface-guide)
5. [Accessibility Features](#accessibility-features)
6. [Troubleshooting](#troubleshooting)
7. [Developer Guide](#developer-guide)

---

## Getting Started

### Installation

1. **Upload the plugin:**
   - Download the plugin ZIP file.
   - Go to WordPress Admin → Plugins → Add New.
   - Click “Upload Plugin”.
   - Choose the ZIP file and click “Install Now”.

2. **Activate:**
   - Click “Activate Plugin”.

3. **Open the settings:**
   - Go to Settings → Typography Stylist.
   - Add your fonts on the Custom Fonts tab.

### System Requirements

- WordPress 6.2 or later (the WordPress Font Library features need WordPress 6.5 or later)
- Users without the “unfiltered_html” capability (Authors and Contributors) need WordPress 7.0.1 or later to save OpenType features and variable font axes. On earlier versions, WordPress removes them from the post when such a user saves it.
- PHP 7.4 or later
- A modern web browser (Chrome, Firefox, Safari, or Edge)
- Fonts that contain OpenType features (for the OpenType controls)

### What Are OpenType Features?

OpenType features are typographic options inside a font file. Some examples:

- **Ligatures:** Joined letter pairs, such as “fi” or “ffl”.
- **Stylistic Sets:** Different designs for a group of letters.
- **Swashes:** Decorative flourishes on letters.
- **Contextual Alternates:** Letters that change with the letters near them.

The plugin supports 51 features. Each font has its own set of features, and some fonts have none. Script fonts and professional typefaces usually have the most.

---

## Font Management

Typography Stylist has three ways to add fonts. Go to Settings → Typography Stylist → Custom Fonts, then open “Add Font”. Fonts from the WordPress Font Library are a fourth source (see [WordPress Font Library Integration](#wordpress-font-library-integration-wordpress-65)).

### Method 1: Upload Webfont Kits

Upload webfont kits from MyFonts, Fontspring, or other font vendors. A ZIP with only font files, such as a Google Fonts download, also works.

**Steps:**

1. Download a webfont kit from your font vendor.
2. Go to Settings → Typography Stylist → Custom Fonts.
3. Open “Add Font”, then open “Upload Font Kit”.
4. Click “Choose ZIP File” and select the kit.
5. Click “Upload Font Kit”. The plugin reads the font names from the kit.

The plugin extracts the ZIP, reads the CSS and the font files, and stores the files in `wp-content/uploads/typography-stylist/fonts/`. The fonts then show in the editor.

**The contents of the ZIP:**

- **Font files:** WOFF, WOFF2, TTF, OTF, or EOT. The plugin does not accept SVG fonts, for security.
- **A CSS file (optional, v2.1.0+):** A kit CSS file with @font-face rules (for example `MyWebfontsKit.css`) is best. Its paths must match the folders in the ZIP. If the ZIP has only font files, the plugin reads the metadata of each font (the name, OS/2, and fvar tables of TTF, OTF, and WOFF files). It then makes the stylesheet, with the family names, the weights, italic, and the weight range of variable fonts.
- **WOFF2 files:** The server cannot read WOFF2 metadata. For a ZIP with only WOFF2 files, the plugin gets the family and the weight from the file names (Google Fonts file names work). A warning asks you to check the result.

**Security:**

- A ZIP file can be 10 MB at most.
- A CSS file can be 1 MB at most.
- The plugin extracts only approved file types.
- An `.htaccess` file stops PHP from running in the font directory. Apache reads this file. On nginx, add the same rule to the server configuration.
- The plugin removes dangerous code from the CSS.

### Method 2: Adobe Fonts (Typekit) Integration

Connect an Adobe Fonts project with its embed code.

**Steps:**

1. Go to [fonts.adobe.com](https://fonts.adobe.com).
2. Create or open a web project.
3. Add fonts to the project.
4. Copy the embed code of the project (the `<link>` tag). The older `<script>` embed code also works.
5. Go to Settings → Typography Stylist → Custom Fonts.
6. Open “Add Font”, then open “Add Adobe Fonts Project”.
7. Paste the embed code into “Adobe Fonts Embed Code”.
8. In “Font Family Names”, enter the font family names from the project, with commas between them. This field is necessary.
9. Click “Add Adobe Fonts Project”.

**Important:**

- Make sure that your domain is authorized in your Adobe Fonts project settings.
- The fonts load from Adobe’s servers, not from your WordPress site.
- The plugin stores only the embed code and the font names.

**Adobe Fonts loading:**

By default, a page waits for its Adobe Fonts stylesheets before the browser shows it. On a slow connection, this delays the page. To show the text first, go to Settings → Typography Stylist → Options. In “Adobe Fonts Loading”, select “Show text first”, then click “Save Options”.

- With “Show text first”, the browser shows the page before the Adobe Fonts stylesheets load. Text in an Adobe font shows in its fallback font. When the font loads, the text changes to the Adobe font.
- A page still waits for an Adobe Fonts project when it uses one of the project’s fonts for fit-to-width text or a First Letter Hang. The plugin measured those sizes with the real font, so a fallback font would make the line too wide or too narrow.
- Set “font-display” to “swap” in the settings of your web project in Adobe Fonts. With the default (“auto”) or “block”, the browser can hide text in that font for up to 3 seconds while the font loads. With “swap”, the browser shows the fallback font immediately.
- “Show text first” adds a one-line JavaScript handler (an `onload` attribute) to each Adobe Fonts stylesheet link. A `<noscript>` copy of the link loads the fonts when JavaScript is off.
- A strict Content Security Policy blocks inline handlers. Then the Adobe fonts do not show. Do not use “Show text first” on such a site.
- The block editor and the settings page load Adobe Fonts as before.

### Method 3: Custom Font Definitions

Define a font that your theme, a different plugin, or a CDN (for example Google Fonts) already loads.

**Steps:**

1. Make sure that your site already loads the font.
2. Go to Settings → Typography Stylist → Custom Fonts.
3. Open “Add Font”, then open “Add Custom Font Definition”.
4. In “Font Name”, enter a display name (for example `Playfair Display`).
5. In “CSS Font Family”, enter the CSS font-family value as your theme writes it. You can include fallback fonts in this value. Examples:
   - **Google Fonts:** `'Playfair Display', serif`
   - **System fonts:** `-apple-system, BlinkMacSystemFont, sans-serif`
   - **Theme fonts:** `'My Theme Font', Georgia, serif`
6. Click “Add Custom Font”.

**Note:** This method does NOT load the font. It only makes a font that your site already loads available in the plugin.

### Managing Font Fallbacks

The browser uses the fallback fonts if the main font does not load. Thus your text stays readable.

**Steps:**

1. On the Custom Fonts tab, click the name of the font to open its settings.
2. In “Fallback Fonts (optional)”, enter the fallback fonts, with commas between them. For example: `Georgia, serif` or `Arial, Helvetica, sans-serif`.
3. Click “Save Changes”.

**Notes:**

- Each font family has its own fallbacks. A kit with many families makes one font entry for each family.
- Fallbacks are optional. You can leave the field empty.
- The fallbacks go into the CSS variable of the font (`--font-N`). Content refers to the font through this variable, so a change to the fallbacks also applies to existing content. You do not have to edit your blocks again.

**Example CSS output:**

```css
/* A font with fallbacks */
font-family: 'Playfair Display', Georgia, serif;
```

### Font Loading Optimization

By default, a font loads only on the pages that use it. The plugin finds the fonts in the post content. This includes blog, category, tag, date, and author archives.

**“Load on all pages”:**

Each uploaded font and Adobe font has a “Load on all pages” checkbox in its settings.

- **Clear (default):** The font loads only on pages that use it. This is best for performance.
- **Checked:** The font loads on every page. Use this for a font that the page does not show in its content, for example a font in your theme header or footer, or a font that JavaScript adds.

**Steps:**

1. Go to Settings → Typography Stylist → Custom Fonts.
2. Click the name of the font to open its settings.
3. Check or clear “Load on all pages”.

**Note:** Custom font definitions do not have this option, because your theme loads those fonts.

### Font Preview

The Font Features tab has a font preview tool:

1. Select a font in “Preview with Font”.
2. Type your own text in “Custom Preview Text”, or use the default samples.
3. Change the size with “Preview Size”.
4. Look at the preview card of each OpenType feature to see its effect on the font.

Use the preview to:

- Make sure that a font loaded correctly.
- Find the OpenType features that a font supports.

To see every glyph of a font, use the Glyphs tab.

### WordPress Font Library Integration (WordPress 6.5+)

On WordPress 6.5 or later, you can register uploaded webfont kits in the WordPress Font Library. In WordPress 7.1, the Font Library is at Appearance → Fonts. In earlier versions, it is in the Site Editor, at Styles → Typography. WordPress can then use the fonts like any other Library font.

- **New uploads register automatically.** The “WordPress Font Library” option on the Options tab controls this. It is on by default.
- **Existing fonts are optional.** Open the settings of an uploaded font on the Custom Fonts tab. The settings show the status (“Registered as *slug*” or “Plugin-managed”) and a “Register in Font Library” or “Remove from Font Library” button. A notice also offers “Register all in Font Library”.
- **Your content does not change.** Your content keeps the same font references. When a font is registered, the plugin points the references to the WordPress font definitions. If you remove the font from the Library, the plugin uses its own definitions again. You can always undo a registration.
- **Library fonts in the editor:** Fonts in the Font Library (or in your theme) also show in the font menus of the editor. Pick one, and it works like any other font.
- **Adobe Fonts and custom font definitions stay in the plugin.** Adobe fonts load from Adobe’s servers, and their license does not let you host them. Custom font definitions refer to fonts that your theme or CDN already loads.

---

## Applying Typography Features

Typography Stylist has two ways to apply typography features.

### Method 1: Inline Format (Simple)

Use this method to style whole words or phrases in a heading, paragraph, or other text block.

**Steps:**

1. Create or edit a post or page.
2. Add a heading block (H1–H6) or a paragraph block.
3. Type your text.
4. Select the text that you want to style. Select whole words only.
5. Click “Typography Stylist Features” (the swash “T”) in the block toolbar.
6. A panel opens. It has these controls:
   - Font family, font weight, font style, case, font size, line height, and letter spacing
   - “Quick Presets” (only if presets exist)
   - “Glyphs…”, which opens the Glyphs Panel
   - “Browse styles…”, which opens the Paragraph Styles browser
   - “Individual Features”, the OpenType features in groups
7. Change the settings. Each change applies to the selected text at once. Use Ctrl+Z (Cmd+Z on Mac) to undo a change.
8. Click “Close” when you are done. To remove the styling from the selection, click “Clear”.

**Case:** The “Case” setting has the same choices as in the Typography Stylist block (see the sidebar settings in Method 2). It changes how the selected letters look; the text keeps the case you typed. Text in these blocks has no hidden copy for screen readers, so some screen readers spell out short words in All Caps letter by letter. When a paragraph style is applied to the text, the style sets the case. A case that you choose here changes only this text, and the text keeps its style. Choose “Default” to give the case back to the style. The text keeps the style’s case when you detach it.

**Partial word notice:**

If you select part of a word (for example only “Sa” in “Sarah”), an “Accessibility Notice” shows at the top of the panel. The notice tells you that a screen reader can read the word in pieces. Your change still applies.

The notice gives you these choices:

- **Convert to Typography Stylist Block:** Converts the block to a Typography Stylist block, which keeps the text accessible. This is the recommended choice.
- **Manage accessibility settings:** Opens the Accessibility tab, where you can turn off the notice.

If the block cannot be converted (for example, in a locked pattern), the notice says why.

**Why this is important:** A screen reader can read styled parts of a word in a confusing way. The Typography Stylist block prevents this with two copies of the text.

### Method 2: Typography Stylist Block (Advanced)

Use this block for complex typography, letter-by-letter styling, or the most accessibility.

**Steps:**

1. Add a Typography Stylist block from the block inserter:
   - Click the (+) button.
   - Search for “Typography Stylist”.
   - Click the block to insert it.
2. Choose the heading level with “Change heading level” in the block toolbar: Heading 1–6, Paragraph, or Div. The button shows the icon of the current level, and its name tells the level, for example “Change heading level (current: Heading 4)”.
3. Type your text in the block.
4. Set the typography for the whole block in the sidebar.
5. To style only part of the text, select it and click “Typography Stylist Features” in the block toolbar. The Quick Feature Toggles then change only the selected text.

**The heading level of a new block:** The editor keeps the heading level that you chose last in “Change heading level”. A new Typography Stylist block from the block inserter then starts with that level. This applies to the (+) inserter, the quick inserter, the slash command (“/”), and a block that you drag from the inserter. Until you choose a level, a new block is Heading 2. The editor does not keep Heading 1, because a page usually has only one Heading 1. If you choose Heading 1, the next new block starts with the level that you chose before. The browser keeps the choice for the site, so it stays after a reload. All users of this browser share it. Other browser tabs of the site get the choice at once. A block that you make from a core Heading or Paragraph block keeps the level of that block. A duplicated, copied, or pasted block keeps its own level, and so does a block in a pattern.

**Sidebar settings:**

- **Font Family:** Select one of your fonts.
- **Font Weight:** Choose a weight (100–900), or “Theme default”. With “Theme default”, the block has no weight of its own: the text shows at the weight that the theme or a paragraph style gives it. A heading that the theme makes bold stays bold. A new block from the block inserter starts with “Theme default”. When you choose a font for a block with “Theme default”, the block keeps “Theme default” if the font has the weight that the text shows now. If the font does not have that weight, the block gets the nearest weight of the font. For a variable font with a weight axis, a slider replaces the list.
- **Font Style:** Choose the italic face of the font.
- **Font Size:** “Inherit”, “Responsive (Fluid)”, or “Fit to width”. A responsive size has three values: “Mobile (320px and up)”, “Intermediate”, and “Large (up to 1920px)”. Fit to width makes each line fill the width of the block.
  - You enter sizes in px. A new block writes them in rem (the px value divided by 16), so the size follows the default font size that the reader sets in the browser. The slider shows both values, for example “24px (1.5rem)”.
  - A block saved before version 2.3.2 keeps px, also after you edit it. Its slider shows px only.
  - If the theme changes the root font size (for example `html { font-size: 62.5% }`), rem sizes change with it. The editor uses the theme styles, so you see the result while you edit.
  - A new responsive size is at least twice its size when a reader zooms the browser to 500%, in windows from 320 to 1920px. This assumes the default root font size of 16px. Browser zoom makes the window narrower in CSS px, so the part of the size that follows the window width gets smaller. When your values would not double, the size grows more slowly than you set, and a note under the sliders shows the size it reaches in a 1920px window and the Intermediate size that reaches your Large size. In a block saved before version 2.3.2, the note says when the size does not double.
  - A new fit-to-width line grows with zoom too. When zoom makes the container narrower than 32rem (512px), a line of two or more words grows and wraps between its words. It stops growing at the size it has in a 32rem container, or when its widest word fills the container, so no word is broken. A line of one word cannot wrap, so it keeps filling its container. CSS cannot tell zoom from a small window, so this applies only in a landscape window narrower than 782px, which is what a zoomed desktop window is. A phone held upright, and a narrow column in a wide window, fill the width as before. The editor always shows the lines as they are at 100% zoom.
  - To write new sizes in px instead, turn on **Write new font sizes in px** in Settings → Typography Stylist → Options. It applies to new blocks, new inline font sizes and new paragraph styles. A block, a span or a style saved before you change the setting keeps its unit. With this setting, new sizes do not grow with browser zoom as described above: a new responsive size keeps the slope you set, and the note under the sliders tells you when it does not double at 500% zoom. Fit-to-width lines keep filling their container at every zoom level.
- **Line Height:** Set the line height.
- **Letter Spacing:** Change the spacing in steps of 1/1000 em.
- **Line indent (WordPress 7.0 or later):** In the block's Typography settings, “Line indent” moves the first line in from the start edge. It is the Text indent setting of WordPress, as on a core Paragraph block, and it indents this block wherever it is. It overrides a first line indent from a paragraph style or from the theme. A value in em uses the size of the block's text. If the text size changes with the screen width, the indent changes with it. While the block has a Line indent, the First Letter Hang has no effect, as with a first line indent in a style. A Fit to width block does not use it, because each line fills the width of the block; a note in the Font Size panel says so. The screen reader copy of the block does not change.
- **First Letter Hang:** Move the first letter into the margin at the start of the line by a value in em, from 0 to 1. This is the left margin in left-to-right text and the right margin in right-to-left text. Use it for a swash capital: the swash goes into the margin, and the main shape of the letter aligns with the text edge. 0 turns it off. Only the first line hangs. In fit-to-width mode, each line has its own value. The hang has no effect when the text is centered or aligned to the end, or when the block has a Line indent. Some themes cut off content that goes outside its container. If the swash is cut off, examine the published page.
- **Case:** Change how the letters look: “Default” (the case the theme sets), “Normal” (removes a case the theme sets), “All Caps”, “Lowercase”, “Title Case”, “Small Caps” (lowercase letters become small caps), or “All Small Caps” (capitals become small caps too). The stored text keeps the case you typed, so you can change the setting at any time. For Small Caps and All Small Caps, “Allow fake small caps” lets the browser shrink capitals when the font has no small caps; turn it off to keep such a font in normal case. Title Case capitalizes every word, including short words such as “of” and “the”. Case follows the language of the text: with Turkish, `i` becomes `İ`. All caps are harder to read in long text. In this block, screen readers read the original text; when All Caps is applied to text in other blocks, some screen readers spell out short all-caps words letter by letter. A paragraph style can keep the setting. The inline format (Method 1) has the same setting for selected text. To change the case of part of the text, select it and use “Case (for selected text)” in the Quick Feature Toggles. The block’s own Case setting does not change.
- **OpenType Features:** Turn on features for the whole block. The features are in groups: ligatures, stylistic sets, swashes and alternates, decorative, numerals and figures, capitals and case, positional forms, superscript and ordinals, and other features.
- **Accessibility:** Choose the screen reader class: `visually-hidden`, `sr-only`, `screen-reader-text`, or a custom class name. A new block uses `screen-reader-text`, which WordPress also hides (see “When You Deactivate the Plugin”).
- **Reset Features:** “Clear Individual Features” removes the Typography Stylist features on parts of the text and keeps the settings of the block. “Reset Entire Block” removes all styling from the block. It is the same as “Remove all styling” in the block toolbar (see below). The sidebar always asks first. When a confirmation opens, keyboard focus goes to its “Cancel” button. After you answer, focus goes back to the button that opened it, and screen readers announce the result.

**Remove all styling:** Click “Remove all styling” in the block toolbar to show the block as the theme shows a heading or paragraph. The button has the icon of a “T” with an eraser. It removes:

- Text formats on the text, such as bold, italic, and text color, and the Typography Stylist features on parts of the text.
- The settings of the block in the sidebar: font, weight, size, features, spacing, and more.
- The paragraph style.
- The colors, padding, margin, line height, Line indent, text alignment, and additional CSS class of the block.

These stay:

- The text, with its links, line breaks, footnotes, inline images, formulas, subscript, and superscript. The language, abbreviation, and note formats also stay.
- The heading level, the wide or full width setting, the HTML anchor, the unit of the text size, and the screen reader class.
- The settings that extension plugins keep on the block.

After this, the block has “Theme default” as its font weight. Screen readers announce “All styling removed from the block.” To undo, press Ctrl+Z (Cmd+Z on Mac) one time. If **Clear Button Confirmation** is on (Settings → Typography Stylist → Options), a dialog asks first: click “Remove styling” to continue, or “Cancel” to keep the styling.

**A block made from an empty block:** You can convert an empty core Paragraph or Heading block to a Typography Stylist block. Use the block switcher, or “Convert to Typography Stylist Block” in the inline editor. With the default toolbar position, WordPress shows no block toolbar for an empty Paragraph block; an empty Heading block has the toolbar. The new block gets only the heading level of the empty block and the unit for new text sizes. It does not get the paragraph style, the colors, or the additional CSS class of the empty block. It also does not get the settings of the inline editor. The new block has “Theme default” as its font weight, so it shows as the theme shows its tag. A block is empty when it has only spaces, line breaks, or empty formats. A block with text converts as before.

The block writes two copies of your content:

- A plain semantic heading for screen readers.
- A styled copy for the screen.

**Why use the block?**

- You can style parts of words safely.
- You can style each letter.
- The block keeps the semantic HTML structure.
- Screen readers get the plain copy, with ARIA markup.
- The block has responsive and fit-to-width font sizes.

**The Enter key:** In a Typography Stylist block, Enter adds a line break by default. To make Enter start a new block, turn off “Enter adds a line break inside the block” on the Options tab. Shift+Enter always adds a line break.

In a core heading, Enter splits the heading in two. To join the parts again, put the cursor at the start of the paragraph below the heading and press Backspace. WordPress joins the text with no line break. Then press Shift+Enter where you want the line break.

### Quick Presets

A preset is a named group of OpenType features. When presets exist, the inline editor shows them in “Quick Presets”. Click a preset to apply all its features.

The plugin has no default presets. A developer can add presets with the `typost_presets` filter or with the REST API (`POST /wp-json/typost/v1/presets`). The Font Features tab lists the saved presets.

For named typography settings that you make in the editor, use paragraph styles instead.

### Paragraph Styles

A paragraph style is a named set of typography settings. It holds the font, weight, italic, size, letter spacing, line height, OpenType features, variable font axes, case, the First Letter Hang, and (set on the Paragraph Styles tab) alignment, word spacing, line breaking, hyphenation, indents, and paragraph spacing.
text color, and outline.

1. Set the typography of some text in either editor.
2. Click “Save Current Settings as Style” and give the style a name.
3. Select other text.
4. To apply the style in a heading or paragraph, click “Browse styles…” and pick the style. In a Typography Stylist block, type part of the style's name or of its font name in the Paragraph Style field of the Quick Feature Toggles, and pick the style from the list. The Paragraph Style field in the block sidebar applies the style to the whole block. Typing highlights the first style that matches. Press Enter to pick it, or use the arrow keys to move to another style. When no style matches, Enter does nothing. The Font Family field works the same way.

To change a style on all pages:

1. Select text or a block that uses the style. In the Paragraph Style panel, click “Edit Style”. The panel says “Editing the style “Name”. Changes apply to all pages when you save.”
2. Change the settings with the editor’s controls. The text shows each change. The panel says “This text is different from the style.” (or “This block is different from the style.”). In the dialogs, the panel stays at the top while you scroll. If the dialog is too small to show a control below the panel, the panel scrolls with the controls. Make the dialog higher to keep the panel in view.
3. Click “Save Style…”. The panel asks if you want to update the style, and names it.
4. Click “Yes, Update Style”. All text and blocks that use the style change, on every page. You cannot undo this. The panel shows the result, and a screen reader announces it.

To stop without a change to the style, click “Cancel”, press Escape, close the dialog, or select another block. The text goes back as it was. While you edit a style, you cannot save the post, and the Typography Stylist dialog of a heading or paragraph does not offer “Convert to Typography Stylist Block”.

If you changed the text before you clicked “Edit Style”, the panel starts with that change, and “Save Style…” puts it into the style.

In a core Paragraph or Heading block, “Update Style…” copies the block’s own font weight, italic, line height, letter spacing, case and a fixed font size into the style, and removes them from the block. A font or a font size from the theme’s lists, and a font size on a theme with fluid typography, stay on the block; the panel names them. “Save as New Style…” saves the settings as a new style. “Detach Style” changes the text back to independent settings.

#### Alignment, word spacing and line breaking

A style can also set how its text is aligned, how wide the spaces between words are, and how lines break. Set them in the Edit form on the Settings → Typography Stylist → Paragraph Styles tab. The editors have no control for them, so “Update Style…” and “Save as New Style…” keep the values the style has.

- **Alignment:** Start, Center, End, or Justify. Start and End follow the text direction: Start is left in English and right in Arabic or Hebrew. The alignment setting of a block (in the block toolbar) overrides the style's alignment. Alignment applies to whole blocks only: when you apply the style to selected text, the text keeps the alignment of its block.
- **Last line:** for justified text, the alignment of the last line: Start (the default), Center, End, or Justify.
- **Word spacing:** extra space between words, in thousandths of an em. A negative value makes the spaces smaller. The style does not use `!important`, so a text-spacing tool or a reader's style sheet that sets word spacing with `!important` overrides it (WCAG 1.4.12).
- **Line breaking:** “Balance lines” gives the lines of a short heading similar lengths, so a two-line heading does not end with one word. Chrome balances up to 6 lines, Firefox up to 10, so use it for headings, not body text. “Avoid short last lines” suits body text: it avoids a last line with one word, and Safari also evens out the right edge of the paragraph. Firefox does not support it yet and uses normal line breaks.
- Justified text has uneven gaps between words, which makes it harder to read for some people, including many people with dyslexia (WCAG 1.4.8). The form shows a note when you choose Justify. Hyphenation makes the gaps smaller.
- A Fit to width style uses none of these settings: fit sets the width of each line itself.
- A centered or end-aligned style with a First Letter Hang does not hang the first letter, as for a centered block.
- “Detach Style” keeps the alignment: the block gets it as its own alignment, unless the block already has one. Start and End become left or right, by the text direction. A core Paragraph or Heading block does not keep Justify, because WordPress has no justify alignment for these blocks. Word spacing and line breaking are removed, because a block has no setting to keep them.

#### Hyphenation

Since v2.4.0, a style can turn on automatic hyphenation, so long words break at the end of a line. This evens out the gaps between words in justified text and keeps long words from overflowing a narrow column. Set it in the “Hyphenation” part of the Edit form on the Settings → Typography Stylist → Paragraph Styles tab. The editors have no control for it, so “Update Style…” and “Save as New Style…” keep the values the style has. Example: a “Body – Justified” style with Justify and Hyphenate on gives even word spacing in a narrow sidebar.

- **Hyphenate:** on or off. The default is off. Off writes no CSS, so the browser's own setting applies and soft hyphens that you type in the text (`&shy;`) still work.
- **Shortest word to hyphenate,** **fewest letters before a hyphen** and **fewest letters after a hyphen:** 1 to 20 letters each. An empty field lets the browser decide. Chrome and Firefox use these limits; Safari ignores them and uses its own.
- **Hyphen character:** the character shown at the end of a broken line. An empty field uses the hyphen of the language. Up to 4 characters, with no quotes, backslashes, angle brackets, braces or semicolons.
- **Language:** a browser hyphenates only when it knows the language of the text and has a dictionary for that language. WordPress themes print the site language on the page, so most text has one. The dictionaries differ by browser: for example, Chrome has none for Polish, Finnish, Catalan or Turkish, while Firefox and Safari do. Chrome never hyphenates English words that start with a capital letter, so a heading in Title Case is not hyphenated there.
- **Accessibility:** the hyphens are a rendering effect. They are not in the text, so screen readers read the words whole and copied text has no hyphens. Frequent hyphens make readers put split words back together, which is harder for some people, including many people with dyslexia. Use hyphenation mainly for justified or narrow text.
- A Fit to width style does not use hyphenation: each line stays on one line.
- “Detach Style” removes hyphenation, because a block has no setting to keep it. The notice names it.
- A style based on another inherits the hyphenation settings as one group: a style that sets its own hyphenation does not keep any of the parent's limits.
- The CSS is `hyphens: auto`, `hyphenate-limit-chars` and `hyphenate-character`, with the `-webkit-` forms for older Safari. Styles saved before look the same.

#### Indents and paragraph spacing

Since v2.4.0, a style can also set indents and the space before and after a paragraph. Set them in the “Indents and spacing” part of the Edit form on the Settings → Typography Stylist → Paragraph Styles tab. Each value is a number in em or px; 0 or an empty field means none. The editors have no control for them, so “Update Style…” and “Save as New Style…” keep the values the style has.

- **Left indent** and **Right indent:** move the whole paragraph in from the start or end edge. They follow the text direction: in right-to-left text, such as Arabic or Hebrew, the left indent is on the right.
- **First line indent:** moves only the first line. A negative value gives a hanging indent: the first line starts at the edge and the other lines are indented, as in a bibliography or a numbered list written as text.
- **Indent the first line only after a paragraph with the same style:** the book convention. The first paragraph after a heading (or after any paragraph with another style) has no indent, and every next paragraph with the style has one. It matches WordPress's own Text indent setting for paragraphs, which also indents only a paragraph that follows a paragraph. It applies to a positive first line indent only: a hanging indent stays on every paragraph.
- **Space before** and **Space after:** the space above and below the paragraph. Two spaces that meet do not add up: the larger one is used, as in CSS. Space before also applies to the first block of a page or a group.
- On a core Paragraph or Heading block, the block's own settings win: the spacing (margin and padding) in the block's sidebar and the Text indent setting override the style's values.
- On a Typography Stylist block, the block's margin overrides the style's space before and after. The block's padding adds to the style's indents, because they are on different elements. The block's Line indent (WordPress 7.0 or later) overrides the style's first line indent.
- On a Typography Stylist block, space before and after go on the outer element of the block, not on the text element. An em value uses the font size of the outer element, which is the size it inherits from the page, not the size of the style. The same style can give different spacing on this block and on a core block. Use px for exact spacing on a Typography Stylist block.
- Indents and spacing apply to whole paragraphs and headings. When you apply the style to selected text, the selected words do not move. The form says so.
- A first line indent turns the First Letter Hang off on the paragraphs it indents: the hang lines up a swash capital with the text edge, and an indented first line does not start at the edge. With “only after a paragraph with the same style”, the first paragraph keeps its hang.
- A Fit to width style uses no indents: fit sets the width of each line itself. A Fit to width block also uses no indents from a style that is not Fit to width. Space before and after work.
- “Detach Style” on a whole block keeps the indents and spacing in the block's own settings, where you can edit them in its sidebar: space before and after become Margin top and bottom, and the left and right indents become Padding, on the correct side for the text direction. A value the block already sets does not change. A value in em keeps its size at every screen width. On a core block whose text size does not change (the style sets no size, or the block has its own), it stays in em. With a fixed text size, it becomes that size times the value, in px or rem. With a text size that changes with the screen width (a responsive size), it becomes a `calc()` value that follows the text size. The block's sidebar shows a `calc()` value as empty, and the notice says so; type a value there to replace it. On a Typography Stylist block that uses the theme's text size (the style sets no size, and the block has none of its own), a first line indent stays in em, because the block's Line indent uses the size of the block's text. For the left and right indents, the plugin reads the text size in the site's global styles (the theme's theme.json, with the changes from the Site Editor). It uses that size only if it is equal to the size of the text in the editor. Then each indent becomes that size times the value. A fixed size gives a fixed px or rem value that does not follow later changes to the text size. A responsive size gives a `calc()` value that follows the text size. The plugin compares the two sizes only at the width of the editor. If the theme changes the text size at other screen widths with its own CSS, check the indents on the page. If the global styles set no text size, the size has another unit, or the two sizes are not equal, a value in em becomes px, at the size the text has when you click “Detach Style”. Then the value fits only the editor's width, so check it on the page. Margin on a Typography Stylist block stays in em, because it uses the same size before and after. On WordPress 7.0 or later, a positive first line indent becomes the Line indent of a core Paragraph block or a Typography Stylist block (WordPress's Text indent setting), in the same way. A Line indent the block already has does not change. With “only after a paragraph with the same style”, the block keeps the indent only when the block before it has the same style, because only then did the style indent it; otherwise nothing is added. The Line indent applies to the block wherever it is. If the next block has the same style, that block loses its indent, because the block before it no longer has the style. A core Heading block has no Line indent setting, and WordPress before 7.0 has none: there, the first line indent and “only after a paragraph with the same style” are removed, and a notice names them. The same occurs when the theme turns off the Line indent setting (`typography.textIndent` is `false` in its theme.json). A hanging (negative) indent is always removed, and the notice names it, so all its lines start at the left indent. In a theme with no border-box reset, Padding on a core Paragraph or Heading block in the content column can make the block wider than the column. On selected text, nothing changes: “Detach Style” writes the style's text settings on the text, and a span has no indents or spacing.

#### Text color and outline

A style can set a text color and an outline. Set them in the “Color and outline” part of the Edit form on the Settings → Typography Stylist → Paragraph Styles tab. The editors have no control for them, so “Update Style…” and “Save as New Style…” keep the values the style has.

- **Text color:** a color from the theme's palette (listed first), a color from the site's palette in Global Styles, a color from the WordPress default palette when the theme keeps it, or a custom hex color. A palette color follows the theme: if the theme changes its “Accent” color, every style that uses “Accent” changes too. The style also stores the color the palette had when you saved it, so a theme that no longer has that color still shows it. A custom color can be partly transparent: add two digits to the hex code (`#cc000080` is half transparent). This is how a style gets a tint.
- **Outline:** a width from 0 to 20 pixels, a color (by default the text color), and a position. “On top of the fill” draws the outline over the letters; the outline is centered on the edge of each letter, so a thick outline makes them look thinner. “Behind the fill” keeps their shape. In some fonts, often variable fonts, the parts of a letter overlap, and an outline on top shows lines inside the letter; behind the fill hides them, except in outline-only text, which has no fill. A new outline starts behind the fill. An outline you saved before keeps its position.
- **Outline only:** choose “Transparent (outline only)” as the text color. The outline then needs a width and a visible color of its own, or the text would not show; the form asks for them. If the outline is a palette color with no stored color and the theme does not have it, the outline uses the browser's default text color.
- **A block's own text color:** the text color setting of a block overrides the style's color. The outline stays. On an outline-only style, the block's color fills the letters, so the text is no longer outline-only.
- **Contrast check:** the form warns when the colors fall below the contrast WCAG asks for (1.4.3): 4.5:1, or 3:1 for large text (24px, or 18.66px and bold; a responsive size counts by its smallest size). It checks against the theme's background color, or white when the theme sets none. Outline-only text is checked by its outline against the background. Text with a fill and an outline is flagged when the fill stands out from neither the background nor the outline: a thin outline counts as part of the letter, and a wide outline acts as the background of the letter. An outline on top of the fill that is at least one tenth of the font size covers most of the letter, so the outline must also stand out from the background (a style with no size counts as 16px). A thin outline also loses contrast to font smoothing, so test outline-only text at the size you use it. The check cannot read every color, for example an `oklch()` palette color; such a color is not checked.
- **Plain typography switch:** the `typost-plain` class removes the outline, and outline-only text takes the text color of its parent element. Other text colors do not change. See [HOOKS.md](HOOKS.md#plain-typography-switch).
- **High contrast:** in Windows High Contrast mode (forced colors), the browser draws the text and the outline in the system text color, so outline-only text shows as solid text. It stays readable; it loses the outline effect.
- The card on the tab shows the color by its palette name, or with “(not in the theme palette)” when the theme no longer has it, and the sample shows the style on the theme's background color.
- “Detach Style” on a whole block keeps the text color as the block's own Text color, unless the block already has one. A palette color stays a palette color; if the theme no longer has it, the block gets the color the style stored. The outline has no block setting, so it is removed, and a notice names it. An outline-only style also loses its transparent fill, so the text stays visible. On selected text, the color and outline are removed.
- **Export and import:** the export file writes a palette color as its palette slug and its color on your site. On import, a slug that the other site's palette has keeps the link to that palette, and the preview warns when that color is not the same as in the file. For a slug that the other palette does not have, choose to keep the slug (the style shows the color from the file until the theme defines the slug) or to use the color from the file as a custom color.

In a Typography Stylist block, the Paragraph Style panel in the Quick Feature Toggles works on the selected text, like the other controls there. With text selected, “Save Current Settings as Style” makes the style from the settings of the selected text, and only that text gets the style. A style made from selected text includes the case of that text. It does not include the First Letter Hang, which applies to the whole block. “Update Style” and “Detach Style” work on the style of the selected text. With only the caret in the block, the panel works on the whole block. The Paragraph Style panel in the block sidebar always works on the whole block.

#### Based On

A style can be based on another style. For example, “Body” sets the font, size, and line height. “Caption” is based on Body and sets only a smaller size. To use a new body font, change Body. Caption follows.

- To set it, go to Settings → Typography Stylist → Paragraph Styles, click “Edit” on the style, and choose a style in “Based on”. The list leaves out the style itself and the styles based on it.
- A style uses the value of the style it is based on for every setting it does not set itself. A change to that style changes every style based on it, on every page, with no change to your posts.
- When you choose a style in “Based on”, the settings that already match it become inherited. If the style was not based on a style before, it keeps its look: a setting it did not have stays unset, and the card says “None” for it. If you change from one style to another, the style keeps the settings it sets itself, and the other settings come from the new style. This is the same with or without other changes in the same save.
- The Edit form shows the values the style renders, inherited ones included. When you save it, and when you click “Update Style” in the editor, the style stores only the settings that differ from the style it is based on. A setting you change back to the value of that style becomes inherited again. This is also true when you set the same value on purpose: the setting then follows later changes to the style it is based on.
- A style can remove a setting it inherits. For example, “Body – First” is based on Body and removes its First Letter Hang. The card says “None” for that setting.
- Each card says which values are inherited and which the style sets itself (“Override”).
- “Reset to Base” (in the Edit form) removes every setting the style sets itself, so it uses all values of the style it is based on. The button shows only while “Based on” names the saved style.
- Choose “None” in “Based on” to end the link. The style keeps its look: the values it inherited become its own.
- When you delete a style, the styles based on it keep their look and are no longer based on it. This is the same when you replace the deleted style with another style.
- A chain can have up to 10 styles.

#### Whole Paragraph and Heading Blocks

In a core Paragraph or Heading block, a style can apply to the whole block:

1. Select the block.
2. In the block sidebar, open “Paragraph Style” and click “Browse styles…”.
3. Pick the style.

You can also use the Paragraph Styles toolbar button (on by default; the “Paragraph Styles Toolbar Button” setting on the Options tab removes it). Put the caret in the block, do not select text, click the button, and pick the style. With text selected, the button styles only the selected text. In other blocks, for example a List item, select the text first.

The style goes into the block’s “Additional CSS class(es)” field as `typost-styled typost-ps-N`. Do not remove these classes by hand. To remove the style, click “Detach Style” in the “Paragraph Style” panel. The block keeps its own settings and its other classes. A notice names the settings that the text loses. It does not name a setting that the block has of its own.

The block’s own sidebar settings, for example font size, letter spacing, and line height, override the style. The theme’s block styles, for example “Outline”, keep working. “Update Style…” on text elsewhere also changes these blocks. If the block has its own font weight, italic, line height, letter spacing, case or fixed font size, “Update Style…” in this panel copies them into the style. If the style was deleted and not replaced, the panel shows “Missing style”. Click “Detach Style” to remove the class. If the style was deleted and replaced, the panel shows the replacement.

A First Letter Hang in the style also applies to these blocks. It has no effect when the block is centered, aligned to the end, has a drop cap, or has a text indent.

#### GREP styles (v2.4.0+, WordPress 6.9+)

Some OpenType features are right for only part of the text. `frac` turns "1/2" into a fraction, but it also changes a date such as "9/22/2026". GREP styles apply a style to the text that matches a pattern, automatically.

1. Make a style for the matched text, for example "Fraction" with only the `frac` feature, or "Small caps" with `c2sc`. A style that sets only a few things works like a character style.
2. Go to Settings → Typography Stylist → Paragraph Styles and click "Edit" on the style the text uses, for example "Body".
3. Under "GREP styles", click "Add GREP rule", choose a pattern, and choose the style to apply.
4. Save. Every block that uses "Body" shows the change on its next page load.

Built-in patterns:

| Pattern | Matches | Typical style |
|---|---|---|
| Acronyms | 2 or more capital letters as a word, for example "NASA" ("PDFs" matches "PDF") | `c2sc` small caps |
| Fractions | a number, `/` or `⁄`, a number, not part of a date or a decimal (1/2 and 3/16; not 9/22/2026 or 2026/9/22) | `frac` |
| Ordinals | the letters after a number: "st", "nd", "rd", "th", and French "er", "re", "e", "ème" | `ordn` or `sups` |
| Numbers | runs of digits, with the separators inside a number (1,000.50) | `onum` or `tnum` |
| Ampersand | `&` | a different font |

- **Order:** the rules run from the top. Where two rules match the same text, the higher rule wins and the lower rule skips that text. Put Fractions above Numbers, so a fraction keeps `frac`.
- **Features add up:** the matched text keeps the OpenType features of the paragraph style and adds the features of the rule's style. Variable font axes do not add up: the rule's style replaces them.
- **What is matched:** the text of blocks that use the style as a whole (core Paragraph and Heading blocks, and Typography Stylist blocks). Text that has the style only on a selection is not matched. Text in code, in a fit to width block, and inside HTML tags or attributes is never matched. A match can cross an inline element, for example "N*AS*A", and each piece gets the style.
- **Your posts do not change:** the plugin applies the rules when the page is shown. Change or remove a rule, and every post follows. The page loads no script, and the screen reader copy of a Typography Stylist block does not change.
- **A bare date:** "9/22" with no year cannot be told from a fraction, and the Fractions pattern matches it. Write dates with the year, or use a custom pattern.
- **Quotes in a custom pattern:** the rules run before WordPress makes straight quotes and apostrophes curly. Text that you typed with straight quotes is still straight when a pattern reads it, and the page then shows it curly. To match either form, write both: `"[^"]+"|“[^”]+”`.
- **Automatic typography across a match:** WordPress changes some characters only when the text around them is in one piece. With a Numbers rule, "3x4" stays "3x4" and does not become "3×4", and an apostrophe directly before a matched number, as in "'90s", can curl the wrong way. This changes only how these characters look, and only in a block with a match.
- **Shortcodes:** the rules do not run on a block that contains a registered shortcode. This includes a shortcode that is written as text with entities, for example `&#91;gallery&#93;`. The block shows without the rules, and the shortcode works as usual. Text that a shortcode writes is never matched.
- **Screen readers and part of a word:** Ordinals and Acronyms can put part of a word in a span, for example the "st" in "1st", or "PDF" in "PDFs". A core Paragraph or Heading block has no separate screen reader copy, and some screen readers, for example NVDA, can read such a word in two parts. If this is a problem for your readers, do not use a rule that matches part of a word on that text. The screen reader copy of a Typography Stylist block does not have this problem.
- **Custom patterns (administrators only):** choose "Custom pattern" and type a regular expression, without slashes or flags. Matching is case-sensitive. A pattern must be valid in PHP and in the browser, so some PHP-only syntax is refused (for example `(?>…)`, `a++`, `(?i)`, `\x{41}`), and so is a pattern that is too slow on some text. The form says why. PHP runs the pattern on the page. PHP reads `\d`, `\w` and `\b` with Unicode, so `\d` also matches "٣" and `\w` also matches "é". A browser reads these three as ASCII only, and `\s` also differs on a few characters. This has an effect only when a future editor preview runs a pattern in the browser. To get the same result in both, use `\p{L}`, `\p{Lu}` and `\p{Nd}`. Authors who are not administrators can use the built-in patterns and keep a custom pattern that an administrator added. A custom pattern runs on every page render of every post that uses the style, so keep it simple.
- **If something fails:** a rule whose pattern fails on a page (for example on very long text) is skipped there, and the text shows without it. A block with HTML that is not complete is also left as it is. When you delete a style that a rule applies, the rule applies the replacement. If you choose no replacement, the rule is removed.
- **Preview:** the style card on the Paragraph Styles tab shows the rules on its sample text. The block editor does not show them yet: check the result on the page.
- **WordPress before 6.9:** the rules need the HTML API of WordPress 6.9. On an older version, the Edit form does not show them and they have no effect.
- **Export and import** keep the rules, their order, and the styles they apply (those styles are added to the export). The import preview lists each custom pattern, and refuses a file with a pattern that fails. If you overwrite a style with a style that has no rules, the rules are removed. If the file was made before GREP styles existed, the rules stay.

#### Nested styles (v2.4.0+, WordPress 6.9+)

Recipe steps, FAQ labels and magazine lead-ins style the start of a paragraph differently: "**Step 1:** WHISK THE EGGS until pale." Nested styles do this automatically, and follow the text when you edit it.

1. Make a style for each part, for example "Bold" with only weight 700, and "Small caps" with `c2sc` or the case "Small caps". A style that sets only a few things works like a character style.
2. Go to Settings → Typography Stylist → Paragraph Styles and click "Edit" on the style the text uses, for example "Step".
3. Under "Nested styles", click "Add nested rule". Choose the style to apply, then how far it goes:
   - **Words:** a number of words. "Through" takes the space after the last word too; "Up to" stops at the end of the word.
   - **Characters:** a number of characters. An accented letter or an emoji counts as one character.
   - **A character you type:** for example `:` or `—`, and how many times it must occur. "Through" includes the character; "Up to" stops before it, so the next rule starts with it. An emoji can match part of a longer emoji, such as one half of a flag. If this occurs, use a letter or a punctuation mark.
   - **First line:** the first line of the paragraph, at every screen width.
4. Add more rules and put them in order with "Move up" and "Move down". Save. Every block that uses "Step" shows the change on its next page load.

For the example above: rule 1 is Bold, Through, 1, A character you type, `:`; rule 2 is Small caps, Up to, 3, Words.

- **Each rule starts where the one before it stopped,** at its first character that is not a space. If the text is shorter than a rule, or the character never occurs, the rule ends at the end of the text, and the rules after it do nothing.
- **First line must be the last rule.** Where the first line ends depends on the screen width, so no rule can start after it. A rule before it keeps its own settings; for the settings that its style does not set, the text takes the first line style. For example, a Bold first letter in an uppercase first line is bold and uppercase.
- **Features add up:** the nested text keeps the OpenType features of the paragraph style and adds the features of the nested style. GREP rules still apply inside nested text.
- **What is styled:** blocks that use the style as a whole (core Paragraph and Heading blocks, and Typography Stylist blocks). Text that has the style only on a selection, and fit to width blocks, are left as they are.
- **Your posts do not change:** the plugin applies the rules when the page is shown, and the page loads no script. The screen reader copy of a Typography Stylist block does not change. On a core block, a rule that ends inside a word (a number of characters, or a character inside a word) can make some screen readers read that word in two parts.
- **In the editor:** a block shows its nested styles while you are not editing it. When you click into the block or select it, the nested styles go away until you leave it, so they never go into your content. First line shows all the time.
- **If you delete a style** that a rule applies, the rule applies the replacement. If you choose no replacement, the rule is removed, and the rules after it start earlier.
- **WordPress before 6.9:** the rules need the HTML API of WordPress 6.9. On an older version, the Edit form does not show them and they have no effect, First line included.
- **Export and import** keep the rules, their order, and the styles they apply (those styles are added to the export). A rule that is not valid makes the import refuse the file. A typed character such as `—` is kept as it is.

---

## Admin Interface Guide

Go to Settings → Typography Stylist. The screen has nine tabs, in this order:

1. Custom Fonts
2. Paragraph Styles
3. Font Features
4. Glyphs
5. Options
6. Accessibility
7. Replacement Fonts
8. Export & Import
9. Help

The page updates in place after each action. It does not reload.

### Custom Fonts Tab

**The font list:**

The list shows all your fonts: uploaded kits, Adobe Fonts, custom font definitions, and WordPress Font Library fonts. A badge on each card shows the source. Drag a card to change the order. Click the name of a font to open its settings:

- Fallback fonts
- “Load on all pages”
- “Available Font Weights”
- The OpenType features that the editor shows for this font. For an uploaded font, “Detect from font file” turns on only the features that its font files have (TTF, OTF and WOFF files; the plugin cannot read WOFF2 files)
- Variable font axes (for a variable font)
- WordPress Font Library registration (for an uploaded font, WordPress 6.5+)
- “Save Changes”, “Cancel”, and “Delete”

When you delete a font, the plugin removes its files from the server. You can choose a replacement font for content that used it.

**“Add Font”:** This section has three parts:

1. **Upload Font Kit:** Upload a webfont kit ZIP.
2. **Add Adobe Fonts Project:** Connect an Adobe Fonts project.
3. **Add Custom Font Definition:** Define a font that your site already loads.

### Paragraph Styles Tab

- The tab lists each saved style, with its font, weight, size, spacing, and features.
- Each style shows sample text in that style: its font, weight, italic, size, letter spacing, line height, and OpenType features. Responsive and fit-to-width styles show their fallback size range.
- The page loads the font files of a style only when you open this tab. An Adobe Fonts kit loads when a sample that uses it comes into view.
- If the font of a style was deleted, the style shows the replacement font. If there is no replacement, it shows the default font.
- Your theme loads the fonts of custom font definitions on the site, not on this page. Thus the sample of such a style can show a fallback font.
- You can edit, rename or delete a style here.
- **Delete** opens a dialog. You cannot undo a delete. In “Replace it with”, choose what happens to the text that uses the style:
  - **A style:** the text shows in that style on every post. Your posts are not changed, so an old revision that you restore also shows in that style. GREP rules and nested rules that apply the deleted style then apply the style that you chose. If the style that you chose has a rule that applies the deleted style, that rule is removed, because a style cannot apply itself.
  - **None:** the text loses the look of the style on every post. GREP rules and nested rules that apply the style are removed.
- If you later delete the replacement, the dialog asks again. Your new choice is also used for the text of the styles that it replaced.
- After you replace a style, a Typography Stylist block can still load the font of the deleted style. A fit-to-width block keeps the line sizes that it had with the old font. To correct the two, open the post, change something, and save it.
- **Edit** opens a form with every setting of the style: name, font, weight, font style, font size (Default, Fixed, Responsive, or Fit to width with its maximum size and fallback sizes), letter spacing, line height, First Letter Hang, case, OpenType features, and variable font axes (for example `"wght" 650, "wdth" 80`). Change one value and click Save (or press Enter). The other values stay as they were.
- After a save, the card and its sample show the new settings at once. Every post and block that uses the style shows the change on its next load. An editor that is already open shows it after a reload.
- The form keeps the size unit of a style. A style that has a size keeps its unit (px or rem). A size that you add to a style without one uses the unit of new content (the “Write new font sizes in px” option). A fixed size in px is a whole number: the form removes the decimals, because the page shows px sizes without them.
- The form opens with the settings that are saved now. A change that you made in the editor after this page opened is in the form.
- The form also has “Based on” (see “Based On” under Paragraph Styles). A style that is based on another style shows “Based on” on its card, marks each value as “Inherited” or “Override”, and has a “Reset to Base” button in its form. After a save, the cards of the styles based on it show their new values too.
- On WordPress 6.9 or later, the form also has “GREP styles” (see “GREP styles” under Paragraph Styles): a list of rules, each with a pattern and the style to apply, with buttons to move a rule up or down and to remove it. The card lists the rules, and its sample shows them.
- On WordPress 6.9 or later, the form also has “Nested styles” (see “Nested styles” under Paragraph Styles): a list of rules, each with the style to apply, Through or Up to, a count, a unit, and the character for that unit, with buttons to move a rule up or down and to remove it. The card lists the rules, and its sample shows them.
- You make styles in the editor, with “Save Current Settings as Style”.

### Font Features Tab

**The features:**

- The tab shows all the OpenType features that the plugin supports, in groups by category.
- Each feature card shows the feature code (for example `liga`, `ss01`, or `swsh`), a description, and a preview.
- When you select a font, you can choose which features the editor shows for that font.

**The preview tools:**

- **Preview with Font:** Select one of your fonts.
- **Preview Size:** Change the size of the preview text.
- **Custom Preview Text:** Type your own text, or leave it empty to use the default samples.
- **Card Width:** Change the width of the feature cards.
- **Enable All Features** and **Disable All Features:** Turn all the previews on or off.

**Presets:**

- If presets exist, the tab lists them in “Your Saved Presets”, with the features of each preset.

### Glyphs Tab

- Browse every glyph of a font without editing a post.
- See the alternates of a character and the feature tags that make them.
- Click a glyph to copy it.
- Use “Glyph size” to make the glyphs larger or smaller, for example to compare similar alternates. The panel keeps the size in this browser, for the Glyphs tab and for the Glyphs panel in the editor.

### Options Tab

- **Admin Color Scheme:** The color scheme of this settings screen. The change applies at once.
- **Clear Button Confirmation:** Ask before the “Clear” button in the editor panels removes styling. It also controls the dialog of “Remove all styling” in the toolbar of the Typography Stylist block.
- **Enter Key in Typography Stylist Blocks:** Enter adds a line break inside the block (the default), or Enter starts a new block, as in a core heading.
- **Fake Bold and Italic (Boldguard):** On by default. When a font has no face for a weight or for italic, the browser draws a fake bold or a fake italic. The fake bold is thick and uneven, and the fake italic is the upright face with a slant. When this setting is on, the browser does not do this for text that the plugin styles: a Typography Stylist block, an inline span and a paragraph style. The page shows the nearest real face of the font. For example, Bold in a font with only Regular and Light shows Regular. The weight controls in the block sidebar, the Quick Feature Toggles, the inline editor and the Edit form of the Paragraph Styles tab also show a message when the font has no face for the weight that you choose. The message names the weight that the page shows. A font with no list of weights gets no message, because the plugin cannot know its faces. The Font Style controls in the same places say that a font with no italic face shows the upright face. When you choose Italic in an uploaded font or a WordPress Font Library font that has no italic face, the message says that this font has no italic face. Adobe Fonts and fonts that you define by hand get only the general message, because the plugin does not know their faces. Boldguard never hides a real face. Text in a theme font, or in a fallback font for another script (for example Chinese, Japanese or Korean), shows the regular face for Bold when the page has no bold face for that font. Turn off Boldguard to let the browser draw a fake bold there again. The setting does not change saved content: when you turn it off, the browser draws fake bold and italic again, as before. Older browsers (Firefox before 111, Safari before 16.4) ignore the setting.
- **Archive Page Font Detection:** Check the full post content on archive pages, so that fonts load there too.
- **WordPress Font Library:** Register new uploads in the Font Library automatically (WordPress 6.5+).
- **Adobe Fonts Loading:** “Wait for the font” (the default) or “Show text first”. With “Show text first”, a page shows its text before the Adobe Fonts stylesheets load, and then changes to the Adobe font. A page that uses an Adobe font for fit-to-width text or a First Letter Hang still waits for that font.
- **Font Preloading:** On by default. Each page tells the browser early which font files it needs: one file for each font that its content or template uses, when one file contains all the weights of the font (one static face, or one variable font), at most 3 files. A font with a different file for each weight gets no early file. A page that uses an Adobe Fonts project also connects to the Adobe Fonts server early. Turn it off if another plugin or your theme preloads your fonts.
- **Glyphs Toolbar Button** and **Paragraph Styles Toolbar Button:** Add buttons to the block toolbar. Both are on by default. A button that you turn off stays off.
- **Only administrators can change paragraph styles:** When this is on, users without the “Manage options” capability can apply and detach paragraph styles, but they cannot create, update or delete them: the editor does not show those buttons, and the plugin’s REST routes refuse their requests. When the site has no paragraph styles, the style browser tells these users to ask an administrator to add one. Administrators can still change styles in the editor and on the Paragraph Styles tab. Off by default. Export and Import of settings include it.
- **Clear Font Cache:** Remove the saved font detection results. The plugin finds the fonts again on the next page load.
- **Show Editor Tips Again:** Show the tips notice in the editor panels again, in this browser.

### Accessibility Tab

**Settings:**

- **Disable Word Boundary Warning:** Do not show the notice when you style part of a word.

The screen reader class is a setting of each Typography Stylist block, in its Accessibility panel. It is not on this tab.

**Information on the tab:**

- The built-in accessibility features of the block and the inline format.
- Accessibility best practices.

### Replacement Fonts Tab

- Map the ID of a deleted font to a replacement font. Content that still refers to the old ID then uses the replacement.
- Choose if a replacement font loads on every page (“Load replacement globally”).
- See the font IDs that have no replacement yet (“Unassigned Font IDs”).

### Export & Import Tab

Move paragraph styles and settings from one site to another, for example from a staging site to production, or reuse a house set of styles on each new site.

The file can hold these parts:

- **Paragraph styles:** all or a selection.
- **Presets:** the presets you saved.
- **Options:** every setting on the Options and Accessibility tabs.
- **Feature Visibility:** the OpenType features hidden for each font.
- **Variable font axes:** the axes and the variable font settings of each font.

The font order is not exported, because it orders all the fonts of one site.

**Export**

1. Under “What to export”, check the parts you want. For “Paragraph styles”, choose “All”, or “Only the ones I choose” and check the styles. The export also adds every style that a chosen style needs: the style it is based on, the styles that its GREP rules and nested rules apply, and the styles that those styles need. Before the export, the tab names each added style and gives the reason. Only administrators can export presets, options and font settings.
2. Optional: check “All fonts on this site” to add every Adobe Fonts project and font definition, also the ones no exported style uses. The fonts that the exported styles and font settings use are always in the file.
3. Click “Download export file”. The file is named after the site and the date, for example `typography-my-site-2026-10-28.json`.

The file names each font by its family and where it comes from (uploaded, Adobe Fonts, custom font definition, WordPress Font Library), not by the font ID of this site. Uploaded font files are never in the file.

**Import**

1. Upload the fonts the styles use to the other site first, when they are uploaded font kits.
2. Choose the file and click “Preview import”. Nothing is saved yet.
3. Check the **Fonts** table. Each font in the file shows the font on this site that the imported styles will use:
   - **Found:** one font on this site matches.
   - **More than one font matches:** choose the right one. The import does not start until you do.
   - **Not on this site, can be added:** an Adobe Fonts project or a custom font definition. “Add it to this site” adds it from the file.
   - **Not found:** upload the font first, or choose another font on this site. With “None”, the styles use the theme font.
   You can choose any font on this site for any font in the file.
4. Check the **Paragraph styles** table. A style whose name already exists is skipped. To import it anyway, choose “Add with a new name” (a free name is filled in) or “Overwrite the style on this site”. Overwriting changes every post that uses that style, and the table names the other styles that are based on it and change too.
5. Check the **Presets** table. A preset whose name already exists is skipped. To import it anyway, choose “Add as …” (a free name) or “Overwrite the preset on this site”. A preset that uses only OpenType features this site does not know is not imported.
6. Check the **Options** table. It shows only the options that have a different value on this site, with both values. For each one, choose “Keep the value on this site” or “Use the value in the file”. The import does not start until you choose for every option.
7. Check the **Feature Visibility** and **Variable font axes** tables. Each font starts on “Use the settings in the file”, or on “Keep the settings on this site” when its font on this site has settings of its own. The settings of a font that is not on this site are not imported.
8. Read the notes under “Check before you import”, then click “Import”.

To leave out a part of the file, clear its “Import this part” box. A font that only the parts you leave out use is not imported.

The result lists what was added, renamed, overwritten, skipped and changed, the fonts that were added, and the fonts that were not found. It also warns when a style uses OpenType features that are hidden for its new font in Feature Visibility, or variable font axes that the font does not define. Click “Import another file” to reload the page, so the other tabs show what was imported.

Imported styles get new IDs, so content on the other site that already uses a style never changes. A style keeps the style it is based on. Only administrators can import.

### Help Tab

The Help tab has these sections:

- How to Use
- Method 1: Inline Format (Quick Styling)
- Method 2: Typography Stylist Block (Advanced)
- Line Breaks and the Enter Key
- Choosing Fonts for OpenType Features
- Tips for Using OpenType Features
- Technical Notes

---

## Accessibility Features

Typography Stylist keeps styled text accessible.

### The Accessibility Challenge

Complex typography can cause problems for screen readers:

- A style on part of a word puts the letters in separate elements. A screen reader can then read the word in pieces.
- A screen reader can read decorative characters incorrectly.
- Content that is only visual can confuse screen reader users.

### The Solution: Two Copies of the Content

The Typography Stylist block writes two copies of your content:

```html
<div class="wp-block-typost">
  <!-- For screen readers: a plain semantic heading -->
  <h2 class="screen-reader-text">Beautiful Typography</h2>

  <!-- For the screen: styled with OpenType features -->
  <h2 class="typost-styled" aria-hidden="true">
    [Styled content with complex typography]
  </h2>
</div>
```

**How it works:**

1. Screen readers read the plain text in a semantic heading.
2. The heading keeps the document outline and the heading navigation correct.
3. Sighted readers see the styled copy.
4. `aria-hidden="true"` stops screen readers from reading the styled copy.
5. The `screen-reader-text` class hides the plain copy from sighted readers. WordPress hides this class too, so the plain copy stays hidden when the plugin is not active.

**Links in the block:**

If the text has a link, the page has the link in both copies. Screen readers announce the link in the plain copy, and Tab stops on it one time. The link in the styled copy shows the focus, and you can click it. The plugin adds this when WordPress shows the page, so the posts that you published before version 2.5.0 get it without a new save.

**Text in another language:**

If a part of the text is in another language, select it and choose Language in the block toolbar (WordPress 6.3 and later). The page has the language in both copies, so a screen reader can read that part with the correct voice. The plugin adds this too when WordPress shows the page, so you do not need to save your posts again.

When the plugin is not active, the links and the languages are only in the styled copy, which screen readers do not read.

### When You Deactivate the Plugin

A Typography Stylist block that you add in version 2.4.1 or later uses the class `screen-reader-text`. This is also true for a block that you make with “Convert to Typography Stylist Block” or with a block transform. WordPress hides this class, so the block shows its text one time when the plugin is not active.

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

### Best Practices

**Use the inline format when:**

- You apply features to whole words or phrases.
- The text does not split into pieces.
- You want to style text in an existing heading block quickly.

**Use the Typography Stylist block when:**

- You apply features to parts of words or to single letters.
- You make complex typographic designs.
- Accessibility is a primary concern.
- You need the most control over the typography.

**General tips:**

- Test with screen readers (NVDA on Windows, VoiceOver on macOS).
- With the inline format, always select whole words.
- Read the partial word notices.
- Use the conversion button when the editor offers it.
- Think about whether the decorative typography adds meaning or is only visual.

### WCAG

The plugin helps you meet WCAG 2.1 Level AA:

- It keeps the semantic HTML structure.
- It keeps the heading hierarchy correct.
- It gives screen readers a plain copy of styled text.
- The editor panels work with the keyboard.
- Screen reader users can move through the headings.

---

## Troubleshooting

### Fonts Do Not Show in the Editor

**Check:**

1. The font upload completed with no error messages.
2. For Adobe Fonts: the embed code is correct, and the domain is authorized.
3. For custom fonts: your site loads the font.
4. The browser cache. Do a hard refresh (Ctrl+Shift+R, or Cmd+Shift+R on Mac).
5. The browser console (F12 → Console) for errors.

**Solution:**

- Upload the font kit again if it is damaged.
- Check the Adobe Fonts embed code.
- Make sure that your theme loads the custom fonts.
- Clear the browser cache and the WordPress caches.

### OpenType Features Do Not Work

**Common causes:**

1. **The font does not have the feature.** Each font has its own set of features.
2. **The browser does not support font-feature-settings.** Use a modern browser.
3. **CSS conflict.** A different plugin or the theme can override the styles.

**How to check:**

1. Use the preview on the Font Features tab, or the Glyphs Panel, to see the features of the font.
2. Test in a different browser.
3. In the browser DevTools (F12 → Elements), look at the styles of the text.
4. Look for the `font-feature-settings` CSS property.

**Solution:**

- Choose features that your font has.
- Update your browser.
- Look for CSS conflicts in DevTools.
- Deactivate other plugins for a short time to find a conflict.

### Uploaded Fonts Do Not Load on the Front End

**Check:**

1. The font files are in `wp-content/uploads/typography-stylist/fonts/`.
2. The web server can read the files (file permissions).
3. The `.htaccess` file does not block the font files.
4. The browser console shows no CORS errors.

**Solution:**

- Check the file permissions (644 for files, 755 for directories).
- Make sure that the `.htaccess` file in the uploads directory does not block fonts.
- Check the CORS configuration of the server for font files.

### The ZIP Upload Fails

**Common issues:**

1. **The file is too large.** The maximum is 10 MB.
2. **Incorrect file types.** The ZIP must contain only CSS and font files.
3. **The ZIP is damaged.** Download it from the font vendor again.
4. **Server upload limits.** Check the PHP `upload_max_filesize` setting.
5. **No usable fonts.** The message “No CSS file was found in the font kit, and no usable font files were found to generate one from” means that the ZIP has no stylesheet and no valid font files. Since v2.1.0, a CSS file is optional, so a ZIP with only font files usually works.
6. **The fonts folder is not ready.** The message “The fonts folder could not be prepared” means that the `.htaccess` file in `wp-content/uploads/typography-stylist/fonts/` is missing or does not hold the plugin's rules, and WordPress cannot write it. Since v2.4.1, the upload stops in this case. Make sure that WordPress can write to the uploads directory, then upload the ZIP again. If you changed that `.htaccess` file, keep the plugin's rules in it. You can add your own lines before or after them. To get the rules back, delete the file: the next upload writes it again.

**Solution:**

- Remove files that you do not need from the ZIP to make it smaller.
- Make sure that the ZIP contains only CSS and font files.
- Download the kit from the vendor again.
- Ask your hosting provider to increase the upload limits.

**The “review the generated font styles” warning:** This warning shows when the plugin made the stylesheet from the file names (for WOFF2 files, or for font files that it could not read). Check the family names and the weights on the new font cards. If something is wrong, delete the kit. Then upload it again with TTF or OTF files (the plugin can read their metadata), or put your own CSS file in the ZIP.

### Features Are Applied but Do Not Show

**Possible causes:**

1. The font style (for example the italic) does not have that feature.
2. The font size is too small to see the difference.
3. The feature changes only some letter combinations.
4. A browser rendering problem.

**Solution:**

- Test with a larger font size.
- Try different letter combinations. Some features are contextual.
- Use the specimen sheet of the font to see which letters change.
- Compare the text with and without the feature in the Font Features preview.

### Screen Reader Problems

**If a screen reader reads text incorrectly:**

1. Use the Typography Stylist block instead of the inline format.
2. With the inline format, select whole words.
3. Choose a screen reader class in the Accessibility panel of the block.
4. Test with more than one screen reader (NVDA, JAWS, VoiceOver).

**Solution:**

- Convert inline formats to Typography Stylist blocks.
- Read the partial word notices.
- Make sure that the semantic heading structure stays correct.

### Performance Problems

**If the editor or the front end is slow:**

1. **Too many fonts load.** Each font adds file size.
2. **The font files are too large.** WOFF2 files are the smallest.

**Solution:**

- Load only the fonts that you use. Clear “Load on all pages” for fonts that do not need it.
- Use WOFF2 font files.

---

## Developer Guide

[HOOKS.md](HOOKS.md) has the full reference of the PHP and JavaScript hooks.

### Hooks and Filters

#### Add a Custom OpenType Feature

```php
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

#### Add a Preset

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

### REST API Usage

All REST API endpoints are at `/wp-json/typost/v1/`.

#### Get All Presets

```javascript
fetch('/wp-json/typost/v1/presets')
    .then(response => response.json())
    .then(data => console.log(data));
```

#### Upload a Font Kit

```javascript
const formData = new FormData();
formData.append('file', fileInput.files[0]);

fetch('/wp-json/typost/v1/fonts', {
    method: 'POST',
    headers: {
        'X-WP-Nonce': wpApiSettings.nonce
    },
    body: formData
})
.then(response => response.json())
.then(data => console.log(data));
```

#### Add an Adobe Fonts Project

```javascript
fetch('/wp-json/typost/v1/adobe-fonts', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': wpApiSettings.nonce
    },
    body: JSON.stringify({
        embed_code: '<link rel="stylesheet" href="https://use.typekit.net/abc1234.css">',
        font_families: ['proxima-nova', 'futura-pt']
    })
})
.then(response => response.json())
.then(data => console.log(data));
```

### CSS Classes Reference

#### Front-End Classes

```css
/* Inline format wrapper */
.typost-styled {
    /* Inline OpenType features applied here */
}

/* Block wrapper */
.wp-block-typost {
    /* Block container */
}

/* Screen reader only content */
.visually-hidden, .sr-only, .screen-reader-text {
    /* Hidden from visual display, visible to screen readers */
}

/* Paragraph style */
.typost-ps-1 {
    /* One class for each paragraph style */
}

/* Plain typography switch (since 2.3.5). Put it on any ancestor. */
.typost-plain {
    /* No First Letter Hang, no paragraph style outline, OpenType features reset to normal */
}
```

A theme can add `typost-plain` for a reader who wants plain text. See [HOOKS.md](HOOKS.md#plain-typography-switch).

#### Data Attributes

```html
<!-- The inline format stores the features -->
<span class="typost-styled"
      data-features="calt,ss02,swsh"
      style="font-feature-settings: 'calt' 1, 'ss02' 1, 'swsh' 1">
    Text
</span>
```

Other attributes on the span: `data-font-id`, `data-fontsize`, `data-fontweight`, `data-letterspacing`, `data-lineheight`, `data-style-id`, and `data-font-variation-settings`.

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
│   │   ├── editor-font-kits.js       # Adobe Fonts kits in the editor
│   │   ├── font-options.js           # Font list helpers
│   │   ├── font-picker.js            # Searchable font menus
│   │   └── inline-editor/            # Inline editor modules (bundled with block-editor.js)
│   ├── css/
│   │   ├── block-editor.css          # Editor styles
│   │   ├── admin-page.css            # Settings page styles
│   │   └── frontend.css              # Front-end styles
│   └── images/icons/                 # Toolbar and block icons
├── blocks/
│   └── typography-stylist/
│       ├── block.json                # Block metadata
│       ├── index.js                  # Block registration
│       ├── edit.js                   # Block editor component
│       ├── save.js                   # Front-end markup
│       ├── utils.js                  # Block utility functions
│       ├── editor.css                # Block editor styles
│       ├── style.css                 # Block front-end styles
│       └── build/                    # Compiled block assets
├── glyphs-panel/                     # Bundled Glyphs Panel module
├── variable-fonts/                   # Bundled Variable Fonts module
├── paragraph-styles/                 # Bundled Paragraph Styles module
├── languages/
│   └── typography-stylist.pot        # Translation template
└── README.md                         # Developer documentation
```

### Security Best Practices

When you extend the plugin:

1. **Always sanitize input:**

```php
$value = sanitize_text_field($_POST['value']);
$id = sanitize_key($_POST['id']);
```

2. **Verify nonces:**

```php
wp_verify_nonce($_POST['_wpnonce'], 'action-name');
```

3. **Check capabilities:**

```php
if (!current_user_can('edit_posts')) {
    wp_die('Unauthorized');
}
```

4. **Escape output:**

```php
echo esc_html($value);
echo esc_attr($attribute);
echo esc_url($url);
```

### Testing Your Extensions

```bash
# Run unit tests
npm test

# Watch mode for development
npm run test:watch

# Coverage report
npm test -- --coverage
```

---

## Support and Resources

### Getting Help

- **Documentation:** This file and README.md.
- **Issues:** Report bugs on the [GitHub issue tracker](https://github.com/mattcowan/typography-stylist-for-wordpress/issues).
- **WordPress.org:** Use the [plugin support forum](https://wordpress.org/support/plugin/typography-stylist/).

### Useful Links

- [OpenType Feature Reference](https://docs.microsoft.com/en-us/typography/opentype/spec/featurelist)
- [CSS font-feature-settings](https://developer.mozilla.org/en-US/docs/Web/CSS/font-feature-settings)
- [WordPress Block Editor Handbook](https://developer.wordpress.org/block-editor/)
- [WCAG 2.1 Guidelines](https://www.w3.org/WAI/WCAG21/quickref/)

### Recommended Fonts

These fonts have good OpenType support:

**Script fonts:**

- Calgary Script (Sudtipos)
- Affair, Adios Script (Sudtipos)
- Parfumerie Script (Sudtipos)

**Serif fonts:**

- Adobe Caslon Pro
- Freight Display Pro
- Playfair Display (Google Fonts, limited support)

**Sans serif fonts:**

- Many professional sans serif families have features. Read the specimen of each font.

---

## Changelog

See [README.md](README.md#changelog) for the version history.

---

**Thank you for using Typography Stylist!**
