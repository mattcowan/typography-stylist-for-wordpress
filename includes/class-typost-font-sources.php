<?php
/**
 * Font source data access for Typography Stylist
 *
 * Owns the option-backed storage for the plugin's font sources (uploaded
 * webfont kits, Adobe Fonts, manual definitions), the shared numeric font ID
 * sequence, and the font-replacement mappings. Extracted from the Typost
 * class; Typost keeps thin delegating wrappers so the public extension API
 * is unchanged.
 *
 * @since 2.1.0
 */

if (!defined('ABSPATH')) {
    exit;
}

class Typost_Font_Sources {

    /**
     * Runtime (per-request) caches for option reads
     */
    private $custom_fonts_cache = null;
    private $manual_fonts_cache = null;
    private $adopted_wp_fonts_cache = null;
    private $replacements_cache = null;

    /**
     * Derive the available weights for a font from its parsed @font-face data
     *
     * Maps each face's raw CSS font-weight value onto the canonical 100-900
     * scale: keywords resolve to their numeric equivalents, single numbers are
     * clamped and snapped to the nearest hundred, and variable-font ranges
     * ("min max") enable every canonical weight inside the range. The result
     * feeds the per-font weight checkboxes, so detection must only ever narrow
     * when confident: an unparseable value counts as 400 rather than being
     * dropped, and an empty face list yields an empty array (= all weights).
     *
     * @since 2.1.2
     *
     * @param array $font_faces Parsed font faces, each optionally carrying a 'weight' key.
     * @return array Sorted array of weight strings, or empty array for "all weights".
     */
    public function derive_available_weights_from_faces(array $font_faces) {
        $weights = array();

        foreach ($font_faces as $face) {
            $raw = isset($face['weight']) ? strtolower(trim((string) $face['weight'])) : 'normal';

            if ($raw === 'normal' || $raw === '') {
                $weights['400'] = true;
                continue;
            }
            if ($raw === 'bold') {
                $weights['700'] = true;
                continue;
            }

            // Variable-font range: "min max" (two numeric tokens)
            if (preg_match('/^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/', $raw, $range)) {
                $min = (float) $range[1];
                $max = (float) $range[2];
                if ($min > $max) {
                    list($min, $max) = array($max, $min);
                }
                for ($w = 100; $w <= 900; $w += 100) {
                    if ($w >= $min && $w <= $max) {
                        $weights[(string) $w] = true;
                    }
                }
                continue;
            }

            if (is_numeric($raw)) {
                $number = min(1000, max(1, (float) $raw));
                $snapped = (int) min(900, max(100, round($number / 100) * 100));
                $weights[(string) $snapped] = true;
                continue;
            }

            // Unparseable value: treat as 400, matching browser fallback behavior
            $weights['400'] = true;
        }

        $weights = array_keys($weights);

        // All 9 weights = "all weights available", stored as empty array
        if (count($weights) === 9) {
            return array();
        }

        sort($weights, SORT_NUMERIC);
        return array_map('strval', $weights);
    }

    /**
     * Whether a font has an italic (or oblique) face (Boldguard, #466)
     *
     * Reads each face's style: `style` in a parsed uploaded kit,
     * `fontStyle` in a WordPress Font Library face. A face with no style is
     * upright, as a @font-face rule with no font-style is. Only the style
     * counts, never the file names in `src`: a kit can list an italic file
     * as a later src of an upright face, and the browser loads the first
     * src that works, so the page never shows it. Entries that are not
     * arrays are skipped.
     *
     * @since 2.4.0
     * @param array $font_faces Faces, each optionally carrying 'style' or 'fontStyle'.
     * @return bool|null True or false, or null when there is no face (unknown).
     */
    public function derive_has_italic_from_faces(array $font_faces) {
        $seen = false;
        foreach ($font_faces as $face) {
            if (!is_array($face)) {
                continue;
            }
            $seen = true;
            $style = isset($face['style']) ? $face['style'] : (isset($face['fontStyle']) ? $face['fontStyle'] : 'normal');
            if (is_string($style) && preg_match('/^\s*(italic|oblique)\b/i', $style)) {
                return true;
            }
        }
        return $seen ? false : null;
    }

    /**
     * Get uploaded webfont kit fonts
     *
     * @return array
     */
    public function get_custom_fonts() {
        if (null === $this->custom_fonts_cache) {
            $this->custom_fonts_cache = get_option('typost_custom_fonts', array());
        }
        return $this->custom_fonts_cache;
    }

    /**
     * Get Adobe Fonts entries
     *
     * Intentionally uncached: entries are small and some callers mutate the
     * option between reads within a request.
     *
     * @return array
     */
    public function get_adobe_fonts() {
        return get_option('typost_adobe_fonts', array());
    }

    /**
     * Get manual (theme/plugin/CDN) font definitions
     *
     * @return array
     */
    public function get_manual_fonts() {
        if (null === $this->manual_fonts_cache) {
            $this->manual_fonts_cache = get_option('typost_manual_fonts', array());
        }
        return $this->manual_fonts_cache;
    }

    /**
     * Get adopted WP Font Library fonts
     *
     * Library fonts an author picked in the editor. Adoption allocates a
     * numeric font_id from the shared sequence so the block/inline save
     * format (fontId / data-font-id / --font-N) is identical to every other
     * source. Entry shape mirrors manual fonts:
     * {id: "wpl-{slug}", name, wp_slug, font_id, font_family, fallbacks, added_date}
     *
     * @since 2.1.0
     * @return array
     */
    public function get_adopted_wp_fonts() {
        if (null === $this->adopted_wp_fonts_cache) {
            $this->adopted_wp_fonts_cache = get_option('typost_adopted_wp_fonts', array());
        }
        return $this->adopted_wp_fonts_cache;
    }

    /**
     * Find an adopted WP Font Library entry by slug
     *
     * @since 2.1.0
     * @param string $slug
     * @return array|null
     */
    public function find_adopted_wp_font_by_slug($slug) {
        foreach ($this->get_adopted_wp_fonts() as $font) {
            if (isset($font['wp_slug']) && $font['wp_slug'] === $slug) {
                return $font;
            }
        }
        return null;
    }

    /**
     * Append an adopted WP Font Library entry
     *
     * @since 2.1.0
     * @param array $entry
     * @return array The stored entry
     */
    public function add_adopted_wp_font(array $entry) {
        $fonts = $this->get_adopted_wp_fonts();
        $fonts[] = $entry;
        update_option('typost_adopted_wp_fonts', $fonts);
        $this->adopted_wp_fonts_cache = $fonts;
        return $entry;
    }

    /**
     * Get font replacements data (mappings, global_load, next_id)
     *
     * @return array
     */
    public function get_font_replacements() {
        if (null === $this->replacements_cache) {
            $this->replacements_cache = get_option('typost_font_replacements', array(
                'mappings' => array(),
                'global_load' => array(),
                'next_id' => 1
            ));
        }
        return $this->replacements_cache;
    }

    /**
     * Persist font replacements data and refresh the runtime cache
     *
     * @param array $replacements
     * @return bool
     */
    public function save_font_replacements($replacements) {
        $result = update_option('typost_font_replacements', $replacements);
        $this->replacements_cache = $replacements;
        return (bool) $result;
    }

    /**
     * Generate next available font ID
     *
     * Uses simple sequential allocation starting from 1.
     * All fonts (custom, adobe, manual) share the same ID sequence.
     *
     * @return int Next available ID
     */
    public function generate_font_id() {
        $replacements = $this->get_font_replacements();

        // Get next ID (starts at 1)
        $next_id = isset($replacements['next_id']) ? $replacements['next_id'] : 1;
        $current_id = $next_id;

        // Increment for next time
        $replacements['next_id'] = $next_id + 1;
        $this->save_font_replacements($replacements);

        return $current_id;
    }

    /**
     * Resolve font IDs through replacement chain
     *
     * Takes an array of used font IDs and returns an expanded array that includes
     * both the original IDs and any fonts they've been replaced with.
     * This ensures that when content references a deleted font ID, the replacement
     * font's assets are actually loaded.
     *
     * @param array $used_font_ids Array of font IDs found in content (e.g., [16, 32])
     * @return array Expanded array including replacement targets (e.g., [16, 29, 32])
     */
    public function resolve_used_font_replacements($used_font_ids) {
        $replacements = $this->get_font_replacements();

        if (empty($replacements['mappings'])) {
            return $used_font_ids;
        }

        $resolved_ids = array();

        foreach ($used_font_ids as $font_id) {
            // Always include the original ID (for the CSS variable alias)
            $resolved_ids[] = $font_id;

            // If this font has been replaced, also include the replacement target
            if (isset($replacements['mappings'][$font_id])) {
                $replacement_id = $replacements['mappings'][$font_id];
                $resolved_ids[] = $replacement_id;
            }
        }

        return array_unique($resolved_ids);
    }

    /**
     * Get all font IDs currently in use across all sources
     *
     * @return array Array of all active font IDs
     */
    public function get_all_active_font_ids() {
        $ids = array();

        foreach ($this->get_custom_fonts() as $font) {
            if (isset($font['font_id'])) {
                $ids[] = $font['font_id'];
            }
        }

        foreach ($this->get_adobe_fonts() as $font) {
            if (isset($font['font_id'])) {
                $ids[] = $font['font_id'];
            }
        }

        foreach ($this->get_manual_fonts() as $font) {
            if (isset($font['font_id'])) {
                $ids[] = $font['font_id'];
            }
        }

        foreach ($this->get_adopted_wp_fonts() as $font) {
            if (isset($font['font_id'])) {
                $ids[] = $font['font_id'];
            }
        }

        return $ids;
    }

    /**
     * Update fields on a single uploaded-kit font entry (matched by string id)
     *
     * Persists the option and refreshes the runtime cache. Returns the updated
     * entry, or null when no entry matched.
     *
     * @param string $entry_id Entry 'id' (e.g. "kit-123-inter")
     * @param array  $fields   Key/value pairs to set on the entry
     * @return array|null
     */
    public function update_custom_font_entry($entry_id, array $fields) {
        $fonts = $this->get_custom_fonts();
        $updated = null;

        foreach ($fonts as $index => $font) {
            if (isset($font['id']) && $font['id'] === $entry_id) {
                foreach ($fields as $key => $value) {
                    if (null === $value) {
                        unset($fonts[$index][$key]);
                    } else {
                        $fonts[$index][$key] = $value;
                    }
                }
                $updated = $fonts[$index];
                break;
            }
        }

        if (null !== $updated) {
            update_option('typost_custom_fonts', $fonts);
            $this->custom_fonts_cache = $fonts;
        }

        return $updated;
    }

    /**
     * Find an uploaded-kit font entry by its numeric font_id
     *
     * @param int $font_id
     * @return array|null
     */
    public function find_custom_font_by_font_id($font_id) {
        foreach ($this->get_custom_fonts() as $font) {
            if (isset($font['font_id']) && (int) $font['font_id'] === (int) $font_id) {
                return $font;
            }
        }
        return null;
    }

    /**
     * Clear the per-request option caches (call after updating options)
     */
    public function clear_runtime_cache() {
        $this->custom_fonts_cache = null;
        $this->manual_fonts_cache = null;
        $this->adopted_wp_fonts_cache = null;
        $this->replacements_cache = null;
    }
}
