<?php
/**
 * Font file preloads and Adobe Fonts preconnects for the frontend (#433)
 *
 * The browser finds a font file only when it lays out text that needs it,
 * so text can show in a fallback font first and then change. For the
 * plugin fonts that a page uses, the page tells the browser early which
 * files it needs: a `<link rel="preload" as="font">` for the file of each
 * font whose file does not depend on the weight (WordPress prints it with
 * wp_preload_resources(), wp_head priority 1, before the stylesheets at
 * priority 8), and a `<link rel="preconnect">` to the host of each Adobe
 * Fonts kit the page loads (wp_resource_hints(), priority 2).
 *
 * Typost decides on each request which fonts the page uses (the existing
 * detection and its caches) and hands the result here:
 * enqueue_custom_fonts_optimized() calls select_files() with the page's own
 * @font-face CSS and set_files(), enqueue_adobe_fonts() calls add_origin().
 * The pure methods (parse_font_faces(), pick_font_file(), pick_file(),
 * select_files(), sanitize_limit()) read no state and call no WordPress
 * function.
 *
 * Which fonts get a preload: the detection knows which fonts a page uses,
 * not their weights or styles. So a font gets a preload only when its
 * upright faces (all its faces when it has no upright face) load one file
 * for every weight: one static face, or one variable face. A font with
 * separate files for different weights gets none, because a preload of the
 * wrong one loads a file that the page does not use (decided 2026-12-05).
 *
 * Which file: the src entry that the browser loads, with the URL of the
 * page's own @font-face rule byte for byte, so the browser fetches the file
 * once. The browser loads the first entry in a format it supports, so a
 * kit that lists WOFF2 first (the usual order) preloads its WOFF2 file, and
 * a WOFF2 file listed after a format the browser loads is not preloaded.
 * When the browser's choice is not certain (no format and no known file
 * extension, a tech() hint, a format this class does not know, a URL that
 * esc_url() would change), the font preloads nothing.
 *
 * @since 2.4.0
 */

if (!defined('ABSPATH')) {
    exit;
}

final class Typost_Font_Preload {

    /** @var string Option that turns preloads and preconnects on ('1', the default) or off ('0') */
    const OPTION = 'typost_preload_fonts';

    /** @var int Files a page preloads when the typost_font_preload_limit filter does not change it */
    const DEFAULT_LIMIT = 3;

    /**
     * MIME type of each font format that every browser with
     * `<link rel="preload">` loads. The `-variations` names are the legacy
     * form of the same formats (CSS Fonts 4).
     */
    const FORMAT_TYPES = array(
        'woff2'               => 'font/woff2',
        'woff2-variations'    => 'font/woff2',
        'woff'                => 'font/woff',
        'woff-variations'     => 'font/woff',
        'truetype'            => 'font/ttf',
        'truetype-variations' => 'font/ttf',
        'opentype'            => 'font/otf',
        'opentype-variations' => 'font/otf',
    );

    /** @var string[] Formats that no current browser loads: the browser skips their entries */
    const SKIPPED_FORMATS = array('embedded-opentype', 'svg');

    /** MIME type by file extension, for a src entry without format() */
    const EXTENSION_TYPES = array(
        'woff2' => 'font/woff2',
        'woff'  => 'font/woff',
        'ttf'   => 'font/ttf',
        'otf'   => 'font/otf',
    );

    /** @var array[] wp_preload_resources entries for this request */
    private $files = array();

    /** @var array<string,bool> Preconnect origins for this request, keyed by origin */
    private $origins = array();

    /**
     * Set the font files this request preloads.
     *
     * @param array[] $files select_files() result.
     * @return void
     */
    public function set_files(array $files) {
        $this->files = $files;
    }

    /**
     * Add a preconnect to the origin of a URL (an Adobe Fonts kit
     * stylesheet). A URL without an http or https scheme and a host is
     * ignored. One preconnect per origin.
     *
     * @param string $url Absolute URL.
     * @return void
     */
    public function add_origin($url) {
        if (!is_string($url) || '' === $url) {
            return;
        }
        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['host']) || empty($parts['scheme'])) {
            return;
        }
        $scheme = strtolower($parts['scheme']);
        if ('https' !== $scheme && 'http' !== $scheme) {
            return;
        }
        $origin = $scheme . '://' . strtolower($parts['host']) . (isset($parts['port']) ? ':' . (int) $parts['port'] : '');
        $this->origins[$origin] = true;
    }

    /**
     * `wp_preload_resources` callback: add this request's font files.
     *
     * Empty on every request that did not run the frontend font output
     * (admin, editor, feeds, REST, embeds: Typost collects nothing there).
     *
     * @param mixed $resources Resources from other callbacks.
     * @return mixed The resources with the font files appended; a value that
     *               is not an array is returned as it is.
     */
    public function filter_preload_resources($resources) {
        if (!is_array($resources) || empty($this->files)) {
            return $resources;
        }
        foreach ($this->files as $file) {
            $resources[] = $file;
        }
        return $resources;
    }

    /**
     * `wp_resource_hints` callback: add a preconnect to each Adobe Fonts
     * host this request loads a kit from.
     *
     * With `crossorigin`: the kit's font files load in CORS mode, which
     * uses a connection of its own; the kit stylesheet link, which is in
     * the same `<head>`, opens the other connection without help.
     *
     * @param mixed  $urls          URLs or attribute arrays from other callbacks.
     * @param string $relation_type 'dns-prefetch', 'preconnect', 'prefetch' or 'prerender'.
     * @return mixed
     */
    public function filter_resource_hints($urls, $relation_type) {
        if ('preconnect' !== $relation_type || !is_array($urls) || empty($this->origins)) {
            return $urls;
        }
        foreach (array_keys($this->origins) as $origin) {
            $urls[] = array(
                'href'        => $origin,
                'crossorigin' => 'anonymous',
            );
        }
        return $urls;
    }

    /**
     * The limit from the typost_font_preload_limit filter, as a number of
     * files.
     *
     * A whole number of 0 or more is the limit (a numeric string and a
     * float count too; a float is rounded down). A negative number is 0
     * (no preload). Anything else (not a number, a boolean, an array,
     * NAN, INF) is DEFAULT_LIMIT.
     *
     * @param mixed $value Filter result.
     * @return int
     */
    public static function sanitize_limit($value) {
        if (is_int($value)) {
            return max(0, $value);
        }
        if (is_string($value)) {
            $value = trim($value);
            if (!is_numeric($value)) {
                return self::DEFAULT_LIMIT;
            }
            $value = (float) $value;
        }
        if (!is_float($value) || !is_finite($value)) {
            return self::DEFAULT_LIMIT;
        }
        if ($value <= 0) {
            return 0;
        }
        return $value >= PHP_INT_MAX ? PHP_INT_MAX : (int) floor($value);
    }

    /**
     * The files to preload for a page, as wp_preload_resources entries.
     *
     * One file per family (pick_font_file()), in the order of $families;
     * families with no @font-face rule in $css, or with no one file for all
     * weights, are skipped and do not count. A file that two families share
     * counts once.
     *
     * @param string   $css      The page's own @font-face CSS (what the page prints).
     * @param string[] $families Family names the page uses, in order (quotes and letter case do not matter).
     * @param int      $limit    Most files to return; 0 or less returns none.
     * @return array[] Each {href, as: 'font', type, crossorigin: 'anonymous'}.
     */
    public static function select_files($css, array $families, $limit) {
        $limit = (int) $limit;
        if ($limit <= 0 || empty($families)) {
            return array();
        }

        $by_family = array();
        foreach (self::parse_font_faces($css) as $face) {
            $by_family[$face['family']][] = $face;
        }
        if (empty($by_family)) {
            return array();
        }

        $files = array();
        $done_families = array();
        $done_hrefs = array();
        foreach ($families as $family) {
            $key = self::normalize_family($family);
            if ('' === $key || isset($done_families[$key]) || !isset($by_family[$key])) {
                continue;
            }
            $done_families[$key] = true;

            $file = self::pick_font_file($by_family[$key]);
            if (null === $file || isset($done_hrefs[$file['href']])) {
                continue;
            }
            $done_hrefs[$file['href']] = true;

            $files[] = array(
                'href'        => $file['href'],
                'as'          => 'font',
                'type'        => $file['type'],
                'crossorigin' => 'anonymous',
            );
            if (count($files) >= $limit) {
                break;
            }
        }
        return $files;
    }

    /**
     * The @font-face rules of a stylesheet, in order.
     *
     * A rule without a font-family or a src is left out. A face with no
     * font-style is normal, as in a browser. The weight is not read: the
     * file choice (pick_font_file()) does not depend on it.
     *
     * @param string $css CSS text.
     * @return array[] Each {family (normalized), style: 'normal'|'oblique'|'italic', src (the raw value)}.
     */
    public static function parse_font_faces($css) {
        if (!is_string($css) || '' === $css) {
            return array();
        }
        // Possessive quantifiers: an unclosed rule fails at once instead of
        // backtracking through every way to split its body.
        preg_match_all('/@font-face\s*\{((?:[^{}]++|\{[^{}]*+\})*+)\}/i', $css, $matches);

        $faces = array();
        foreach ($matches[1] as $body) {
            $family = self::normalize_family(self::descriptor($body, 'font-family'));
            $src = self::src_value($body);
            if ('' === $family || '' === $src) {
                continue;
            }
            $faces[] = array(
                'family' => $family,
                'style'  => self::parse_style(self::descriptor($body, 'font-style')),
                'src'    => $src,
            );
        }
        return $faces;
    }

    /**
     * The one file a family loads for upright text, whatever its weight.
     *
     * The font detection knows which fonts a page uses, not their weights,
     * so the file must not depend on the weight. The faces that count are
     * the upright ones (font-style normal); a family with no upright face
     * counts all its faces. When every face that counts loads the same file
     * (pick_file() gives the same URL), that file is the result: one static
     * face, one variable face that covers the weights, or several rules for
     * one file. Otherwise the result is null: separate static files for
     * different weights, two variable files that split the weights, and a
     * variable face beside a static face whose weights overlap (on the test
     * site, Chromium loaded the variable file for 400 text and Firefox the
     * static one). A face whose file pick_file() cannot name makes the
     * result null too.
     *
     * @param array[] $faces parse_font_faces() entries of one family.
     * @return array|null {href, type} or null.
     */
    public static function pick_font_file(array $faces) {
        $upright = array_filter($faces, function ($face) {
            return isset($face['style']) && 'normal' === $face['style'];
        });
        $counted = empty($upright) ? $faces : $upright;
        if (empty($counted)) {
            return null;
        }

        $result = null;
        foreach ($counted as $face) {
            $file = self::pick_file($face['src']);
            if (null === $file || (null !== $result && $file['href'] !== $result['href'])) {
                return null;
            }
            $result = $file;
        }
        return $result;
    }

    /**
     * The file of a src value that the browser loads.
     *
     * The browser loads the first entry whose format it supports: local()
     * entries are skipped (most readers do not have the font installed),
     * and so are entries in a format no current browser loads (EOT, SVG).
     * The first other entry decides: a url() in a known format, or with no
     * format() and a .woff2, .woff, .ttf or .otf file. When that entry is a
     * data: URI, has a tech() hint, a format this class does not know, no
     * format and another extension, or a URL that esc_url() would change,
     * the browser's choice is not certain and the result is null.
     *
     * @param string $src The src descriptor value.
     * @return array|null {href (as in the CSS), type} or null.
     */
    public static function pick_file($src) {
        if (!is_string($src) || '' === trim($src)) {
            return null;
        }
        foreach (self::split_top_level($src, ',') as $entry) {
            $entry = trim($entry);
            if ('' === $entry || preg_match('/^local\s*\(/i', $entry)) {
                continue;
            }
            if (!preg_match('/^url\s*\(/i', $entry) || !preg_match(Typost::FONT_CSS_URL_PATTERN, $entry, $url_match, PREG_OFFSET_CAPTURE) || 0 !== $url_match[0][1]) {
                return null;
            }
            $url = $url_match[1][0];
            $hints = substr($entry, strlen($url_match[0][0]));

            if (preg_match('/(?<![\w-])tech\s*\(/i', $hints)) {
                return null;
            }

            $type = null;
            if (preg_match('/(?<![\w-])format\s*\(([^)]*)\)/i', $hints, $format_match)) {
                $known = false;
                foreach (explode(',', $format_match[1]) as $format) {
                    $format = strtolower(trim($format, " \t\n\r\"'"));
                    if (isset(self::FORMAT_TYPES[$format])) {
                        $type = self::FORMAT_TYPES[$format];
                        break;
                    }
                    if (in_array($format, self::SKIPPED_FORMATS, true)) {
                        $known = true;
                    }
                }
                if (null === $type) {
                    if ($known) {
                        // EOT or SVG only: the browser skips this entry
                        continue;
                    }
                    return null;
                }
            } else {
                $path = strtolower((string) parse_url($url, PHP_URL_PATH));
                $extension = pathinfo($path, PATHINFO_EXTENSION);
                if (!isset(self::EXTENSION_TYPES[$extension])) {
                    return null;
                }
                $type = self::EXTENSION_TYPES[$extension];
            }

            return self::url_is_stable($url) ? array('href' => $url, 'type' => $type) : null;
        }
        return null;
    }

    /**
     * Whether a font URL prints in the preload link unchanged.
     *
     * wp_preload_resources() escapes the href with esc_url(), which removes
     * characters outside its allowed set (spaces become %20). The CSS keeps
     * them, and the browser resolves the two to different URLs: the file
     * would load twice. So only a site-relative or http(s) URL made of the
     * characters that URLs allow (RFC 3986, and bytes above 0x7F) is
     * preloaded. A data: URI is not a file.
     *
     * @param string $url URL from the CSS.
     * @return bool
     */
    private static function url_is_stable($url) {
        if (!preg_match('#^(?:/|https?://)#i', $url)) {
            return false;
        }
        return 1 === preg_match('/^[A-Za-z0-9\-._~:\/?#\[\]@!$&\'()*+,;=%\x80-\xff]+$/', $url);
    }

    /**
     * A family name as the matching compares it: no quotes, no outer white
     * space, inner white space as one space, lowercase (CSS family names
     * match case-insensitively).
     *
     * @param mixed $family Family name.
     * @return string
     */
    private static function normalize_family($family) {
        if (!is_string($family)) {
            return '';
        }
        $family = trim($family, " \t\n\r\f\"'");
        return strtolower((string) preg_replace('/\s+/', ' ', $family));
    }

    /**
     * The value of one descriptor of a @font-face body, or ''.
     *
     * @param string $body Rule body.
     * @param string $name Descriptor name.
     * @return string
     */
    private static function descriptor($body, $name) {
        if (preg_match('/(?<![\w-])' . preg_quote($name, '/') . '\s*:\s*([^;}]*)/i', $body, $match)) {
            return trim($match[1]);
        }
        return '';
    }

    /**
     * The src value of a @font-face body (to the ";" that ends it, outside
     * quotes and parentheses), or ''.
     *
     * @param string $body Rule body.
     * @return string
     */
    private static function src_value($body) {
        if (!preg_match('/(?<![\w-])src\s*:/i', $body, $match, PREG_OFFSET_CAPTURE)) {
            return '';
        }
        $rest = substr($body, $match[0][1] + strlen($match[0][0]));
        $parts = self::split_top_level($rest, ';');
        return trim((string) reset($parts));
    }

    /**
     * Split a CSS value at a separator that is outside quotes and
     * parentheses.
     *
     * @param string $value     CSS text.
     * @param string $separator One character.
     * @return string[]
     */
    private static function split_top_level($value, $separator) {
        $parts = array();
        $current = '';
        $depth = 0;
        $quote = '';
        $length = strlen($value);
        for ($i = 0; $i < $length; $i++) {
            $char = $value[$i];
            if ('' !== $quote) {
                if ($char === $quote) {
                    $quote = '';
                }
            } elseif ('"' === $char || "'" === $char) {
                $quote = $char;
            } elseif ('(' === $char) {
                $depth++;
            } elseif (')' === $char && $depth > 0) {
                $depth--;
            } elseif ($char === $separator && 0 === $depth) {
                $parts[] = $current;
                $current = '';
                continue;
            }
            $current .= $char;
        }
        $parts[] = $current;
        return $parts;
    }

    /**
     * A font-style descriptor: 'italic', 'oblique' (with or without an
     * angle) or 'normal' (also for no value).
     *
     * @param string $value Descriptor value.
     * @return string
     */
    private static function parse_style($value) {
        $value = strtolower(trim($value));
        if (0 === strpos($value, 'italic')) {
            return 'italic';
        }
        if (0 === strpos($value, 'oblique')) {
            return 'oblique';
        }
        return 'normal';
    }
}
