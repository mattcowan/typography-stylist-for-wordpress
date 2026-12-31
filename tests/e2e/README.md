# E2E Testing with Playwright

## Overview

This directory contains end-to-end (E2E) tests for the Typography Stylist plugin using Playwright. These tests verify that inline typography features work correctly in the WordPress block editor and prevent regression of critical functionality.

## Setup

### 1. Install Dependencies

```bash
npm install
```

This installs Playwright and all required dependencies (already listed in `devDependencies`).

### 2. Install Playwright Browsers

```bash
npx playwright install chromium firefox
```

This downloads the Chromium and Firefox browser binaries required for running tests. The `firefox-focus` project runs only the tests tagged `@firefox`, which check keyboard focus in Firefox.

### 3. Configure Credentials

Copy the example environment file and add your WordPress credentials:

```bash
cp .env.example .env
```

Edit `.env` with your local WordPress installation details:

```env
WP_BASE_URL=http://localhost:8080
WP_USERNAME=your_username
WP_PASSWORD=your_password
WP_ADMIN_PATH=/wp-admin
```

Set `WP_BASE_URL` to the URL of your test site. The tests make their own draft posts, so the site needs no test content.

**IMPORTANT**: Never commit your `.env` file to Git. It contains sensitive credentials and is already git-ignored.

### 4. Start WordPress

Ensure your WordPress installation is running at the URL specified in `.env`:

```bash
# For WAMP (on Windows)
# Start WAMP server

# For other local dev environments
# docker-compose up -d
# or wp server
```

## Running Tests

### Run All Tests

```bash
npm run test:e2e
```

Runs all E2E tests in headless mode and generates an HTML report.

### Interactive UI Mode

```bash
npm run test:e2e:ui
```

Opens Playwright's interactive UI where you can:
- Run individual tests
- See test execution step-by-step
- Debug failing tests
- View DOM snapshots at each step

### Headed Mode (See Browser)

```bash
npm run test:e2e:headed
```

Runs tests with the browser window visible. Useful for watching tests execute and understanding what's happening.

### Debug Mode

```bash
npm run test:e2e:debug
```

Runs tests in debug mode with Playwright Inspector. Allows you to:
- Step through tests line-by-line
- Set breakpoints
- Inspect page state at any point

### View Test Report

After running tests, view the HTML report:

```bash
npm run test:e2e:report
```

This opens the Playwright HTML report in your browser showing:
- Test results (pass/fail)
- Screenshots of failures
- Videos of test execution (for failures)
- Detailed trace logs

## Test Coverage

### `typography-stylist.spec.js` — Quick Feature Toggles on selected text

The block's Quick Feature Toggles apply each control as it changes (debounced);
there is no Apply button. Each test inserts a Typography Stylist block with
"Hello Beautiful World", selects a word with the keyboard, changes a control,
and checks the block's stored content (what gets saved):

- **Persistence:** responsive font size (`data-fontsize="responsive"`, the
  three slider values, a `clamp()`), font weight, letter spacing, line height
  and font family each style only the selection and stay after the dialog
  closes. The font family test adds a font definition for Georgia through the
  REST API and deletes it afterwards, so it needs no font files.
- **Sequential application:** line height on one word, then letter spacing on
  another, leaves each word with only its own property.
- **Detection:** letter spacing, line height, font weight, and a font size
  plus an OpenType feature (`ss01`) on the same word read back into the
  controls when the word is selected again.
- **Collapsed caret:** a new letter spacing with the caret inside a styled
  word updates that span in place.
- **Partial selection:** a new letter spacing on part of a styled word splits
  the span into three.

### `paragraph-style-selection-scope.spec.js` — #303

The Paragraph Style panel in the Quick Feature Toggles works on the selected
text, not the whole block. Tests tagged `@firefox` also run in Firefox.

### `paragraph-style-update.spec.js` — #452

"Update Style…" in the block sidebar opens a confirmation that names the
style. "Cancel" sends nothing and gives focus back to the button. "Yes,
Update Style" sends one request, shows and speaks the result, and puts
focus on the style badge. A refused request (a 429 made by the test) keeps
the confirmation open, shows and speaks the error, keeps focus on the
button, and keeps the change on the block. The sidebar follows a style
applied while it is open. With the lock flag on (set in the page, not in
the site option), the panel has no button that changes a style, and Detach
puts focus on the panel heading. A core Paragraph block gives its own
weight and line height to its style and loses them; its preset size stays.
Tests tagged `@firefox` also run in Firefox.

### `paragraph-style-replace.spec.js` — #203
The Delete dialog of the Paragraph Styles tab, by keyboard (focus in and back,
Tab stays inside, Escape and Cancel send no request), and a delete with a
replacement: a Typography Stylist block, a core Paragraph and an inline span
that name the deleted style show the replacement on the frontend and in the
editor, the post opens with no unsaved change, and a save keeps the
references. Then the replacement is replaced, and deleted with "None". The
spec makes its own styles and draft through REST and deletes them. The site's
cached style CSS is shared by every copy of the plugin on one database: do not
run it while an older version of the plugin serves the same site.

### `saved-markup.spec.js` — #373

The editor opens each save format and feature the plugin has written and
writes it back unchanged: the v1 and v2 (px) blocks through their
deprecations, rem sizes, fit to width, First Letter Hang, case, paragraph
style classes, a block after Detach, and inline spans. The markup is in
[fixtures/saved-markup](fixtures/saved-markup/README.md), which also says
how to regenerate it. It runs in Chromium only: no test here has the
`@firefox` tag, so Firefox does not measure the fit to width fixture.

### `inline-format.spec.js` — #373

The inline format on a core Heading and a core Paragraph: a word selected
with the keyboard gets one OpenType feature and one responsive size in the
Typography Stylist Features dialog, and the stored span is compared with
the expected string. Each test runs with new sizes written in rem and in
px (the value of the "Write new font sizes in px" option is set in the
page; the site option is not changed). It runs in Chromium only.

### `inline-font-size-sanitize.spec.js` — #553

An apply event with a font size or a size slider value that no control
gives (`64;color:red`, `1;x`): in the inline editor, the saved span has no
`;` and no `NaN` (no size, or the slider's default). In a Typography
Stylist block, the block attributes and the saved markup get Inherit or
the block's slider defaults, and a following size change in the Quick
Feature Toggles writes no bad value into the span. Works on its own
drafts. It runs in Chromium only.

### `preset-style-span.spec.js` — #468

A preset (put into `typostData.presets` in the page) and an apply event
with `features` on text in a paragraph style span with an earlier weight
change: the features show as a declaration, the span keeps its
`data-style-id` and the weight, no other declaration is written, and the
event writes the same span as the preset. The frontend preview shows the
same features. It makes its own paragraph style and draft. It runs in
Chromium only.

### `fit-theme-rules.spec.js` — #555

Theme rules are put into the page with a `<style>` element. A theme
`h2::first-letter` changes the measured size of line 1 only: lines 2 and
later measure as with no rule and fill the block width. A theme
`word-break: break-all` or `overflow-wrap: anywhere` changes no word size.
On the frontend, a fit block fills its width at 1280px, and at 520×320
with `break-all` a wrapped line breaks only at spaces. Works on its own
draft. It runs in Chromium only.

### `editor-text-margins.spec.js` — #422

For h1, h2 and p, a Typography Stylist block and the matching core block,
both with a top and bottom margin of 0 in the Dimensions panel, between
core Paragraphs: the Typography Stylist block's text has no margin or
padding of its own in the editor, and the space above and below it is the
same as for the core block (within 1px). Works on its own draft. It runs
in Chromium only.

### `linked-block.spec.js` — #613

The preview of a Typography Stylist block with two links, between core
Paragraphs with a link: both links are in the heading that screen readers
read, Tab stops on each link one time and never inside `aria-hidden`, the
styled copy of the focused link shows an outline, Enter follows the link and
so does a click on the styled copy. Tab scrolls to the styled link of a block
that is higher than the screen. A link over two fit to width lines, or one that
Bold splits, is one Tab stop, and all of it shows the focus. Works on its own
drafts. The first two tests also run in Firefox.

### `language-mark.spec.js` — #612

A word of a Typography Stylist block gets a language with the block toolbar's
Language button. In the preview, the heading that screen readers read has the
word in a `bdo` with the same `lang` and `dir`, and no other tag. A link inside
a marked text keeps its visible focus, and a mark and a link over two fit to
width lines are one mark and one Tab stop. Works on its own drafts. It runs in
Chromium only.

### `inline-extension-listeners.spec.js` — #386

The inline editor's side of the extension API on a core Paragraph: a style
picked in the style browser styles the selected text and the dialog opens
again; `typost-insert-content` inserts at the selection; the dialog opens
again when `typost_glyphs_panel_closed` fires; the
`typost_current_editor_state` filter returns the open dialog's state after
a feature is turned on; `typost-convert-to-block` converts the Paragraph;
and a toolbar button that an extension adds later shows. These tests failed
in wp-env before #386, because the inline editor registered its listeners
in its constructor (see "Running in wp-env" below). Each test works on its
own draft, and the first on its own paragraph style ("ZZ #386 …"). It runs
in Chromium only.

### `heading-level.spec.js` — #409, #410, #426

The Typography Stylist block's "Change heading level" button: its name
carries the current tag and follows a pick, a block from the main inserter
starts with the tag picked last and stores it, a pick of Heading 1 is not
remembered, and `createBlock('typost/block')` with no `tagName` still gives
h2. Each test gets a new browser context, so nothing is remembered at the
start; the test removes the remembered tag first and puts back what it
found. The keyboard pick test (#426) goes to the button with Alt+F10 and
the arrow keys, picks Heading 4 with Enter, and expects focus on the button
after the pick, with ArrowLeft and ArrowRight still moving in the toolbar.
It is tagged `@firefox`, so it runs in Chromium and Firefox; the other test
runs in Chromium only.

### `reset-panel-focus.spec.js` — #420

The block sidebar's Reset Features panel with real key presses, from the
panel toggle on: each opener focuses its confirmation's Cancel (with the
question and message as its description, without the emoji), Cancel and
Yes give focus back to the opener, the polite live region says the result,
one undo restores the block after Yes, Reset All, and a change to another
control (an attribute update and typing in HTML anchor) does not move
focus. A caret is put in the block first, for Firefox. Tagged `@firefox`,
so it also runs in the firefox-focus project. Each test works on its own
draft.

### `strip-styling.spec.js` — #411, #412

"Remove all styling" in the block toolbar on a styled block (a responsive
size, a feature span, bold, a link, a text color, padding and alignment):
the stored content and attributes match the expected values character for
character, focus stays on the button, the polite live region says "All
styling removed from the block.", and one undo brings the styled block
back. A second test turns an empty Paragraph that has a paragraph style
class and colors into a Typography Stylist block with
`switchToBlockType()`, and expects only its tag (`p`) and `fontWeight: ''`:
WordPress copies the class and the colors, and the plugin's filter removes
them. The clear confirmation option and the size unit are set in the page
only. It runs in Chromium only.

### `new-block-weight.spec.js` — #417

A Typography Stylist block from the main inserter and from the slash
command stores `fontWeight: ''` and no other weight, on a rem site and on a
px site with Heading 4 remembered (the unit is set in the page's
`typostData` only). Its computed weight equals that of a core block with
the same tag, the sidebar's Font Weight select shows "Theme default", and
`createBlock('typost/block')` with no weight still gives `'400'`. A third
test picks, in the Quick Feature Toggles, a font with no face for the
weight the new block renders at, and expects the Boldguard warning on the
weight select ("Inherit from block"). It skips when the theme shows
Heading 2 at 300 or 400. The font is added to `typostData` in the page.
Each test works on its own draft and puts back the remembered tag it
found. It runs in Chromium only.

### `convert-size-defaults.spec.js` — #421

"Convert to Typography Stylist Block" in the inline dialog with a caret
only: with the size Inherit the new block stores no slider value, its
saved markup has no font size, and the sidebar's Responsive sliders start
at 16, 32 and 64; with Responsive 20, 40 and 80 the block stores 20, 40
and 80. A third test sends `typost-convert-to-block` to a Typography
Stylist block with the size Responsive, its own slider values, letter
spacing 50 and a feature, and expects no change to the block (#550). Each
test works on its own draft. It runs in Chromium only.

### `hook-container-unmount.spec.js` — #419

What an extension renders into a hook container is unmounted when the
container leaves the page. The Paragraph Styles panel calls the
`typost_current_editor_state` filter while the inline dialog is open (and
its "different from the style" line updates), and not after the dialog closes; after 10
opens and closes, one panel follows the store; the same after the Quick
Feature Toggles close and after the block sidebar shows another block. A
planted extension that renders into three containers with
`wp.element.render()` shows its content, stays mounted while the dialog
re-renders, and is unmounted when the dialog closes. Two tests set a
Variable Fonts axis on a block in the sidebar, then show a second block in
the same font, once after another block and once directly: the second block
shows the axis defaults. They are skipped on a site with no variable font
that has an axis other than weight (wp-env has none). The calls are counted
by a page script that wraps `typostHooks.applyFilters`. Each test works on
its own draft, and the first four on their own paragraph style ("ZZ #419
…"). It runs in Chromium only.

### `module-roots.spec.js` — #456

The bundled modules render with `wp.element.createRoot()` where WordPress
has it. A page script replaces `wp.element`, when WordPress sets it, with a
copy that records each root a module makes and whether it was unmounted,
and records the React messages about `render()` and
`unmountComponentAtNode()` with the module that caused them. Each test
opens and closes the inline dialog (once with the Glyphs panel, whose close
opens the dialog again), the Quick Feature Toggles and the block sidebar,
and counts the Paragraph Styles panel's calls to the
`typost_current_editor_state` filter, as `hook-container-unmount.spec.js`
does. The first test removes `render()` and `unmountComponentAtNode()`
before any script runs, as React 19 does: the panels and the Glyphs button
show, and every module root whose container left the page is unmounted
(with a variable font, the sidebar's axes too). Hook actions that other
extensions on the site add are left out in that test, because they can
still call `render()`. The second test expects no "ReactDOM.render is no
longer supported" message caused by a module; React logs it only with
`SCRIPT_DEBUG` on (wp-env has it on). The last four tests add a test
extension to the block sidebar's top and the Quick Feature Toggles' top,
the containers of the Paragraph Styles panel, before the panel's action
(priority 5) and after it (20): once with `render()` into the container
itself, and once as the React example in `HOOKS.md` does (read from that
file). The panel and the extension both show, React logs nothing about two
roots on one element, no error reaches the page, and every root is
unmounted when its container leaves. Those tests leave out the hook
actions of other extensions on the site too: one of them renders into the
sidebar's container, and a later `render()` there would empty it. Each
test works on its own draft and paragraph style ("ZZ #456 …"). It runs in
Chromium only.

### `glyphs-button-hook-container.spec.js` — #508

A test extension renders into `typost_inline_before_features` and
`typost_qft_before_features`, before the Glyphs button's action (priority 5)
and after it (20): once with `render()` into the container, and once as the
React example in `HOOKS.md` does. In the inline dialog and the Quick Feature
Toggles, the button and the extension both show and stay. React logs nothing
about two roots on one element (with `SCRIPT_DEBUG`), no error reaches the
page, and every Glyphs root is unmounted when its dialog closes. Hook actions
of other extensions on the site are left out. Each test works on its own
draft. It runs in Chromium only.

### `helpers.js`

Shared helpers (open the editor, select text with the keyboard, REST
requests as the logged-in user). Not a spec file.

REST requests use the `?rest_route=` form, which works with any permalink
setting. A DELETE, PUT or PATCH goes as POST with `X-HTTP-Method-Override`
(`restFetch()`), as `wp.apiFetch` sends it: nginx with a common WordPress
configuration answers 405 to those methods on `/?rest_route=` (#528).

## Writing New Tests

Follow the helpers in the spec files:

- Insert blocks through the editor store (`wp.blocks.createBlock` +
  `insertBlocks`) instead of the inserter UI.
- Select text with the keyboard, then wait until the store reports the
  selection (`getSelectionStart()` / `getSelectionEnd()`).
- Wait for results with `expect.poll()` on the block's stored content instead
  of fixed `waitForTimeout()` delays; the controls apply after a debounce.
- Prefer roles and labels (`getByRole('spinbutton', { name: 'Letter Spacing
  (for selected text)' })`) over CSS classes.
- Make each test independent: create what it needs and delete it afterwards
  (the draft post, styles, fonts). The suite runs against any WordPress with
  the plugin active, including a fresh `wp-env` site.

## Configuration

### Playwright Config

Located at [playwright.config.js](../../playwright.config.js).

Key settings:
- **`workers: 1`** - Single worker prevents WordPress state conflicts
- **`fullyParallel: false`** - Tests run sequentially (WordPress shares state)
- **`baseURL`** - Loaded from `.env` file (`WP_BASE_URL`)
- **`globalSetup`** - Handles WordPress login before tests run
- **`screenshot: 'only-on-failure'`** - Captures screenshots when tests fail
- **`video: 'retain-on-failure'`** - Records video for failed tests

### Global Setup

Located at [global-setup.js](global-setup.js).

Handles WordPress authentication:
1. Launches browser
2. Navigates to `/wp-login.php`
3. Fills in username and password from `.env` ([login.js](login.js)), and
   waits for a page under `/wp-admin/`. When the admin email check of the
   site is due, WordPress shows `wp-login.php?action=confirm_admin_email`
   after the login: the setup accepts that page too, and clicks nothing on
   it (both of its buttons change the site's `admin_email_lifespan`
   option). A failed login stops the setup at once with the error from
   WordPress.
4. Turns the editor's welcome guide off in the user's saved preferences
   (the `persisted_preferences` user meta), when it is not off already,
   and keeps every other preference. Without this, for a new user (every
   fresh wp-env site) the guide could open in the middle of a test and
   take every click.
5. Saves authentication state to `auth.json`
6. All tests reuse this authenticated state

## Troubleshooting

### Tests Fail with "Element not found"

**Cause**: Timing issue - element hasn't loaded yet.

**Solution**: Add `await page.waitForSelector('.element-class')` before interacting.

### Tests Fail with "Selection not working"

**Cause**: WordPress editor selection is complex and timing-sensitive.

**Solution**:
- Use `click({ clickCount: 3 })` to select all
- Use `keyboard.press()` to navigate and select text
- Add `waitForTimeout(300)` after selection changes

### Authentication Fails

**Cause**: Incorrect credentials or WordPress not running. With incorrect
credentials, the setup stops with "The login at … failed" and the error
from WordPress.

**Solution**:
1. Verify `.env` file has correct credentials
2. Check WordPress is running at `WP_BASE_URL`
3. Delete `auth.json` and run tests again (regenerates auth state)

### Tests Pass Locally but Fail in CI

**Cause**: Different timing or environment differences.

**Solution**:
- Increase timeouts in CI environment
- Use `process.env.CI` checks in config
- Set `retries: 2` for CI (already configured)

## Security

### Credential Management

- ✅ **`.env`** - Contains actual credentials, **git-ignored**, **never commit**
- ✅ **`.env.example`** - Template with placeholders, **safe to commit**
- ✅ **`auth.json`** - Generated authentication state, **git-ignored**
- ❌ **Never commit credentials** to package.json, test files, or config files

### Package Distribution

E2E tests are:
- ✅ Included in Git repository (source control)
- ✅ Listed in `devDependencies` (development only)
- ❌ **Excluded from the plugin zip** (via `.distignore`)
- ❌ Not distributed to end users

Rationale: E2E tests are for development/CI only, not needed in production plugin.

## Running in wp-env (and in CI)

The suite does not need a local development site. It runs against any WordPress where this plugin is active, through
`WP_BASE_URL`, `WP_USERNAME` and `WP_PASSWORD`. The repository's
`.wp-env.json` maps this checkout as a plugin, so with Docker running:

```bash
npm run build                       # wp-env serves the minified assets
npm ci --ignore-scripts --prefix tests/e2e/wp-env   # once: installs wp-env
npm run wp-env -- start             # http://localhost:8888, admin / password
WP_BASE_URL=http://localhost:8888 WP_USERNAME=admin WP_PASSWORD=password npm run test:e2e
```

To try the next WordPress locally, add a git-ignored `.wp-env.override.json`:

```json
{
  "core": "https://wordpress.org/nightly-builds/wordpress-latest.zip",
  "plugins": [ ".", "https://downloads.wordpress.org/plugin/gutenberg.zip" ]
}
```

That is what the weekly **Compatibility** workflow
(`.github/workflows/compat.yml`, #189) does: it runs this suite in wp-env
with WordPress trunk and the latest Gutenberg every Monday and on demand,
and attaches the Playwright report to a failed run. It does not run on push
or pull request. See `RELEASING.md` § 9.

The **CI** workflow (`.github/workflows/ci.yml`, job "E2E (stable
WordPress)", #373) runs the same suite in wp-env with the stable WordPress
on each pull request to `main`, on each push to `main`, and on manual runs.
A failed test fails the pull request.

wp-env has its own package and lockfile in `tests/e2e/wp-env/` (#399), so
the main `npm ci` does not install its 380 packages. `npm run wp-env`, from
the plugin root, runs that copy, and the CI job uses the same one. The
weekly Compatibility workflow installs the latest version instead.

wp-env turns on `SCRIPT_DEBUG`, so the editor runs React's development
build, which mounts each component, unmounts it and mounts it again in
StrictMode. Code that registers listeners in a constructor, or anywhere
outside a mount and unmount pair, works on a site with `SCRIPT_DEBUG` off
and fails there (#386, `inline-extension-listeners.spec.js`).

The screen-reader suite (`npm run test:sr`, `tests/e2e-sr/`) needs Windows
and NVDA, so it stays local.

## Additional Resources

- [Playwright Documentation](https://playwright.dev/)
- [WordPress E2E Testing Best Practices](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-e2e-tests/)
- [Playwright Test API](https://playwright.dev/docs/api/class-test)
- [Playwright Locators](https://playwright.dev/docs/locators)

## Support

For issues with E2E tests:
1. Check this README for troubleshooting steps
2. Review test output and error messages
3. Use `npm run test:e2e:debug` to step through failing tests
4. Open an issue on GitHub with test output and environment details
