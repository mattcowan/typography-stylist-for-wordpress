# Stored options

- **Topic:** the `wp_options` entries core and the bundled modules store, and the flags that keep a default or a one-time repair from running twice.
- **Issues:** #322 (toolbar buttons on by default), QA 2026-09 E-14
- **Code:** `typography-stylist.php`, `includes/class-typost-admin-options.php`, `uninstall.php`, `tests/Unit/ExportRegistryTest.php`

Moved from the "Important Notes" list of the root [CLAUDE.md](../../CLAUDE.md) by #361. Options added later are not always listed here: `uninstall.php` and the Export & Import registry ([export-import.md](export-import.md)) are the complete list.

- No database migrations needed - uses existing `wp_options` for:
  - `typost_presets` - User-created presets
  - `typost_custom_fonts` - Uploaded webfont kits metadata
  - `typost_adobe_fonts` - Adobe Fonts project configurations
  - `typost_manual_fonts` - Custom font definitions
  - `typost_adopted_wp_fonts` - WP Font Library fonts adopted from the editor picker (v2.1+)
  - `typost_font_replacements` - Replacement mappings + the shared numeric font ID sequence (`next_id`)
  - `typost_paragraph_styles` / `typost_paragraph_styles_next_id` - Paragraph style presets + their ID counter (v2.3+, bundled module)
  - `typost_paragraph_styles_aliases` - Styles deleted with a replacement (v2.5.0, #203): deleted reference (an ID, or a legacy `ps_…` ID) => ID of the style that replaces it, always flat (never a deleted style as the target). No row when empty. Autoloaded: `Typost_Paragraph_Styles::get_styles()` reads it on every call and gives each style its `aliases`, which the style cache does not hold. Not exported (site-local IDs); deleted on uninstall. See "Deleting a style" in `paragraph-styles/CLAUDE.md`
  - `typost_block_enter_line_break` - Enter key behaviour in the Typography Stylist block (v2.3+, default `'1'` = line break)
  - `typost_boldguard` - Boldguard (v2.4.0, #466): `'1'`/`'0'`; absent = on (`Typost::is_boldguard_enabled()` reads `get_option('typost_boldguard', true)`), so a site that updates gets it on. Read at render time and when CSS is generated, never written into content. Exported with the Options section (`Typost_Admin_Options::definitions()`), deleted by `uninstall.php`. Localized as `typostData.boldguard` and `typostPSAdmin.boldguard` (real booleans)
  - `typost_ps_lock_style_changes` - "Only administrators can change paragraph styles" (#452; '1'/'0', absent = off, read as `(bool) get_option( …, false )`; registered on the Options tab through the module's option hooks, exported with Options, deleted on uninstall). When on, users without `manage_options` cannot create, update or delete styles (REST 403, buttons hidden).
  - `typost_glyphs_toolbar_button` / `typost_ps_toolbar_button` - Direct-access toolbar buttons for the Glyphs and Paragraph Styles modules (v2.3+; default on since 2.3.5, #322). Each module turns its button on once on `admin_init` (`maybe_turn_on_toolbar_button()`) behind its own non-autoloaded flag, `typost_glyphs_toolbar_button_default_on` / `typost_ps_toolbar_button_default_on`, because an Options save stores `'0'` for every unchecked box and a deliberate "off" cannot be told from "never turned on"; after the flag, the stored value wins
  - `typost_preload_fonts` - "Font Preloading" on the Options tab (#433): `'1'`/`'0'`; absent = on. Off: no font preload and no Adobe Fonts preconnect. Exported with the Options section; deleted by uninstall. See [font-loading.md](font-loading.md).
  - `typost_adobe_fonts_loading` - "Adobe Fonts loading" on the Options tab (#488; `'wait'` default or `'swap'` for "Show text first"; absent = `'wait'`; a `choice` type in `Typost_Admin_Options`, whose `sanitize()` stores only the two values; saved by the Options REST handler only when the client sent it, and by the no-JS POST only when the form sent a radio button; exported with Options, deleted on uninstall). Read by `Typost::get_adobe_fonts_loading()`; what it does is in [font-loading.md](font-loading.md).
  - `typost_content_version` - UUID written on every published or private save or delete of a content post or synced pattern, on a save that trashes a post, and on a template part save or delete (#506). The singular font answers of posts that render content from elsewhere (a Query Loop, a template part, a pattern) are valid only while it is unchanged (`docs/decisions/font-loading.md`). Not autoloaded; not exported (`Typost_Export::NOT_EXPORTED`, "Cache."); deleted on uninstall.
  - `typost_font_face_version` - UUID written on every `wp_font_face` save or deletion (`invalidate_font_face_css()`); folded into the frontend font CSS cache key whenever adopted Library faces are printed, so a new face rotates those keys without a wildcard delete or an object-cache flush (v2.3+)
  - `typost_allow_variable_weights` - Read-only back-compat flag: lets `sanitize_font_faces()` accept kit weights 1-1000. It has **no admin UI and nothing in the plugin writes it** (the commented-out Options row and the no-JS POST write were removed 2026-09, QA finding E-14 — a no-JS save was resetting it to `'0'` with no control on the form). Default false; the Variable Fonts module does not depend on it.
