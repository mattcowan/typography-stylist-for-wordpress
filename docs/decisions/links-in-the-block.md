# Links and language marks in a Typography Stylist block

- **Topic:** how a link in the block's text works for screen reader and keyboard users: the link is written into the screen reader copy at render time, and the styled copy shows its focus. The same filter writes the language of marked text into the screen reader copy.
- **Issues:** #613, #612 (v2.5.0)
- **Code:** `typography-stylist.php` (`Typost::mark_up_screen_reader_copy()`, `build_text_copies()`, `add_link_places()`, `language_attributes()`, `filter_block_version()`, `LINK_FOCUS_NUMBERS`), `blocks/typography-stylist/style.css` (the `data-typost-link` rules); tests `tests/Unit/LinkedBlockRenderTest.php`, `tests/Unit/LanguageMarkRenderTest.php`, `blocks/typography-stylist/__tests__/css-js-mirrors.test.js`, `tests/e2e/linked-block.spec.js`, `tests/e2e/language-mark.spec.js`, fixtures `link.html` and `language.html` in `tests/e2e/fixtures/saved-markup/`

## The problem

`save()` writes two copies of the text and removes every tag from the screen reader copy. So a link was only in the styled copy, which has `aria-hidden="true"`. Screen readers read plain text and never announced the link. Tab still went to it, so the focus was on an element that is not in the accessibility tree (axe rule `aria-hidden-focus`).

Text with core's Language format (`<bdo lang="fr" dir="ltr">`, WordPress 6.3) had the same problem: its language was in the styled copy only, so screen readers read it in the language of the page (#612).

## What the filter writes

`mark_up_screen_reader_copy()` (`render_block`, priority 7) changes a block that has a link or a language mark, and no other block. For a link:

```html
<h2 class="screen-reader-text">Read <a href="/guide" data-typost-link="1" style="--typost-link-place:0">the guide</a></h2>
<h2 class="typost-styled" aria-hidden="true">Read <a href="/guide" tabindex="-1" data-typost-link="1">the <span class="typost-styled" …>guide</span></a></h2>
```

- **Screen reader copy:** the text of the styled copy with its links, its language marks and no other tag. A link keeps its attributes (`target`, `rel`, `title`, `id` …) except `style` and `tabindex`. An image in a link gives its alternative text, so a link that holds only an image has a name.
- **Styled copy:** `tabindex="-1"` on each link, so Tab does not stop there and a click still follows the link. The `id` of a link stays on the other copy only, because an `id` can be on one element. The other choice is worse: a jump to an `id` in the styled copy (the return link of a footnote) puts the focus on a link inside `aria-hidden="true"`. The cost is that a script or a style that uses the `id` does not reach the visible link. HOOKS.md tells extension authors to use a class.
- **Fit to width:** `save()` puts each line in its own `typost-line` element, and a link that runs over two lines is in both. The two parts become one link in the screen reader copy (one Tab stop), and both have the same number.
- **A link in parts:** RichText saves two `<a>` elements when Bold or a style starts or ends inside a link (`<strong>Read the <a>gu</a></strong><a>ide</a>`). Parts with the same start tag and nothing between them are one link, or a screen reader reads "gu" and "ide" as two links.
- **Accepted limit:** in a fit-to-width block, two links with the same start tag on two lines that follow each other become one link: one Tab stop, with the text of both links as its name. `save()` writes a line element in place of each `<br>`, so the saved lines are the same as for one link over both lines. The `content` attribute could tell them apart. That is not worth a second parser, because both links go to the same address. In a block with another size, `save()` keeps the `<br>`, and the links stay two. Text or a space between the links also keeps them two.
- **Run two times:** a block with a link in its screen reader copy comes back unchanged, because `save()` never writes one there. The filter does not look for `data-typost-link` in the whole block: the address of a link can have that text.
- **An `<a>` with no `href`** is not a link and not a Tab stop, so it does not count.
- Markup that does not have the wrapper and the two copies comes back unchanged.

## Language marks (#612)

```html
<h2 class="screen-reader-text">Say <bdo lang="fr" dir="ltr">bonjour</bdo></h2>
<h2 class="typost-styled" aria-hidden="true">Say <bdo lang="fr" dir="ltr"><span class="typost-styled" …>b</span>onjour</bdo></h2>
```

- **What counts:** each element with a `lang`. A `bdo` stays a `bdo`. Any other element (a `<strong lang="fr">` typed in the code editor) becomes a `<span>`: the copy needs the language, not what the element is. A `bdo` with only a `dir` is not a language mark. A link keeps its own `lang` and is no second element.
- **Only `lang` and `dir`,** copied with the quotes that they have in the saved markup. Do not take the value out and write it between double quotes: a value in single quotes can hold a double quote (`lang='fr" onfocus="…'`), and with the new quotes the rest of it becomes an attribute. (kses on WordPress 7.2 writes such a quote as `&quot;`; other versions were not checked.)
- **One word is one element.** Two marks in the same language with nothing between them become one. The editor writes two when a style starts or ends inside the marked word: mark "bonjour" as French, make "Say b" bold, and the content is `<strong>Say <bdo …>b</bdo></strong><bdo …>onjour</bdo>` (measured with `wp.richText` on 7.2). Two marks would give the screen reader the split word that the clean copy exists to avoid. A mark over two fit lines becomes one in the same way, and so does a link in parts. `language_attributes()` always writes `lang` first, so the order in the saved markup does not keep two marks apart. Only markup written by hand has both orders: kses writes `dir` first in the whole text, and the editor writes `lang` first in the whole text, also for a mark that came from kses (measured with `wp.richText` on 7.2).
- **The styled copy does not change.** A block with a mark and no link has the same styled copy, byte for byte.
- **A link in a mark** is not a child of the heading. The `:has()` rules for the focus use a descendant selector for this reason: with `> a`, such a link had no visible focus.

## The visible focus

The clip of the screen reader copy hides the focused link, so the styled link must show the focus. `style.css` does that with `:has()`: both copies of a link have the same `data-typost-link` number, and there is one selector for each number from 1 to `Typost::LINK_FOCUS_NUMBERS` (10). CSS cannot compare two attributes, so the numbers must be written out (twin, row 65 of [twins.md](../twins.md)). Link 11 has number 1 again: with more than 10 links, two links show the ring, never none.

The ring is the browser's own (`Highlight`, then `-webkit-focus-ring-color`) and not `currentColor`: display type can have a transparent fill. The rule looks for the link in `[aria-hidden="true"]` and not in `.typost-styled`. An extension that writes the text in more than one layer replaces the styled heading, and its layers do not have that class: with `.typost-styled` in the rule, a link in such a block had no visible focus.

A browser without `:has()` (Firefox before 121) shows the ring on every link of the block while one of them has the focus (`@supports not selector(:has(a))`).

### Where the browser scrolls to

The hidden copy is as high as the block, but its text is one row at the top. Without more, a browser that scrolls to the focused link shows the top of the block. Measured in Chromium, Firefox and WebKit at 1280 by 720: with four lines of 96px and the link in the last one, Tab left the visible link fully below the screen. Before #613, the browser scrolled to the visible link itself.

- `add_link_places()` writes an estimate of the height of the link in the block, 0 to 100, in `--typost-link-place`. The height of a line is its number of characters, and at least 20 (`LINK_PLACE_ROW`). Half a row is taken off the characters before the link, because a link starts anywhere in its row: the estimate is then about one row wrong at most, for rows of 8 to 60 characters. With a full row, a link in the last of four rows of 9 characters was cut off at 320 by 400. PHP does not know where the text wraps, so this is not exact.
- The height of a fit-to-width line is the size in its own style (`fit_line_size()`), in a block that is 1000px wide. The characters are not enough: with a "Maximum font size", a line of one letter is as high as a line of 20. Measured in Chromium 156 and Firefox 157 at 1280 by 700, with one letter, then 29 lines of 20 characters and a limit of 48px: by characters, the link in the second line was 206px above the screen, and by size every link is on it.
- `style.css` moves the hidden link down with `position: relative` and `top`. `position: absolute` would make the link a block, and a screen reader can then read "Read" and "the guide" as two lines.
- `scroll-margin-top` and `scroll-margin-bottom` add the rest of the block (`cqh`, so the hidden copy has `container-type: size`), up to 40vh each. A block that fits on the screen is then all visible, and the estimate does not matter. In a higher block, it can be wrong by 40vh.
- A site with its own class for the screen reader copy (the "Custom" option) has the size that its own CSS gives. If that box is 1px high, the link stays at the top of the block.

### The version of the stylesheet

`block.json` has no `version`, so core put the version of WordPress in the address of `style.css`, and a browser kept the old file after an update of the plugin. With the new markup and the old file, the focus is on a link that nothing shows. `filter_block_version()` gives the metadata `TYPOST_VERSION` while the block is registered.

## Why at render time and not in `save()`

This is true for the links and for the language marks, except the last point, which is about links only: kses keeps `bdo`, and `lang` and `dir` on every element since WordPress 6.0.

- Posts that are published now are repaired without a new save. With a change in `save()`, each post keeps the problem until someone opens it and saves it again.
- Saved markup does not change, so there is no deprecation. The block supports use the same way ([block-supports-at-render-time.md](block-supports-at-render-time.md)).
- `tabindex` in saved content does not survive on the versions that the plugin supports. kses allows it since WordPress 7.1 (`wp-includes/kses.php`, "Added `tabindex` attribute"). Before 7.1, a save by a user without `unfiltered_html` removes it, and the block becomes invalid. See [kses.md](kses.md).

The cost: content that is read without `render_block` (the raw post content, or a page after the plugin is deactivated) has the saved markup, with the link and the language in the styled copy only.

## Rejected

- **Keep the language marks in `save()`, with a block deprecation** (the fix shape in #612). It repairs a post only when someone saves it again, it adds a third frozen `save()`, and a block with a link still needs the marks in this filter.

- **Remove the Link format from the block.** Authors lose a function that they use, and links that are already published stay broken.
- **Write one copy when the text has a link.** The clean copy is the purpose of the block. With one copy, a screen reader reads split words again, and extensions that repeat the text in the `aria-hidden` copy (layers, animations) could have it read more than once. A link over two fit lines stays two Tab stops.
- **Hidden and visible spans next to each other in one heading.** The text is then in the heading two times for copy and paste, for feeds and for reader views.
- **A script that moves the focus style.** The frontend loads no JavaScript.

## Order of the filters

The filter runs before the nested and GREP styles (8 and 9) and before extensions (10), so it reads the markup as `save()` wrote it. Text that a later filter adds to the styled copy never reaches the screen reader copy. The nested and GREP spans go inside the link and keep its attributes.

The filter builds the screen reader copy again from the styled copy. So a tag that `save()` starts to keep in the screen reader copy must be kept here too, or a block with a link or a language mark loses it. For the same reason, #612 is in this filter and not in `save()`: with both, two places would decide what the copy keeps.

## Checked

- WordPress 7.2, Chromium: axe 4.14.1 reported `aria-hidden-focus` on each block with a link before, and nothing after. Tab stops one time on each link. With no focus in the block, it looks the same before and after, pixel for pixel, at 1100, 600 and 360px.
- Firefox 162: the links are in the heading with the role `link` and the right name, and the ring is on the styled copy of the focused link.
- Language marks: WordPress 7.2, Chromium. The word is marked with the toolbar's Language button. `wp_filter_post_kses()` keeps the mark (it writes `dir` before `lang`), and the filter reads the result.
- NVDA 2026.2, Firefox 157: Tab reads each link one time, with its role and all its text ("garden, same page, link, heading, level 2"), also when Bold splits the link. Enter follows it. With the H key, NVDA does not say "link" for a link at the end of a heading. That is NVDA, for a link at the end of any heading: it removes the closing fields of the text before it speaks (`endFieldCount` in its `speech.py`), and it says "link" at the closing field.
- NVDA 2026.2 and the language marks: the heading reads "Say, French (not supported), bonjour, to all". The marked word is one word, and NVDA knows its language ("not supported" is about the voices of the test computer). The change of the voice was not heard.
- Not checked in Safari, and not with VoiceOver or JAWS. The scrolling was checked in Playwright's WebKit with a scripted focus, because its Tab key does not stop on links.
