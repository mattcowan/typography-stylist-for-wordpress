# Screen-reader tests (NVDA)

These tests drive the block editor with a real NVDA screen reader and record what it says. They use [Guidepup](https://www.guidepup.dev/) with `@guidepup/playwright`.

## What they do

Each file is one journey:

- `glyphs-panel.sr.spec.js` — open the Glyphs panel from the block toolbar, Tab to the glyph grid, arrow to an alternate, insert it with Enter, close with Escape.
- `paragraph-styles-browser.sr.spec.js` — open the Paragraph Styles browser from the block toolbar (focus lands on the style listbox), move the cursor with the arrow keys and first-letter type-ahead, apply the cursor row with Enter.
- `paragraph-styles-combobox.sr.spec.js` — the Paragraph Style field in the Quick Feature Toggles is a combobox (#453): NVDA reads its name, typing part of a style name lists the matches and announces a count, Tab leaves the field without stopping on the list, and typing, Down Arrow and Enter applies the style. It needs one saved style and saves nothing.
- `admin-tabs.sr.spec.js` — Settings → Typography Stylist: arrow through the tablist, change the Admin Color Scheme select, save and clear the font cache with Enter, restore the scheme.
- `paragraph-styles-admin-edit.sr.spec.js` — Settings → Typography Stylist → Paragraph Styles: open a scratch style's Edit form with Enter, Tab through the first fields, submit an empty name (the field must be read as invalid, with the message), save with Enter on Save. It creates and deletes its own style.
- `paragraph-styles-admin-fields.sr.spec.js` — the new fields of the Edit form: NVDA reads each indent, spacing, color and outline field, then the contrast notice, the outline error, and adding, moving, removing and failing a GREP rule. It needs #196, #199 and #215. It saves nothing.
- `paragraph-styles-based-on.sr.spec.js` — Based On on the same tab: Tab to the "Based on" select of a child style (label, value and help text), check that "Reset to Base" hides for another choice and comes back for the saved parent, activate it, and delete a parent style (the child keeps its look and loses the link). It creates and deletes its own styles.
- `paragraph-styles-update.sr.spec.js` — "Update Style…" in the Quick Feature Toggles (#452): change the letter spacing of styled text, press Enter on "Update Style…" (focus must land on "Cancel", read with the question that names the style), Enter on "Cancel" (focus back, no request), then "Update Style…", Tab to "Yes, Update Style" and Enter (one request, the result in the live region, focus on the style badge), and close with Escape. It creates and deletes its own style.
- `inline-paragraph.sr.spec.js` — the Typography Stylist modal on a paragraph: Tab through the first controls, switch Font Size to Responsive with the arrow keys, cross the size sliders and record what is announced.
- `inline-modal.sr.spec.js` — open the Typography Stylist modal on a heading, Tab through the first 16 controls, toggle Standard Ligatures with Space, close with Escape.
- `reset-nothing.sr.spec.js` — the Reset Features panel of the block sidebar (#455): "Clear Individual Features", then "Yes, Clear" on an empty block, on plain text and on text with an inline feature. NVDA must say "No inline features to remove." for the first two and "Inline features removed from the block." for the third, and focus goes back to "Clear Individual Features" each time.
- `linked-block.sr.spec.js` — a published block with links and a word marked as French (#613, #612): Tab reads each link one time, with all its text, also when Bold splits it; Enter follows a link; browse mode reads the headings, and the marked word is one word. The speech log has no voices, so listen for the French voice yourself. It creates and deletes its own draft.

Each run writes `tests/e2e-sr/logs/<journey>.json`. The file holds every phrase NVDA spoke and the DOM element that had focus at each Tab stop. Read these logs to see what a screen-reader user hears.

Some assertions fail on purpose. They encode known findings (see the QA report in `private/`). A failure with `(SR-n)` in its message is a product finding, not a harness problem.

## Set up (once per machine, Windows only)

```bash
npm install
npx @guidepup/setup setup
npx @guidepup/setup install nvda
npx playwright install firefox
cp .env.example .env
```

Put the site URL and a login with `edit_posts` in `.env` (`WP_BASE_URL`, `WP_USERNAME`, `WP_PASSWORD`). The Paragraph Styles journey needs the "Paragraph Styles toolbar button" option on and at least two saved styles.

Guidepup installs a portable NVDA in `%LOCALAPPDATA%\guidepup\nvda`. It does not change an existing NVDA install. The automated NVDA is silent; its speech goes to a log, not to the speakers.

## Run

```bash
npm run test:sr
```

The run opens a headed Firefox window and takes about six minutes. Do not use the keyboard or mouse while it runs. Guidepup sends keystrokes to the window in the foreground, so a click into another app sends the keys there and the test stalls. `npm test` does not include these tests.

## How the harness works

- The editor state (blocks, text selection) is built through `wp.data` with Playwright. Nothing to hear there.
- Guidepup records speech only around its own commands. Every step whose announcement matters focuses the control with Playwright and then sends the key with `nvda.press()`. Keys sent with `page.keyboard` bypass NVDA and are never logged.
- NVDA starts with `capture: true` so the full announcement is kept.
- `helpers.js` holds the shared steps: `focusBrowser`, `activateToolbarButton`, `tabUntil`, `ensureFocusMode`, `closeModalWithEscape`, `saveSpeechLog`.
- `qa-helpers.js` is injected into the page. It inserts blocks and makes a real DOM selection that is verified against the block-editor store.

## Known harness limits

- A chord can stay held after a run: Windows reported Left Alt and Escape as held once, and the cause is not known. `global-teardown.js` releases held keys when the run ends and writes `logs/stuck-keys.json` when it finds one. It does not run if the runner is killed.
- `focusBrowser` sends keys only when NVDA reads a window title that matches `BROWSER_TITLE` in `helpers.js`. The title must start with "Add Post", "Edit Post" or "Typography Stylist", contain "WordPress" or "Word Press", and end with "Nightly" (Playwright's Firefox). A title without all three parts does not match, for example a Slack window titled "… - Making WordPress - Slack". When no window matches, the journey stops and sends no keys, and the error lists the titles it saw. A journey on the frontend passes its own pattern with the title of its page. If the test window was behind another window, run the journey again. If the test window's title no longer ends with "Nightly", update `BROWSER_TITLE`.
- Speech after the capture window is not in the log: a `confirm()` that Playwright accepts at once, and a live-region message that comes after a REST round trip. The journeys check those messages in the DOM.
- One arrow press is sometimes recorded as an empty phrase when NVDA speaks after Guidepup's one-second window. The same cell is announced correctly at the next stop.
- NVDA's mode toggle (NVDA+Space) plays a sound in this profile and says nothing. `ensureFocusMode` probes the widget instead of trusting the announcement.
- In NVDA focus mode the first Escape can be consumed by NVDA. `closeModalWithEscape` sends up to two and records how many it took.
