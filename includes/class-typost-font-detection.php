<?php
/**
 * Frontend font detection for Typography Stylist
 *
 * Finds the fonts that a page uses: the content scan of the queried post,
 * or of each post a list page shows (on template_redirect, priority 1), the
 * blocks that a block theme renders before wp_head, and the saved content
 * of the post open in the block editor. Keeps the answers in the
 * typost_has_styled_*, typost_used_fonts_* and typost_font_css_* transients,
 * and prints the page's font output: the frontend stylesheet with its
 * @font-face rules, the Adobe Fonts kit links and the --font-N variables.
 * Extracted from the Typost class (#378). The hooks stay registered on
 * Typost, whose public methods delegate here, so remove_action() calls that
 * name Typost::get_instance() keep working. The cache invalidation (the
 * save and delete handlers, clear_font_detection_cache()) stays on Typost
 * and asks this class for the key names.
 *
 * Registers no hook of its own. Two runtime hook changes moved here with
 * their code: enqueue_adobe_fonts() adds Typost's
 * filter_adobe_kit_style_tag() to style_loader_tag when a kit shows text
 * first, and the detection render adds two closures and takes core's page
 * CSS callbacks off their hooks for the length of one render
 * (render_content_for_detection()).
 *
 * @internal Reach it through Typost's public methods.
 * @since 2.4.1
 */

if (!defined('ABSPATH')) {
    exit;
}

class Typost_Font_Detection {

    /**
     * The plugin instance.
     *
     * @var Typost
     */
    private $typost;

    /**
     * Frontend font detection state (for archive pages)
     * @since 1.1.9
     */
    private $detected_fonts = null;
    private $has_styled_content = null;
    private $fonts_detected = false;

    /**
     * Detection renders of this request, keyed by content, filter choice
     * and global post: render_content_for_detection() (#515)
     * @since 2.4.0
     */
    private $detection_renders = array();

    /**
     * Font IDs that the blocks rendered before wp_head reference, keyed by
     * ID: the fontId attributes that collect_rendered_block_font_ids() reads,
     * and the IDs that get_rendered_block_font_ids() finds in the markup
     * @since 2.4.0
     */
    private $rendered_block_font_ids = array();

    /**
     * The markup of the blocks rendered before wp_head that
     * get_rendered_block_font_ids() has not read yet, one string for each
     * block whose output no later block output holds (see
     * collect_rendered_block_font_ids())
     * @since 2.4.0
     * @var string[]
     */
    private $rendered_block_markup = array();

    /**
     * Whether this request collects the fonts of rendered blocks: set by
     * start_collecting_rendered_block_fonts() when a block theme's template
     * loads, so cron, WP-CLI, feeds, REST and admin requests never collect
     * @since 2.4.0
     */
    private $collects_rendered_block_fonts = false;

    /**
     * Font references in the post open in the block editor (memoized per
     * request: enqueue_adobe_fonts() runs for the canvas and the editor page).
     * @since 2.3.1
     */
    private $editor_used_fonts = null;

    /**
     * Font references of a list page that stores no list answer (a search,
     * a feed, a random order), by its list of post IDs. Memoized per
     * request: get_used_fonts_in_content() runs on template_redirect and
     * again for the Adobe Fonts kits, and without the transient the second
     * call would scan every post again. A save or a detection cache clear in
     * the same request empties it (forget_detection_renders()).
     * @since 2.4.1
     */
    private $uncached_archive_fonts = array();

    /**
     * Core callbacks that add page CSS for each block they render, as
     * [hook, callback] pairs: suspend_detection_page_css() (#531)
     *
     * - `wp_render_block_style_variation_support_styles` (6.6+): the CSS of
     *   a block style variation instance (`is-style-outline--N`), on the
     *   `block-style-variation-styles` handle.
     * - `wp_render_elements_support_styles` (render_block_data, 6.6+): a
     *   `.wp-elements-N` rule in the style engine's `block-supports` store,
     *   with a new N for each render from 7.1 (an md5 of the block before).
     * - `wp_render_layout_support_flag` (render_block): a container class
     *   with a new ID for each render and its CSS, up to 6.7 (`uniqid()` in
     *   5.8, `wp_unique_id()` later); from 6.8 the class is a hash.
     * - `wp_render_elements_support` (render_block, 5.8 to 6.5: a new
     *   `uniqid()` class and its CSS in 5.8, an md5 class later) and
     *   `wp_render_duotone_support` (render_block, 5.8 to 6.2: a new filter
     *   ID and its CSS and SVG for each render).
     * - `WP_Duotone::render_duotone_support` (6.3+): a filter rule and an
     *   SVG filter for a custom duotone, with a new ID for each render.
     *
     * Each adds only classes to the markup, which the font scan does not
     * read. A name that this WordPress version does not use is not on the
     * hook, and has_filter() skips it.
     *
     * @since 2.4.0
     */
    const DETECTION_PAGE_CSS_CALLBACKS = array(
        array('render_block_data', 'wp_render_block_style_variation_support_styles'),
        array('render_block_data', 'wp_render_elements_support_styles'),
        array('render_block', 'wp_render_elements_support'),
        array('render_block', 'wp_render_layout_support_flag'),
        array('render_block', 'wp_render_duotone_support'),
        array('render_block', array('WP_Duotone', 'render_duotone_support')),
        // Block-level preset styles (6.2+): its class is a hash, but each
        // call adds one more wp_head / wp_footer closure that prints the
        // same <style> again. It returns null, so the render is the same.
        array('pre_render_block', '_wp_add_block_level_preset_styles'),
    );

    /**
     * Style handles of the Adobe Fonts kits that load without blocking the
     * first paint on this request ("Show text first", #488), keyed by
     * handle. Set by enqueue_adobe_fonts(), read by
     * filter_adobe_kit_style_tag().
     * @since 2.4.0
     * @var array<string,bool>
     */
    private $adobe_kit_handles_shown_first = array();

    /**
     * The markup that get_rendered_block_font_ids() read on this request,
     * kept for get_measured_layout_markup() ("Show text first", #488).
     * get_rendered_block_font_ids() frees the collected markup after its
     * one read, and the font CSS can read it before enqueue_adobe_fonts()
     * runs, so it keeps this copy when the mode is 'swap'. With 'wait' the
     * copy stays empty and the markup is freed as before.
     * @since 2.4.0
     * @var string[]
     */
    private $rendered_block_markup_read = array();

    /**
     * @param Typost $typost Plugin instance.
     */
    public function __construct($typost) {
        $this->typost = $typost;
    }

    /**
     * Get content that will be displayed for a post on archive pages
     * Determines whether to check excerpt, content before more tag, or full content
     *
     * This uses a simple heuristic:
     * 1. If manual excerpt exists, use it
     * 2. If <!--more--> tag exists, use content before it
     * 3. Otherwise, assume full content (since auto-excerpts are plain text without styled content)
     *
     * Theme authors can override this behavior using the 'typost_archive_post_content' filter.
     *
     * @param WP_Post $post Post object
     * @return string Content to check
     */
    private function get_archive_post_content($post) {
        $content_to_check = '';

        if ($post->post_excerpt) {
            // Has manual excerpt - check excerpt only
            $content_to_check = $post->post_excerpt;
        } elseif (preg_match('/<!--more(?:\s[^>]*)?-->/', $post->post_content)) {
            // Has more tag (including custom text) - check content before first more tag
            $content_parts = preg_split('/<!--more(?:\s[^>]*)?-->/', $post->post_content, 2);
            $content_to_check = $content_parts[0];
        } else {
            // No manual excerpt or more tag
            // Only check full content if theme is configured to show full posts on archives
            // Otherwise assume auto-excerpt (plain text) contains no custom fonts
            /**
             * Filter whether to check full post content on archive pages when no excerpt or more tag exists
             *
             * By default (as of v1.1.9), full post content is checked to ensure custom fonts load properly
             * on archive pages. This can be disabled via Settings > Typography Stylist > Options if needed.
             * Previous versions defaulted to false for performance reasons, but modern caching makes this
             * unnecessary.
             *
             * @since 1.0.0
             * @since 1.1.9 Default changed from false to true (configurable via admin)
             *
             * @param bool    $check_full_content Whether to check full content (default: true)
             * @param WP_Post $post               The post object being checked
             */
            $default_check = get_option('typost_archive_full_content_check', '1') === '1';
            $check_full_content = apply_filters('typost_check_full_content_on_archives', $default_check, $post);
            $content_to_check = $check_full_content ? $post->post_content : '';
        }

        /**
         * Filter the content to check for a post on archive pages
         *
         * Allows themes to override the default heuristic for determining what content
         * is displayed on archive pages. This is useful if your theme has custom logic
         * for showing excerpts vs full content.
         *
         * @since 1.0.0
         *
         * @param string  $content_to_check The content determined by the default heuristic
         * @param WP_Post $post             The post object being checked
         */
        return apply_filters('typost_archive_post_content', $content_to_check, $post);
    }

    /**
     * Render content for font detection with optional full content filter
     *
     * By default uses do_blocks() which only processes block markup without triggering:
     * - Shortcode processing (prevents arbitrary code execution)
     * - oEmbed transformations (prevents external API calls)
     * - wpautop formatting (unnecessary for font detection)
     * - Third-party 'the_content' filter hooks (prevents side effects)
     *
     * This improves performance and prevents unintended side effects on archive pages
     * (like incrementing view counters, sending notifications, executing shortcodes).
     *
     * SECURITY WARNING: Enabling full 'the_content' filter will execute shortcodes and
     * third-party hooks, which may:
     * - Execute arbitrary code through shortcodes
     * - Trigger unintended actions (analytics, notifications, view counters)
     * - Cause significant performance degradation on archive pages
     * - Make external API calls (oEmbeds, etc.)
     *
     * Only enable if you have a specific plugin that injects font information via
     * 'the_content' filter and you understand the security/performance implications.
     *
     * To enable (not recommended unless absolutely necessary):
     * add_filter('typost_use_full_content_filter', '__return_true');
     *
     * While it renders, it watches whether the render reads content from
     * elsewhere (#506): a Query Loop (core/query, core/post-template), a
     * Latest Posts, a template part or a registered pattern (core/pattern)
     * block, at any depth (also inside a synced pattern), or the loop of a
     * query other than the main query (core/post-template and third-party
     * loops start one). The singular per-post caches then store the answer
     * with the content version (write_post_font_cache()). The filter and
     * the action are added for this render only and removed after it.
     *
     * The render adds no CSS to the page (#531): core's callbacks that add
     * page CSS for each block are off the hooks while it runs, and the
     * style engine rules it adds are removed after it
     * (suspend_detection_page_css()). It adds no CSS for its own block
     * instances. It still moves core's shared wp_unique_id() counter
     * (gallery, position), so where it runs before the page's own render
     * (list pages, classic themes) some later class numbers can differ
     * between a cache miss and a cache hit; their CSS still matches.
     *
     * The result is kept for the rest of the request (#515):
     * has_styled_content() and get_used_fonts_in_content() both render the
     * same content on a cache miss, on a singular page and for each post of
     * an archive, and the second call now reuses the first render. The key
     * is the content, the full-content-filter choice and the global post (a
     * block such as core/post-title renders from it). A save in the same
     * request empties the memo (forget_detection_renders()).
     *
     * The memo assumes that the rest of the render context stays the same
     * for the request: the same filters on the_content and render_block, the
     * same user and the same queried object. A render that depends on
     * something else that changes during the request returns the first
     * result. Since 2.4.1, Typost::clear_font_detection_cache() also empties
     * the memo, with the list page memo: the render does not change, but
     * the font references that extensions add can.
     *
     * @since 2.4.0 Reports whether the render read content from elsewhere.
     *              Renders the same content once per request (#515).
     *              Adds no CSS to the page (#531).
     *
     * @param string    $content         Raw post content to render
     * @param bool|null $reads_elsewhere Set to true when the render read
     *                                   content from elsewhere, else false.
     * @return string Rendered content
     */
    private function render_content_for_detection($content, &$reads_elsewhere = null) {
        $use_full_content_filter = (bool) apply_filters('typost_use_full_content_filter', false);
        $context_post = (isset($GLOBALS['post']) && is_object($GLOBALS['post']) && isset($GLOBALS['post']->ID)) ? (int) $GLOBALS['post']->ID : 0;
        $memo_key = md5((string) $content) . '|' . ($use_full_content_filter ? '1' : '0') . '|' . $context_post;
        if (isset($this->detection_renders[$memo_key])) {
            $reads_elsewhere = $this->detection_renders[$memo_key]['reads_elsewhere'];
            return $this->detection_renders[$memo_key]['rendered'];
        }

        $reads_elsewhere = false;
        $found = false;
        // The blocks that render other posts or content stored elsewhere.
        // content_names_content_from_elsewhere() matches the same names.
        $names = array('core/query', 'core/post-template', 'core/latest-posts', 'core/template-part', 'core/pattern');
        $on_block = static function ($block_content, $block = null) use (&$found, $names) {
            if (is_array($block) && isset($block['blockName']) && in_array($block['blockName'], $names, true)) {
                $found = true;
            }
            return $block_content;
        };
        $on_loop = static function ($query = null) use (&$found) {
            if (is_object($query) && method_exists($query, 'is_main_query') && !$query->is_main_query()) {
                $found = true;
            }
        };
        add_filter('render_block', $on_block, 10, 2);
        add_action('loop_start', $on_loop);
        // The render adds no CSS to the page (#531)
        $page_css = $this->suspend_detection_page_css();

        // finally: a render that throws must not leave the two callbacks on
        // the hooks, or core's callbacks off them, for the rest of the request
        try {
            if ($use_full_content_filter) {
                // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WordPress core hook
                $rendered = apply_filters('the_content', $content);
            } else {
                $rendered = function_exists('do_blocks') ? do_blocks($content) : $content;
            }
        } finally {
            $this->restore_detection_page_css($page_css);
            remove_filter('render_block', $on_block, 10);
            remove_action('loop_start', $on_loop);
        }
        $reads_elsewhere = $found;

        // An archive adds one entry per post that it renders. 50 entries
        // cover a usual archive page and bound the memory of large
        // full-content renders; on a page of more posts, some posts are
        // rendered twice again, as before #515.
        if (count($this->detection_renders) >= 50) {
            $this->detection_renders = array();
        }
        $this->detection_renders[$memo_key] = array(
            'rendered' => $rendered,
            'reads_elsewhere' => $found,
        );

        return $rendered;
    }

    /**
     * Take core's page CSS callbacks off the hooks for the detection render
     * (#531)
     *
     * The page renders its content itself. Before #531 the detection render
     * of the same content also added CSS to the page: for each block style
     * variation, elements rule and duotone filter, a second instance with a
     * new number, which no element of the page has. When the detection
     * render comes first (on a list page it runs on `template_redirect`;
     * in a classic theme before the content renders), it took the first
     * numbers, so the page's own classes had other numbers on a cache miss
     * than on a cache hit.
     *
     * Each callback of DETECTION_PAGE_CSS_CALLBACKS is removed at each
     * priority where has_filter() finds it, so a callback that a theme
     * removed stays removed. restore_detection_page_css() adds it again at
     * the same priority, with the same accepted arguments, and at the same
     * place among the callbacks of that priority: their order decides the
     * order of the classes in the page's markup. A callback whose hook is
     * not a WP_Hook, or whose entry is not found, stays on the hook (the
     * render then adds its CSS, as before).
     *
     * A block's own render callback can also add a rule to the style
     * engine's `block-supports` store (core/gallery and core/navigation
     * take a new class for each render). These are not hook callbacks, so
     * the rule names in the store are kept here and
     * restore_detection_page_css() removes the rules the render added
     * (WordPress 6.1+, which has the store).
     *
     * @since 2.4.0
     *
     * @return array State for restore_detection_page_css().
     */
    private function suspend_detection_page_css() {
        $state = array(
            'callbacks' => array(),
            'store_rules' => null,
        );

        foreach (self::DETECTION_PAGE_CSS_CALLBACKS as $item) {
            list($hook, $callback) = $item;
            // The same callback can be on the hook at more than one priority
            while (false !== ($priority = has_filter($hook, $callback))) {
                $wp_hook = isset($GLOBALS['wp_filter'][$hook]) ? $GLOBALS['wp_filter'][$hook] : null;
                if (!($wp_hook instanceof WP_Hook) || !isset($wp_hook->callbacks[$priority])) {
                    break;
                }
                $accepted_args = null;
                foreach ($wp_hook->callbacks[$priority] as $entry) {
                    if (isset($entry['function']) && $entry['function'] === $callback) {
                        $accepted_args = isset($entry['accepted_args']) ? (int) $entry['accepted_args'] : 1;
                        break;
                    }
                }
                if (null === $accepted_args) {
                    break;
                }
                $order = array_keys($wp_hook->callbacks[$priority]);
                if (!remove_filter($hook, $callback, $priority)) {
                    break;
                }
                $state['callbacks'][] = array($hook, $callback, $priority, $accepted_args, $order);
            }
        }

        if (class_exists('WP_Style_Engine') && method_exists('WP_Style_Engine', 'get_store')) {
            $store = WP_Style_Engine::get_store('block-supports');
            if (is_object($store) && method_exists($store, 'get_all_rules') && method_exists($store, 'remove_rule')) {
                $state['store_rules'] = array_keys((array) $store->get_all_rules());
            }
        }

        return $state;
    }

    /**
     * Put back what suspend_detection_page_css() changed (#531)
     *
     * Adds each removed callback again, the last removed first, and puts it
     * back at its place among the callbacks of its priority (a callback
     * added during the render comes after them). If the render runs inside
     * an apply_filters() of one of these hooks, add_filter() and
     * remove_filter() update the running iteration
     * (WP_Hook::resort_active_iterations()), and the reorder only changes
     * the order of keys in a priority that exists: the foreach that
     * WP_Hook::apply_filters() runs over a priority works on its own copy
     * of that array, so the reorder does not change the callbacks it runs.
     * Removes the rules that the render added to the style engine's
     * `block-supports` store; a rule that was there before stays, with any
     * declarations the render added to it (core's gallery and navigation
     * rules take a new class for each render, so they are always new).
     * Called from the `finally` block of
     * render_content_for_detection(), so it also runs when the render throws.
     *
     * @since 2.4.0
     *
     * @param array $state What suspend_detection_page_css() returned.
     */
    private function restore_detection_page_css($state) {
        foreach (array_reverse($state['callbacks']) as $item) {
            list($hook, $callback, $priority, $accepted_args, $order) = $item;
            add_filter($hook, $callback, $priority, $accepted_args);
            $wp_hook = isset($GLOBALS['wp_filter'][$hook]) ? $GLOBALS['wp_filter'][$hook] : null;
            if ($wp_hook instanceof WP_Hook && isset($wp_hook->callbacks[$priority])) {
                $bucket = $wp_hook->callbacks[$priority];
                $ordered = array();
                foreach ($order as $key) {
                    if (isset($bucket[$key])) {
                        $ordered[$key] = $bucket[$key];
                    }
                }
                $wp_hook->callbacks[$priority] = $ordered + $bucket;
            }
        }

        if (is_array($state['store_rules'])) {
            $store = WP_Style_Engine::get_store('block-supports');
            $before = array_flip($state['store_rules']);
            foreach (array_keys((array) $store->get_all_rules()) as $key) {
                if (!isset($before[$key])) {
                    $store->remove_rule($key);
                }
            }
        }
    }

    /**
     * Empty the per-request memo of detection renders (#515)
     *
     * Called by every save path that clears font caches or changes the
     * content version, and by Typost::clear_font_detection_cache() (2.4.1),
     * so a render after a save in the same request reads the saved content
     * of the posts it shows. Also empties the font
     * references of list pages that store no list answer, which are keyed
     * by post IDs only.
     *
     * Public for those save paths, which stay on Typost (#378).
     *
     * @since 2.4.0
     * @since 2.4.1 Also empties the list page memo.
     */
    public function forget_detection_renders() {
        $this->detection_renders = array();
        $this->uncached_archive_fonts = array();
    }

    /**
     * Whether saved post content names a block that renders content from
     * elsewhere (#506)
     *
     * Reads the block comments only: `<!-- wp:query ` or `<!-- wp:query /`
     * and the same for latest-posts, template-part and pattern, at any depth
     * of the markup (core/post-template is always inside a query, so it
     * needs no check of its own). An answer in the post's own key, stored
     * before 2.4.0, is a miss for such a post (read_post_font_cache()). The
     * check is joined with the render's own report
     * (render_content_for_detection()), so such a post always stores its
     * answer under the key for content from elsewhere and is not scanned on
     * every view. `wp:query-title` and other names that only start the same
     * do not match. A block inside a synced pattern is not in the post's
     * markup: the render finds it.
     *
     * @since 2.4.0
     *
     * @param mixed $content Raw post content.
     * @return bool
     */
    private function content_names_content_from_elsewhere($content) {
        if (!is_string($content) || '' === $content) {
            return false;
        }
        return (bool) preg_match('#<!--\s+wp:(?:core/)?(?:query|latest-posts|template-part|pattern)[\s/]#', $content);
    }

    /**
     * Content version: changes when content that posts render from elsewhere
     * changes (#506)
     *
     * The stored answer of a post whose scan read content from elsewhere (a
     * Query Loop, a template part, ...) is valid only while this version is
     * the one it was stored with. An option, not the object cache's
     * `last_changed`, because without a persistent object cache that lasts
     * one request. Not autoloaded: only the views of such posts read it, and
     * every published save writes it. '' until the first change.
     *
     * @since 2.4.0
     *
     * @return string
     */
    private function get_content_version() {
        $version = get_option('typost_content_version', '');
        return is_string($version) ? $version : '';
    }

    /**
     * Cache key of a singular answer that read content from elsewhere (#506)
     *
     * `typost_has_styled_elsewhere_<ID>` and `typost_used_fonts_elsewhere_<ID>`
     * (with the #486 generation under a persistent object cache,
     * get_post_font_cache_key()). A key of its own, not a new shape of the
     * value under the post's own key: a version before 2.4.0 (after a
     * downgrade, or another copy of the plugin on the same database) reads
     * the own key as a list of font strings or 'yes'/'no', and an array in
     * that list stops the page on PHP 8 (strpos() of an array). Still under
     * the `typost_has_styled_` / `typost_used_fonts_` prefixes, so the
     * wildcard deletes of clear_font_detection_cache() find it.
     *
     * Public for the cache clears of the save paths on Typost (#378).
     *
     * @since 2.4.0
     *
     * @param string $prefix  Key prefix: `typost_has_styled_` or `typost_used_fonts_`.
     * @param int    $post_id Post ID.
     * @return string Transient name.
     */
    public function get_elsewhere_font_cache_key($prefix, $post_id) {
        return $this->get_post_font_cache_key($prefix . 'elsewhere_', $post_id);
    }

    /**
     * Read a singular post's cached font detection answer (#506)
     *
     * First the post's own key (get_post_font_cache_key()), which holds the
     * answer of a post whose scan read nothing from elsewhere, as before
     * 2.4.0. Its answer stays valid, except when the post's markup names a
     * block that renders content from elsewhere
     * (content_names_content_from_elsewhere()): that answer was stored
     * before 2.4.0 and is a miss once. Then the key for content from
     * elsewhere (get_elsewhere_font_cache_key()), whose answer is valid only
     * while the content version is the one it was stored with
     * (get_content_version()).
     *
     * Cost: on a hit, a post that reads nothing from elsewhere reads one
     * key, as before. A post that does, and any post on a miss, also reads
     * the key for content from elsewhere and the content version option
     * (not autoloaded, so one query the first time in a request).
     *
     * @since 2.4.0
     *
     * @param string  $prefix Key prefix: `typost_has_styled_` or `typost_used_fonts_`.
     * @param WP_Post $post   The queried post.
     * @return mixed The answer, or false on a miss.
     */
    private function read_post_font_cache($prefix, $post) {
        $cached = get_transient($this->get_post_font_cache_key($prefix, $post->ID));
        if (false !== $cached
            && !$this->content_names_content_from_elsewhere(isset($post->post_content) ? $post->post_content : '')) {
            return $cached;
        }

        $cached = get_transient($this->get_elsewhere_font_cache_key($prefix, $post->ID));
        if (!is_array($cached) || !array_key_exists('value', $cached) || !isset($cached['content_version'])
            || (string) $cached['content_version'] !== $this->get_content_version()) {
            return false;
        }
        return $cached['value'];
    }

    /**
     * Cache a singular post's font detection answer for 12 hours (#506)
     *
     * An answer that read nothing from elsewhere goes into the post's own
     * key, as before 2.4.0. An answer that read content from elsewhere goes
     * into the key for such answers, with the content version read before
     * the scan, and the post's own key is deleted (an answer stored there
     * before 2.4.0, or by a version before 2.4.0, would be read first).
     *
     * @since 2.4.0
     *
     * @param string $prefix          Key prefix: `typost_has_styled_` or `typost_used_fonts_`.
     * @param int    $post_id         Post ID.
     * @param mixed  $value           The answer: 'yes'/'no', or the list of fonts.
     * @param bool   $reads_elsewhere Whether the scan read content from elsewhere.
     * @param string $version         Content version read before the scan.
     */
    private function write_post_font_cache($prefix, $post_id, $value, $reads_elsewhere, $version) {
        if (!$reads_elsewhere) {
            set_transient($this->get_post_font_cache_key($prefix, $post_id), $value, 12 * HOUR_IN_SECONDS);
            return;
        }
        set_transient($this->get_elsewhere_font_cache_key($prefix, $post_id), array(
            'content_version' => (string) $version,
            'value' => $value,
        ), 12 * HOUR_IN_SECONDS);
        delete_transient($this->get_post_font_cache_key($prefix, $post_id));
    }

    /**
     * Whether the per-post font caches may be read and written for this view (#480).
     *
     * A preview by a user who can edit the post neither reads nor writes them:
     * it can show an autosave, not the saved post that the cache describes.
     * Anyone can add ?preview=true, but without the capability WordPress shows
     * the saved post, so such a request uses the cache. Shared by
     * has_styled_content() and get_used_fonts_in_content(), so the two cannot
     * drift apart.
     *
     * @param WP_Post $post The queried post.
     * @return bool
     */
    private function use_post_font_cache($post) {
        return !(is_preview() && current_user_can('edit_post', $post->ID));
    }

    /**
     * Cache key of a list page's font detection answer (#486).
     *
     * The key hashes the IDs of the listed posts, so a post save cannot name
     * the keys of the list pages that show the post. Without a persistent
     * object cache the transients are option rows, and
     * clear_post_content_caches() deletes them with a wildcard. With one
     * (Redis, Memcached) they live in the object cache, which cannot delete
     * keys by prefix: the hash then also takes the generation of the
     * `typost_font_detection` cache group (core's `last_changed` pattern,
     * WordPress 4.7+), and clear_post_content_caches() deletes that
     * generation, so the next view misses and scans again without a flush of
     * the whole object cache. Keys of old generations expire with their
     * 12-hour lifetime; an evicted generation only causes a miss. The
     * per-post keys carry the same generation (get_post_font_cache_key()).
     *
     * No generation without a persistent object cache: there `last_changed`
     * lives for one request only, so every view would miss and leave an
     * orphan row.
     *
     * The generation goes into the hash after the prefix, so the key keeps
     * its length and the `typost_has_styled_%` / `typost_used_fonts_%` row
     * matches of clear_font_detection_cache() still find it.
     *
     * @since 2.4.0
     *
     * @param string $prefix   Key prefix, ending in `_archive_`.
     * @param array  $post_ids IDs of the posts on the page, in query order.
     * @return string Transient name.
     */
    private function get_archive_font_cache_key($prefix, $post_ids) {
        $hashed = serialize($post_ids);
        if (wp_using_ext_object_cache()) {
            $hashed .= '|' . wp_cache_get_last_changed('typost_font_detection');
        }
        return $prefix . md5($hashed);
    }

    /**
     * Whether this list page stores its detection answers (2.4.1).
     *
     * The list keys hash the IDs of the listed posts in query order
     * (get_archive_font_cache_key()). A search result, a feed and a list in
     * random order seldom show the same list twice, so their answers are not
     * stored. These pages detect their fonts without the cache. Other lists
     * keep it.
     *
     * `orderby` is read as WP_Query::get_posts() reads it. That method
     * URL-decodes a string in place, in the query vars, before this runs
     * (template_redirect), so the stored string is split on spaces as it
     * is: a second decode would read `%2572and` as `rand`. An array is keyed
     * by field, and WP_Query decodes each key without storing it, so the
     * keys are decoded here. A field orders at random when it is `rand`, or
     * holds a seeded `RAND(n)` (WP_Query::parse_orderby()).
     *
     * @since 2.4.1
     *
     * @return bool Whether to read and write the list cache.
     */
    private function can_cache_archive_detection() {
        if (is_search() || is_feed()) {
            return false;
        }
        global $wp_query;
        if (!is_object($wp_query) || !method_exists($wp_query, 'get')) {
            return true;
        }
        $orderby = $wp_query->get('orderby');
        if (is_array($orderby)) {
            $fields = array_map('urldecode', array_map('strval', array_keys($orderby)));
        } elseif (is_string($orderby)) {
            $fields = explode(' ', $orderby);
        } else {
            return true;
        }
        foreach ($fields as $field) {
            if ('rand' === $field || preg_match('/RAND\(([0-9]+)\)/i', $field)) {
                return false;
            }
        }
        return true;
    }

    /**
     * Cache key of a singular post's font detection answer (#486).
     *
     * A singular page can show other posts: a Query Loop renders their
     * content, a synced pattern its own. Its per-post cache then holds their
     * fonts, and a save of one of those posts cannot name the keys of the
     * pages that show it. Under a persistent object cache the key therefore
     * carries the generation of the `typost_font_detection` cache group, the
     * same one as the archive keys (get_archive_font_cache_key()): a
     * published or private save or delete deletes it
     * (clear_post_content_caches()), and every page scans again on its next
     * view without a flush of the whole object cache. A save to another
     * status deletes only the post's own two keys of the current generation
     * (clear_font_caches_for_status()).
     *
     * Without a persistent object cache the key is the name it had before
     * 2.4.0, `$prefix . $post_id`: there `last_changed` lives for one request
     * only. A page that shows content from elsewhere stores its answer under
     * its own key for such answers (get_elsewhere_font_cache_key()) with the
     * content version, which the saves of that content change (#506).
     *
     * The generation goes after the ID as the first 8 characters of its
     * md5 (core's value holds a space, which some object cache back ends
     * refuse in a key), so the prefix stays first and the
     * `typost_has_styled_%` / `typost_used_fonts_%` row matches of
     * clear_font_detection_cache() still find the key.
     *
     * Public for the cache clears of the save paths on Typost (#378).
     *
     * @since 2.4.0
     *
     * @param string $prefix  Key prefix: `typost_has_styled_` or `typost_used_fonts_`.
     * @param int    $post_id Post ID.
     * @return string Transient name.
     */
    public function get_post_font_cache_key($prefix, $post_id) {
        $key = $prefix . $post_id;
        if (wp_using_ext_object_cache()) {
            $key .= '_' . substr(md5((string) wp_cache_get_last_changed('typost_font_detection')), 0, 8);
        }
        return $key;
    }

    /**
     * Check if current page has styled content
     * Works for all singular post types (posts, pages, custom post types) and archive pages
     */
    private function has_styled_content() {
        global $wp_query;

        if (is_singular()) {
            // Single post/page/CPT - check just this post
            // Use get_queried_object() for reliable post data across all post types
            $post = get_queried_object();
            if (!$post || !isset($post->ID) || !isset($post->post_content)) {
                return false;
            }

            // Cache the result per post, except in a real preview (#480).
            // An answer for content from elsewhere is checked against the
            // content version (#506).
            $use_cache = $this->use_post_font_cache($post);
            $has_styled = $use_cache ? $this->read_post_font_cache('typost_has_styled_', $post) : false;

            if (false === $has_styled) {
                // Before the render: a save during the scan leaves an answer
                // that the next view does not trust
                $content_version = $use_cache ? $this->get_content_version() : '';

                // Check both raw content and rendered content (for Gutenberg blocks)
                $raw_content = $post->post_content;

                // Apply content filters to render Gutenberg blocks
                $rendered_content = $this->render_content_for_detection($raw_content, $reads_elsewhere);
                $reads_elsewhere = $reads_elsewhere || $this->content_names_content_from_elsewhere($raw_content);

                // Check if typost-styled class exists in either raw or rendered content
                $has_styled_class = (strpos($raw_content, 'typost-styled') !== false ||
                                    strpos($rendered_content, 'typost-styled') !== false);

                // Also check for Typography Stylist blocks directly (block-level fonts)
                $has_typost_block = (strpos($raw_content, 'wp:typost/block') !== false);

                // Content that references fonts only through an extension's own
                // markup (typost_content_font_ids) carries neither marker, yet
                // still needs the font assets. Ask before deciding "no".
                $has_extension_fonts = (!$has_styled_class && !$has_typost_block)
                    && $this->content_references_extension_fonts($raw_content . ' ' . $rendered_content);

                $has_styled = ($has_styled_class || $has_typost_block || $has_extension_fonts) ? 'yes' : 'no';

                if ($use_cache) {
                    $this->write_post_font_cache('typost_has_styled_', $post->ID, $has_styled, $reads_elsewhere, $content_version);
                }
            }

            return $has_styled === 'yes';
        } else {
            // Archive page - check all posts in the loop
            if (empty($wp_query->posts)) {
                return false;
            }

            // Build cache key from all post IDs on this page; a search,
            // a feed and a random order skip the cache (2.4.1)
            $post_ids = wp_list_pluck($wp_query->posts, 'ID');
            $use_cache = $this->can_cache_archive_detection();
            $cache_key = $use_cache ? $this->get_archive_font_cache_key('typost_has_styled_archive_', $post_ids) : '';
            $has_styled = $use_cache ? get_transient($cache_key) : false;

            if (false === $has_styled) {
                $has_styled = 'no';

                // Check each post in the loop
                foreach ($wp_query->posts as $loop_post) {
                    $content_to_check = $this->get_archive_post_content($loop_post);

                    // Check for typost-styled class first (cheap operation)
                    if (strpos($content_to_check, 'typost-styled') !== false) {
                        $has_styled = 'yes';
                        break; // Found styled content, no need to check more
                    }

                    // Check for Typography Stylist blocks directly (block-level fonts)
                    if (strpos($content_to_check, 'wp:typost/block') !== false) {
                        $has_styled = 'yes';
                        break; // Found Typography Stylist block, no need to check more
                    }

                    // Only render blocks if not found in raw content (expensive operation)
                    $rendered_content = $this->render_content_for_detection($content_to_check);
                    if (strpos($rendered_content, 'typost-styled') !== false) {
                        $has_styled = 'yes';
                        break; // Found styled content, no need to check more
                    }

                    // Fonts referenced only through an extension's own markup
                    if ($this->content_references_extension_fonts($content_to_check . ' ' . $rendered_content)) {
                        $has_styled = 'yes';
                        break;
                    }
                }

                if ($use_cache) {
                    set_transient($cache_key, $has_styled, 12 * HOUR_IN_SECONDS);
                }
            }

            return $has_styled === 'yes';
        }
    }

    /**
     * Get fonts used in current page content
     * Works for all singular post types (posts, pages, custom post types) and archive pages
     */
    private function get_used_fonts_in_content() {
        global $wp_query;

        if (is_singular()) {
            // Single post/page/CPT - check just this post
            // Use get_queried_object() for reliable post data across all post types
            $post = get_queried_object();
            if (!$post || !isset($post->ID) || !isset($post->post_content)) {
                return array();
            }

            // Cache the result per post, except in a real preview (#480).
            // An answer for content from elsewhere is checked against the
            // content version (#506).
            $use_cache = $this->use_post_font_cache($post);
            $used_fonts = $use_cache ? $this->read_post_font_cache('typost_used_fonts_', $post) : false;

            if (false === $used_fonts) {
                $used_fonts = array();

                // Before the render: a save during the scan leaves an answer
                // that the next view does not trust
                $content_version = $use_cache ? $this->get_content_version() : '';

                // Method 1: Parse block attributes directly (most reliable)
                $blocks = parse_blocks($post->post_content);
                $this->extract_fonts_from_blocks($blocks, $used_fonts);

                // Method 2: Look for data-font attributes in HTML (for inline formats and backward compatibility)
                $raw_content = $post->post_content;
                $rendered_content = $this->render_content_for_detection($raw_content, $reads_elsewhere);
                $reads_elsewhere = $reads_elsewhere || $this->content_names_content_from_elsewhere($raw_content);
                $content_to_check = $raw_content . ' ' . $rendered_content;

                if (preg_match_all('/data-font=["\']([^"\']+)["\']/', $content_to_check, $matches)) {
                    $used_fonts = array_merge($used_fonts, $matches[1]);
                }

                // Method 3: Look for CSS variable references --font-{ID}
                if (preg_match_all(Typost::FONT_VARIABLE_PATTERN, $content_to_check, $matches)) {
                    // Store font IDs as "id:{ID}" to differentiate from font names
                    foreach ($matches[1] as $font_id) {
                        $used_fonts[] = 'id:' . $font_id;
                    }
                }

                // Method 4: Look for data-font-id attributes
                if (preg_match_all('/data-font-id=["\'](\d+)["\']/', $content_to_check, $matches)) {
                    foreach ($matches[1] as $font_id) {
                        $used_fonts[] = 'id:' . $font_id;
                    }
                }

                // Method 5: Fonts referenced indirectly (paragraph style classes, extensions)
                $this->collect_extension_font_ids($content_to_check, $used_fonts);

                // Remove duplicates and empty values
                $used_fonts = array_filter(array_unique($used_fonts));

                if ($use_cache) {
                    $this->write_post_font_cache('typost_used_fonts_', $post->ID, $used_fonts, $reads_elsewhere, $content_version);
                }
            }

            return $used_fonts;
        } else {
            // Archive page - check all posts in the loop
            if (empty($wp_query->posts)) {
                return array();
            }

            // Build cache key from all post IDs on this page; a search,
            // a feed and a random order skip the cache (2.4.1)
            $post_ids = wp_list_pluck($wp_query->posts, 'ID');
            $use_cache = $this->can_cache_archive_detection();
            $cache_key = $use_cache ? $this->get_archive_font_cache_key('typost_used_fonts_archive_', $post_ids) : '';
            $memo_key = implode(',', $post_ids);
            if ($use_cache) {
                $used_fonts = get_transient($cache_key);
            } else {
                $used_fonts = isset($this->uncached_archive_fonts[$memo_key]) ? $this->uncached_archive_fonts[$memo_key] : false;
            }

            if (false === $used_fonts) {
                $used_fonts = array();

                // Check each post in the loop
                foreach ($wp_query->posts as $loop_post) {
                    $content_to_check = $this->get_archive_post_content($loop_post);

                    // Method 1: Parse block attributes directly from the portion that will be shown
                    $blocks = parse_blocks($content_to_check);
                    $this->extract_fonts_from_blocks($blocks, $used_fonts);

                    // Method 2: Look for data-font attributes in HTML
                    $rendered_content = $this->render_content_for_detection($content_to_check);
                    $combined_content = $content_to_check . ' ' . $rendered_content;

                    if (preg_match_all('/data-font=["\']([^"\']+)["\']/', $combined_content, $matches)) {
                        $used_fonts = array_merge($used_fonts, $matches[1]);
                    }

                    // Method 3: Look for CSS variable references --font-{ID}
                    if (preg_match_all(Typost::FONT_VARIABLE_PATTERN, $combined_content, $matches)) {
                        foreach ($matches[1] as $font_id) {
                            $used_fonts[] = 'id:' . $font_id;
                        }
                    }

                    // Method 4: Look for data-font-id attributes
                    if (preg_match_all('/data-font-id=["\'](\d+)["\']/', $combined_content, $matches)) {
                        foreach ($matches[1] as $font_id) {
                            $used_fonts[] = 'id:' . $font_id;
                        }
                    }

                    // Method 5: Fonts referenced indirectly (paragraph style classes, extensions)
                    $this->collect_extension_font_ids($combined_content, $used_fonts);
                }

                // Remove duplicates and empty values
                $used_fonts = array_filter(array_unique($used_fonts));

                if ($use_cache) {
                    set_transient($cache_key, $used_fonts, 12 * HOUR_IN_SECONDS);
                } else {
                    $this->uncached_archive_fonts[$memo_key] = $used_fonts;
                }
            }

            return $used_fonts;
        }
    }

    /**
     * Recursively extract fontFamily from Typography Stylist blocks
     *
     * @param array $blocks Array of parsed blocks
     * @param array &$fonts Array to collect font families (passed by reference)
     */
    private function extract_fonts_from_blocks($blocks, &$fonts) {
        foreach ($blocks as $block) {
            // Check if this is a Typography Stylist block
            if ($block['blockName'] === 'typost/block') {
                // Extract fontFamily (backward compatibility)
                if (isset($block['attrs']['fontFamily']) && !empty($block['attrs']['fontFamily'])) {
                    $fonts[] = $block['attrs']['fontFamily'];
                }

                // Extract fontId (CSS variable references - block level)
                if (isset($block['attrs']['fontId']) && !empty($block['attrs']['fontId'])) {
                    $fonts[] = 'id:' . $block['attrs']['fontId'];
                }

                // Extract inline fonts from content HTML (Quick Feature Toggle fonts)
                if (isset($block['attrs']['content']) && !empty($block['attrs']['content'])) {
                    $content = $block['attrs']['content'];

                    // Look for data-font-id attributes in inline spans
                    if (preg_match_all('/data-font-id=["\'\\\\]*(\d+)["\'\\\\]*/', $content, $matches)) {
                        foreach ($matches[1] as $font_id) {
                            $fonts[] = 'id:' . $font_id;
                        }
                    }

                    // Look for data-font attributes (backward compatibility)
                    if (preg_match_all('/data-font=["\'\\\\]*([^"\'\\\\]+)["\'\\\\]*/', $content, $matches)) {
                        foreach ($matches[1] as $font_family) {
                            $fonts[] = $font_family;
                        }
                    }

                    // Fonts referenced indirectly (paragraph style ids on spans)
                    $this->collect_extension_font_ids($content, $fonts);
                }
            }

            // Recursively check inner blocks
            if (!empty($block['innerBlocks'])) {
                $this->extract_fonts_from_blocks($block['innerBlocks'], $fonts);
            }
        }
    }

    /**
     * Detect fonts needed on archive pages (runs on template_redirect hook)
     *
     * This method runs AFTER the main WordPress query has executed, ensuring
     * $wp_query->posts is populated on archive pages. It caches the detection
     * results in instance variables for use by enqueue_frontend_assets() and
     * enqueue_custom_fonts_optimized().
     *
     * Only runs on archive pages (!is_singular()) as singular pages already work
     * correctly via the wp_enqueue_scripts hook using get_queried_object().
     *
     * @since 1.1.9
     */
    public function detect_frontend_fonts() {
        // Only run on archive pages (singular posts already work correctly)
        if (is_singular()) {
            return;
        }

        // Only run on frontend
        if (is_admin() || wp_doing_ajax() || (defined('REST_REQUEST') && REST_REQUEST)) {
            return;
        }

        // Detect if current page has styled content
        $this->has_styled_content = $this->has_styled_content();

        // Check if any fonts are set to load on all pages
        $has_always_load_fonts = false;

        $custom_fonts = $this->typost->get_custom_fonts();
        foreach ($custom_fonts as $font) {
            if (!empty($font['load_on_all_pages'])) {
                $has_always_load_fonts = true;
                break;
            }
        }

        if (!$has_always_load_fonts) {
            $adobe_fonts = $this->typost->get_adobe_fonts();
            foreach ($adobe_fonts as $font) {
                if (!empty($font['load_on_all_pages'])) {
                    $has_always_load_fonts = true;
                    break;
                }
            }
        }

        // Fonts forced by themes/extensions (typost_force_enqueue_font_ids)
        $forced_font_ids = $this->typost->get_forced_font_ids();

        // Only detect fonts if we have styled content, always-load fonts, or forced fonts
        if ($this->has_styled_content || $has_always_load_fonts || !empty($forced_font_ids)) {
            // Get fonts used in content
            $used_fonts_raw = $this->get_used_fonts_in_content();

            // Separate font IDs from font family names
            $used_font_families = array();
            $used_font_ids = array();

            foreach ($used_fonts_raw as $font_ref) {
                if (strpos($font_ref, 'id:') === 0) {
                    $used_font_ids[] = (int) substr($font_ref, 3);
                } else {
                    $used_font_families[] = $font_ref;
                }
            }

            // Resolve font replacements
            $used_font_ids = $this->resolve_used_font_replacements($used_font_ids);
            // The content's own fonts, before the forced ones: only these
            // are preloaded (#433, collect_font_preloads())
            $content_font_ids = $used_font_ids;

            // Merge forced fonts (resolved through the replacement chain too)
            if (!empty($forced_font_ids)) {
                $used_font_ids = array_values(array_unique(array_merge(
                    $used_font_ids,
                    $this->resolve_used_font_replacements($forced_font_ids)
                )));
            }

            // Parse font families
            if (!empty($used_font_families)) {
                $parsed_font_families = $this->parse_font_family_list($used_font_families);
                $used_font_families = array_unique($parsed_font_families);
            }

            // Store detection results
            $this->detected_fonts = array(
                'font_ids' => $used_font_ids,
                'content_font_ids' => $content_font_ids,
                'font_families' => $used_font_families,
                'has_always_load' => $has_always_load_fonts,
            );
        }

        $this->fonts_detected = true;
    }

    /**
     * Enqueue frontend assets
     */
    public function enqueue_frontend_assets() {
        // On archive pages, use cached detection results from template_redirect
        // On singular pages, use existing detection logic (which works correctly)
        if (!is_singular() && $this->fonts_detected) {
            // Use cached results for archive pages
            $has_styled = $this->has_styled_content;
            $has_always_load_fonts = ($this->detected_fonts && !empty($this->detected_fonts['has_always_load']));
        } else {
            // Singular pages or fallback: use existing detection logic
            $has_styled = $this->has_styled_content();

            // Check if any fonts are set to load on all pages
            $has_always_load_fonts = false;

            // Check uploaded fonts
            $custom_fonts = $this->typost->get_custom_fonts();
            foreach ($custom_fonts as $font) {
                if (!empty($font['load_on_all_pages'])) {
                    $has_always_load_fonts = true;
                    break;
                }
            }

            // Check Adobe fonts if needed
            if (!$has_always_load_fonts) {
                $adobe_fonts = $this->typost->get_adobe_fonts();
                foreach ($adobe_fonts as $font) {
                    if (!empty($font['load_on_all_pages'])) {
                        $has_always_load_fonts = true;
                        break;
                    }
                }
            }
        }

        // Boldguard (#466): no fake bold or italic in inline spans. On its own
        // handle, before the font guard below: a template span with only
        // letter spacing names no font, so a page whose content has no
        // styling returns there, and the span still needs the rule (PR #538
        // review). Off: no handle, no output.
        $boldguard_css = $this->typost->get_boldguard_css(false);
        if ('' !== $boldguard_css) {
            wp_register_style('typost-boldguard', false, array(), TYPOST_VERSION);
            wp_enqueue_style('typost-boldguard');
            wp_add_inline_style('typost-boldguard', $boldguard_css);
        }

        // Only return early if NO styled content, NO always-load fonts,
        // NO fonts forced by the typost_force_enqueue_font_ids filter, and
        // NO fonts in the blocks a block theme rendered before wp_head (#481)
        if (!$has_styled && !$has_always_load_fonts && empty($this->typost->get_forced_font_ids())
            && empty($this->get_rendered_block_font_ids())) {
            return;
        }

        $suffix = (defined('SCRIPT_DEBUG') && SCRIPT_DEBUG) ? '' : '.min';

        wp_enqueue_style(
            'typost-frontend',
            TYPOST_PLUGIN_URL . "assets/css/frontend{$suffix}.css",
            array(),
            TYPOST_VERSION
        );

        // Enqueue custom fonts only when needed
        $this->enqueue_custom_fonts_optimized();

        // Enqueue Adobe Fonts (always load if configured, they're lightweight)
        $this->enqueue_adobe_fonts();
    }

    /**
     * Parse font families from CSS font-family values
     *
     * Splits comma-separated font-family strings and removes quotes.
     * E.g., "My Font, Arial, sans-serif" -> ["My Font", "Arial", "sans-serif"]
     *
     * @param array $font_family_values Array of CSS font-family values
     * @return array Array of individual font family names
     */
    private function parse_font_family_list($font_family_values) {
        $parsed_font_families = array();
        foreach ($font_family_values as $font_family_value) {
            // Split by comma and trim each part
            $families = array_map('trim', explode(',', $font_family_value));
            foreach ($families as $family) {
                // Remove quotes if present
                $family = trim($family, '"\'');
                if (!empty($family)) {
                    $parsed_font_families[] = $family;
                }
            }
        }
        return $parsed_font_families;
    }

    /**
     * Optimized font enqueuing with caching - only loads fonts used on current page
     *
     * Covers uploaded kits and adopted WP Font Library fonts. An adopted
     * font is always conditional (loaded only when its font_id is used or
     * forced), and its @font-face is printed by the plugin only when
     * WordPress will not print it (installed but not activated in global
     * styles) — see get_adopted_fonts_to_print().
     */
    public function enqueue_custom_fonts_optimized() {
        $all_fonts = $this->typost->get_custom_fonts();
        $adopted_fonts = $this->typost->get_adopted_fonts_for_face_printing();

        if (empty($all_fonts) && empty($adopted_fonts)) {
            return;
        }

        // Check if we need to scan content for used fonts
        $has_conditional_fonts = !empty($adopted_fonts);
        foreach ($all_fonts as $font) {
            if (empty($font['load_on_all_pages'])) {
                $has_conditional_fonts = true;
                break;
            }
        }

        // Only get used fonts if at least one font is conditional
        $used_font_families = array();
        $used_font_ids = array();
        // The fonts the page's markup names, without the forced ones: the
        // fonts it preloads (#433, collect_font_preloads())
        $preload_font_ids = array();
        if ($has_conditional_fonts) {
            // On archive pages, use cached detection results from template_redirect
            // On singular pages, use existing detection logic (which works correctly)
            if (!is_singular() && $this->fonts_detected && $this->detected_fonts) {
                // Use cached results for archive pages
                $used_font_ids = $this->detected_fonts['font_ids'];
                $used_font_families = $this->detected_fonts['font_families'];
                $preload_font_ids = isset($this->detected_fonts['content_font_ids']) ? $this->detected_fonts['content_font_ids'] : $used_font_ids;
            } else {
                // Singular pages or fallback: use existing detection logic
                list($used_font_ids, $used_font_families) = $this->read_content_font_refs();
                $preload_font_ids = $used_font_ids;
            }
        }

        // With no conditional font the block above reads no content, and
        // the preloads still need the fonts that the content names (#433).
        // Read them for the preloads only: $used_font_ids,
        // $used_font_families and so the font CSS and its cache key stay as
        // they were. The same detection and caches; a list page reuses what
        // detect_frontend_fonts() found.
        $preload_font_families = $used_font_families;
        if (!$has_conditional_fonts && $this->should_preload_fonts()) {
            if (!is_singular() && $this->fonts_detected && $this->detected_fonts) {
                $preload_font_ids = isset($this->detected_fonts['content_font_ids']) ? $this->detected_fonts['content_font_ids'] : $this->detected_fonts['font_ids'];
                $preload_font_families = $this->detected_fonts['font_families'];
            } else {
                list($preload_font_ids, $preload_font_families) = $this->read_content_font_refs();
            }
        }

        // Merge fonts forced by the typost_force_enqueue_font_ids filter
        // (resolved through the replacement chain like content-detected IDs)
        $forced_font_ids = $this->typost->get_forced_font_ids();
        if (!empty($forced_font_ids)) {
            $used_font_ids = array_values(array_unique(array_merge(
                $used_font_ids,
                $this->resolve_used_font_replacements($forced_font_ids)
            )));
        }

        // Merge the fonts of the blocks a block theme rendered before
        // wp_head (#481): template parts, synced patterns and query loops
        // that the content scan cannot see. Resolved like content IDs.
        $rendered_font_ids = $this->get_rendered_block_font_ids();
        if (!empty($rendered_font_ids)) {
            $resolved_rendered_ids = $this->resolve_used_font_replacements($rendered_font_ids);
            $used_font_ids = array_values(array_unique(array_merge(
                $used_font_ids,
                $resolved_rendered_ids
            )));
            $preload_font_ids = array_values(array_unique(array_merge($preload_font_ids, $resolved_rendered_ids)));
        }

        // Skip the plugin's own @font-face only for fonts WordPress will
        // actually print on this page (wp_print_font_faces covers theme
        // fonts + Library fonts ACTIVATED in global styles). A live
        // registration alone is not enough — registered-but-unactivated
        // families get nothing from WordPress and need the plugin output.
        // Stale registrations resume the plugin path automatically.
        $library_printed_ids = array();
        foreach ($all_fonts as $font) {
            if (isset($font['font_id']) && $this->typost->font_library_bridge()->entry_faces_printed_by_wordpress($font)) {
                $library_printed_ids[] = (int) $font['font_id'];
            }
        }

        // Adopted Library fonts in use on this page whose faces WordPress
        // will NOT print (installed, not activated): the plugin builds their
        // @font-face from the family's wp_font_face posts. Their slugs are
        // part of the cache key so activating one later can't serve stale CSS.
        $adopted_to_print = $this->get_adopted_fonts_to_print($adopted_fonts, $used_font_ids);
        $adopted_face_slugs = wp_list_pluck($adopted_to_print, 'wp_slug');

        // Build cache key including load_on_all_pages settings
        $load_settings = array();
        foreach ($all_fonts as $font) {
            $font_id = isset($font['id']) ? $font['id'] : '';
            $load_settings[$font_id] = !empty($font['load_on_all_pages']);
        }
        $cache_key = $this->get_font_css_cache_key($used_font_families, $used_font_ids, $load_settings, $library_printed_ids, $adopted_face_slugs);
        $combined_css = get_transient($cache_key);

        if (false === $combined_css) {
            $combined_css = '';

            // Adopted Library fonts first: their rules are already sanitized
            // and their src URLs may live outside this site, so they skip the
            // kit-only ensure_relative_font_urls() pass below.
            $combined_css .= $this->typost->get_adopted_font_face_css($adopted_to_print);

            // Only include fonts that are actually used OR set to load on all pages
            foreach ($all_fonts as $font) {
                if (isset($font['font_id']) && in_array((int) $font['font_id'], $library_printed_ids, true)) {
                    continue;
                }
                if (!empty($font['css_content']) && !empty($font['font_faces'])) {
                    $should_load = false;

                    // Check if font should be loaded on all pages
                    if (!empty($font['load_on_all_pages'])) {
                        $should_load = true;
                    } else {
                        // Check if font ID is used
                        if (isset($font['font_id']) && in_array($font['font_id'], $used_font_ids)) {
                            $should_load = true;
                        }

                        // Check if any face from this font kit is used (backward compatibility)
                        if (!$should_load && !empty($used_font_families)) {
                            foreach ($font['font_faces'] as $face) {
                                if (in_array($face['family'], $used_font_families)) {
                                    $should_load = true;
                                    break;
                                }
                            }
                        }
                    }

                    if ($should_load) {
                        // Sanitize CSS before adding and ensure URLs are relative
                        $combined_css .= "\n" . $this->typost->ensure_relative_font_urls($this->typost->sanitize_css_content($font['css_content']));
                    }
                }
            }

            // Minify (remove CSS comments, then collapse whitespace)
            $combined_css = preg_replace('/\/\*.*?\*\//s', '', $combined_css);
            $combined_css = preg_replace('/\s+/', ' ', $combined_css);
            $combined_css = trim($combined_css);

            // Cache for 24 hours
            set_transient($cache_key, $combined_css, DAY_IN_SECONDS);
        }

        if (!empty($combined_css)) {
            wp_add_inline_style('typost-frontend', $combined_css);
            $this->collect_font_preloads($combined_css, $all_fonts, $adopted_to_print, $preload_font_ids, $preload_font_families);
        }
    }

    /**
     * The fonts that the content of a singular page names, from the
     * content detection and its caches (get_used_fonts_in_content())
     *
     * IDs go through the replacement chain; family values are split into
     * single names (parse_font_family_list()) and made unique. The result
     * is the same as the one the font CSS used before this helper existed
     * (keys included), because it feeds the font CSS cache key.
     *
     * @since 2.4.0
     * @return array [int[] font IDs, string[] family names]
     */
    private function read_content_font_refs() {
        $font_ids = array();
        $font_families = array();

        // Separate font IDs from font family names
        foreach ($this->get_used_fonts_in_content() as $font_ref) {
            if (strpos($font_ref, 'id:') === 0) {
                // This is a font ID reference
                $font_ids[] = (int) substr($font_ref, 3);
            } else {
                // This is a font family name
                $font_families[] = $font_ref;
            }
        }

        // Resolve font IDs through replacement chain
        // If content uses font 16 which was replaced by font 29, we need to load font 29
        $font_ids = $this->resolve_used_font_replacements($font_ids);

        if (!empty($font_families)) {
            // Parse font families from CSS font-family values (which may include fallbacks)
            $font_families = array_unique($this->parse_font_family_list($font_families));
        }

        return array($font_ids, $font_families);
    }

    /**
     * Choose the font files this page preloads (#433)
     *
     * Reads the fonts the page's markup names (the content detection and,
     * in a block theme, the template blocks, through the replacement chain;
     * when every font loads on all pages, the caller reads the content
     * detection for the preloads alone) and the @font-face CSS the page
     * prints, so a preloaded URL is the URL of the page's own rule. A font
     * gets a preload only when one file serves all its weights
     * (Typost_Font_Preload::pick_font_file(): the detection does not know
     * the weights). Not preloaded: a font that only typost_force_enqueue_font_ids
     * names (theme CSS can use it on some pages only: on the test site a
     * forced font's @font-face was on a page whose text did not use it, so
     * the browser never loaded its file there), a font that loads on all
     * pages but that nothing on the page names, and a font whose faces
     * WordPress prints (its rules are not in this CSS).
     *
     * Order: the font IDs as the detection lists them (content, then
     * template blocks), then family names from legacy `data-font`
     * references. Each uploaded kit stands for its first face's family (the
     * family of its `--font-N` variable), each adopted Library font for the
     * first family of its `font_family`.
     *
     * @since 2.4.0
     * @param string  $css                The page's font CSS.
     * @param array   $all_fonts          get_custom_fonts().
     * @param array[] $adopted_to_print   Adopted fonts whose faces are in $css.
     * @param int[]   $used_font_ids      Font IDs the page's markup names (not the forced ones).
     * @param array   $used_font_families Family names the page's content names.
     * @return void
     */
    private function collect_font_preloads($css, $all_fonts, $adopted_to_print, $used_font_ids, $used_font_families) {
        if (!$this->should_preload_fonts()) {
            return;
        }

        $family_by_id = array();
        foreach ($all_fonts as $font) {
            if (isset($font['font_id']) && !empty($font['font_faces'][0]['family'])) {
                $family_by_id[(int) $font['font_id']] = (string) $font['font_faces'][0]['family'];
            }
        }
        foreach ($adopted_to_print as $entry) {
            $entry_families = !empty($entry['font_family']) ? $this->parse_font_family_list(array((string) $entry['font_family'])) : array();
            if (!empty($entry_families) && !isset($family_by_id[(int) $entry['font_id']])) {
                $family_by_id[(int) $entry['font_id']] = $entry_families[0];
            }
        }

        $families = array();
        foreach ((array) $used_font_ids as $font_id) {
            if (isset($family_by_id[(int) $font_id])) {
                $families[] = $family_by_id[(int) $font_id];
            }
        }
        foreach ((array) $used_font_families as $family) {
            $families[] = (string) $family;
        }
        if (empty($families)) {
            return;
        }

        /**
         * Filters how many font files a frontend page preloads (#433).
         *
         * @since 2.4.0
         * @param int $limit Most files; 0 turns preloading off for the page.
         */
        $limit = Typost_Font_Preload::sanitize_limit(apply_filters('typost_font_preload_limit', Typost_Font_Preload::DEFAULT_LIMIT));

        $this->typost->font_preload()->set_files(Typost_Font_Preload::select_files($css, $families, $limit));
    }

    /**
     * Whether this request preloads font files and preconnects to Adobe
     * Fonts (#433): the option is on (the default) and the request is a
     * frontend page, not the admin or the editor, a feed, an embed or a
     * REST request.
     *
     * @since 2.4.0
     * @return bool
     */
    private function should_preload_fonts() {
        if (!get_option('typost_preload_fonts', true)) {
            return false;
        }
        return !is_admin() && !is_feed() && !is_embed() && !(defined('REST_REQUEST') && REST_REQUEST);
    }

    /**
     * Build the transient cache key for the combined per-page font CSS
     *
     * Includes the used font IDs (not just family names) so pages using
     * different fonts by ID never share cached CSS, and sorts inputs so
     * detection order doesn't fragment the cache.
     *
     * @since 2.1.0
     * @param array $used_font_families   Font family names used on the page
     * @param array $used_font_ids        Numeric font IDs used on the page
     * @param array $load_settings        Per-font load_on_all_pages flags
     * @param array $library_printed_ids  Font IDs whose @font-face WP prints
     * @param array $adopted_face_slugs   Slugs of adopted Library fonts whose
     *                                    @font-face the plugin prints itself
     *                                    (in use on the page and not printed
     *                                    by WordPress); since 2.3.0
     * @return string Transient key. Under a persistent object cache it also
     *                hashes the `typost_font_css` generation (since 2.4.0).
     *                It always hashes TYPOST_VERSION (since 2.4.0, #549).
     */
    private function get_font_css_cache_key($used_font_families, $used_font_ids, $load_settings, $library_printed_ids = array(), $adopted_face_slugs = array()) {
        $used_font_ids = array_map('intval', (array) $used_font_ids);
        sort($used_font_ids);
        $used_font_families = array_map('strval', (array) $used_font_families);
        sort($used_font_families);
        $library_printed_ids = array_map('intval', (array) $library_printed_ids);
        sort($library_printed_ids);
        $adopted_face_slugs = array_values(array_unique(array_map('strval', (array) $adopted_face_slugs)));
        sort($adopted_face_slugs);
        $key_input = serialize($used_font_families) . serialize($used_font_ids) . serialize($load_settings) . serialize($library_printed_ids);
        if (!empty($adopted_face_slugs)) {
            // Appended only when present, so pages without adopted fonts do
            // not depend on the face version. The face version rotates every
            // key that carries adopted faces when a wp_font_face post is saved
            // (on_wp_font_face_saved()), instead of a wildcard delete + flush.
            $key_input .= serialize($adopted_face_slugs) . '|' . (string) get_option('typost_font_face_version', '0');
        }
        // Under a persistent object cache the key also hashes the generation
        // of the `typost_font_css` cache group (#505), which
        // clear_font_detection_cache() deletes instead of flushing the whole
        // object cache. Not without one: there `last_changed` lives for one
        // request only, so every page load would miss and leave an orphan
        // row. The generation goes inside the hash, so the key keeps its
        // `typost_font_css_` prefix and length.
        if (wp_using_ext_object_cache()) {
            $key_input .= '|' . wp_cache_get_last_changed('typost_font_css');
        }
        // The plugin version goes inside the hash too (#549): an update can
        // change how the CSS is built, so it starts with new keys. Rows under
        // the old keys expire within DAY_IN_SECONDS.
        $key_input .= '|' . TYPOST_VERSION;
        return 'typost_font_css_' . md5($key_input);
    }

    /**
     * Narrow adopted fonts to those in use on the page whose faces
     * WordPress will not print
     *
     * "In use" is the same signal that drives the uploaded kits: the entry's
     * font_id appears in the detected/forced (replacement-resolved) IDs. A
     * family present in the merged theme.json data (theme font, or a Library
     * font activated in global styles) is printed by wp_print_font_faces()
     * and is left to WordPress.
     *
     * @since 2.3.0
     * @param array[] $adopted_fonts From get_adopted_fonts_for_face_printing()
     * @param array   $used_font_ids Numeric font IDs used or forced on the page
     * @return array[] Adopted entries the plugin must print faces for
     */
    private function get_adopted_fonts_to_print(array $adopted_fonts, array $used_font_ids) {
        if (empty($adopted_fonts) || empty($used_font_ids)) {
            return array();
        }

        $used = array_map('intval', $used_font_ids);
        $to_print = array();
        foreach ($adopted_fonts as $entry) {
            if (!in_array((int) $entry['font_id'], $used, true)) {
                continue;
            }
            if ($this->typost->font_library_bridge()->adopted_entry_faces_printed_by_wordpress($entry)) {
                continue;
            }
            $to_print[] = $entry;
        }
        return $to_print;
    }

    /**
     * Enqueue Adobe Fonts scripts in editor and frontend
     *
     * Loads Adobe Fonts (Typekit) CSS stylesheets for configured projects,
     * only for fonts that are either:
     *   - Set to "load on all pages", OR
     *   - Forced by the typost_force_enqueue_font_ids filter, OR
     *   - Actually used: on the frontend, by the current page (in a block
     *     theme also by the template's blocks, since 2.4.0); in the block
     *     editor (since 2.3.1), by the saved content of the post being
     *     edited (get_editor_used_fonts()). editor-font-kits.js adds the kit
     *     for any other font the author uses or previews.
     *
     * Not called on the settings page (since 2.3.1): admin-page.js loads
     * kits there on demand.
     *
     * @since 1.0.0
     *
     * @return void
     */
    public function enqueue_adobe_fonts() {
        $adobe_fonts = $this->typost->get_adobe_fonts();

        if (empty($adobe_fonts)) {
            return;
        }

        // The block editor (canvas and editor page) uses the same rules as
        // the frontend, with the edited post's saved content as "the page".
        // editor-font-kits.js adds any other kit on demand (#230: the editor
        // loaded every kit, twice — 154 requests on a site with 77 kits).
        $is_editor = is_admin();

        // Only get used fonts if at least one font is set to load conditionally
        $used_font_families = array();
        $used_font_ids = array();
        $has_conditional_fonts = false;
        foreach ($adobe_fonts as $font) {
            if (empty($font['load_on_all_pages'])) {
                $has_conditional_fonts = true;
                break;
            }
        }
        if ($has_conditional_fonts) {
            $used_fonts_raw = $is_editor ? $this->get_editor_used_fonts() : $this->get_used_fonts_in_content();

            // Separate font IDs from font family names
            foreach ($used_fonts_raw as $font_ref) {
                if (strpos($font_ref, 'id:') === 0) {
                    $used_font_ids[] = (int) substr($font_ref, 3);
                } else {
                    $used_font_families[] = $font_ref;
                }
            }

            // Resolve font IDs through replacement chain
            // If content uses font 16 which was replaced by font 29, we need to load font 29
            $used_font_ids = $this->resolve_used_font_replacements($used_font_ids);

            // Parse font families from CSS font-family values
            if (!empty($used_font_families)) {
                $individual_font_families = $this->parse_font_family_list($used_font_families);
                $used_font_families = array_unique($individual_font_families);
            }
        }

        // Merge fonts forced by the typost_force_enqueue_font_ids filter
        // (theme CSS may reference an Adobe font's --font-N variable)
        $forced_font_ids = $this->typost->get_forced_font_ids();
        if (!empty($forced_font_ids)) {
            $used_font_ids = array_values(array_unique(array_merge(
                $used_font_ids,
                $this->resolve_used_font_replacements($forced_font_ids)
            )));
        }

        // Frontend, block theme: the fonts of the template's blocks (#481).
        // Empty in the editor, where nothing is collected.
        $rendered_font_ids = $this->get_rendered_block_font_ids();
        if (!empty($rendered_font_ids)) {
            $used_font_ids = array_values(array_unique(array_merge(
                $used_font_ids,
                $this->resolve_used_font_replacements($rendered_font_ids)
            )));
        }

        // Track which CSS URLs should be loaded (to avoid duplicates when fonts are from same kit)
        $css_urls_to_load = array();

        foreach ($adobe_fonts as $font) {
            if (empty($font['css_url'])) {
                continue;
            }

            // Determine if this font should be loaded
            $should_load = false;

            // Check load_on_all_pages setting (in the editor too: theme CSS
            // can use the font anywhere in the canvas)
            if (!empty($font['load_on_all_pages'])) {
                $should_load = true;
            } else {
                // Check if font ID is used
                if (isset($font['font_id']) && in_array($font['font_id'], $used_font_ids)) {
                    $should_load = true;
                }

                // Check if font_family is used (new structure: single string)
                if (!$should_load && !empty($font['font_family'])) {
                    if (in_array($font['font_family'], $used_font_families)) {
                        $should_load = true;
                    }
                }

                // Check if any of font_families are used (legacy structure: array)
                if (!$should_load && !empty($font['font_families'])) {
                    foreach ($font['font_families'] as $family) {
                        if (in_array($family, $used_font_families)) {
                            $should_load = true;
                            break;
                        }
                    }
                }
            }

            if ($should_load) {
                // Use kit_id for handle if available, otherwise fall back to font id
                $handle_id = !empty($font['kit_id']) ? $font['kit_id'] : $font['id'];
                $css_urls_to_load[$handle_id] = $font['css_url'];
            }
        }

        // "Show text first" (#488): on the frontend, a kit that no measured
        // text on this page uses loads without blocking the first paint
        // (filter_adobe_kit_style_tag()). With the default ('wait') none of
        // this runs, so the markup is the same as before.
        $blocking_kit_ids = null;
        if (!$is_editor && !empty($css_urls_to_load) && 'swap' === $this->typost->get_adobe_fonts_loading()) {
            $blocking_kit_ids = $this->get_blocking_adobe_kit_ids($adobe_fonts, array_keys($css_urls_to_load), $forced_font_ids);
        }

        // Enqueue each unique CSS URL once
        foreach ($css_urls_to_load as $handle_id => $css_url) {
            wp_enqueue_style(
                'typost-adobe-' . $handle_id,
                esc_url($css_url, array('https')),
                array(),
                $handle_id  // Use kit ID as version for cache busting when Adobe updates fonts
            );
            if (null !== $blocking_kit_ids && !in_array((string) $handle_id, $blocking_kit_ids, true)) {
                $this->adobe_kit_handles_shown_first['typost-adobe-' . $handle_id] = true;
            }
        }

        if (!empty($this->adobe_kit_handles_shown_first) && !has_filter('style_loader_tag', array($this->typost, 'filter_adobe_kit_style_tag'))) {
            add_filter('style_loader_tag', array($this->typost, 'filter_adobe_kit_style_tag'), 10, 2);
        }

        // Preconnect to the host of each kit this page loads (#433), in
        // both loading modes. Not in the editor (should_preload_fonts()).
        if (!$is_editor && !empty($css_urls_to_load) && $this->should_preload_fonts()) {
            foreach ($css_urls_to_load as $css_url) {
                $this->typost->font_preload()->add_origin(esc_url($css_url, array('https')));
            }
        }
    }

    /**
     * The kits that must keep blocking the first paint on this page with
     * "Show text first" (#488).
     *
     * A kit blocks when the page uses one of its fonts for text whose
     * layout was measured with the real font: a fit-to-width heading (its
     * line sizes are ratios measured with the font) or a First Letter Hang
     * (an em offset set for the real letter shape). With a fallback font
     * the same values make a fit line too wide or too narrow, and the
     * hang misses the text edge. A measured element that sets no font of
     * its own takes its font from the theme, which can be a kit that loads
     * on all pages or that typost_force_enqueue_font_ids forces: those kits
     * then block too.
     *
     * @since 2.4.0
     * @param array    $adobe_fonts     get_adobe_fonts().
     * @param string[] $kit_ids         The kits this page loads (the handle
     *                                  IDs of enqueue_adobe_fonts()).
     * @param int[]    $forced_font_ids typost_force_enqueue_font_ids IDs,
     *                                  before replacement.
     * @return string[] The kit IDs of $kit_ids that block.
     */
    private function get_blocking_adobe_kit_ids($adobe_fonts, $kit_ids, $forced_font_ids) {
        $refs = array();
        $inherits = false;
        foreach ($this->get_measured_layout_markup() as $markup) {
            $this->collect_measured_font_refs($markup, $refs, $inherits);
        }

        $ids = array();
        $families = array();
        foreach (array_unique($refs) as $ref) {
            if (0 === strpos($ref, 'id:')) {
                $ids[] = (int) substr($ref, 3);
            } else {
                $families[] = $ref;
            }
        }
        // A replacement target from the stored map can be a string
        $ids = array_map('intval', $this->resolve_used_font_replacements($ids));
        $families = empty($families) ? array() : array_unique($this->parse_font_family_list($families));
        $forced = empty($forced_font_ids) ? array() : array_map('intval', $this->resolve_used_font_replacements($forced_font_ids));

        return $this->select_blocking_adobe_kits($adobe_fonts, $kit_ids, $ids, $families, $inherits, $forced);
    }

    /**
     * The kits that block, from the fonts measured text uses (#488).
     *
     * The same font matching as enqueue_adobe_fonts(): a font ID, the
     * `font_family` name, or a legacy `font_families` name.
     *
     * @since 2.4.0
     * @param array    $adobe_fonts get_adobe_fonts().
     * @param string[] $kit_ids     The kits this page loads.
     * @param int[]    $ids         Font IDs measured text uses (replacements resolved).
     * @param string[] $families    Family names measured text uses.
     * @param bool     $inherits    Whether a measured element sets no font of its own.
     * @param int[]    $forced_ids  Forced font IDs (replacements resolved).
     * @return string[] The kit IDs of $kit_ids that block, in $kit_ids order.
     */
    private function select_blocking_adobe_kits($adobe_fonts, $kit_ids, $ids, $families, $inherits, $forced_ids) {
        $kit_ids = array_map('strval', (array) $kit_ids);
        $blocking = array();
        foreach ((array) $adobe_fonts as $font) {
            if (!is_array($font)) {
                continue;
            }
            $kit = (string) (!empty($font['kit_id']) ? $font['kit_id'] : (isset($font['id']) ? $font['id'] : ''));
            if ('' === $kit || isset($blocking[$kit]) || !in_array($kit, $kit_ids, true)) {
                continue;
            }
            $font_id = isset($font['font_id']) ? (int) $font['font_id'] : 0;
            $names = array();
            if (!empty($font['font_family'])) {
                $names[] = $font['font_family'];
            }
            if (!empty($font['font_families']) && is_array($font['font_families'])) {
                $names = array_merge($names, $font['font_families']);
            }

            $used = ($font_id > 0 && in_array($font_id, $ids, true)) || array_intersect($names, $families);
            // A measured element with no font of its own renders in a font
            // the theme sets, which only a kit that loads on every page or a
            // forced one can be.
            $inherited = $inherits && (!empty($font['load_on_all_pages']) || ($font_id > 0 && in_array($font_id, $forced_ids, true)));
            if ($used || $inherited) {
                $blocking[$kit] = true;
            }
        }
        return array_values(array_intersect($kit_ids, array_keys($blocking)));
    }

    /**
     * The markup whose measured text decides which kits block (#488).
     *
     * - In a block theme, the template rendered before wp_head (template
     *   parts, the post content, query loops), as collected for #481.
     * - The saved content of the queried post, or of each post a list page
     *   shows (get_archive_post_content()), with the synced patterns it
     *   references. Saved markup already holds the fit and hang markers of
     *   Typography Stylist blocks and the style classes of core blocks.
     * - In a classic theme, the rendered content of a post that shows
     *   content from elsewhere (a Query Loop, a template part, a pattern):
     *   one detection render, shared with the font scan of the request.
     *
     * Not read, as in the font scan: classic theme widgets and other markup
     * that renders after wp_head.
     *
     * @since 2.4.0
     * @return string[]
     */
    private function get_measured_layout_markup() {
        global $wp_query;

        // Reads the rest of the collected markup; the copy is kept in
        // $rendered_block_markup_read.
        $this->get_rendered_block_font_ids();
        $markup = $this->rendered_block_markup_read;

        $sources = array();
        if (is_singular()) {
            $post = get_queried_object();
            if ($post && isset($post->post_content) && is_string($post->post_content)) {
                $sources[] = $post->post_content;
            }
        } elseif (!empty($wp_query->posts)) {
            foreach ($wp_query->posts as $loop_post) {
                if (is_object($loop_post) && isset($loop_post->post_content)) {
                    $sources[] = (string) $this->get_archive_post_content($loop_post);
                }
            }
        }

        foreach ($sources as $raw) {
            if ('' === $raw) {
                continue;
            }
            $markup[] = $raw;
            $visited = array();
            $markup[] = $this->get_synced_pattern_content($raw, $visited);
            if (!$this->collects_rendered_block_fonts && $this->content_names_content_from_elsewhere($raw)) {
                $markup[] = (string) $this->render_content_for_detection($raw);
            }
        }

        return array_values(array_filter($markup, function ($piece) {
            return is_string($piece) && '' !== $piece;
        }));
    }

    /**
     * Collect the fonts of the measured elements in a piece of markup (#488).
     *
     * A measured element is an element whose layout was measured with the
     * real font: it has the `typost-fit` class (a fit-to-width heading), an
     * inline `--typost-hang` above 0 (a First Letter Hang), or a class that
     * the typost_measured_layout_classes filter adds (the Paragraph Styles
     * module adds the classes of styles that have a hang). Its fonts are
     * the `--font-N`, `data-font-id`, `data-font` and
     * typost_content_font_ids references in its whole element, so an
     * inline span inside a fit line counts. An element whose opening tag
     * names no font sets $inherits.
     *
     * The element ends at the matching end tag of the same name. Markup
     * whose end tag is missing runs to the end of the string, which can
     * count more fonts, never fewer.
     *
     * @since 2.4.0
     * @param string   $html     Markup (saved or rendered).
     * @param string[] $refs     Font references, 'id:N' or a family (by reference).
     * @param bool     $inherits Set to true when a measured element sets no font (by reference).
     */
    private function collect_measured_font_refs($html, array &$refs, &$inherits) {
        if (!is_string($html) || '' === $html) {
            return;
        }

        /**
         * Filters the classes that mark an element whose layout depends on
         * measurements of its font (#488).
         *
         * With "Show text first", the Adobe Fonts kit of a font such an
         * element uses still blocks the first paint.
         *
         * @since 2.4.0
         * @param string[] $classes Class names. Core gives `typost-fit`.
         * @param string   $html    The markup being scanned.
         */
        $classes = apply_filters('typost_measured_layout_classes', array('typost-fit'), $html);
        $classes = array_values(array_filter(is_array($classes) ? $classes : array(), function ($class) {
            return is_string($class) && '' !== $class && preg_match('/^[A-Za-z0-9_-]+$/', $class);
        }));

        $has_marker = false !== strpos($html, '--typost-hang');
        foreach ($classes as $class) {
            if (false !== strpos($html, $class)) {
                $has_marker = true;
                break;
            }
        }
        if (!$has_marker || !preg_match_all('/<([A-Za-z][A-Za-z0-9-]*)(\s[^>]*)?>/', $html, $tags, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) {
            return;
        }

        foreach ($tags as $tag) {
            $attributes = isset($tag[2]) ? $tag[2][0] : '';
            if ('' === $attributes || !$this->is_measured_element($attributes, $classes)) {
                continue;
            }

            $open_tag = $tag[0][0];
            $element = $this->element_outer_html($html, strtolower($tag[1][0]), $tag[0][1], strlen($open_tag));

            $own = $this->font_refs_in_markup($open_tag);
            $this->collect_extension_font_ids($open_tag, $own);
            if (empty($own)) {
                $inherits = true;
            }

            $found = $this->font_refs_in_markup($element);
            $this->collect_extension_font_ids($element, $found);
            foreach (array_merge($own, $found) as $ref) {
                $refs[] = $ref;
            }
        }
    }

    /**
     * Whether an element's attributes mark measured text (#488).
     *
     * @since 2.4.0
     * @param string   $attributes The attribute part of an opening tag.
     * @param string[] $classes    Classes that mark measured text.
     * @return bool
     */
    private function is_measured_element($attributes, $classes) {
        if (preg_match('/\sstyle\s*=\s*(["\'])(.*?)\1/s', $attributes, $style)
            && preg_match_all('/--typost-hang\s*:\s*([0-9.]+)/', $style[2], $hangs)) {
            foreach ($hangs[1] as $hang) {
                if ((float) $hang > 0) {
                    return true;
                }
            }
        }
        if (!empty($classes) && preg_match('/\sclass\s*=\s*(["\'])(.*?)\1/s', $attributes, $class)) {
            $tokens = preg_split('/\s+/', trim($class[2]));
            return (bool) array_intersect($classes, $tokens);
        }
        return false;
    }

    /**
     * The whole element that starts with an opening tag (#488).
     *
     * @since 2.4.0
     * @param string $html     Markup.
     * @param string $name     Lowercase tag name.
     * @param int    $start    Offset of the opening tag.
     * @param int    $open_len Length of the opening tag.
     * @return string From the opening tag to its end tag, or to the end of
     *                the markup when there is none.
     */
    private function element_outer_html($html, $name, $start, $open_len) {
        $depth = 1;
        $offset = $start + $open_len;
        $pattern = '/<(\/?)' . preg_quote($name, '/') . '(?=[\s>\/])[^>]*>/i';
        while ($depth > 0 && preg_match($pattern, $html, $match, PREG_OFFSET_CAPTURE, $offset)) {
            $offset = $match[0][1] + strlen($match[0][0]);
            if ('/' === $match[1][0]) {
                $depth--;
            } elseif ('/' !== substr($match[0][0], -2, 1)) {
                $depth++;
            }
        }
        return $depth > 0 ? substr($html, $start) : substr($html, $start, $offset - $start);
    }

    /**
     * The font references written in markup: `--font-N` and `data-font-id`
     * as 'id:N', `data-font` as its value (#488). The patterns of the
     * frontend content scan (get_used_fonts_in_content()).
     *
     * @since 2.4.0
     * @param string $markup Markup.
     * @return string[]
     */
    private function font_refs_in_markup($markup) {
        $refs = array();
        if (preg_match_all(Typost::FONT_VARIABLE_PATTERN, $markup, $matches)) {
            foreach ($matches[1] as $font_id) {
                $refs[] = 'id:' . $font_id;
            }
        }
        if (preg_match_all('/data-font-id=["\'](\d+)["\']/', $markup, $matches)) {
            foreach ($matches[1] as $font_id) {
                $refs[] = 'id:' . $font_id;
            }
        }
        if (preg_match_all('/data-font=["\']([^"\']+)["\']/', $markup, $matches)) {
            $refs = array_merge($refs, $matches[1]);
        }
        return $refs;
    }

    /**
     * Load a "Show text first" kit stylesheet without blocking the first
     * paint (#488).
     *
     * Hooked to style_loader_tag only on a request that has such a kit.
     * The link gets media="print", which does not block, and a one-line
     * onload handler that switches it to all media once it has loaded; a
     * <noscript> copy of the original link (without its id, which the
     * first link keeps) loads the kit without JavaScript. The kit's @import of the page-view stylesheet
     * (p.typekit.net) is in the kit, so it still loads. A tag in another
     * form (no media="all", changed by another filter) is left as it is,
     * so the kit blocks as before.
     *
     * @since 2.4.0
     * @param string $tag    The link tag.
     * @param string $handle The style handle.
     * @return string
     */
    public function filter_adobe_kit_style_tag($tag, $handle) {
        if (!is_string($tag) || !isset($this->adobe_kit_handles_shown_first[$handle])) {
            return $tag;
        }
        $deferred = preg_replace('/\smedia=([\'"])all\1/', ' media="print" onload="this.onload=null;this.media=\'all\'"', $tag, 1, $count);
        if (1 !== $count || !is_string($deferred)) {
            return $tag;
        }
        // Without JavaScript both links are elements, so the copy has no id
        $copy = preg_replace('/\sid=([\'"])[^\'"]*\1/', '', trim($tag), 1);
        return $deferred . '<noscript>' . (is_string($copy) ? $copy : trim($tag)) . "</noscript>\n";
    }

    /**
     * Font references in the saved content of the post open in the block
     * editor, in the get_used_fonts_in_content() shape ('id:N' strings and
     * family names).
     *
     * Reads the raw post content only: no the_content filters or block
     * rendering in the editor request. Inline spans, --font-N variables and
     * block attributes are all in the raw content; synced patterns are read
     * from their own wp_block posts (get_synced_pattern_content()); paragraph
     * style references go through the typost_content_font_ids filter. The
     * site editor and the widgets editor have no single post, so they get
     * none — editor-font-kits.js loads their kits once the blocks (template
     * parts included) are in the block editor store.
     *
     * @since 2.3.1
     * @return array Font references (may be empty).
     */
    private function get_editor_used_fonts() {
        if (null !== $this->editor_used_fonts) {
            return $this->editor_used_fonts;
        }

        $fonts = array();
        $post  = function_exists('get_post') ? get_post() : null;
        $raw   = ($post && isset($post->post_content) && is_string($post->post_content)) ? $post->post_content : '';

        if ('' !== $raw) {
            // A synced pattern is saved as <!-- wp:block {"ref":N} /--> only,
            // so add each referenced pattern's own content to the scan.
            $visited = array();
            $raw    .= $this->get_synced_pattern_content($raw, $visited);

            if (function_exists('parse_blocks')) {
                $this->extract_fonts_from_blocks(parse_blocks($raw), $fonts);
            }
            if (preg_match_all('/data-font=["\']([^"\']+)["\']/', $raw, $matches)) {
                $fonts = array_merge($fonts, $matches[1]);
            }
            if (preg_match_all(Typost::FONT_VARIABLE_PATTERN, $raw, $matches)) {
                foreach ($matches[1] as $font_id) {
                    $fonts[] = 'id:' . $font_id;
                }
            }
            if (preg_match_all('/data-font-id=["\'](\d+)["\']/', $raw, $matches)) {
                foreach ($matches[1] as $font_id) {
                    $fonts[] = 'id:' . $font_id;
                }
            }
            $this->collect_extension_font_ids($raw, $fonts);
        }

        $this->editor_used_fonts = array_values(array_filter(array_unique($fonts)));
        return $this->editor_used_fonts;
    }

    /**
     * The saved content of every synced pattern (core/block) that a piece of
     * content references, nested patterns included.
     *
     * The Paragraph Styles module has a copy of this reader (docs/twins.md
     * row 44): both parse the content with parse_blocks() and read the
     * block's own `ref` attribute, as WordPress does when it renders the
     * block (render_block_core_block()), for `wp:block` and `wp:core/block`.
     *
     * @since 2.3.1
     * @param string $content  Block content.
     * @param array  $visited  Pattern IDs already read (by reference), so a
     *                         pattern that references itself cannot loop.
     * @param int    $depth    Nesting depth (stops at 5).
     * @return string The patterns' content, newline-separated ('' if none).
     */
    private function get_synced_pattern_content($content, array &$visited, $depth = 0) {
        if ($depth > 5 || !$this->may_hold_synced_pattern($content) || !function_exists('parse_blocks')) {
            return '';
        }

        $refs = array();
        $this->collect_synced_pattern_refs(parse_blocks($content), $refs);

        $out = '';
        foreach ($refs as $ref) {
            if (isset($visited[$ref])) {
                continue;
            }
            $visited[$ref] = true;
            $pattern = get_post($ref);
            if (!$pattern || !isset($pattern->post_type) || 'wp_block' !== $pattern->post_type || !is_string($pattern->post_content)) {
                continue;
            }
            $out .= "\n" . $pattern->post_content;
            $out .= $this->get_synced_pattern_content($pattern->post_content, $visited, $depth + 1);
        }
        return $out;
    }

    /**
     * Whether content can hold a synced pattern block, before it is parsed.
     *
     * A cheap check, so that content with no pattern is not parsed. The
     * block parser reads a delimiter only when white space follows the
     * block name, so `wp:block` or `wp:core/block` without it is no
     * pattern; this also skips a block whose name only starts with
     * "block" (`wp:blocks/…`). The strpos() calls first, as most content
     * names neither.
     *
     * @since 2.5.0
     * @param mixed $content Block content.
     * @return bool
     */
    private function may_hold_synced_pattern($content) {
        if (!is_string($content) || (false === strpos($content, 'wp:block') && false === strpos($content, 'wp:core/block'))) {
            return false;
        }
        return 1 === preg_match('/wp:(?:core\/)?block\s/', $content);
    }

    /**
     * Collect the `ref` IDs of core/block (synced pattern) blocks.
     *
     * The parser names `wp:block` and `wp:core/block` both core/block. The
     * `ref` is the block's own attribute (a `ref` key inside another
     * attribute is not it), taken when WordPress renders it: the block
     * type's schema (`"type": "number"`) keeps only a numeric value
     * (rest_validate_number_value_from_schema() uses is_numeric(), so
     * "5" passes), and get_post() reads it as an integer above 0. So 5,
     * "5" and 5.0 are pattern 5; -5, "5x" and true are no pattern.
     *
     * @since 2.3.1
     * @param array $blocks Parsed blocks.
     * @param array $refs   Positive pattern IDs (by reference).
     */
    private function collect_synced_pattern_refs($blocks, array &$refs) {
        foreach ((array) $blocks as $block) {
            if (isset($block['blockName'], $block['attrs']['ref']) && 'core/block' === $block['blockName']
                && is_numeric($block['attrs']['ref']) && (int) $block['attrs']['ref'] > 0) {
                $refs[] = (int) $block['attrs']['ref'];
            }
            if (!empty($block['innerBlocks'])) {
                $this->collect_synced_pattern_refs($block['innerBlocks'], $refs);
            }
        }
    }

    /**
     * Add font IDs that the built-in content scan cannot see.
     *
     * The scan recognises `data-font`, `data-font-id` and `--font-N`. Content
     * styled only through a paragraph style class (`data-style-id="N"` on a
     * span, `typost-ps-N` on a block) names no font at all — the font lives in
     * the style definition — so without this hook the frontend never printed
     * its @font-face. Modules and extensions report those IDs through the
     * `typost_content_font_ids` filter; the IDs are appended in the scan's
     * `id:N` form.
     *
     * @since 2.3.0
     * @param string $content     The content being scanned (raw + rendered).
     * @param array  $used_fonts  Font references collected so far (by reference).
     */
    private function collect_extension_font_ids($content, array &$used_fonts) {
        if (!is_string($content) || '' === $content) {
            return;
        }
        /**
         * Filters font IDs referenced indirectly by a piece of content.
         *
         * @since 2.3.0
         * @param int[]  $ids     Font IDs found so far (empty on entry).
         * @param string $content The content being scanned.
         */
        $ids = apply_filters('typost_content_font_ids', array(), $content);
        if (!is_array($ids)) {
            return;
        }
        foreach ($ids as $id) {
            $id = intval($id);
            if ($id > 0) {
                $used_fonts[] = 'id:' . $id;
            }
        }
    }

    /**
     * Does this content reference any font only through an extension's markup?
     *
     * Used by the has-styled-content gate: a page whose only typography
     * comes from an extension (no `typost-styled` class, no Typography
     * Stylist block) would otherwise be skipped before the font scan ran,
     * and its `@font-face` rules and `--font-N` variables never printed.
     *
     * @since 2.3.0
     * @param string $content Raw plus rendered content.
     * @return bool
     */
    private function content_references_extension_fonts($content) {
        $ids = array();
        $this->collect_extension_font_ids($content, $ids);
        return !empty($ids);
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
    private function resolve_used_font_replacements($used_font_ids) {
        return $this->typost->font_sources()->resolve_used_font_replacements($used_font_ids);
    }

    /**
     * Collect the font IDs that a rendered block references (#481)
     *
     * Hooked to render_block. A block theme renders the whole template
     * (template parts, synced patterns, query loops and the post content) in
     * template-canvas.php before it calls wp_head(), so when the font output
     * runs (enqueue_frontend_assets() on wp_enqueue_scripts, wp_head priority
     * 1; output_font_css_variables() on priority 5) this list holds the fonts
     * of every block on the page, also those the content scan cannot see.
     * A classic theme renders the body after wp_head, so it collects nothing.
     * enqueue_frontend_assets() loads the frontend CSS when this list has a
     * font, also on a page whose content is not styled.
     *
     * It reads, by ID, what the content scan reads: a --font-N reference, a
     * data-font-id attribute, the fontId attribute of a Typography Stylist
     * block, and the fonts that extensions report through
     * typost_content_font_ids (paragraph styles). A font named only by its
     * family (data-font, before 1.1.6) is not collected.
     *
     * Cost: it runs for every block that renders before wp_head, so it only
     * keeps the markup; get_rendered_block_font_ids() reads it once, when
     * the font output asks. One typost_content_font_ids call for the page,
     * not one for each block, matters: the Paragraph Styles callback resolves
     * the styles that it finds on each call.
     *
     * Nested blocks: render_block fires for every block, inner blocks first
     * (WP_Block::render()), and the output of a block usually holds the
     * output of its inner blocks, so a paragraph in a group in a template
     * part would be kept once for each level. Each output is kept as one
     * string; before it is added, the strings at the end of the list that
     * occur verbatim in it, from the end of the output backward and in
     * order, are removed (keep_rendered_block_markup()). A string is removed
     * only when its bytes are in the output that replaces it, so no
     * reference is lost. A parent that drops or rewrites the output of its
     * inner blocks keeps them, which can load a font for nothing but never
     * misses one. No depth count on pre_render_block: blocks that render
     * through WP_Block::render() directly (the posts of core/post-template,
     * core/block, core/navigation) fire render_block without it, and a
     * pre_render_block filter that returns content skips render_block.
     *
     * @since 2.4.0
     * @param string $block_content The rendered block HTML.
     * @param array  $block         The parsed block.
     * @return string The HTML, unchanged.
     */
    public function collect_rendered_block_font_ids($block_content, $block) {
        // An excerpt (core/post-excerpt on a search or archive page) renders
        // the whole post through wp_trim_excerpt() on get_the_excerpt and
        // shows only its text, so its fonts are not on the page
        if (!$this->should_collect_rendered_block_fonts() || doing_filter('get_the_excerpt')) {
            return $block_content;
        }

        if (is_array($block) && isset($block['blockName']) && 'typost/block' === $block['blockName']
            && isset($block['attrs']['fontId']) && is_numeric($block['attrs']['fontId'])) {
            $this->add_rendered_block_font_id($block['attrs']['fontId']);
        }

        if (is_string($block_content) && '' !== $block_content) {
            $this->keep_rendered_block_markup($block_content);
        }

        return $block_content;
    }

    /**
     * Add one block output to the markup that
     * get_rendered_block_font_ids() reads
     *
     * Removes the strings at the end of the list that occur verbatim in the
     * output, in order: the last one must end at or before the end of the
     * output, the one before it at or before the start of that match, and
     * so on. The first string that does not occur stops the search. The
     * outputs of the inner blocks of this block are the strings at the end
     * of the list, so they are removed; a string that is not from an inner
     * block can also be removed, but only when the output holds its bytes,
     * so the references in it are still read.
     *
     * Cost: each search runs backward from the end of the output and stops
     * at the match, so one block output is scanned about once, plus one
     * scan that finds nothing.
     *
     * @since 2.4.0
     * @param string $block_content A rendered block output, not empty.
     */
    private function keep_rendered_block_markup($block_content) {
        $length = strlen($block_content);
        $end = $length;

        while (!empty($this->rendered_block_markup)) {
            $last = end($this->rendered_block_markup);
            $last_length = strlen($last);
            if ($last_length > $end) {
                break;
            }
            // A negative offset makes strrpos() return the last match that
            // ends at or before $end. The offset is at least -$length,
            // since $last_length <= $end.
            $start = strrpos($block_content, $last, $end - $last_length - $length);
            if (false === $start) {
                break;
            }
            array_pop($this->rendered_block_markup);
            $end = $start;
        }

        $this->rendered_block_markup[] = $block_content;
    }

    /**
     * Start collect_rendered_block_font_ids() when a block theme's template
     * loads (#481)
     *
     * Hooked late to template_include, which template-loader.php runs only
     * when a theme template loads: after the feed, robots and trackback
     * branches, and never in cron, WP-CLI, XML-RPC, REST or admin requests.
     * Those requests never fire wp_head either, so a collection that they
     * started would keep markup for the whole request. Blocks rendered
     * earlier (on wp or template_redirect) are not collected; the content
     * scan reads the post content itself.
     *
     * @since 2.4.0
     * @param string $template The template file that loads.
     * @return string The template, unchanged.
     */
    public function start_collecting_rendered_block_fonts($template) {
        // wp_is_block_theme() arrived in WordPress 5.9
        $this->collects_rendered_block_fonts = function_exists('wp_is_block_theme') && wp_is_block_theme();
        return $template;
    }

    /**
     * Whether collect_rendered_block_font_ids() records this block
     *
     * Only after a block theme's template loaded, and only until wp_head
     * fires: the fonts print in wp_head, and the content scan that renders
     * the post again inside wp_head finds nothing new.
     *
     * @since 2.4.0
     * @return bool
     */
    private function should_collect_rendered_block_fonts() {
        return $this->collects_rendered_block_fonts && !did_action('wp_head');
    }

    /**
     * Record one font ID for collect_rendered_block_font_ids()
     *
     * @since 2.4.0
     * @param mixed $font_id A font ID; anything that is not a positive
     *                       integer is ignored.
     */
    private function add_rendered_block_font_id($font_id) {
        $font_id = (int) $font_id;
        if ($font_id > 0) {
            $this->rendered_block_font_ids[$font_id] = true;
        }
    }

    /**
     * Font IDs that the blocks rendered before wp_head reference (#481)
     *
     * Reads the markup that collect_rendered_block_font_ids() kept with the
     * patterns of get_used_fonts_in_content(), applied to the HTML tags only
     * (not to the text), then frees it, so the three callers of one request
     * read it once. The typost_content_font_ids filter gets the whole
     * markup, as in the content scan. Empty in a classic theme, in admin,
     * REST, cron and feed requests, and before the template loads
     * (template_include). The replacements are not resolved: the callers
     * resolve them as they do for the content scan.
     *
     * @since 2.4.0
     * @return int[] Unique positive font IDs
     */
    private function get_rendered_block_font_ids() {
        if (!empty($this->rendered_block_markup)) {
            // A line break between two outputs, so no match spans both
            $markup = implode("\n", $this->rendered_block_markup);
            $this->rendered_block_markup = array();
            // A copy for the "Show text first" decision (#488), kept only in
            // that mode. Checked here, not set by enqueue_adobe_fonts(): the
            // font CSS reads this markup before the kits are enqueued.
            if ('swap' === $this->typost->get_adobe_fonts_loading()) {
                $this->rendered_block_markup_read[] = $markup;
            }

            // Only a reference inside a tag counts: a template shows the text
            // of other posts (a post excerpt in a query loop), and a text
            // that names a variable (an article about fonts) uses no font.
            // A match is inside a tag when the last "<" before it comes after
            // the last ">". A ">" in an attribute value (title="a > b")
            // before the match makes the match count as text, so that case
            // misses a font; it does not add a wrong one.
            $length = strlen($markup);
            $patterns = array('--font-' => Typost::FONT_VARIABLE_PATTERN, 'data-font-id' => '/data-font-id=["\'](\d+)["\']/');
            foreach ($patterns as $marker => $pattern) {
                if (false === strpos($markup, $marker) || !preg_match_all($pattern, $markup, $matches, PREG_OFFSET_CAPTURE)) {
                    continue;
                }
                foreach ($matches[1] as $match) {
                    $before = $match[1] - $length;
                    $open = strrpos($markup, '<', $before);
                    $close = strrpos($markup, '>', $before);
                    if (false !== $open && (false === $close || $open > $close)) {
                        $this->add_rendered_block_font_id($match[0]);
                    }
                }
            }

            $extension_fonts = array();
            $this->collect_extension_font_ids($markup, $extension_fonts);
            foreach ($extension_fonts as $font_ref) {
                $this->add_rendered_block_font_id(substr($font_ref, 3));
            }
        }

        return array_keys($this->rendered_block_font_ids);
    }

    /**
     * Font IDs whose --font-N variable this frontend page declares (#474)
     *
     * - the fonts the content references: on a page that lists posts, the
     *   results of detect_frontend_fonts() (every post in the loop, with
     *   replacements and forced fonts merged); on a singular page, the scan
     *   of get_used_fonts_in_content(). Both scans include the fonts that
     *   paragraph styles and other extensions report through
     *   typost_content_font_ids;
     * - the fonts that typost_force_enqueue_font_ids adds;
     * - in a block theme, the fonts of the blocks that the template rendered
     *   before wp_head: template parts, synced patterns, query loops (#481,
     *   get_rendered_block_font_ids());
     * - the uploaded kits and Adobe Fonts with "Load on all pages" on;
     * - the deleted fonts whose replacement is set to load globally;
     * - for each deleted font in the list, the font that replaces it. The
     *   map is followed to its end: add_font_replacement() flattens chains,
     *   but a map written another way can hold one (16 → 29 → 40), and then
     *   the alias line of 29 must print too.
     *
     * Content that names a font only by its family (data-font, before
     * 1.1.6) writes the family itself, not a variable, so it adds nothing.
     *
     * @since 2.4.0
     * @return int[] Unique positive font IDs
     */
    private function get_frontend_variable_font_ids() {
        $ids = array();

        if (!is_singular() && $this->fonts_detected) {
            // Pages that list posts: detected on template_redirect. Null when
            // nothing is styled and no font is forced or loads on all pages.
            if (is_array($this->detected_fonts) && !empty($this->detected_fonts['font_ids'])) {
                $ids = (array) $this->detected_fonts['font_ids'];
            }
        } else {
            foreach ((array) $this->get_used_fonts_in_content() as $font_ref) {
                if (is_string($font_ref) && strpos($font_ref, 'id:') === 0) {
                    $ids[] = (int) substr($font_ref, 3);
                }
            }
        }

        $ids = array_merge($ids, $this->typost->get_forced_font_ids(), $this->get_rendered_block_font_ids());

        foreach (array($this->typost->get_custom_fonts(), $this->typost->get_adobe_fonts()) as $fonts) {
            foreach ((array) $fonts as $font) {
                if (!empty($font['load_on_all_pages']) && isset($font['font_id'])) {
                    $ids[] = (int) $font['font_id'];
                }
            }
        }

        $replacements = $this->typost->font_sources()->get_font_replacements();
        if (!empty($replacements['global_load']) && is_array($replacements['global_load'])) {
            $ids = array_merge($ids, $replacements['global_load']);
        }
        $mappings = (!empty($replacements['mappings']) && is_array($replacements['mappings']))
            ? $replacements['mappings']
            : array();

        // Add replacement targets until none is new (a visited set ends a
        // cycle in a map written by hand)
        $wanted = array();
        $queue = $ids;
        while (!empty($queue)) {
            $id = (int) array_shift($queue);
            if ($id <= 0 || isset($wanted[$id])) {
                continue;
            }
            $wanted[$id] = true;
            if (isset($mappings[$id])) {
                $queue[] = $mappings[$id];
            }
        }

        return array_keys($wanted);
    }

    /**
     * Output CSS variables for the fonts of this page
     *
     * Generates :root { --font-ID: "Family Name", fallback; } declarations
     * Includes aliases for deleted fonts with replacements
     *
     * A frontend page declares only the fonts it uses (#474,
     * get_frontend_variable_font_ids()), and prints no element when there
     * are none. Admin pages and the editor parent document declare every
     * font, so a font picked while editing renders at once.
     *
     * Note: Serves the frontend (wp_head) and plain admin pages / editor
     * parent document (admin_head) via a directly echoed style element. The
     * iframed editor canvas is served separately by the typost-block-fonts
     * handle in enqueue_custom_fonts_for_blocks() — admin_head output never
     * reaches the iframe document.
     */
    public function output_font_css_variables() {
        // null: every font (admin). The frontend list reuses the detection
        // of this request where it ran (the archive results of
        // detect_frontend_fonts() on template_redirect, the per-post
        // transient of the singular scan) and runs the singular scan if not.
        $font_ids = is_admin() ? null : $this->get_frontend_variable_font_ids();

        // A frontend page prints the element when its list has a font: the
        // content fonts, the forced fonts, the fonts with "Load on all
        // pages" and the global replacements. A page with no styled content
        // still gets the last three (#482: a "Load on all pages" font loads
        // its @font-face on every page in enqueue_frontend_assets(), so it
        // gets its variable there too).
        if (is_array($font_ids) && empty($font_ids)) {
            return;
        }

        $css = $this->typost->get_font_css_variables($font_ids);
        if (!empty($css)) {
            // Additional CSS content sanitization
            // Remove any potentially dangerous CSS constructs
            $css = $this->sanitize_output_css($css);

            // Sanitize CSS output - allow only safe CSS for :root variables
            $allowed_css = array(
                'style' => array(
                    'id' => array(),
                    'type' => array()
                )
            );
            // Direct style output covers the frontend (wp_head p5, before
            // stylesheets are printed) and plain admin pages / the editor
            // PARENT document (admin_head). It never reaches the iframed
            // editor canvas (WP 6.3+): admin_head does not fire inside the
            // iframe. The canvas gets the same variables via the
            // typost-block-fonts handle enqueued on enqueue_block_assets
            // (see enqueue_custom_fonts_for_blocks()), which WordPress
            // mirrors into the iframe. In legacy non-iframed editors both
            // land in one document; the duplicate identical :root block is
            // harmless.
            // Output is sanitized via sanitize_output_css() and wp_kses()
            // phpcs:ignore WordPress.WP.EnqueuedResources.NonEnqueuedStylesheet
            echo wp_kses("<style id=\"typost-font-variables\">\n" . $css . "\n</style>\n", $allowed_css);
        }
    }

    /**
     * Sanitize CSS output for style tag
     *
     * Removes dangerous CSS constructs that could be injected via font names
     * or other user-controlled data.
     *
     * @param string $css CSS content
     * @return string Sanitized CSS
     */
    private function sanitize_output_css($css) {
        // Remove CSS comments (could hide malicious code)
        $css = preg_replace('/\/\*.*?\*\//s', '', $css);

        // Remove @import (could load external stylesheets)
        $css = preg_replace('/@import[^;]+;/i', '', $css);

        // Remove expressions (IE-specific, can execute JavaScript)
        $css = preg_replace('/expression\s*\(/i', '', $css);

        // Remove behavior (IE-specific, can load HTC files)
        $css = preg_replace('/behavior\s*:/i', '', $css);

        // Remove -moz-binding (Firefox-specific, can execute XML)
        $css = preg_replace('/-moz-binding\s*:/i', '', $css);

        // Remove javascript: protocol from any remaining URLs
        $css = preg_replace('/javascript\s*:/i', '', $css);

        // Validate CSS is only :root variable declarations
        // This is what get_font_css_variables() should generate
        // Pattern: :root { --font-123: "Font Name", fallback; }
        if (!preg_match('/^\s*:root\s*\{[^}]+\}\s*$/s', $css)) {
            // If CSS doesn't match expected pattern, return empty
            return '';
        }

        return $css;
    }
}
