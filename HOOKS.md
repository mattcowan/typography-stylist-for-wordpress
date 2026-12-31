# Typography Stylist — Developer Hooks Reference

This document describes all action and filter hooks available in Typography Stylist v2.0.0+ for building extensions. Extensions are standalone WordPress plugins that hook into these integration points.

## Table of Contents

- [PHP Hooks](#php-hooks)
  - [Actions](#php-actions)
  - [Filters](#php-filters)
- [Theme CSS Switches](#theme-css-switches)
  - [Plain Typography Switch](#plain-typography-switch)
- [JavaScript Hooks](#javascript-hooks)
  - [The `window.typostHooks` System](#the-windowtyposthooks-system)
  - [Inline Editor Hook Points](#inline-editor-hook-points)
  - [Quick Feature Toggle Hook Points](#quick-feature-toggle-hook-points)
  - [Inspector Controls Hook Points](#inspector-controls-hook-points)
  - [Block Toolbar Buttons](#block-toolbar-buttons)
  - [Weight Control Replacement](#weight-control-replacement)
  - [Convert to Block Capability](#convert-to-block-capability)
  - [New Blocks and Their Tag](#new-blocks-and-their-tag)
  - [Admin jQuery Events](#admin-jquery-events)
  - [Lifecycle Hooks](#lifecycle-hooks)
  - [State Communication](#state-communication)
- [Admin Tab Extensibility](#admin-tab-extensibility)
- [Export Sections](#export-sections)
- [Extension Examples](#extension-examples)
  - [Vanilla DOM Example](#vanilla-dom-example)
  - [React (wp.element) Example](#react-wpelement-example)

---

## PHP Hooks

### PHP Actions

#### `typost_editor_assets`

Fired at the end of `enqueue_block_editor_assets()`. Use this to enqueue your extension's editor scripts and styles.

```php
add_action('typost_editor_assets', function() {
    wp_enqueue_script(
        'my-extension-editor',
        plugins_url('assets/js/editor.js', __FILE__),
        array('typost-block-editor', 'wp-element', 'wp-components'),
        '1.0.0',
        true
    );
});
```

**Important:** Use `typost-block-editor` as a script dependency to ensure your script loads after Typography Stylist's editor scripts and `window.typostHooks` is available.

**Adobe Fonts kits in the block editor (since 2.3.1).** The editor no longer loads every Adobe Fonts kit stylesheet. PHP enqueues the kits that the edited post's saved content uses, plus "Load on all pages" fonts and `typost_force_enqueue_font_ids` fonts. `window.typostFontKits` (script handle `typost-editor-font-kits`, a dependency of `typost-block-editor`) adds any other kit to the editor page and to the canvas iframe:

- Fonts in blocks load automatically, also inside synced patterns and template parts. The loader watches the block editor store. It reads a block's top-level `fontId` and `paragraphStyleId` attributes. It also finds the text `data-font-id="N"`, `var(--font-N)`, `data-style-id="…"` and `typost-ps-*` in string and rich-text attributes, and in object and array attributes (read as JSON). A font ID kept in any other form (for example `{"layer": {"font": 12}}`) is not found: ask for its kit yourself.
- Text that your extension shows in a font that is not yet in a block (a preview, a picker, a panel) must ask for the kit: `window.typostFontKits.ensureFontId(fontId)` or `ensureFontIds([ids])`. Both follow font replacements. Guard the call with `if (window.typostFontKits)`.
- On the settings page, use `window.typostAdminFonts` instead (see `typost_admin_assets`). The editor also defines `window.typostAdminFonts.ensureFontId`, so code that runs in both places can call that name.

#### `typost_admin_assets`

Fired at the end of `enqueue_admin_assets()`. Use this to enqueue scripts and styles for the Typography Stylist settings page.

```php
add_action('typost_admin_assets', function() {
    wp_enqueue_script('my-extension-admin', plugins_url('assets/js/admin.js', __FILE__), array('jquery'), '1.0.0', true);
    wp_enqueue_style('my-extension-admin', plugins_url('assets/css/admin.css', __FILE__), array(), '1.0.0');
});
```

**Since 2.3.1** the action fires once per page load, from `admin_enqueue_scripts`. Before 2.3.1 it fired twice (from `admin_print_styles-{hook}` and `admin_print_scripts-{hook}`), so data passed to `wp_localize_script()` here printed twice.

**Fonts on the settings page (since 2.3.1).** The settings page no longer enqueues Adobe Fonts kit stylesheets up front, and font card headings past the first screen get their font only when they scroll into view. An extension that shows text in a plugin font on this page opts in with attributes on the element:

- `data-typost-font-id="N"` — core loads the Adobe Fonts kit stylesheet for font N when the element comes into view. Uploaded fonts and adopted Font Library fonts need nothing: their `@font-face` rules are already on the page. Custom font definitions (manual fonts) are not loaded on this page — the theme or another plugin loads them on the site — so text in one shows a fallback font here.
- `data-typost-font-family="…"` — core sets this CSS `font-family` on the element when it comes into view.

Core scans the page once on DOM ready and again after each font list refresh. For markup you add later, or when you change the attribute, call `window.typostAdminFonts.scan(element)` (checks the element and its descendants) or `window.typostAdminFonts.watch(element)`. To load a kit directly, call `window.typostAdminFonts.ensureFontId(fontId)`; the bundled Glyphs panel does this when a font is selected. Guard the calls with `if (window.typostAdminFonts)` — the object exists only on the settings page, and it is defined only after `typost-admin` loads, so depend on that handle.

#### `typost_register_rest_routes`

Fired at the end of `register_rest_routes()`. Register your extension's REST API endpoints under the `typost/v1` namespace.

Write requests (POST, PUT, PATCH, DELETE) to any `typost/v1` route share one limit: 50 per minute for each user (since 2.3.2). The count starts after your permission callback passes, and an extra request gets a 429 `rate_limit_exceeded` error. Read requests are not counted. A route in another namespace can use `Typost::get_instance()->check_permissions()` as its permission callback to get the same limit.

```php
add_action('typost_register_rest_routes', function() {
    register_rest_route('typost/v1', '/my-extension/data', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => 'my_extension_get_data',
        'permission_callback' => function() {
            return current_user_can('edit_posts');
        },
    ));
});
```

#### `typost_cache_clear`

Fired when Typography Stylist clears its caches (manual clear from admin or automatic invalidation). Clear your extension's caches here.

```php
add_action('typost_cache_clear', function() {
    delete_transient('my_extension_cache');
});
```

#### `typost_font_uploaded`

Fired after a font kit is successfully uploaded and processed. Receives an array of font entry objects that were added (a single ZIP kit may contain multiple font files).

```php
add_action('typost_font_uploaded', function($font_entries) {
    // Example: Parse variable font axes on upload
    foreach ($font_entries as $entry) {
        $axes = parse_font_axes($entry['file_path']);
        if ($axes) {
            update_option('my_extension_axes_' . $entry['id'], $axes);
        }
    }
}, 10, 1);
```

**Parameters:**
- `$font_entries` (array) — Array of font entry objects that were added from the kit

#### `typost_font_deleted`

Fired after a font is successfully deleted. Receives the font ID and the deleted font's data.

```php
add_action('typost_font_deleted', function($id, $font_data) {
    delete_option('my_extension_axes_' . $id);
}, 10, 2);
```

**Parameters:**
- `$id` (string) — The deleted font's ID
- `$font_data` (array) — The deleted font's data array

#### `typost_after_weight_checkboxes`

Fired after the weight checkboxes in font edit forms on the admin page. Use this to inject additional per-font controls (e.g., variable font axis configuration).

```php
add_action('typost_after_weight_checkboxes', function($font, $prefix) {
    // $font  — Font data array
    // $prefix — Form prefix string ('font', 'adobe', or 'manual')
    echo '<div class="my-extension-font-options">';
    echo '<label><input type="checkbox" /> Enable Variable Font</label>';
    echo '</div>';
}, 10, 2);
```

**Parameters:**
- `$font` (array) — The font data array for the current font being edited
- `$prefix` (string) — Form field prefix: `'font'` (uploaded), `'adobe'`, or `'manual'`

#### `typost_font_saved`

Fired after a font's settings are saved via PATCH endpoints (fallback updates, weight changes, etc.). Use this to save extension-specific per-font data.

```php
add_action('typost_font_saved', function($id, $font_data, $type) {
    // Save extension data for this font
    update_option('my_extension_font_' . $id, $my_data);
}, 10, 3);
```

**Parameters:**
- `$id` (string) — The font's string ID (e.g., `'kit-123-inter'`)
- `$font_data` (array) — The updated font data array
- `$type` (string) — Font type: `'uploaded'`, `'adobe'`, or `'manual'`

#### `typost_admin_tab_content_{tab_id}`

Fired to render the content of an extension-registered admin tab. The `{tab_id}` is the `id` value from your tab registration.

```php
add_action('typost_admin_tab_content_my-tab', function($instance) {
    echo '<h2>My Extension Settings</h2>';
    echo '<p>Configure your extension here.</p>';
});
```

#### `typost_admin_tab_after_{tab_id}`

Fired at the end of each built-in tab panel. Use this to append content to existing tabs.

Available tab IDs: `presets`, `fonts`, `options`, `accessibility`, `replacements`, `help`

```php
add_action('typost_admin_tab_after_fonts', function($instance) {
    echo '<div class="my-extension-font-info">';
    echo '<h3>Variable Font Axes</h3>';
    // Additional font information
    echo '</div>';
});
```

#### `typost_admin_options_rows`

*Since 2.3.0.* Fired inside the Options tab settings table, after the core rows. Use it for a single editor-behaviour setting that would not justify a tab of its own — every such option then lives in one place.

Echo complete `<tr>` rows. Mark checkbox inputs with `data-typost-option="1"` so the tab's AJAX save collects them, and register the option key with [`typost_admin_options_checkboxes`](#typost_admin_options_checkboxes) so it is actually persisted.

```php
add_action('typost_admin_options_rows', function($instance) {
    ?>
    <tr>
        <th scope="row"><?php esc_html_e('My Toolbar Button', 'my-extension'); ?></th>
        <td>
            <input type="checkbox" id="my_ext_toolbar" name="my_ext_toolbar"
                   value="1" data-typost-option="1"
                   <?php checked(get_option('my_ext_toolbar', false)); ?> />
            <label for="my_ext_toolbar"><?php esc_html_e('Show the button', 'my-extension'); ?></label>
        </td>
    </tr>
    <?php
});
```

Expose the value to the editor through [`typost_editor_data`](#typost_editor_data). That filter runs *after* the localized-data transient is read, so a toggle takes effect immediately rather than when the hour-long cache expires.

### PHP Filters

#### `typost_editor_data`

Filter the data passed to the block editor via `wp_localize_script()`. Add your extension's data to `typostData`.

```php
add_filter('typost_editor_data', function($data) {
    $data['myExtensionSettings'] = get_option('my_extension_settings', array());
    return $data;
});
```

**Note:** This data is cached in a transient. The nonce is always injected fresh (not cached).

`wp_localize_script()` casts scalars to strings, so booleans arrive as `"1"` / `""` — truthy and falsy as expected, but never `true`/`false`. Fields worth knowing about:

- `blockEnterLineBreak` *(since 2.3.0)* — `"1"` when Enter inside a Typography Stylist block inserts a line break (the default), `""` when Enter starts a new block. The editor itself does not read this: the behaviour is driven by core's `splitting` block support, added server-side in `filter_block_splitting_support()`, so `wp.blocks.hasBlockSupport('typost/block', 'splitting', false)` is the authoritative check inside the editor. The localized value is here for extensions that need the user's setting without reaching into the block registry.
- `newFontSizeUnit` *(since 2.3.2)* — `"rem"` (the default) or `"px"` when Settings → Typography Stylist → Options → "Write new font sizes in px" is on (#248). The unit new content writes its font sizes in. An extension that creates a `typost/block` in code should pass `fontSizeUnit` with this value: block.json's `rem` default also decides how saved blocks parse, so it cannot follow the setting. An extension that writes a new inline font size should write it in this unit. `getNewFontSizeUnit()` in `assets/js/font-size-units.js` reads it.
- `boldguard` *(since 2.4.0)* — `"1"` when Settings → Typography Stylist → Options → "Boldguard: show only the real faces of a font" is on (the default), `""` when it is off (#466). With it on, the plugin's CSS stops the browser from drawing a fake bold or italic for the text the plugin styles, and the weight controls warn about a weight the font has no face for. Editor data cached before 2.4.0 has no key: read a missing key as on, as `isBoldguardEnabled()` in `assets/js/font-weights.js` does.
- `fonts[].has_italic`, `adoptedWpFonts[slug].has_italic` *(since 2.4.0)* — `true` when the font has an italic or oblique face, `false` when it has none, absent when the plugin does not know (Adobe Fonts, manual fonts, a font with no face data) (#466). Read it as `available_weights` is read: `buildFontOptions()` in `assets/js/font-options.js` puts it into `fontIdMap[id].hasItalic` (`null` when absent).

#### `typost_admin_localize_data`

Filter the data passed to the admin page via `wp_localize_script()`.

```php
add_filter('typost_admin_localize_data', function($data) {
    $data['myExtensionData'] = get_option('my_extension_data', array());
    return $data;
});
```

#### `typost_admin_tabs`

Filter the array of admin settings tabs. Add your own tabs or modify existing ones.

```php
add_filter('typost_admin_tabs', function($tabs) {
    $tabs[] = array(
        'id'       => 'my-tab',
        'label'    => __('My Extension', 'my-text-domain'),
        'priority' => 25, // Between Font Features (20) and Options (30)
    );
    return $tabs;
});
```

**Tab properties:**
- `id` (string) — Unique tab identifier, used in `data-tab` attribute and action hooks
- `label` (string) — Display text for the tab button
- `priority` (int) — Sort order (lower = further left). Built-in tabs: Fonts=10, Features=20, Options=30, Accessibility=40, Replacements=50, Help=100

#### `typost_font_card_badges`

Filter the extension badge HTML rendered in each font card header on the Custom Fonts tab. Extension badges render **before** the source pills (Uploaded, Adobe Fonts, WP Library, …) so state badges like the Variable Fonts module's "Variable" pill lead the row. Return accumulated HTML — always append to (never replace) the incoming value, since multiple extensions may add badges. Output is passed through `wp_kses_post()`.

```php
add_filter('typost_font_card_badges', function($badges, $font, $type) {
    // $type is 'uploaded', 'adobe', 'manual', or 'wplibrary'
    // $font is the entry being rendered (wplibrary entries have slug, not id)
    if (my_extension_applies_to($font)) {
        $badges .= '<span class="typost-font-type-badge my-badge">' .
            esc_html__('My Badge', 'my-text-domain') . '</span>';
    }
    return $badges;
}, 10, 3);
```

The bundled Variable Fonts module uses this to show a "Variable" pill (with the configured axis tags in its tooltip) on variable fonts.

#### `typost_admin_options_checkboxes`

*Since 2.3.0.* Register option keys for checkboxes you rendered on [`typost_admin_options_rows`](#typost_admin_options_rows), so that both the Options tab's AJAX save and its no-JavaScript POST fallback persist them. Values are stored as `'1'` / `'0'`.

```php
add_filter('typost_admin_options_checkboxes', function($options) {
    $options[] = 'typost_my_extension_toolbar';
    return $options;
});
```

Keys must be prefixed `typost_`; anything else is ignored. This is deliberate — an extension may add its own settings to the form, not use it to write arbitrary WordPress options.

These options are also exported with the Options section of an export file (since 2.3.5). Give each one a label and a default with [`typost_export_option_details`](#typost_export_option_details).

#### `typost_export_option_details`

*Since 2.3.5.* The label and default of each checkbox registered with [`typost_admin_options_checkboxes`](#typost_admin_options_checkboxes), for the Options section of an export file (#205). The import preview shows the label next to the value on this site and the value in the file. The default is the value when the option was never saved. Without an entry, the preview shows the option name and treats an unsaved option as off.

```php
add_filter('typost_export_option_details', function($details) {
    $details['typost_my_extension_toolbar'] = array(
        'label'   => __('Add a My Extension button to the block toolbar', 'my-extension'),
        'default' => true,
    );
    return $details;
});
```

#### `typost_available_features`

Filter the list of available OpenType features.

```php
add_filter('typost_available_features', function($features) {
    // Add a custom feature
    $features[] = array(
        'id'          => 'cv01',
        'name'        => 'Character Variant 1',
        'category'    => 'alternates',
        'description' => 'First character variant set',
    );
    return $features;
});
```

#### `typost_presets`

Filter the presets list (saved and default presets combined).

```php
add_filter('typost_presets', function($presets) {
    $presets[] = array(
        'id'       => 'my-preset',
        'name'     => 'Custom Preset',
        'features' => array('liga', 'dlig', 'ss01'),
        // Optional. A font-family stack; the inline format resolves it to the
        // matching plugin font and writes var(--font-N). Since 2.3.2.
        'fontFamily' => 'Fraunces',
    );
    return $presets;
});
```

A preset without `fontFamily` keeps the font of the selected text.

#### `typost_force_enqueue_font_ids`

*Since 2.1.0.* Force specific fonts (by numeric font ID) to load on every frontend page, even when the post-content scan finds no styled content. Use this when your theme or extension references a font's `--font-N` CSS variable from its own stylesheets — the content scan can't see those references, so without this filter neither the variable definitions nor the @font-face rules would be output.

```php
add_filter('typost_force_enqueue_font_ids', function($ids) {
    // e.g. fonts assigned to theme color schemes
    $ids[] = 12;
    $ids[] = 27;
    return $ids;
});
```

**Details:**
- Return an array of positive integer font IDs; invalid entries are discarded.
- Forced IDs are resolved through the font-replacement chain, so referencing a deleted font's ID loads its replacement (and keeps the alias variable).
- Forcing any ID causes the `--font-N` variables `<style>` block and the frontend stylesheet handle to be output on all pages.
- Since 2.4.0, a frontend page declares only the `--font-N` variables of the fonts that it uses. Theme CSS that writes `var(--font-N)` must add its fonts with this filter. In a block theme, the fonts of the blocks that the template renders (template parts, synced patterns, query loops) load without this filter.
- The result is memoized per request and feeds transient cache keys — callbacks must return stable output for a given request.

#### `typost_content_font_ids`

*Since 2.3.0.* Report font IDs that a piece of content uses indirectly. The frontend font scan recognizes `data-font`, `data-font-id` and `--font-N`. Content styled only through a class — a `<span data-style-id="N">` or a block with `typost-ps-N` — names no font, so the scan cannot see it. Return the numeric font IDs those references stand for and core enqueues their `@font-face` and `--font-N` variables for that page only. The bundled Paragraph Styles module uses this filter.

```php
add_filter('typost_content_font_ids', function($ids, $content) {
    if (preg_match_all('/data-my-preset=["\'\\\\]*(\d+)/', $content, $m)) {
        foreach ($m[1] as $preset_id) {
            $ids[] = my_plugin_font_id_for_preset((int) $preset_id);
        }
    }
    return $ids;
}, 10, 2);
```

**Details:**
- `$content` is the raw post content plus its rendered form for the page scan, and a block's `content` attribute for the block scan — attribute JSON escapes quotes, so match `["\'\\\\]*` around values.
- Return an array of positive integer font IDs; invalid entries are discarded. IDs resolve through the font-replacement chain like every other detected font.
- Results are cached per post for 12 hours with the rest of the detection. When the data behind your IDs changes, call `Typost::get_instance()->clear_font_detection_cache()`. Call it on saves, not on every request: every page then scans its fonts and builds its font CSS again. Under a persistent object cache (Redis, Memcached) it does not flush the object cache (since 2.4.0): it makes the plugin's cached values old and keeps the other cached values of the site.
- Unlike `typost_force_enqueue_font_ids`, this loads fonts only on pages whose content references them.

#### `typost_measured_layout_classes`

*Since 2.4.0.* Add the classes of elements whose layout depends on measurements of their font. When Options → "Adobe Fonts loading" is "Show text first", an Adobe Fonts kit stops blocking the first paint, except when the page uses one of its fonts in such an element. Core marks fit-to-width text (`typost-fit`) and a First Letter Hang written inline (`--typost-hang`). The bundled Paragraph Styles module adds the `typost-ps-N` class of each style that has a First Letter Hang.

```php
add_filter('typost_measured_layout_classes', function($classes, $html) {
    $classes[] = 'my-measured-headline';
    return $classes;
}, 10, 2);
```

**Details:**
- `$html` is the markup that the plugin scans for the current page: the saved content, the synced patterns it uses, in a block theme the template rendered before `wp_head`, and in a classic theme the rendered content of a post that shows content from elsewhere (a Query Loop, a template part or a pattern). Return only the classes this markup can contain.
- The fonts of a marked element are the `data-font`, `data-font-id` and `--font-N` references in the element and in its content, and the IDs that `typost_content_font_ids` returns for it.
- An element whose opening tag names no font gets its font from the theme. Then every kit that loads on all pages, or that `typost_force_enqueue_font_ids` forces, also keeps blocking.
- A class name can contain only letters, digits, `-` and `_`. Other entries are ignored.
- The filter runs only on frontend requests that load a kit, with "Show text first" selected. Nothing is cached.
- Limit: a paragraph style that a theme forces onto pages (`typost_force_enqueue_paragraph_style_ids`) and that has a First Letter Hang counts as measured only where its class is in the scanned markup: the content of the post (or of each listed post), its synced patterns, in a block theme the template rendered before `wp_head`, and in a classic theme the rendered content of a post that shows content from elsewhere. Where the class is only in markup that the scan does not read (classic theme templates, widgets), this filter cannot mark it, and the kit of the style's font does not wait for that text. Then the hang does not line up until the font loads. To keep the kit waiting, keep "Wait for the font" (the default).
- The Paragraph Styles callback adds only the styles that the markup names. It does not add the styles that their GREP or nested rules apply (`with_rule_targets()`). It is not verified whether a hang of such a target style applies.

#### `typost_font_preload_limit`

*Since 2.4.0.* Change how many font files a frontend page preloads. When Options → "Font Preloading" is on (the default), the page gets a `<link rel="preload" as="font" crossorigin>` for one file of each font that its content or its template names and whose `@font-face` rules the plugin prints, up to this limit. The default is 3.

```php
add_filter('typost_font_preload_limit', function($limit) {
    return is_front_page() ? 1 : $limit;
});
```

**Details:**
- The limit counts files, across all fonts of the page. A font gets a preload only when one file serves all its weights, because the font scan finds which fonts a page uses, not their weights: all its upright faces (`font-style: normal`; all its faces when it has none) load the same file. For example one static face, or one variable face. A font with separate files for different weights gets no preload and does not count, and neither does a variable face beside a static face whose weights overlap (browsers do not use the same one). The file is the first entry of the face's `src` in a format that the browser loads, with the same URL as the `@font-face` rule. When that entry has no format and no known file extension, a `tech()` hint, or a `data:` URI, the font gets no preload.
- Fonts count in this order: the font IDs in the content, then the fonts of the blocks a block theme renders before `wp_head`, then font family names (`data-font`). These fonts get no preload: a font that only `typost_force_enqueue_font_ids` names (theme CSS can use it on some pages only), a font that loads on all pages but that the page does not name, fonts whose faces WordPress prints (Font Library fonts active in the global styles), and Adobe Fonts.
- Return `0` to turn preloading off for the page. A negative number counts as `0`. A value that is not a number gives the default.
- The limit does not change the Adobe Fonts `preconnect`: a page that loads a kit always gets one `<link rel="preconnect" crossorigin>` for each kit host while the option is on.
- The filter runs only on frontend pages that print plugin font CSS and use one of its fonts, with the option on. It does not run in the admin, the editor, feeds, embeds or REST requests.

#### `typost_export_sections`

*Since 2.3.5.* Add a section to the export file that Settings → Typography Stylist → Export & Import writes and reads (#205). Core registers `presets`, `options` and `featureVisibility` with this filter, the bundled Paragraph Styles module `paragraphStyles`, and the bundled Variable Fonts module `variableFonts`. See [Export Sections](#export-sections) for the section definition and the rules a section must follow.

```php
add_filter('typost_export_sections', function($sections) {
    $sections[] = array(
        'id'         => 'myExtension',
        'label'      => __('My extension settings', 'my-extension'),
        'capability' => 'manage_options',
        'options'    => array('typost_my_extension_settings'),
        'export'     => 'my_extension_export',
        'preview'    => 'my_extension_preview',
        'import'     => 'my_extension_import',
    );
    return $sections;
});
```

#### `typost_font_axis_tags`

*Since 2.3.5.* The variable font axis tags defined for a font, by numeric font ID. Import uses it to warn when an imported paragraph style sets an axis that the font on the receiving site does not define. The bundled Variable Fonts module answers from its axis definitions (an empty array for a font with none). `null`, the default, means "unknown", and import then gives no axis warning.

```php
add_filter('typost_font_axis_tags', function($tags, $font_id) {
    if (42 === $font_id) {
        return array('wght', 'opsz');
    }
    return $tags;
}, 10, 2);
```

#### `typost_force_enqueue_paragraph_style_ids`

*Since 2.3.1.* Print the CSS rules of specific paragraph styles on every frontend page. A single post or page prints the rules only for the styles that it uses. A page that lists posts (an archive, the blog page, search results) prints every style. Use this filter when your theme or extension puts a `typost-ps-N` class or a `data-style-id` attribute in markup that the plugin does not scan.

```php
add_filter('typost_force_enqueue_paragraph_style_ids', function($ids) {
    // e.g. a theme template that puts typost-ps-3 on the site title
    $ids[] = 3;
    return $ids;
});
```

**Details:**
- Return an array of style IDs. Integers and legacy `ps_…` IDs are accepted. Other entries are discarded.
- The fonts of these styles load on every page too, through `typost_force_enqueue_font_ids`.
- The result is memoized per request. Callbacks must return stable output for a given request.
- You do not need this filter for blocks. The plugin scans the queried post, the synced patterns in it, and, on a classic theme, the block widgets. It also records the styles of every block as it renders. A block theme renders its template parts before `wp_head`, so their styles print in the head. A block that renders after `wp_head` (for example a block in a custom query loop) gets its rules in a second `<style>` element at the end of `wp_footer`. Markup that is not a block, such as a classic text widget or a template file, needs this filter.
- Content loaded by AJAX does not run `wp_head` or `wp_footer`, so it can use only the rules that the page that loads it printed. A "load more" button on an archive is safe, because archives print every style. If a single post or page loads content by AJAX (for example related posts), add the style IDs of that content with this filter. The core Query Loop block's own pagination is not affected: it copies the `<style>` elements of the page it loads.

#### `typost_check_full_content_on_archives`

Filter whether the frontend font scan reads the full content of a post on a page that lists posts (an archive, the blog page, search results). The filter runs only for a post that has no manual excerpt and no `<!--more-->` tag. For other posts, the scan reads the excerpt or the content before the tag. The default comes from Settings → Typography Stylist → Options → "Archive Page Font Detection", which is on by default. Return `false` when your theme shows such posts as plain text excerpts: the scan then reads no content for the post, so the fonts of that post do not load on the page.

```php
add_filter('typost_check_full_content_on_archives', function($check_full_content, $post) {
    // e.g. the theme shows only a plain text excerpt for posts in this category
    if (has_category('news', $post)) {
        return false;
    }
    return $check_full_content;
}, 10, 2);
```

**Parameters:**
- `$check_full_content` (bool) — `true` when the Options setting is on (the default), else `false`
- `$post` (WP_Post) — The post in the list

**Details:**
- Frontend only, on pages that are not singular. It runs for the posts of the main query when the font detection is not cached, and it can run more than once for a post. The result goes through [`typost_archive_post_content`](#typost_archive_post_content).
- Results are cached for 12 hours for each list of posts. When what your callback returns changes, call `Typost::get_instance()->clear_font_detection_cache()` (on saves, not on every request).

#### `typost_archive_post_content`

Filter the part of a post that the frontend font scan reads on a page that lists posts (an archive, the blog page, search results). The default is the manual excerpt when the post has one, else the content before the first `<!--more-->` tag, else the full content (or `''` when [`typost_check_full_content_on_archives`](#typost_check_full_content_on_archives) returns `false`). Use this filter when your theme uses other rules to decide what it shows of a post in a list.

```php
add_filter('typost_archive_post_content', function($content_to_check, $post) {
    // e.g. the theme shows the full content of sticky posts
    if (is_sticky($post->ID)) {
        return $post->post_content;
    }
    return $content_to_check;
}, 10, 2);
```

**Parameters:**
- `$content_to_check` (string) — The content that the default rules chose
- `$post` (WP_Post) — The post in the list

**Details:**
- Frontend only, on pages that are not singular. It runs for the posts of the main query when the font detection is not cached, and it can run more than once for a post. The scan reads the returned content as saved and as rendered (see [`typost_use_full_content_filter`](#typost_use_full_content_filter)).
- Results are cached for 12 hours for each list of posts, like `typost_check_full_content_on_archives`.

#### `typost_use_full_content_filter`

Filter whether the frontend font scan renders post content with the full `the_content` filter instead of `do_blocks()`. The default is `false`. Return `true` only when another plugin adds font references to content through `the_content` and the scan must find them.

**Security and performance:** with `true`, the scan runs shortcodes, oEmbed and every other `the_content` callback again for each post it reads, also for the posts on a page that lists posts. These callbacks can run code, call external services, count page views or send notifications, and the first, uncached page load gets slower.

```php
add_filter('typost_use_full_content_filter', '__return_true');
```

**Parameters:**
- `$use_full_content_filter` (bool) — `false`

**Details:**
- Frontend only, when the font detection is not cached: for the queried post on a single post or page, and for the posts of the main query on a page that lists posts. The result is cached for 12 hours with the rest of the detection.
- The scan always reads the content as saved too. This filter changes only how the scan renders the copy that it reads with it.

---

## Theme CSS Switches

### Plain Typography Switch

*Since 2.3.5.* Use this switch when your theme lets a reader choose plain text, for example a "Simplify typography" toggle in a reader panel. Turn it on for an element, and all plugin content in that element changes:

- No First Letter Hang moves a letter or a line into the margin. This applies to Typography Stylist blocks and to core Paragraph and Heading blocks with a paragraph style.
- Fit-to-width lines that had a hang get smaller, so they still fill the block and do not go past its end edge. This also applies to content saved before 2.3.5.
- The OpenType features of the plugin are reset to `font-feature-settings: normal` (class only, see below). The reset applies to every `.typost-styled` element and its descendants, so it also removes features that your theme sets on those elements (for example `onum` on headings). The font keeps its default features, such as standard ligatures and kerning. The Case setting (All Caps, Small Caps and others) does not change. Small caps from the `smcp` and `c2sc` feature toggles are features, so they are reset.
- A paragraph style's outline is removed, and outline-only text (a transparent fill) takes the text color of its parent element (class only, see below). Other text colors of a style do not change.
- The feature reset and the outline change do not apply to block editor content, also when a page shows the editor on the frontend.

Add the `typost-plain` class to the element, or to an ancestor, such as `<body>`:

```js
// Reader panel toggle
toggle.addEventListener('change', () => {
    document.body.classList.toggle('typost-plain', toggle.checked);
});
```

You can also set the custom property `--typost-plain: 1` in your own CSS. The property removes the hangs only, because a custom property cannot change `font-feature-settings`. It also keeps the outline, because outline-only text with no outline does not show:

```css
/* Hangs off, features kept */
.my-reader-mode {
    --typost-plain: 1;
}
```

**Details:**
- The change applies at once, with no page reload. The frontend loads no script for it.
- With the switch off, content looks the same as before 2.3.5, and saved blocks stay valid.
- The switch works on the frontend only. The editor shows the hang that the author set.
- Fit-to-width lines are not measured again. When the feature reset changes the width of letters (for example a swash capital in place of a plain capital), a line can be a little wider or narrower than the block. A theme rule such as `* { font-feature-settings: normal !important }` has the same result.
- Do not use `--typost-hang-on`. It is internal, and the plugin sets it for centered and end-aligned text.
- Do not set `--typost-plain-outline` or `--typost-plain-fill`. They are internal, and the `typost-plain` class sets them together. If you set only `--typost-plain-outline`, outline-only text does not show.

---

## JavaScript Hooks

### The `window.typostHooks` System

Typography Stylist provides a lightweight action/filter system on `window.typostHooks` that mirrors WordPress PHP hooks. It is available in both the inline editor (block-editor.js) and the Typography Stylist block (edit.js). The page has one registry: the editor script that loads first installs it, and the other script keeps it, with the callbacks that you added to it.

```javascript
// Actions — execute callbacks, no return value
window.typostHooks.addAction(hookName, callback, priority);
window.typostHooks.doAction(hookName, ...args);
window.typostHooks.removeAction(hookName, callback);

// Filters — execute callbacks, return modified value
window.typostHooks.addFilter(hookName, callback, priority);
window.typostHooks.applyFilters(hookName, value, ...args);
window.typostHooks.removeFilter(hookName, callback);
```

**Parameters:**
- `hookName` (string) — The hook name to register or fire/remove
- `callback` (function) — The function to execute. Must be a named or stored reference for removal
- `priority` (number, optional) — Execution order, lower runs first (default: 10). Callbacks with the same priority run in the order you added them. `0` counts as the default, 10.

**Removing hooks:** To remove a callback, you must pass the same function reference that was used when adding it. Anonymous functions cannot be removed — store the callback in a variable first:

```javascript
// Store the callback so it can be removed later
var myFilter = function(state, editorType) {
    if (editorType === 'inline') {
        state.customField = 'value';
    }
    return state;
};
window.typostHooks.addFilter('typost_current_editor_state', myFilter, 10);

// Later, to clean up:
window.typostHooks.removeFilter('typost_current_editor_state', myFilter);
```

**Changing a hook during its call** (*since 2.5.0*): each `doAction()` and `applyFilters()` call runs the callbacks that the hook has when the call starts.
- A callback that an earlier callback of the same call removes does not run in that call.
- A callback that you add during the call runs from the next call.

Every other callback runs one time. Before 2.5.0, a removed callback still ran in that call, and a callback added with a lower priority than the callback that was running made one callback run two times and another not run.

**Container lifecycle:** Each hook point renders a `<div class="typost-hook-point" data-hook="...">` and fires its action **once per container mount** — actions do not re-fire on ordinary editor re-renders, so render your UI once and manage its own state from there. The **font-dependent hook points** (`typost_weight_control`, `typost_inline_after_font_controls`, `typost_qft_after_font_controls`, `typost_inspector_after_font_weight`) are keyed to the active font: when the font changes, the old container (and everything you rendered into it) is destroyed, a fresh container mounts, and the action fires again with the new state. Don't cache references to these containers across font changes.

**When a container leaves the page** (*since 2.4.0*): a container leaves the page when its dialog closes, when the block sidebar shows another block, and when a font-dependent hook point gets a new container. For every hook container (the inline editor, the Quick Feature Toggles and the block sidebar), core then unmounts the root that you rendered into the container itself with `wp.element.render()`, so your component's effects clean up (unsubscribe from `wp.data`, clear timers) as they do for any unmount. This works with React 18 and with React 19, where the Gutenberg plugin's compatibility layer supplies `wp.element.render()`. Core does this a moment after the container leaves, never while it is on the page. When the sidebar goes from one block to another, the new block's containers mount and fire their actions before the old roots are unmounted: do not let a new mount take state from one whose container is no longer connected. Core does not know about a root that you render into an element that you append to the container, or a root that you make with `createRoot()`: unmount it yourself when your element leaves the page (the bundled modules watch `isConnected` with a `MutationObserver`). Make a `createRoot()` root on an element that you append to the container, never on the container itself, as the [React example](#react-wpelement-example) does: other extensions and the bundled modules render into the same container, and two roots on one element conflict (React warns, the first commit of a `createRoot()` root empties the container, and the unmount of a `render()` root in it then throws). The Paragraph Styles and Variable Fonts panels and the Glyphs button render into an element of their own, which they add to the container as soon as the commit that fired the hook is over, so a `render()` into the container itself at any priority keeps working beside them. Their elements therefore come after the content that your action adds, whatever its priority, and they are not in the container yet while your action runs: do not position your UI by reading the container's children in the action. When the block sidebar shows another block, it also mounts the last block's containers in a panel that is not in the document and fires their actions: unmount a root that you make there too. Before 2.4.0 nothing was unmounted, and each open of a dialog left one more copy of your UI mounted.

### Inline Editor Hook Points

These hooks fire inside the inline editor modal (the "T" toolbar button popover). Each receives a container DOM element and the editor's current state.

| Hook Name | Location | Typical Use |
|---|---|---|
| `typost_inline_modal_top` | After sticky notice, before font controls | Paragraph Style panel |
| `typost_inline_after_font_controls` | After font weight selector | Variable font axes |
| `typost_inline_before_features` | Before "Individual Features" section | Glyphs panel |
| `typost_inline_after_features` | After feature toggle panels | Additional feature sections |
| `typost_inline_modal_bottom` | Before action buttons | Custom actions |

```javascript
window.typostHooks.addAction('typost_inline_modal_top', function(containerEl, state) {
    // containerEl is a <div> — render your UI into it
    // state contains: selectedFont, selectedFontId, selectedFontWeight,
    //                 selectedFeatures, letterSpacing, lineHeight, etc.
}, 10);
```

### Quick Feature Toggle Hook Points

These hooks fire inside the Typography Stylist block's Quick Feature Toggle popover (appears when text is selected within the block).

| Hook Name | Location | Typical Use |
|---|---|---|
| `typost_qft_modal_top` | After drag notice | Paragraph Style panel |
| `typost_qft_after_font_controls` | After font weight | Variable font axes |
| `typost_qft_before_features` | Before feature summary | Glyphs panel |
| `typost_qft_after_features` | After feature toggles | Additional sections |

```javascript
window.typostHooks.addAction('typost_qft_modal_top', function(containerEl, state) {
    // state contains: fontId, fontWeight, fontSize, letterSpacing,
    //                 lineHeight, features, etc.
}, 10);
```

The `typost_qft_after_font_controls` state also includes `inlineFontFamilyAtSelection` (the numeric font ID of an inline font at the current selection, if any) so extensions can prefer the inline font over the block-level `fontId`.

*Since 2.2.2* the `typost_weight_control` and `typost_qft_after_font_controls` states also include `fontVariationSettings` (string) — the `data-font-variation-settings` value of the innermost styled span at the current selection, falling back to the block attribute, `''` when neither is set. The inspector-side hook states (`typost_weight_control` in the sidebar, `typost_inspector_after_font_weight`) carry the block attribute. Extensions should initialize axis controls from this instead of walking the DOM selection, which fails in an iframed editor canvas.

### Inspector Controls Hook Points

These hooks fire inside the Typography Stylist block's sidebar Inspector Controls.

| Hook Name | Location | Typical Use |
|---|---|---|
| `typost_inspector_top` | Before all panels (top of sidebar) | Paragraph Style panel |
| `typost_inspector_after_font_weight` | After Font Weight panel | Variable font axes panel |
| `typost_inspector_before_features` | Before OpenType Features panel | Glyphs panel |
| `typost_inspector_after_features` | After OpenType Features panel | Additional feature panels |

```javascript
window.typostHooks.addAction('typost_inspector_after_font_weight', function(containerEl, state) {
    // state contains: fontId, features
}, 10);
```

### Block Toolbar Buttons

*Since 2.3.0.* The other hook points hand you a container element to render into; this one is a **filter returning descriptors**, because a toolbar button rendered from a foreign React root would sit outside the toolbar's roving tabindex and break keyboard navigation. Core renders your descriptor as a real `ToolbarButton`.

Buttons appear next to the Typography Stylist button — in the Typography Stylist block's toolbar (`qft`) and, for rich text blocks, in the inline format toolbar (`inline`).

**`typost_editor_toolbar_buttons`** (*since 2.3.0*, `typostHooks` filter, `(buttons, editor)`). Return the array of button descriptors with yours added. `editor` is `'qft'` or `'inline'`.

```javascript
window.typostHooks.addFilter('typost_editor_toolbar_buttons', function(buttons, editor) {
    return buttons.concat([{
        id: 'my-panel',            // required, unique — used as the React key
        icon: MyIconComponent,     // component or dashicon name
        label: 'My Panel',         // tooltip + accessible name
        isActive: false,           // optional pressed state
        editors: ['qft'],          // optional; omit to appear in both editors
        onClick: function(context) { openMyPanel(context); },
    }]);
}, 10);

// Register during script load. If your extension registers later (async or
// conditional loading), tell the editors to re-render:
window.typostHooks.doAction('typost_editor_toolbar_buttons_changed');
```

Descriptors without an `id` or a callable `onClick` are dropped.

**`typost_editor_toolbar_buttons_changed`** (*since 2.3.0*, `typostHooks` action, no arguments). Fire it after you add a toolbar button filter later than script load. Both editors then render their toolbars again. The bundled Glyphs panel and Paragraph Styles module fire it after they add their buttons.

**The click context** carries everything the panel needs, because no host modal was opened to gather it:

| Field | `qft` | `inline` |
|---|---|---|
| `source` | `'qft'` | `'inline'` |
| `clientId` | block client ID | — |
| `capturedSelection` | `{start, end, text, length}` or `null` | — |
| `savedSelectionStart` / `savedSelectionEnd` | — | offsets, or `null` |
| `selectedText` | selected text (`''` when none) | selected text (`''` when none) |
| `state` | resolved editor state | resolved editor state |
| `accessibility` | — | word-boundary state (see below) |
| `reopenHost` | `false` | `false` |

`context.state` carries two style ids: `paragraphStyleId` is the style on the block (or, in the inline editor, at the selection), and `selectionParagraphStyleId` (*since 2.3.0*) is the `data-style-id` of the span that covers the whole selected text, `0` when no single style does (a style over part of the selection does not count). In the inline editor the two are the same value. A panel that applies to a selection should treat the second as "active"; the block's style says nothing about the selected words.

**`typost_extension_panel_closed`** (*since 2.3.0*, `typostHooks` action, `(source, { range, reopenHost })`). Opening a second `Modal` from inside the inline editor's modal makes WordPress close the inline modal. A panel launched from inside it fires this action when it closes so the inline modal reopens where the author was; `range` is the host's saved selection (`{ start, end }`) as received from the `typost_inline_modal_top` / `typost_inline_modal_opened` hook state, and `reopenHost: false` means "do not reopen" (launched from the toolbar). `typost_glyphs_panel_closed` is the older, Glyphs-specific name for the same contract and keeps working. *Since 2.4.0* the action does nothing while the inline modal is still open (#541).

**`typost_glyphs_panel_closed`** (`typostHooks` action, `(source, { clientId, range, reopenHost })`). The bundled Glyphs panel fires it when it closes. For `source: 'inline'`, the inline editor handles it like `typost_extension_panel_closed`. For `source: 'qft'`, the Typography Stylist block with that `clientId` opens its Quick Feature Toggles modal again. With `reopenHost: false`, neither editor opens a modal.

**`typost-paragraph-style-apply-cancelled`** (*since 2.3.0*, `document` CustomEvent). Both editors ask before a paragraph style replaces styling the selected text already carries. When the author cancels, the editor fires this event with `detail: { source: 'inline' | 'qft', paragraphStyleId }` instead of applying, so the panel that dispatched `typost-apply-block-properties` can put its previous state back. Listen for it if your UI shows the applied style before the apply resolves.

**`typost-paragraph-style-edit-mode`** (*since 2.4.0*, `document` CustomEvent). The bundled Paragraph Styles module fires it when its edit mode ("Edit Style", #467) starts and when it ends. `detail: { clientId, styleId, source, active, restored, reason }`. `source` is the editor the mode began in: `'inspector'`, `'qft'` or `'inline'`. `active: true` is the start. At the end, `restored: true` means that the module is about to put the block's attributes back as they were when the mode started, with `updateBlockAttributes()`; the event comes before that write. `reason` is one of `'saved'`, `'cancel'`, `'escape'`, `'closed'`, `'deselected'`, `'browser'`, `'style-changed'` or `'block-removed'`; only `'saved'`, `'style-changed'` and `'block-removed'` keep the block as it is. An editor that holds changes it has not applied yet (a debounced control) drops them when `restored` is true, and reads its controls again after the restore has rendered. While the mode is on, the module locks post saving and autosaving with the lock name `typost-ps-style-edit`.

**`context.accessibility`** (inline editor) carries the word-boundary notice the editor's own modal would have shown, because a panel opened from the toolbar bypasses that modal entirely:

```js
{
    wordBoundaryWarning: '',      // '' when the selection is fine, or off in Settings → Accessibility
    canConvert: false,            // whether the conversion is offered as the fix
    convertBlockedMessage: '',    // why it isn't: a lock, a restrictive parent, or (since the
                                  // notice recommends converting) a block type with no mapping
    settingsUrl: '…&tab=accessibility',
}
```

If your panel can create inline spans, show this warning. To offer the fix, dispatch the conversion — it replaces the block, so close your UI at the same time:

```js
document.dispatchEvent(new CustomEvent('typost-convert-to-block', {
    detail: { source: 'inline', clientId: context.clientId || null },
}));
```

Two more details matter:

- **Use `context.state`, not the `typost_current_editor_state` filter.** That filter is only answered by the block holding the caret, so a block selected from List View would report the default font. The context state is resolved for the block whose toolbar was clicked.
- **`reopenHost: false`** means no host modal was open. If your panel closes by firing `typost_glyphs_panel_closed`, pass the flag through so the editors do not open a modal the author never asked for:

```javascript
window.typostHooks.doAction('typost_glyphs_panel_closed', source, {
    clientId: context.clientId,
    range: context.range,
    reopenHost: context.reopenHost !== false,
});
```

Insertion still goes through the `typost-insert-content` event exactly as it does from inside the editor panels — core has already recorded the selection from the context, so inserted text lands at the selection and successive insertions advance the caret.

### Weight Control Replacement

#### `typost_weight_control` (Filter)

Filter that determines whether the standard weight dropdown should be replaced by a custom control. Return `'default'` for the normal dropdown, `'hidden'` to suppress the weight control entirely (no wrapper section, no hook container — used e.g. for variable fonts without a `wght` axis), or any other value (e.g., `'variable'`) to replace it with a hook container.

```javascript
window.typostHooks.addFilter('typost_weight_control', function(type, fontId) {
    // Return 'variable' to replace the dropdown with a custom control
    if (fontHasVariableWeightAxis(fontId)) {
        return 'variable';
    }
    // Return 'hidden' to render no weight control at all
    if (fontShouldHideWeights(fontId)) {
        return 'hidden';
    }
    return type; // 'default' = normal dropdown
}, 10);
```

**Parameters:**
- `type` (string) — Current control type (`'default'` initially)
- `fontId` (number) — The active font's numeric ID

**Recognized return values:** `'default'` (normal dropdown), `'hidden'` (no control rendered), anything else (hook container fired via the action below).

**Checked in three locations:** inline editor, Quick Feature Toggle, Inspector Controls.

#### `typost_weight_control` (Action)

When the filter returns a non-default value, the core renders a hook container (`<div data-hook="typost_weight_control">`) and fires this action. Render your custom weight control into the container.

```javascript
window.typostHooks.addAction('typost_weight_control', function(containerEl, state) {
    // Render a custom weight slider into containerEl
    // state varies by editor:
    //   inline:    { selectedFontId, fontWeight, selectedFont, ... }
    //   qft:       { fontId, fontWeight, inlineFontFamily, inlineFontWeight, ... }
    //   inspector: { fontId, fontWeight }
}, 10);
```

### Convert to Block Capability

#### `typost_can_convert_to_block` (Filter)

*Since 2.3.0.*

Filters whether the inline editor offers **Convert to Typography Stylist Block** for the current selection. The core answer is computed each time the inline modal opens, from three facts:

1. The selected block is a `core/heading` or `core/paragraph` (nothing else has a conversion mapping).
2. `canRemoveBlock()` is true — the block is not locked, and not inside a locked template or pattern.
3. `canInsertBlockType( 'typost/block', rootClientId )` is true — the **parent block allows `typost/block` among its inner blocks**.

Point 3 is the one that surprises people. A block that restricts its children with `allowedBlocks` will refuse a Typography Stylist block unless it lists one, so the conversion is genuinely impossible there. When that happens the modal now says so and names the parent block, rather than silently rendering nothing.

If your theme or plugin has a container block that should accept Typography Stylist blocks, **add `typost/block` to that block's `allowedBlocks` list** — that is the real fix, and it also makes the block insertable by hand. Use this filter only when the capability genuinely needs to be decided elsewhere.

```javascript
window.typostHooks.addFilter('typost_can_convert_to_block', function(canConvert, context) {
    // context = { clientId, blockName, rootClientId, reason, parentTitle }
    if (context.reason === 'parent' && context.parentTitle === 'My Container') {
        return true; // this container handles typost/block itself
    }
    return canConvert;
}, 10);
```

**Parameters:**
- `canConvert` (boolean) — Core's answer.
- `context.clientId` (string) — Selected block's client ID.
- `context.blockName` (string) — Selected block's name.
- `context.rootClientId` (string) — Parent block's client ID (`''` at the top level).
- `context.reason` (string) — Why core said no: `'none'` (it said yes), `'unsupported'`, `'already'`, `'locked'`, `'parent'`.
- `context.parentTitle` (string) — Parent block's human title, or `''`.

Returning `true` clears the reason, so no stale explanation is shown next to a working button. Returning `false` hides the action without an explanation — if you want the user told why, keep the capability and disable your own container instead.

The `typost-convert-to-block` event converts the block that holds the inline editor, also a block that this filter does not offer the action for, such as a core Pullquote. Such a block keeps its text, whatever attribute holds it, and gets the tag `h2`. *Since 2.4.0* the event does nothing when the block that holds the caret is a Typography Stylist block: the block keeps all its settings and its text, no notice shows, and the event throws no error (#550). Before 2.4.0 the event replaced the block's settings with the inline editor's, which are the defaults in that block. *Since 2.4.0* a block with no text (only spaces, line breaks or empty elements) becomes a Typography Stylist block with only its tag, the site's size unit and `fontWeight: ''` (the theme's weight) (#412). It gets no settings from the inline editor and none from the source block. To decide that a block has no text, the editor reads the block's `content` attribute. When the block has no `content` attribute, it reads the text of the rich text field that holds the caret. *Since 2.4.0* the conversion stores the inline editor's `fontSizeMin`, `fontSizePreferred` and `fontSizeMax` only when its size is Responsive (or Fit to Width from a paragraph style). With Inherit or a fixed size, the new block gets the block's defaults (16, 32 and 64) (#421).

### New Blocks and Their Tag

*Since 2.4.0* the plugin registers one default inserter variation of `typost/block`, `typost-new-block`, so that a block from the inserter starts with the site's size unit and the heading level the author picked last (#410), and with no weight of its own (`fontWeight: ''`, #417). Its `isActive` matches a Typography Stylist block only when no other registered variation of the block matches it, so your own variation (with a function or an attribute-list `isActive`) is the active variation of the blocks it claims, whatever the registration order. Your variation's inserter item, and the blocks it claims, count in "Most used" under your own variation name, as before.

Code that reads the active variation of a Typography Stylist block (`wp.blocks.getActiveBlockVariation()` or `getActiveBlockVariation` on the blocks store) gets `typost-new-block` for every block that no other variation claims, where it got `null` before 2.4.0. The variation has no title, icon or description: treat it as "no variation". The result can still be `null`, so check for it. One known case is on WordPress 6.6 and later: another variation has an attribute-list `isActive` (for example `['className']`) and its `attributes` do not set that attribute. For a block that also does not set it, `typost-new-block` does not match, and core finds no match for the other variation. Do not register a second default variation for `typost/block`: core uses only one.

The remembered tag applies only to blocks from the inserter (the main and quick inserters, the slash command, and drag from the inserter). `wp.blocks.createBlock('typost/block', attributes)` with no `tagName` still gives `h2`, the block.json default. In the same way, with no `fontWeight` it gets `'400'`, the block.json default, which writes `font-weight: 400`; a block from the inserter has `fontWeight: ''` (no weight of its own, the theme's weight, #417): pass `fontWeight: ''` to get the same. Pass `tagName` to set the tag, and `fontSizeUnit` with the value of `typostData.newFontSizeUnit` (see `typost_editor_data`). Transforms and Convert to block take the tag of the source block, and duplicate, copy and paste, and patterns keep the stored tag.

### Admin jQuery Events

#### `typost:font-saved`

jQuery event triggered on `$(document)` after a font's settings are saved in the admin. Use this to save extension-specific data that was injected into the font edit form.

```javascript
$(document).on('typost:font-saved', function(e, data) {
    // data.fontId    — Font string ID (e.g., 'kit-123-inter')
    // data.type      — Font type: 'uploaded', 'adobe', or 'manual'
    // data.$card     — jQuery element of the font card
    // data.waitUntil — Since 2.1.0: register a promise the post-save refresh waits on
    var request = saveMyExtensionData(data.fontId, data.type); // e.g. $.ajax(...)
    if (typeof data.waitUntil === 'function') {
        data.waitUntil(Promise.resolve(request));
    }
});
```

**`waitUntil` (since 2.1.0):** after a font save, core refreshes the font list in place over the REST API (before 2.3 it reloaded the whole page). If your extension saves its own data asynchronously on this event, register the request via `data.waitUntil(promise)` — core waits for all registered promises to settle (with a 5-second cap) before refreshing, instead of the old fixed 1500 ms timeout your request had to race. Because the refreshed font-list fragment is server-rendered through the same template functions as the page itself, data your extension saved here is reflected in the swapped-in markup exactly as it would be after a reload.

#### `typost:fonts-added`

jQuery event triggered on `$(document)` after new fonts are successfully added in the admin — a webfont kit ZIP upload or an Adobe Fonts kit. Use this to post-process brand-new entries before the font list refreshes in place (e.g. the bundled Variable Fonts module auto-detects fvar axes here).

```javascript
$(document).on('typost:fonts-added', function(e, data) {
    // data.type      — How the fonts were added: 'uploaded' or 'adobe'
    // data.fonts     — Array of the new font entries as returned by the REST endpoint
    //                  (each has id, font_id, and source-specific fields like
    //                  css_content for uploads or css_url/font_family for Adobe)
    // data.$message  — jQuery element of the form's message area (append notices here)
    // data.waitUntil — Register a promise the post-add refresh waits on
    var work = processNewFonts(data.fonts); // e.g. detection + $.ajax saves
    if (typeof data.waitUntil === 'function') {
        data.waitUntil(work);
    }
});
```

**`waitUntil`:** same contract as `typost:font-saved`, but with a 15-second cap — listeners here may download and parse font binaries, which takes longer than a settings save. The refresh also waits a minimum delay so the success notice stays readable.

#### `typost:font-list-refreshed`

jQuery event triggered on `$(document)` after core swaps the Custom Fonts list in place (after a font save, add or delete — since 2.3 the page does not reload). The new cards are in the DOM and `typostAdmin` holds the refreshed data. Run here any setup your extension does on the font cards at page load; the old markup, and anything you set on it, is gone. Since 2.3.1.

```javascript
$(document).on('typost:font-list-refreshed', function(e, data) {
    // data.region — the #typost-fonts-region element that was re-rendered
    $(data.region).find('.my-extension-font-options').each(initMyOptions);
});
```

The bundled Variable Fonts module uses this to hide the weight checkboxes again for fonts set to "hide weights", and the Detect axes button for Adobe and custom fonts when the browser font parser is not available.

### Lifecycle Hooks

#### `typost_inline_modal_opened`

Fired when the inline editor modal opens. It also fires when the modal opens again after a panel that closed it (the Glyphs panel, the style browser) is closed. *Since 2.4.0* (#507), `paragraphStyleId` and `animationId` are then the selection's, as on the first open. *Since 2.4.0* (#541) the whole state is the state of a first open on the selection the author has then, including `selectedText`, `canConvert`, `wordBoundaryWarning` and the saved bounds. It does not fire when the modal is still open.

```javascript
window.typostHooks.addAction('typost_inline_modal_opened', function(state) {
    // state is the full editor state at time of opening
    // Use this to refresh data, re-render panels, etc.
}, 10);
```

#### `typost_inline_modal_closed`

Fired when the inline editor modal closes.

```javascript
window.typostHooks.addAction('typost_inline_modal_closed', function() {
    // Clean up any event listeners or timers
}, 10);
```

### State Communication

#### Reading Editor State

**`typost_current_editor_state`** (`typostHooks` filter, `(state, editorType)`). Use this filter to read the current editor state. Pass `{}` and the editor type, `'inline'` or `'qft'`:

```javascript
// Get state from whichever editor is active
var state = window.typostHooks.applyFilters('typost_current_editor_state', {}, 'inline');
// or
var state = window.typostHooks.applyFilters('typost_current_editor_state', {}, 'qft');
```

The returned state object includes:
- **Inline editor:** `editorType`, `fontId`, `explicitFontId`, `fontWeight`, `explicitFontWeight`, `selectionFontWeight`, `fontStyle`, `explicitFontStyle`, `textCase`, `fakeSmallCaps`, `fontSize`, `fontSizeMin`, `fontSizePreferred`, `fontSizeMax`, `letterSpacing`, `lineHeight`, `features`, `paragraphStyleId`, `fontVariationSettings`
- **QFT editor:** `editorType`, `fontId`, `explicitFontId`, `fontWeight`, `explicitFontWeight`, `selectionFontWeight`, `fontStyle`, `explicitFontStyle`, `fontSize`, `fontSizeMin`, `fontSizePreferred`, `fontSizeMax`, `letterSpacing`, `lineHeight`, `features`, `paragraphStyleId`, `selectionParagraphStyleId`, `hasSelection`, `selection`, `block`, `fontVariationSettings`, `initialHang`, `textCase`, `fakeSmallCaps`, `layeredConfigId`, `content`, `tagName`

*Since 2.3.4* the QFT state also tells a consumer when text is selected in the block (#303). `hasSelection` is `true` when the Quick Feature Toggles apply to an expanded range (the live selection, or the one captured when the modal opened). `selection` is then an editor state for that text alone: `fontId`/`explicitFontId`, `fontWeight`/`explicitFontWeight`, `fontStyle`/`explicitFontStyle`, `fontSize`, `fontSizeMin`, `fontSizePreferred`, `fontSizeMax`, `fitMaxSize`, `letterSpacing`, `lineHeight`, `features`, `fontVariationSettings` and, *since 2.3.5* (#309), `textCase`/`fakeSmallCaps`, each the value set on the selected text (its spans, or the paragraph style of a `data-style-id` span), never the block's or the theme's; `0`, `''`, `'inherit'`, `[]` or `true` (`fakeSmallCaps`) when the text sets none. It has no `initialHang` (block-only). With a caret only, `hasSelection` is `false` and `selection` is `null`. The bundled Paragraph Styles panel in the QFT modal captures, diffs and applies on `selection` when `hasSelection` is true; the Inspector's panel always uses the block-level keys. `block` holds the block attributes' own `explicitFontId`, `explicitFontWeight` and `explicitFontStyle`: the top-level explicit keys take these from the selected text first, so a panel that works on the whole block reads them from `block` instead.

*Since 2.3.0* both editors report the font style on two channels (`''` inherit, `'normal'`, `'italic'`, or `'oblique'` — the built-in Font Style controls only offer the first three, but `'oblique'` set by an extension through the apply event round-trips the full pipeline: span serialization, state reporting, and paragraph-style persistence/CSS). `fontStyle` is the *rendered* style at the selection — text italicized by an enclosing `<em>`/`<i>` reports `'italic'` even without its own setting; use it to render the right face (previews, the Glyphs panel's face pick). `explicitFontStyle` is only what was *set* — a `data-fontstyle` span, the popover's Font Style choice, or the block attribute — and is what consumers that persist the value must read: the bundled Paragraph Styles module captures it into saved styles, so semantic emphasis can't be baked into a style whose CSS could neither reproduce nor reset it.

*Since 2.3.2* the font weight also has two channels. `fontWeight` is the weight *rendering* at the selection: a weight span, the paragraph style on the selected text (its `data-style-id`; a `<strong>` inside the style span still renders bold), `<strong>` (QFT), then the block's or the theme's weight. Use it to draw previews and pick the face. `selectionFontWeight` is only the weight *stored* on the selected text, and `''` when the text inherits its weight. A `data-fontweight` counts as stored only when it renders: on a span with no `data-style-id`, or with its own inline `font-weight` (no CSS reads the attribute, and a span under a paragraph style can keep it without the inline declaration). A consumer that writes a span into the selection (the Glyphs panel's insertions) writes only this one: an inherited weight written inline overrides the style's class and stays behind when the style or the block weight changes later (#254).

*Since 2.3.3* the font and the weight each have an explicit channel, like `explicitFontStyle`. `fontId` is the font *rendering* at the selection: for text with no font of its own, it is the plugin font the theme gives the text (the Glyphs panel browses that font). `explicitFontId` is only a font *set* on the text: a `data-font-id` span, the font of the paragraph style on the selected text, the popover's font choice, or the block attribute, and `0` when the text inherits its font. `explicitFontWeight` is only a weight set on the text: a stored span weight, the weight the author picked in the popover, the weight of the paragraph style on the selected text, or (QFT) the block attribute; `''` when the text inherits its weight from the block, the theme or `<strong>`. The QFT state reports `''` only for a block with no weight of its own (see the next paragraph): the `'400'` default is a value, and the block writes it. Consumers that persist values read these two: the bundled Paragraph Styles module compares, saves and detaches only them, so the theme's font and weight are not written into a style or onto a span (#278). `explicitFontWeight` differs from `selectionFontWeight`: it includes the popover pick, the style's weight and the block attribute. A provider that does not report the explicit keys (an older version, an extension's editor) is read through `fontId` and `fontWeight`, as before.

*Since 2.4.0* a Typography Stylist block can have no weight of its own: its `fontWeight` attribute is `''` after "Remove all styling" in the block toolbar or "Reset Entire Block" in the sidebar, in a block made from an empty Paragraph or Heading, and when the author chooses "Theme default" in the sidebar's Font Weight select (#411, #412). The block then writes no `font-weight`, and the text renders at the weight of the theme, a paragraph style or a parent. For such a block the QFT state reports `''` for `explicitFontWeight` and `fontWeight` when the selected text has no weight of its own. Do not write `'400'` in place of `''`: it makes a bold heading normal. (The old "Reset Entire Block" also wrote `''`, so a provider could report it before 2.4.0 too.)

*Since 2.4.1* each weight in the state of both editors is a value that CSS `font-weight` takes: a number from 1 to 1000, or `normal`, `bold`, `bolder` or `lighter`, or `''`. This applies to `fontWeight`, `explicitFontWeight`, `selectionFontWeight`, `block.explicitFontWeight`, and `fontWeight` and `explicitFontWeight` in `selection`. A block attribute or a span's `data-fontweight` with another value is reported as `''`. When that value is on a span, `fontWeight` and `explicitFontWeight` report the block's weight, because the text renders at that weight.

*Since 2.4.0* the inline editor answers this filter only while it is mounted (#386). At each selection change the editor mounts a new inline editor: the old one stops answering and the new one starts, in one React commit. A call for `'inline'` in that moment (for example from a `wp.data.subscribe()` callback that runs during the commit) gets back the value you passed in, as when no inline editor exists. Treat a result with no `editorType` as "no state", and read it again on the next store change. Before 2.4.0 the new editor answered in that moment, with the state of an editor that was not mounted yet.

**Read the state after the store change, not in the `wp.data.subscribe()` callback.** The subscriber runs while the change is dispatched, before React renders the block. The Typography Stylist block answers `'qft'` with the values it had at its last render, so a read in the subscriber can return the state from before the change. Read it in a `setTimeout( …, 0 )` that the subscriber starts: React renders a store change before the next task. With React 18 a later store change usually corrected a stale read; with React 19 (the Gutenberg plugin) often no later change comes. The bundled Paragraph Styles panel reads the state this way since 2.4.0 (#527).

The `paragraphStyleId` field contains the active paragraph style ID (integer), or `0` if no style is applied. Extensions can use this to detect whether the current selection/block is associated with a saved style. *Since 2.5.0* (#203), when a style was deleted and replaced with another style, text that still has the deleted style's ID reports the ID of the replacement, in `paragraphStyleId` and in `selectionParagraphStyleId`. The saved content keeps the old ID. A style in `typostData.paragraphStyles` that replaces deleted styles has `aliases`, an array with their IDs (strings).

The `layeredConfigId` field contains the active layered font configuration ID (integer), or `0` if no layered font is applied. The `content` and `tagName` fields provide the block's current text content (HTML) and heading tag (e.g., `h2`) for use by extensions that need to render previews.

*Since 2.1.0* the QFT/inspector state also includes `animationConfigId` (integer, `0` when unset) — the active animation configuration ID used by the Animations extension.

*Since 2.3.2* the QFT/inspector state also includes `initialHang` (number in em, `0` when off): how far the block moves its first letter into the margin (First Letter Hang). The inline editor does not report it, because the hang works through `::first-letter`, which cannot reach an inline span. Treat an absent key as "not supported here", not as 0. The per-line values of a fit-to-width block are content, like its line sizes, and are not in the state.

*Since 2.3.3* both editors report `textCase` (`''` Default, `'none'` Normal, `'uppercase'`, `'lowercase'`, `'capitalize'`, `'small-caps'`, or `'all-small-caps'`) and `fakeSmallCaps` (boolean, `true` when unset; only meaningful with the two small caps values). The QFT/inspector state reports the block's setting at the top level; the case of the selected text is in `selection` (since 2.3.5). The inline editor reports the case stored on the selected span (`data-textcase` / `data-fakesmallcaps`), or the popover's choice while it is open; a theme's case or a case that only comes from a paragraph style's class is not the span's own and reports `''`. Treat an absent key (an older version) as "not supported here".

#### Writing Editor State

Dispatch a `typost-apply-block-properties` CustomEvent to programmatically apply properties to the editor. This is a generic mechanism — any extension can use it to set block attributes and inline editor state. *Since 2.4.0* (#541), with `source: 'inline'` and the inline modal closed, an event with no `paragraphStyleId` first loads the selected text's own properties, as a toolbar launch does, and applies after that.

```javascript
document.dispatchEvent(new CustomEvent('typost-apply-block-properties', {
    detail: {
        properties: {
            fontId: 12,
            fontWeight: '700',
            fontStyle: 'italic', // Optional (since 2.3.0): '' inherit / 'normal' / 'italic' / 'oblique'
            letterSpacing: 50,
            features: ['liga', 'dlig', 'ss01'],
            fontVariationSettings: '"wght" 700, "wdth" 100', // Optional: variable font axes
            initialHang: 0.15, // Optional (since 2.3.2): first letter hang in em; 'qft'/'inspector' only
            textCase: 'uppercase', // Optional (since 2.3.3): case; '' Default, 'none' Normal, …
            fakeSmallCaps: false, // Optional (since 2.3.3): with 'small-caps'/'all-small-caps' only
        },
        source: 'inline', // or 'qft' or 'inspector'
        // Optional: class-based styling (used by the bundled Paragraph Styles module)
        paragraphStyleId: 3,       // Integer style ID
        styleClass: 'typost-ps-3', // CSS class for Typography Stylist blocks
        // Optional (since 2.3.0): scope the paragraph style to the selected
        // text instead of the whole block. Omit for block-level, the default.
        applyTo: 'selection',
        // Optional (since 2.3.4): the style was just saved from the
        // selected text; skips the "replaces that styling" question when
        // the selection has one set of values
        savedFromSelection: true,
        // Optional (inline source only, since 2.1.0): animation config ID —
        // written to the span as data-animation-id (Animations extension)
        animationId: 2,
    },
}));
```

Each editor listens for this event and applies properties matching its `source`. The inline editor applies at once (no debounce); the QFT/inspector editors set block attributes directly, with one exception: a `'qft'` event's `fontVariationSettings` is applied to the current text selection as an inline `<span class="typost-styled" data-font-variation-settings="...">` (falling back to the block attribute when the caret isn't inside styled text) — the `'inspector'` source remains block-level. Only fields present in `properties` are updated — missing fields preserve current state. *Since 2.4.0* (#553), a `fontSize` that is not `'inherit'`, `'responsive'`, `'fit'` or a positive number is applied as `'inherit'`, and a `fontSizeMin`, `fontSizePreferred` or `fontSizeMax` that is not a positive number takes its default (16, 24 and 32 in the inline editor; 16, 32 and 64 in a Typography Stylist block).

*Since 2.4.0* (#468), when the inline editor's selection is text in one paragraph style span, an event with `features` or `animationId` and no `paragraphStyleId` applies as changes: `features` replaces the text's feature list, `animationId` and the other properties in the event apply as usual, and the text keeps its style and every setting the event does not name. Update Style still restyles them. Elsewhere such an event replaces the text's styling, as before.

`fontVariationSettings` values are validated on every apply path (each comma-separated entry must match the `"axis" number` format); an invalid value is treated as empty rather than partially applied, so it clears the property instead of reaching a style string.

*Since 2.4.0* a `'qft'` or `'inspector'` event that sets `fontId` with no `fontWeight` on a block with no weight of its own (`fontWeight: ''`, see "Reading Editor State") keeps `''` when the new font has the weight the text renders at now, and otherwise writes the font's closest weight (#411). Before 2.4.0 such a block got the first weight in the font's list, usually its lightest. To set a weight, send `fontWeight`: a weight in the event always wins.

**Targeting (since 2.2.2):** every Typography Stylist block registers this listener, so the event is handled only by the block it targets — for `source: 'qft'` that is the block whose Quick Feature Toggles modal is open, and for `source: 'inspector'` the currently selected block. Previously every mounted block applied the event.

**Note:** This event was renamed from `typost-apply-paragraph-style` in v2.0.0 to reflect its generic purpose.

**Class-based styling fields:**
- `paragraphStyleId` — When set (non-zero), the inline editor stores `data-style-id` on the span and skips inline `style` (CSS class provides rendering). Data attributes (`data-font-id`, `data-features`, etc.) are still set for font detection.
- `styleClass` — When set, the Typography Stylist block stores this as a block attribute. The `save()` function outputs the class on the element and writes inline only the settings listed in the block's `overrideKeys` attribute (#451); the editor renders the same.
- `applyTo` — *Since 2.3.0.* `'selection'` makes a Typography Stylist block wrap the selected text in a `<span class="typost-styled" data-style-id="N">` instead of writing block attributes, so styling one word leaves its neighbours alone. Send it only when you know a selection was captured; with a collapsed caret (or any other value) the apply stays block-level, which is what a paragraph style normally means. A `paragraphStyleId` of `0` with `applyTo: 'selection'` detaches the style from the selection: *since 2.3.4* the block writes the style's values onto the text in place of its `data-style-id` (as data attributes plus inline declarations, sizes in the style's unit), so the text keeps its look; a value the span declares itself stays. Before 2.3.4 it only removed the attribute. With no style span in the selection it does nothing. The Inspector's panel does not send it; *since 2.3.4* the Quick Feature Toggles' panel does when text is selected (#303).
- `savedFromSelection` — *Since 2.3.4.* `true` when the style was just built from the selected text's values (the panel's Save, Save as New, and the re-apply after Update Style). Both editors normally ask before a style replaces styling the selected text carries (`typost-paragraph-style-apply-cancelled` below); with this flag they skip the question when every selected character has the same values, because the style was built from them. The flag alone never skips it: each editor checks the selection itself, and a selection with more than one set of values still asks. *Since 2.3.5* (#309) the case counts like the other values: the Quick Feature Toggles capture it, so a span with a case of its own no longer makes the block ask when the selection has one set of values.

**Extension config references (numeric block attributes):**
- `properties.layeredConfigId` — Layered Fonts extension. Saved as `data-layered-config-id` on the visual heading.
- `properties.animationConfigId` — *Since 2.1.0.* Animations extension. Saved as `data-animation-config-id` on the visual (aria-hidden) heading only, never on the screen-reader heading. The inline format additionally allows a `data-animation-id` attribute on `typost-styled` spans. Extensions consume these via a `render_block` filter on the frontend.

**Links in the rendered block:** *since 2.5.0* (#613) a `render_block` filter of the plugin at priority 7 writes each link of the block into the screen-reader heading. In the visual heading, the same link gets `tabindex="-1"`. Both links have the same `data-typost-link` number, and the plugin's CSS uses it to show the keyboard focus on the visual link. The saved markup does not change. If your `render_block` filter rebuilds the visual heading, keep both attributes on its links. If it writes more copies of the text, keep `tabindex="-1"` and `data-typost-link` on the links in every copy, and `aria-hidden="true"` on the copy or on an element around it: Tab then stops on each link one time, and every copy of the focused link shows the focus. The `id` of a link is on the screen-reader link only: a jump to it must not put the focus in the `aria-hidden` copy. A script that listens for clicks on that `id` does not get the clicks on the visual link, so use a class, which both links have. The screen-reader link also has its estimated place in the block, in percent, in `--typost-link-place`, so that the browser scrolls to the visual link. A filter with a priority below 7 gets the block as it was saved. A block with no link and no language mark does not change.

**Language marks in the rendered block:** *since 2.5.0* (#612) the same filter at priority 7 writes the language of marked text into the screen-reader heading: `<bdo>` for core's Language format, and `<span>` for any other element with a `lang`, with only the `lang` and the `dir`. A link with its own `lang` stays an `<a>` and keeps its attributes, so look for the language on links too. A link can be inside a `<bdo>` or a `<span>` there, so do not look for it only among the children of the heading. The visual heading keeps its markup.

*Since 2.4.0* "Remove all styling" (block toolbar) and "Reset Entire Block" (sidebar) keep `layeredConfigId` and `animationConfigId` as they are (#411). They remove every other styling attribute of the block, including `styleClass`, `className`, `style`, the colors and the text alignment, and every inline format except links, line breaks, subscript, superscript, language, abbreviations, notes, footnotes, inline images and formulas, with the plugin's spans. If your extension stores its state in one of the removed attributes, or in a `data-*` attribute on a span, a reset removes it. An attribute that your extension adds to the block with a filter (not in the plugin's block.json) does not change.

#### Inserting Content

Dispatch a `typost-insert-content` CustomEvent to insert text at the cursor (or replace the current selection) in the editor, optionally wrapping the inserted text in a `<span class="typost-styled">` element. This is the generic insertion bridge used by extensions like the Glyphs Panel.

```javascript
document.dispatchEvent(new CustomEvent('typost-insert-content', {
    detail: {
        source: 'inline', // or 'qft' — must match the editor being targeted
        text: 'A',        // Character(s) to insert (max 50 chars; e.g., 'fi' for a ligature)
        // Optional: wrap the inserted text in a typost-styled span.
        // Omit (or pass null) to insert plain text that inherits surrounding formatting.
        attributes: {
            'data-features': 'ss01',
            'data-font-id': '12',
            'style': 'font-feature-settings: "ss01" 1; font-family: var(--font-12)',
        },
        // Optional targeting (recommended): capture these from the hook state
        // snapshot when your UI launches. They keep insertion working after the
        // host editor modal closes (which resets its internal selection state).
        clientId: 'abc-123',          // QFT only: block clientId from the hook snapshot
        range: { start: 0, end: 10 }, // Fallback text range to insert into/replace
        // Optional (since 2.2.2): swap semantics — after inserting, the
        // editor keeps the inserted text SELECTED instead of collapsing the
        // caret, so the extension's next insertion replaces the same text.
        // Use for pick-a-variant UIs (e.g. the Glyphs Panel alternates view);
        // omit for sequence insertion.
        swap: true,
    },
}));
```

Behavior:
- **Selection vs cursor:** If text is selected, the insertion replaces it; with a collapsed cursor, the text is inserted in place. Both editors fall back to selection bounds captured before their modal stole focus (inline: saved selection state; QFT: `capturedSelection`), then to `detail.range`. If no selection information exists in the QFT context, the text is appended to the end of the block content.
- **Targeting:** Every Typography Stylist block listens for this event. When `detail.clientId` is set, only the matching block handles it; without it, only the block whose QFT popover is currently open does. In the inline editor, only the live (mounted) format component instance handles the event.
- **Format continuity:** The inserted text copies the formats of the character it replaces (or, for a collapsed cursor, the preceding character), so inserting inside styled text behaves like typing. When `attributes` is provided, the typost format on just the inserted range is replaced with those attributes — include any context features in `data-features` you want preserved on the inserted text.
- **Styling preservation (since 2.2.0):** When `attributes` replaces an existing typost format, the replaced format's other styling — `data-fontsize`/`data-fontsize-min`/`-preferred`/`-max`, `data-letterspacing`, `data-lineheight`, `data-fontweight`, and their `style` declarations — is merged into the new span automatically (your attributes always win per-property; `data-features`, `data-feature-settings`, `data-font`, and `data-font-id` are never inherited, and `font-variation-settings` carries over only when `data-font-id` is unchanged). Extensions therefore only need to send what they own.
- **Caret:** After insertion the caret collapses to the end of the inserted text — unless `detail.swap` is set (since 2.2.2), in which case the inserted text stays selected so the extension's next insertion replaces it.
- **Clearing inherited features (since 2.2.2):** Because a plain (`attributes: null`) insertion inherits the replaced character's formats, it can never *remove* a feature — a base-glyph swap over an alternate would re-inherit the alternate. To restore a plain form, send an `attributes` object *without* feature keys (plus whatever font/weight you want kept): feature attributes are payload-owned in the merge, so the inherited alternate is dropped while sizing/spacing survive.
- **Frontend rendering:** The `style` attribute carries the actual CSS (same convention as the editors' own apply logic). Include `data-font-id` when the inserted text uses a different font than its surroundings so the frontend `@font-face` detection enqueues the font.

**Availability:** Handled by both the inline editor (format type `typost/features`) and the Typography Stylist block.

**Indexed alternates (`data-feature-settings`):** The comma-tag `data-features` format implies `"tag" 1` and cannot express indexed alternates like `font-feature-settings: "salt" 2`. For those, set the raw value in a `data-feature-settings` attribute (registered on the `typost/features` format) and put the full value in `style`. List any plain index-1 tags in `data-features` as usual. The inline editor preserves `data-feature-settings` when other properties are re-applied to the span, and appends newly toggled tags that aren't already present in the raw value. A toggle does override the raw value's own clauses for its tag (since 2.3): enabling a tag drops a `"tag" 0` clause (an indexed `"salt" 2` is kept as the more specific setting), and disabling a tag drops every clause for it — see `pruneRawFeatureSettings()` in `utils.js`, also exposed on `window.typostSharedUtils`.

The same raw attribute is how an insertion **turns a feature off** on the span it creates — `font-feature-settings: "swsh" 0` — which is what the Glyphs Panel's base cell writes when the alternate it replaces comes from a block-level feature or a paragraph style (an inline-format reset alone would leave the alternate active through CSS inheritance). Put the `"tag" 0` clauses in `data-feature-settings`, list only the tags that stay on in `data-features`, and mirror the full value in `style`.

---

## Admin Tab Extensibility

### Adding a Tab

1. Register the tab via `typost_admin_tabs` filter (see [PHP Filters](#typost_admin_tabs))
2. Render tab content via `typost_admin_tab_content_{tab_id}` action
3. Enqueue admin assets via `typost_admin_assets` action

### URL-Based Tab Selection

Tabs support deep-linking: `?page=typography-stylist&tab=my-tab`. The tab ID in the URL query parameter matches the `id` in your tab registration.

### Tab Switching

The admin page's JavaScript automatically handles tab switching for all registered tabs — no additional JS is needed for tab navigation.

---

## Export Sections

*Since 2.3.5 (#205).* Settings → Typography Stylist → Export & Import writes one JSON file in sections and imports it on another site. A section is registered with the `typost_export_sections` filter as an array:

| Key | Type | Description |
|---|---|---|
| `id` | string | Key in the file's `sections` object. Letters, digits and `_`, starting with a letter. |
| `label` | string | Name shown in the export and import UI. |
| `capability` | string | Needed to export the section (default `manage_options`). Import always needs `manage_options`. |
| `options` | string[] | The `typost_*` options the section carries. The export registry test reads this list. |
| `export` | callable | `fn( Typost_Export_Fonts $fonts, array $args ): array{data: mixed, notes?: string[]}\|WP_Error`. `$args['items']` holds the ids the author picked, when the section offers `items`. |
| `preview` | callable | `fn( mixed $data, Typost_Export_Fonts $fonts ): array\|WP_Error`. What the import UI shows. Return `rows` for choices (see "Rows" below), or `items` (each with a `name`) for a plain list. `notes` (string[]) shows under the section heading, `warnings` (string[]) in "Check before you import". |
| `import` | callable | `fn( mixed $data, array $choices, Typost_Export_Fonts $fonts, bool $dry_run ): array\|WP_Error`. Return `groups` (`[{heading, items: string[]}]`) and `warnings` (string[]) for the result page. |
| `items` | callable, optional | `fn(): array{id, name, parent?, adds?}[]`: the things the author can pick on export. `adds` (since 2.5.0) and `parent` say which other items an item adds to the file; see "Items that add other items" below. |
| `fontKeys` | callable, optional | `fn( mixed $data ): array<string, string[]>`: file font key → names of the items that use it, for the preview's "Used by". Also decides which fonts import: a font that only left-out sections use is not imported. Without it, your section's fonts import as chosen even when the author leaves the section out. |
| `priority` | int, optional | Import order, lower first (default 50). Core uses 10 (Feature Visibility), 15 (variable font axes), 20 (paragraph styles), 30 (presets) and 40 (options): per-font settings import before the styles whose warnings read them. |

**Items that add other items.** *`adds` since 2.5.0 (#391).* An item can need other items in the file, as a paragraph style needs the style it is based on. When the author picks some items, the page names each item that the export adds, before the export. Return those items in `adds`:

```php
array(
    'id'   => 7,
    'name' => 'Intro',
    'adds' => array(
        array(
            'id'   => 4,
            /* translators: 1: name of the added item, 2: name of the item that uses it */
            'note' => sprintf(__('“%1$s” is added too, because “%2$s” uses it.', 'my-extension'), 'Body', 'Intro'),
        ),
    ),
)
```

- `id` is the added item. The page then adds what that item adds, so list only what the item itself needs.
- `note` is the sentence that the page shows, translated in your text domain. The page shows it as text, not as HTML. An entry with no `id` or no `note` is left out.
- The page starts with the picked items in the order of your list. It goes through them breadth first, and adds each item once, for the first reason it finds. Walk the same lists in the same way in `export`, so that the page and the file agree. `export` decides what the file holds.
- `parent` (an id, 0 for none) is the short form for one added item from your list. Core writes the sentence: “A” is added too, because “B” is based on it. The page reads `parent` only when the item has no `adds`.

**Rows.** A section that asks the author something returns `rows` from `preview`, and the import page renders them with no code of its own:

```php
return array(
    'rows'  => array(
        array(
            'key'      => 'typost_my_extension_toolbar', // reaches import as $choices[ key ]
            'name'     => __('Add a My Extension button', 'my-extension'),
            'detail'   => '',            // optional, under the name
            'note'     => '',            // optional, under the name, read with the select
            'current'  => __('Off', 'my-extension'), // optional: "On this site" column
            'incoming' => __('On', 'my-extension'),  // optional: "In the file" column
            'choices'  => array(
                array('value' => 'keep',  'label' => __('Keep the value on this site', 'my-extension')),
                array('value' => 'apply', 'label' => __('Use the value in the file', 'my-extension')),
            ),
            'choice'   => '', // '' = no default: the author must choose before import
        ),
    ),
    'notes' => array(),
);
```

The page sends the answers as `choices.sections[id][key] = value`. A row with `choice` `''` blocks the import until it is answered, in the page and in your `import` callback: return a `WP_Error` from the dry run when an answer is missing, because a client other than the page can leave it out.

**Settings stored per font** go through the font map like a style's font. Write them under `$fonts->key_for_font_id( $id )`, and return those keys from `fontKeys`, so the fonts travel with the settings. For the preview row and the result, use core's helpers, so every per-font section asks the same question: `Typost_Export_Settings::font_settings_row( $key, $fonts, $current, $incoming, $has_own )`, `Typost_Export_Settings::font_settings_choice( $choices, $key, $has_own )` and `Typost_Export_Settings::font_settings_groups( $label, $applied, $kept, $missing )`. The choice starts on "keep" when the font this site maps to has settings of its own, else on "use the settings in the file". `$fonts->file_font_name( $key )` names a font of the file.

**File format:**

```json
{
  "format": "typost-export",
  "version": 1,
  "plugin": "2.3.5",
  "exported": "2026-10-28",
  "fonts": { "f1": { "source": "adobe", "name": "Proxima Nova", "family": "Proxima Nova", "kit": "abc1234", "cssUrl": "https://use.typekit.net/abc1234.css" } },
  "sections": { "paragraphStyles": [ { "key": "s1", "name": "Body", "basedOn": null, "properties": { "fontId": "f1", "lineHeight": 1.5 } } ] }
}
```

A newer `version` is rejected, and a section the receiving site does not know is listed as not imported while the rest of the file imports.

**Rules for a section:**

- **Never write a site ID.** A font ID, a style ID, an attachment ID or a term ID only means something on the site that made it. For a font, call `$fonts->key_for_font_id( $id )` on export and write the key it returns (`null` = the font no longer exists); on import, `$fonts->import_font_id( $key )` gives the font ID on this site, 0 when it is not there. Give your own references file-local keys, the way paragraph styles write `s1` and `basedOn: "s1"`.
- **Write nothing on a dry run.** Import calls `import` twice: first with `$dry_run = true` for every section, then, after fonts are added, with `false`. A `WP_Error` from either call stops the import, so return every error from the dry run. A file a section rejects must save nothing.
- **Sanitize every value** as the code that saves it today does: the file comes from another site.
- **List your options** in `options`, or add them to `Typost_Export::NOT_EXPORTED` with the reason. `tests/Unit/ExportRegistryTest.php` fails when an option `uninstall.php` deletes is in neither list, so a new option cannot ship without a decision about export.
- **Never change existing data unless the author chose to.** Paragraph styles and presets skip an item whose name exists unless the author picks "Overwrite". An option that differs on this site has no default: the author must choose.

**Sections in core and the bundled modules:**

| Section | Holds | Choices |
|---|---|---|
| `featureVisibility` | Hidden OpenType features per font, by font key. | Per font: use the file's settings, or keep this site's. |
| `variableFonts` | Variable font axes and the variable / hide-weights flags per font, by font key. | Per font, as Feature Visibility. |
| `paragraphStyles` | Styles with their Based On links. | Per style: add, skip, add with a new name, overwrite. |
| `presets` | The stored presets (name, features, description). Features this site does not know are dropped. | Per preset: add, skip, add as "Name (2)", overwrite. |
| `options` | Every setting on the Options and Accessibility tabs, plus extension checkboxes. Option names are the keys. | Per option that differs here: keep, or use the file's value. No default. |

The font order (`typost_font_order`) is not exported: it orders the whole font list of one site.

**REST routes** (all `POST`, rate-limited like every `typost/v1` write):

- `typost/v1/export` — `{sections: string[], allFonts: bool, sectionArgs: {id: {items: []}}}` → `{file, notes, filename}`. Needs `edit_posts`, the capability of each section, and `manage_options` for `allFonts`.
- `typost/v1/import/preview` — `{fileText}` → fonts (status `found`, `ambiguous`, `addable` or `not_found`, with candidates, `usedBy` names and the `sections` that use the font), each section's preview, `unknownSections`, `siteFonts`. Needs `manage_options`. Saves nothing.
- `typost/v1/import` — `{fileText, choices: {fonts: {key: {action: 'map'|'add'|'none', target?}}, sections: {id: choices}, include: string[]}}` → `{fonts: {added, notFound}, sections: {id: result}, notImported}`. Needs `manage_options`. A font or section choice left out takes the preview's default. A font that only sections missing from `include` use is not imported (no choice needed, nothing added); a font that no section uses imports as chosen.

**Fonts** are matched by Adobe Fonts project and family, then WordPress Font Library slug and family, then family, then display name (case-insensitive). When more than one font matches at the first step that finds any, the font is "ambiguous" and the author must pick. Adobe Fonts families and font definitions can be added from the file (`Typost::add_adobe_font_entry()`, `Typost::add_manual_font_entry()`); a Library font is adopted. Uploaded font files are never in the file.

---

## Extension Examples

### Vanilla DOM Example

A minimal extension that adds a message to the top of the inline editor:

```php
// my-extension.php
add_action('typost_editor_assets', function() {
    wp_enqueue_script('my-ext', plugins_url('editor.js', __FILE__), array('typost-block-editor'), '1.0.0', true);
});
```

```javascript
// editor.js
(function() {
    function waitForHooks(cb) {
        if (window.typostHooks) { cb(); return; }
        var i = setInterval(function() {
            if (window.typostHooks) { clearInterval(i); cb(); }
        }, 100);
    }

    waitForHooks(function() {
        window.typostHooks.addAction('typost_inline_modal_top', function(containerEl, state) {
            // Pure vanilla DOM — no build step required
            var div = document.createElement('div');
            div.style.cssText = 'padding: 8px 12px; background: #f0f6fc; border: 1px solid #c8d8e8; border-radius: 4px; margin-bottom: 12px; font-size: 13px;';
            div.textContent = 'Hello from My Extension! Current font: ' + (state.selectedFont || 'Default');
            containerEl.appendChild(div);
        }, 10);
    });
})();
```

### React (wp.element) Example

A more polished extension using WordPress React components:

```php
// my-extension.php
add_action('typost_editor_assets', function() {
    wp_enqueue_script('my-ext', plugins_url('editor.js', __FILE__),
        array('typost-block-editor', 'wp-element', 'wp-components', 'wp-i18n'), '1.0.0', true);
});
```

```javascript
// editor.js
(function() {
    var el = wp.element.createElement;
    var useState = wp.element.useState;
    var Button = wp.components.Button;
    var Notice = wp.components.Notice;
    var __ = wp.i18n.__;

    function MyPanel(props) {
        var state = useState(false);
        var isActive = state[0];
        var setIsActive = state[1];

        return el('div', { style: { marginBottom: '12px' } },
            el(Notice, { status: 'info', isDismissible: false },
                __('My Extension is active!', 'my-text-domain')
            ),
            el(Button, {
                variant: isActive ? 'primary' : 'secondary',
                onClick: function() { setIsActive(!isActive); },
                size: 'small',
            }, isActive ? __('Deactivate', 'my-text-domain') : __('Activate', 'my-text-domain'))
        );
    }

    function waitForHooks(cb) {
        if (window.typostHooks) { cb(); return; }
        var i = setInterval(function() {
            if (window.typostHooks) { clearInterval(i); cb(); }
        }, 100);
    }

    // Render into an element of your own in the container, not into the
    // container: other extensions and the bundled modules render into the
    // same container. createRoot() where WordPress has it (WordPress 6.2 and
    // later; React 19 removed render(), and the Gutenberg plugin only
    // emulates it), else render(). Core does not unmount
    // a root in your element: unmount it when the element leaves the page.
    function renderPanel(containerEl) {
        var mount = containerEl.ownerDocument.createElement('div');
        containerEl.appendChild(mount);
        var root = null;
        if (typeof wp.element.createRoot === 'function') {
            root = wp.element.createRoot(mount);
            root.render(el(MyPanel));
        } else {
            wp.element.render(el(MyPanel), mount);
        }
        var observer = new MutationObserver(function() {
            if (mount.isConnected) {
                return;
            }
            observer.disconnect();
            if (root) {
                root.unmount();
            } else {
                wp.element.unmountComponentAtNode(mount);
            }
        });
        observer.observe(containerEl.ownerDocument.body, { childList: true, subtree: true });
    }

    waitForHooks(function() {
        window.typostHooks.addAction('typost_inline_modal_top', renderPanel, 10);
        window.typostHooks.addAction('typost_qft_modal_top', renderPanel, 10);
    });
})();
```

---

## Extension Plugin Template

A minimal extension plugin structure:

```
my-typost-extension/
├── my-typost-extension.php    # Plugin header, dependency check, hook registrations
├── assets/
│   ├── js/
│   │   └── editor.js          # Block editor UI
│   └── css/
│       └── admin.css          # Admin styles (optional)
└── readme.txt
```

```php
<?php
/**
 * Plugin Name: Typography Stylist - My Extension
 * Requires Plugins: typography-stylist
 */

add_action('plugins_loaded', function() {
    if (!class_exists('Typost')) {
        add_action('admin_notices', function() {
            echo '<div class="notice notice-error"><p>This extension requires Typography Stylist.</p></div>';
        });
        return;
    }

    // Register your hooks here
    add_filter('typost_editor_data', 'my_ext_add_editor_data');
    add_action('typost_editor_assets', 'my_ext_enqueue_editor');
    add_action('typost_register_rest_routes', 'my_ext_register_routes');
}, 20);
```
