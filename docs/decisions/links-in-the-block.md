# Links in a Typography Stylist block

- **Topic:** how a link in the block's text works for screen reader and keyboard users: the link is written into the screen reader copy at render time, and the styled copy shows its focus.
- **Issues:** #613 (v2.5.0)
- **Code:** `typography-stylist.php` (`Typost::add_links_to_screen_reader_copy()`, `split_link_copies()`, `LINK_FOCUS_NUMBERS`), `blocks/typography-stylist/style.css` (the `data-typost-link` rules); tests `tests/Unit/LinkedBlockRenderTest.php`, `blocks/typography-stylist/__tests__/css-js-mirrors.test.js`, `tests/e2e/linked-block.spec.js`, fixture `tests/e2e/fixtures/saved-markup/link.html`

## The problem

`save()` writes two copies of the text and removes every tag from the screen reader copy. So a link was only in the styled copy, which has `aria-hidden="true"`. Screen readers read plain text and never announced the link. Tab still went to it, so the focus was on an element that is not in the accessibility tree (axe rule `aria-hidden-focus`).

## What the filter writes

`add_links_to_screen_reader_copy()` (`render_block`, priority 7) changes a block that has a link, and no other block:

```html
<h2 class="screen-reader-text">Read <a href="/guide" data-typost-link="1">the guide</a></h2>
<h2 class="typost-styled" aria-hidden="true">Read <a href="/guide" tabindex="-1" data-typost-link="1">the <span class="typost-styled" …>guide</span></a></h2>
```

- **Screen reader copy:** the text of the styled copy with its links and no other tag. A link keeps its attributes (`target`, `rel`, `title`, `id` …) except `style` and `tabindex`. An image in a link gives its alternative text, so a link that holds only an image has a name.
- **Styled copy:** `tabindex="-1"` on each link, so Tab does not stop there and a click still follows the link. The `id` of a link stays on the other copy only, because an `id` can be on one element.
- **Fit to width:** `save()` puts each line in its own `typost-line` element, and a link that runs over two lines is in both. The two parts become one link in the screen reader copy (one Tab stop), and both have the same number. Two links to the same address in one line stay two links.
- **An `<a>` with no `href`** is not a link and not a Tab stop, so it does not count.
- Markup that does not have the wrapper and the two copies comes back unchanged.

## The visible focus

The clip of the screen reader copy hides the focused link, so the styled link must show the focus. `style.css` does that with `:has()`: both copies of a link have the same `data-typost-link` number, and there is one selector for each number from 1 to `Typost::LINK_FOCUS_NUMBERS` (10). CSS cannot compare two attributes, so the numbers must be written out (twin, row 65 of [twins.md](../twins.md)). Link 11 has number 1 again: with more than 10 links, two links show the ring, never none.

The ring is the browser's own (`Highlight`, then `-webkit-focus-ring-color`) and not `currentColor`: display type can have a transparent fill. A browser without `:has()` (Firefox before 121) shows the ring on every link of the block while one of them has the focus (`@supports not selector(:has(a))`).

## Why at render time and not in `save()`

- Posts that are published now are repaired without a new save. With a change in `save()`, each post keeps the problem until someone opens it and saves it again.
- Saved markup does not change, so there is no deprecation. The block supports use the same way ([block-supports-at-render-time.md](block-supports-at-render-time.md)).
- `tabindex` in saved content does not survive on the versions that the plugin supports. kses allows it since WordPress 7.1 (`wp-includes/kses.php`, "Added `tabindex` attribute"). Before 7.1, a save by a user without `unfiltered_html` removes it, and the block becomes invalid. See [kses.md](kses.md).

The cost: content that is read without `render_block` (the raw post content, or a page after the plugin is deactivated) has the saved markup, with the link in the styled copy only.

## Rejected

- **Remove the Link format from the block.** Authors lose a function that they use, and links that are already published stay broken.
- **Write one copy when the text has a link.** The clean copy is the purpose of the block. With one copy, a screen reader reads split words again, and extensions that repeat the text in the `aria-hidden` copy (layers, animations) could have it read more than once. A link over two fit lines stays two Tab stops.
- **Hidden and visible spans next to each other in one heading.** The text is then in the heading two times for copy and paste, for feeds and for reader views.
- **A script that moves the focus style.** The frontend loads no JavaScript.

## Order of the filters

The filter runs before the nested and GREP styles (8 and 9) and before extensions (10), so it reads the markup as `save()` wrote it. Text that a later filter adds to the styled copy never reaches the screen reader copy. The nested and GREP spans go inside the link and keep its attributes.

The filter builds the screen reader copy again from the styled copy. A change that keeps another tag in the screen reader copy (the language marks of #612) must keep it here too, or a block with a link loses it.

## Checked

- WordPress 7.2, Chromium: axe 4.14.1 reported `aria-hidden-focus` on each block with a link before, and nothing after. Tab stops one time on each link. With no focus in the block, it looks the same before and after, pixel for pixel, at 1100, 600 and 360px.
- Firefox 162: the links are in the heading with the role `link` and the right name, and the ring is on the styled copy of the focused link.
- Not checked with a screen reader, and not in Safari.
