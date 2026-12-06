<?php
/**
 * Plugin Name: Typography Stylist
 * Plugin URI: https://wordpress.org/plugins/typography-stylist/
 * Description: Add advanced OpenType features (ligatures, stylistic sets, swashes) to headlines with inline text selection and live preview.
 * Version: 2.3.6
 * Author: Matthew Cowan
 * Author URI: https://mnc4.com
 * License: GPL v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: typography-stylist
 * Domain Path: /languages
 * Requires at least: 6.2
 * Requires PHP: 7.4
 */

// Exit if accessed directly
if (!defined('ABSPATH')) {
    exit;
}

// Define plugin constants (check if already defined for test compatibility)
if (!defined('TYPOST_VERSION')) {
    define('TYPOST_VERSION', '2.3.6');
}
if (!defined('TYPOST_PLUGIN_DIR')) {
    define('TYPOST_PLUGIN_DIR', plugin_dir_path(__FILE__));
}
if (!defined('TYPOST_PLUGIN_URL')) {
    define('TYPOST_PLUGIN_URL', plugin_dir_url(__FILE__));
}
if (!defined('TYPOST_PLUGIN_BASENAME')) {
    define('TYPOST_PLUGIN_BASENAME', plugin_basename(__FILE__));
}

// Font subsystem modules (__DIR__ so test bootstraps that define
// TYPOST_PLUGIN_DIR without a trailing slash still resolve correctly)
require_once __DIR__ . '/includes/class-typost-font-sources.php';
require_once __DIR__ . '/includes/class-typost-font-library-bridge.php';
require_once __DIR__ . '/includes/class-typost-font-metadata.php';
require_once __DIR__ . '/includes/class-typost-export-fonts.php';
require_once __DIR__ . '/includes/class-typost-export.php';
require_once __DIR__ . '/includes/class-typost-admin-options.php';
require_once __DIR__ . '/includes/class-typost-export-settings.php';

// Services split out of the Typost class (#360); Typost delegates to them
require_once __DIR__ . '/includes/class-typost-rest-controller.php';
require_once __DIR__ . '/includes/class-typost-font-kit-upload.php';
require_once __DIR__ . '/includes/class-typost-assets.php';
require_once __DIR__ . '/includes/class-typost-font-preload.php';

/**
 * Main plugin class
 */
class Typost {

    /**
     * CSS properties the plugin writes into post content that WordPress's
     * kses CSS filter (safecss_filter_attr()) does not allow by default (#277).
     * Every other property the editors write (font-family, font-weight,
     * font-style, font-size, letter-spacing, line-height, text-align,
     * text-transform, vertical-align and the --typost-* custom properties) is
     * already on the list. Features and axes need WordPress 7.0.1 or later
     * as well; see allow_typography_css_properties().
     *
     * font-synthesis-weight and font-synthesis-style (Boldguard, #466) are
     * not written into content by the plugin: it writes them at render time
     * and in generated CSS. They are listed so that a theme or an extension
     * that writes them into content keeps them.
     *
     * @since 2.3.3
     * @since 2.4.0 font-synthesis-weight and font-synthesis-style.
     * @var string[]
     */
    const SAFE_CSS_PROPERTIES = array(
        'font-feature-settings',
        'font-variation-settings',
        'font-variant-caps',
        'font-synthesis-small-caps',
        'font-synthesis-weight',
        'font-synthesis-style',
    );

    /**
     * The font scans' pattern for the plugin's own --font-N variables.
     *
     * --font-N counts only as a whole custom property name: no letter,
     * digit, underscore or hyphen right before the two hyphens or right
     * after the number. So var(--font-36) and "--font-36:" give 36, and a
     * theme's var(--wp--custom--font-2-size) gives nothing (#485). Group 1
     * is the ID. The editor scan in assets/js/editor-font-kits.js
     * (referencesFromHtml()) matches the same names, and
     * tests/fixtures/font-variable-refs.json pins both.
     *
     * @var string
     */
    const FONT_VARIABLE_PATTERN = '/(?<![\w-])--font-(\d+)(?![\w-])/';

    /**
     * Instance of this class
     */
    private static $instance = null;

    /**
     * Object cache for database queries
     */
    private $presets_cache = null;
    private $features_cache = null;

    /**
     * Font subsystem modules (lazily instantiated)
     * @since 2.1.0
     */
    private $font_sources = null;
    private $font_library_bridge = null;
    private $export = null;

    /**
     * Services split out of this class (lazily instantiated: tests build
     * Typost without its constructor)
     * @since 2.4.0
     */
    private $rest_controller = null;
    private $font_kit_upload = null;
    private $assets = null;

    /**
     * Font file preloads and Adobe Fonts preconnects of this request (#433,
     * lazily instantiated)
     * @since 2.4.0
     * @var Typost_Font_Preload|null
     */
    private $font_preload = null;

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
     * Font IDs forced to load via the typost_force_enqueue_font_ids filter
     * (memoized per request)
     * @since 2.1.0
     */
    private $forced_font_ids = null;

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
     * Hook suffix of the Settings → Typography Stylist page (set in
     * add_admin_menu(), matched in maybe_enqueue_admin_assets()).
     * @since 2.3.1
     */
    private $admin_page_hook = '';

    /**
     * Font references in the post open in the block editor (memoized per
     * request: enqueue_adobe_fonts() runs for the canvas and the editor page).
     * @since 2.3.1
     */
    private $editor_used_fonts = null;

    /**
     * Get instance
     */
    public static function get_instance() {
        if (null === self::$instance) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    /**
     * Constructor
     */
    private function __construct() {
        $this->init_hooks();
    }

    /**
     * Get the font sources module (option-backed font storage + ID sequence)
     *
     * @since 2.1.0
     * @return Typost_Font_Sources
     */
    public function font_sources() {
        if (null === $this->font_sources) {
            $this->font_sources = new Typost_Font_Sources();
        }
        return $this->font_sources;
    }

    /**
     * Get the export and import module (#205)
     *
     * @since 2.3.5
     * @return Typost_Export
     */
    public function export() {
        if (null === $this->export) {
            $this->export = new Typost_Export($this);
        }
        return $this->export;
    }

    /**
     * Get the WP Font Library bridge module
     *
     * @since 2.1.0
     * @return Typost_Font_Library_Bridge
     */
    public function font_library_bridge() {
        if (null === $this->font_library_bridge) {
            $this->font_library_bridge = new Typost_Font_Library_Bridge($this->font_sources());
        }
        return $this->font_library_bridge;
    }

    /**
     * Get the REST controller (routes, handlers, write-request rate limit)
     *
     * Private: the public API stays on this class, whose route callbacks and
     * check_permissions() delegate here.
     *
     * @since 2.4.0
     * @return Typost_Rest_Controller
     */
    private function rest_controller() {
        if (null === $this->rest_controller) {
            $this->rest_controller = new Typost_Rest_Controller($this);
        }
        return $this->rest_controller;
    }

    /**
     * Get the font kit ZIP processor
     *
     * Private: process_font_kit_zip(), get_font_kit_warnings() and
     * rewrite_css_urls() on this class delegate here.
     *
     * @since 2.4.0
     * @return Typost_Font_Kit_Upload
     */
    private function font_kit_upload() {
        if (null === $this->font_kit_upload) {
            $this->font_kit_upload = new Typost_Font_Kit_Upload($this);
        }
        return $this->font_kit_upload;
    }

    /**
     * Get the editor, canvas and admin asset enqueuer
     *
     * Private: the enqueue methods on this class, which stay hooked here,
     * delegate to it.
     *
     * @since 2.4.0
     * @return Typost_Assets
     */
    private function assets() {
        if (null === $this->assets) {
            $this->assets = new Typost_Assets($this);
        }
        return $this->assets;
    }

    /**
     * Get the font preload service (#433): the files and origins this
     * request preloads and preconnects to, and the wp_preload_resources
     * and wp_resource_hints callbacks that print them
     *
     * @since 2.4.0
     * @return Typost_Font_Preload
     */
    private function font_preload() {
        if (null === $this->font_preload) {
            $this->font_preload = new Typost_Font_Preload();
        }
        return $this->font_preload;
    }

    /**
     * Initialize WordPress hooks
     */
    private function init_hooks() {
        // Enqueue block editor assets
        add_action('enqueue_block_editor_assets', array($this, 'enqueue_block_editor_assets'));

        // Enqueue assets in the editor iframe (for block rendering)
        add_action('enqueue_block_assets', array($this, 'enqueue_block_assets'));

        // Detect fonts early on archive pages (after main query executes)
        add_action('template_redirect', array($this, 'detect_frontend_fonts'), 1);

        // Enqueue frontend assets
        add_action('wp_enqueue_scripts', array($this, 'enqueue_frontend_assets'));

        // Preload the font files the page uses and preconnect to Adobe Fonts
        // (#433). enqueue_frontend_assets() collects them; WordPress prints
        // them on wp_head (priorities 1 and 2) after wp_enqueue_scripts and
        // before the stylesheets.
        add_filter('wp_preload_resources', array($this->font_preload(), 'filter_preload_resources'));
        add_filter('wp_resource_hints', array($this->font_preload(), 'filter_resource_hints'), 10, 2);

        // Collect the fonts of the template's blocks (template parts, synced
        // patterns, query loops), which a block theme renders before wp_head.
        // Late, so it reads the markup after the filters that add to it.
        // Collection starts when the theme template loads (template_include,
        // late, after other plugins pick the template) and ends at wp_head.
        add_filter('template_include', array($this, 'start_collecting_rendered_block_fonts'), 999);
        add_filter('render_block', array($this, 'collect_rendered_block_font_ids'), 99, 2);

        // Clear per-post and archive caches when posts are saved or deleted
        add_action('save_post', array($this, 'on_post_save'), 10, 3);
        add_action('before_delete_post', array($this, 'on_post_delete'));
        // A post that leaves publish or private leaves the lists that showed
        // it; save_post sees only the new status (#506)
        add_action('transition_post_status', array($this, 'on_post_status_transition'), 10, 3);

        // Silent rollback when a plugin-registered wp_font_family post is
        // deleted (e.g. through the Appearance > Font Library UI)
        add_action('deleted_post', array($this, 'on_wp_font_family_deleted'), 10, 2);

        // A family installed or edited in the Font Library must reach the
        // editor picker on the next load, not when the hourly localized-data
        // transient expires (QA 2026-09 E-16); a face added to an adopted
        // family must reach the printed @font-face CSS the same way.
        add_action('save_post_wp_font_family', array($this, 'on_wp_font_family_saved'), 10, 3);
        add_action('save_post_wp_font_face', array($this, 'on_wp_font_face_saved'), 10, 3);

        // Output CSS variables for fonts
        add_action('wp_head', array($this, 'output_font_css_variables'), 5);
        add_action('admin_head', array($this, 'output_font_css_variables'), 5);

        // Add admin menu
        add_action('admin_menu', array($this, 'add_admin_menu'));

        // Export & Import tab (#205)
        add_filter('typost_admin_tabs', array($this->export(), 'register_admin_tab'));
        add_action('typost_admin_tab_content_export', array($this->export(), 'render_admin_tab'));
        add_action('typost_admin_assets', array($this->export(), 'enqueue_admin_assets'));
        add_filter('typost_export_sections', array(new Typost_Export_Settings($this), 'register_sections'));

        // Register settings
        add_action('admin_init', array($this, 'register_settings'));

        // Process color scheme save early (before admin_enqueue_scripts)
        // so inline CSS matches the newly-selected scheme on the save request
        add_action('admin_init', array($this, 'early_save_color_scheme'));

        // Ensure .htaccess exists for existing installations
        add_action('admin_init', array($this, 'maybe_create_htaccess'), 1);

        // Repair Font Library posts registered before #310, once
        add_action('admin_init', array($this, 'maybe_repair_font_library_json'));

        // Add REST API endpoints
        add_action('rest_api_init', array($this, 'register_rest_routes'));
        add_filter('rest_dispatch_request', array($this, 'enforce_rest_rate_limit'), 10, 4);

        // Register custom block
        add_action('init', array($this, 'register_block'));

        // Keep the plugin's CSS when kses filters a post (#277)
        add_filter('safe_style_css', array($this, 'allow_typography_css_properties'));

        // Let the plain typography switch keep hung fit lines inside the block (#315)
        add_filter('render_block', array($this, 'add_fit_line_plain_properties'), 10, 2);

        // Let each fit line resolve the block's em letter spacing at its own size (#458)
        add_filter('render_block', array($this, 'add_fit_letter_spacing_property'), 10, 2);

        // Write the block's sidebar settings to its wrapper at render time
        add_filter('render_block', array($this, 'add_block_support_attributes'), 10, 2);

        // Load translations.
        //
        // On WordPress 6.7+ just-in-time loading already finds the bundled
        // languages/ directory, so this is belt-and-braces there — verified by
        // forcing the locale and watching the domain load on the first __()
        // call. It matters for the older versions this plugin still supports:
        // before the textdomain registry learned to discover plugin language
        // directories, just-in-time loading looked only in
        // wp-content/languages/plugins/, and a bundled .mo was never opened
        // without this call. The three bundled modules each make it too.
        add_action('init', array($this, 'load_textdomain'));

        // Add Settings link on plugins page
        add_filter('plugin_action_links_' . TYPOST_PLUGIN_BASENAME, array($this, 'add_plugin_action_links'));

        // Secure upload directory on activation
        register_activation_hook(__FILE__, array($this, 'activate_plugin'));
    }

    /**
     * Plugin activation
     */
    public function activate_plugin() {
        $this->secure_upload_directory();
        // Mark .htaccess as verified so we don't check on every admin page load
        update_option('typost_htaccess_verified', true, false);
    }

    /**
     * Ensure .htaccess exists for existing installations
     *
     * Uses a one-time flag to avoid unnecessary file system checks on every admin page load.
     * Only runs once to upgrade existing installations that were created before the .htaccess security fix.
     */
    public function maybe_create_htaccess() {
        // Check if we've already verified .htaccess (one-time check)
        if (get_option('typost_htaccess_verified', false)) {
            return;
        }

        $upload_dir = wp_upload_dir();
        $font_dir = $upload_dir['basedir'] . '/typography-stylist/fonts';
        $htaccess_file = $font_dir . '/.htaccess';

        // If directory exists but .htaccess doesn't, create it
        if (is_dir($font_dir) && !file_exists($htaccess_file)) {
            $this->secure_upload_directory();
        }

        // Mark as verified so we don't check again
        update_option('typost_htaccess_verified', true, false);
    }

    /**
     * Repair the JSON of Font Library posts registered before #310
     *
     * Runs on an admin request by a user who can manage options (the
     * capability that registration itself requires) until a run has no
     * failed rewrite. The repair skips posts that need none, so a retry only
     * touches the posts that failed. See
     * Typost_Font_Library_Bridge::repair_registered_font_json().
     *
     * @since 2.3.4
     */
    public function maybe_repair_font_library_json() {
        if (get_option('typost_font_library_json_repaired', false) || !current_user_can('manage_options')) {
            return;
        }

        $counts = $this->font_library_bridge()->repair_registered_font_json();

        // Without the Font Library (WordPress before 6.5) the repair finds
        // nothing and the flag is stored: registration needs the Library,
        // so such a site has no registered posts to repair
        if (0 === $counts['failed']) {
            update_option('typost_font_library_json_repaired', true, false);
        }
    }

    /**
     * Enqueue block assets (loads in both editor iframe and frontend)
     * This hook fires for both editor and frontend
     *
     * Delegates to Typost_Assets::enqueue_block_assets().
     */
    public function enqueue_block_assets() {
        return $this->assets()->enqueue_block_assets();
    }

    /**
     * Enqueue block editor assets (toolbar, popover, etc.)
     *
     * Delegates to Typost_Assets::enqueue_block_editor_assets().
     */
    public function enqueue_block_editor_assets() {
        return $this->assets()->enqueue_block_editor_assets();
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
     * result. clear_font_detection_cache() does not empty the memo: it
     * deletes the stored answers, and the content of the posts is the same.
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
     * content version, so a render after a save in the same request reads
     * the saved content of the posts it shows.
     *
     * @since 2.4.0
     */
    private function forget_detection_renders() {
        $this->detection_renders = array();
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
     * Give the content version a new value (#506)
     *
     * One option write. Called for a published or private save or delete of
     * a content post or a synced pattern (clear_font_caches_for_status()), a
     * content post or synced pattern that leaves publish or private
     * (on_post_status_transition()), and a save or delete of a template part
     * (on_post_save(), on_post_delete()). A UUID, so two saves in the same
     * instant give two values.
     *
     * @since 2.4.0
     */
    private function bump_content_version() {
        update_option('typost_content_version', wp_generate_uuid4(), false);
        $this->forget_detection_renders();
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
     * @since 2.4.0
     *
     * @param string $prefix  Key prefix: `typost_has_styled_` or `typost_used_fonts_`.
     * @param int    $post_id Post ID.
     * @return string Transient name.
     */
    private function get_elsewhere_font_cache_key($prefix, $post_id) {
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
     * @since 2.4.0
     *
     * @param string $prefix  Key prefix: `typost_has_styled_` or `typost_used_fonts_`.
     * @param int    $post_id Post ID.
     * @return string Transient name.
     */
    private function get_post_font_cache_key($prefix, $post_id) {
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

            // Build cache key from all post IDs on this page
            $post_ids = wp_list_pluck($wp_query->posts, 'ID');
            $cache_key = $this->get_archive_font_cache_key('typost_has_styled_archive_', $post_ids);
            $has_styled = get_transient($cache_key);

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

                set_transient($cache_key, $has_styled, 12 * HOUR_IN_SECONDS);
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
                if (preg_match_all(self::FONT_VARIABLE_PATTERN, $content_to_check, $matches)) {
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

            // Build cache key from all post IDs on this page
            $post_ids = wp_list_pluck($wp_query->posts, 'ID');
            $cache_key = $this->get_archive_font_cache_key('typost_used_fonts_archive_', $post_ids);
            $used_fonts = get_transient($cache_key);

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
                    if (preg_match_all(self::FONT_VARIABLE_PATTERN, $combined_content, $matches)) {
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

                set_transient($cache_key, $used_fonts, 12 * HOUR_IN_SECONDS);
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

        $custom_fonts = $this->get_custom_fonts();
        foreach ($custom_fonts as $font) {
            if (!empty($font['load_on_all_pages'])) {
                $has_always_load_fonts = true;
                break;
            }
        }

        if (!$has_always_load_fonts) {
            $adobe_fonts = $this->get_adobe_fonts();
            foreach ($adobe_fonts as $font) {
                if (!empty($font['load_on_all_pages'])) {
                    $has_always_load_fonts = true;
                    break;
                }
            }
        }

        // Fonts forced by themes/extensions (typost_force_enqueue_font_ids)
        $forced_font_ids = $this->get_forced_font_ids();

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
            $custom_fonts = $this->get_custom_fonts();
            foreach ($custom_fonts as $font) {
                if (!empty($font['load_on_all_pages'])) {
                    $has_always_load_fonts = true;
                    break;
                }
            }

            // Check Adobe fonts if needed
            if (!$has_always_load_fonts) {
                $adobe_fonts = $this->get_adobe_fonts();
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
        $boldguard_css = $this->get_boldguard_css(false);
        if ('' !== $boldguard_css) {
            wp_register_style('typost-boldguard', false, array(), TYPOST_VERSION);
            wp_enqueue_style('typost-boldguard');
            wp_add_inline_style('typost-boldguard', $boldguard_css);
        }

        // Only return early if NO styled content, NO always-load fonts,
        // NO fonts forced by the typost_force_enqueue_font_ids filter, and
        // NO fonts in the blocks a block theme rendered before wp_head (#481)
        if (!$has_styled && !$has_always_load_fonts && empty($this->get_forced_font_ids())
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
        $all_fonts = $this->get_custom_fonts();
        $adopted_fonts = $this->get_adopted_fonts_for_face_printing();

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
        $forced_font_ids = $this->get_forced_font_ids();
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
            if (isset($font['font_id']) && $this->font_library_bridge()->entry_faces_printed_by_wordpress($font)) {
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
            $combined_css .= $this->get_adopted_font_face_css($adopted_to_print);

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
                        $combined_css .= "\n" . $this->ensure_relative_font_urls($this->sanitize_css_content($font['css_content']));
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

        $this->font_preload()->set_files(Typost_Font_Preload::select_files($css, $families, $limit));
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
     * Adopted WP Font Library fonts whose @font-face the plugin may need to
     * print itself
     *
     * Excludes adopted entries that share a font_id or slug with an uploaded
     * kit: adopt_library_font() reuses the kit's font_id when the slug
     * belongs to a plugin-registered family, and those faces already print
     * through the kit path (double-printing would be harmless but wasteful).
     * Entries without a slug cannot be resolved to face posts and are
     * skipped too.
     *
     * @since 2.3.0
     * @return array[] Adopted entries ({id, name, wp_slug, font_id, font_family, ...})
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function get_adopted_fonts_for_face_printing() {
        $adopted = $this->font_sources()->get_adopted_wp_fonts();
        if (empty($adopted)) {
            return array();
        }

        $kit_font_ids = array();
        $kit_slugs = array();
        foreach ($this->get_custom_fonts() as $font) {
            if (isset($font['font_id'])) {
                $kit_font_ids[(int) $font['font_id']] = true;
            }
            if (!empty($font['wp_slug'])) {
                $kit_slugs[$font['wp_slug']] = true;
            }
        }

        $result = array();
        foreach ($adopted as $entry) {
            if (!isset($entry['font_id']) || empty($entry['wp_slug'])) {
                continue;
            }
            if (isset($kit_font_ids[(int) $entry['font_id']]) || isset($kit_slugs[$entry['wp_slug']])) {
                continue;
            }
            $result[] = $entry;
        }
        return $result;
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
            if ($this->font_library_bridge()->adopted_entry_faces_printed_by_wordpress($entry)) {
                continue;
            }
            $to_print[] = $entry;
        }
        return $to_print;
    }

    /**
     * Concatenated @font-face CSS for adopted Library fonts, built from
     * their wp_font_face posts
     *
     * Output is already sanitized rule-by-rule by
     * Typost_Font_Library_Bridge::build_font_face_rule(); callers append it
     * to a combined stylesheet as-is (no ensure_relative_font_urls() pass,
     * since Library faces may reference files outside this site).
     *
     * @since 2.3.0
     * @param array[] $adopted_fonts Adopted entries with a wp_slug
     * @return string CSS (may be empty), newline-prefixed per family
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function get_adopted_font_face_css(array $adopted_fonts) {
        $css = '';
        foreach ($adopted_fonts as $entry) {
            if (empty($entry['wp_slug'])) {
                continue;
            }
            $family_css = $this->font_library_bridge()->build_font_face_css_for_family($entry['wp_slug']);
            if ('' !== $family_css) {
                $css .= "\n" . $family_css;
            }
        }
        return $css;
    }

    /**
     * Add admin menu
     */
    public function add_admin_menu() {
        $hook = add_options_page(
            esc_html__('Typography Stylist', 'typography-stylist'),
            esc_html__('Typography Stylist', 'typography-stylist'),
            'manage_options',
            'typography-stylist',
            array($this, 'render_admin_page')
        );

        // Enqueue admin assets only on plugin page. One hook, so the assets,
        // the localized data and typost_admin_assets run once per page load
        // (#226: the old admin_print_styles-/admin_print_scripts- pair ran
        // them twice, and every localized object printed twice).
        $this->admin_page_hook = $hook ? $hook : '';
        add_action('admin_enqueue_scripts', array($this, 'maybe_enqueue_admin_assets'));
    }

    /**
     * Enqueue the settings page assets when the current screen is the
     * settings page.
     *
     * @since 2.3.1
     * @param string $hook_suffix The current admin page hook suffix.
     */
    public function maybe_enqueue_admin_assets($hook_suffix) {
        if ('' !== $this->admin_page_hook && $hook_suffix === $this->admin_page_hook) {
            $this->enqueue_admin_assets();
        }
    }

    /**
     * Add Settings link to plugin action links on plugins page
     *
     * @param array $links Existing plugin action links
     * @return array Modified plugin action links
     */
    public function add_plugin_action_links($links) {
        $settings_link = sprintf(
            '<a href="%s">%s</a>',
            esc_url(admin_url('options-general.php?page=typography-stylist')),
            esc_html__('Settings', 'typography-stylist')
        );

        array_unshift($links, $settings_link);

        return $links;
    }

    /**
     * Enqueue admin page assets
     *
     * Delegates to Typost_Assets::enqueue_admin_assets().
     */
    public function enqueue_admin_assets() {
        return $this->assets()->enqueue_admin_assets();
    }

    /**
     * Sanitize color scheme option value
     *
     * @param string $value The color scheme value to sanitize.
     * @return string Sanitized color scheme value.
     */
    public function sanitize_color_scheme($value) {
        return Typost_Admin_Options::sanitize(Typost_Admin_Options::COLOR_SCHEME, $value);
    }

    /**
     * Process color scheme save early in admin_init, before admin_enqueue_scripts.
     * This ensures the inline CSS matches the newly-selected scheme on the same request.
     */
    public function early_save_color_scheme() {
        if (
            isset($_POST['typost_save_options_settings']) &&
            isset($_POST['typost_admin_color_scheme']) &&
            current_user_can('manage_options') &&
            check_admin_referer('typography_stylist_options_settings_nonce')
        ) {
            $color_scheme = sanitize_key(wp_unslash($_POST['typost_admin_color_scheme']));
            update_option('typost_admin_color_scheme', $this->sanitize_color_scheme($color_scheme));
        }
    }

    /**
     * Output admin color scheme CSS variable overrides via inline style
     */
    public function output_admin_color_scheme() {
        // Dedicated handle so the scheme CSS lands in its own inline <style>
        // (id="typost-admin-color-scheme-inline-css"), which the Options tab
        // AJAX save swaps to restyle the page without a reload.
        wp_register_style('typost-admin-color-scheme', false, array('typost-admin'), TYPOST_VERSION);
        wp_enqueue_style('typost-admin-color-scheme');

        $css = $this->get_color_scheme_css();

        if (!empty($css)) {
            wp_add_inline_style('typost-admin-color-scheme', $css);
        }
    }

    /**
     * Get the CSS variable overrides for an admin color scheme.
     *
     * Public so the admin options REST endpoint can return the CSS for a
     * newly selected scheme, letting the settings page restyle without a
     * reload.
     *
     * @param string|null $scheme Scheme key, or null to use the saved option.
     * @return string CSS string (empty for the 'default' scheme).
     */
    public function get_color_scheme_css($scheme = null) {
        if (null === $scheme) {
            $scheme = get_option('typost_admin_color_scheme', 'alice-blue');
        }
        $scheme = $this->sanitize_color_scheme($scheme);

        if ('default' === $scheme) {
            return '';
        }

        $css = '';

        switch ($scheme) {
            case 'admin-colors':
                $css = $this->get_admin_colors_css();
                break;

            case 'alice-blue':
                // Primary + muted text darkened for WCAG AA: primary must hold
                // 4.5:1 both as text on the darkest alice tint (#dce9f5) and
                // as the white-text badge background.
                $css = '.typost-admin-wrap {
                    --typost-color-primary: #2a689e;
                    --typost-color-primary-dark: #235a8c;
                    --typost-color-primary-focus: rgba(42, 104, 158, 0.3);
                    --typost-bg-page: #f0f8ff;
                    --typost-bg-surface: #ffffff;
                    --typost-bg-surface-alt: #f7fbff;
                    --typost-bg-section: #eef5fc;
                    --typost-bg-info: #e3f0fc;
                    --typost-bg-header: #dce9f5;
                    --typost-bg-header-hover: #cdddef;
                    --typost-bg-muted: #e8f1fa;
                    --typost-bg-code: #dce9f5;
                    --typost-bg-adobe-card: #eaf3fc;
                    --typost-border-default: #b3cde0;
                    --typost-border-strong: #8bb0cf;
                    --typost-border-container: #a6c5dd;
                    --typost-border-subtle: #c5d9eb;
                    --typost-border-input: #7ea5c3;
                    --typost-text-primary: #1a2a3a;
                    --typost-text-secondary: #4a6580;
                    --typost-text-muted: #44647c;
                    --typost-color-support-bg: #f0f8ff;
                }';
                break;

            case 'dark':
                $css = '.typost-admin-wrap {
                    --typost-color-primary: #6db3e8;
                    --typost-color-primary-dark: #8ec5f0;
                    --typost-color-primary-focus: rgba(109, 179, 232, 0.35);
                    --typost-bg-page: #0f1729;
                    --typost-bg-surface: #1a2538;
                    --typost-bg-surface-alt: #1f2b3d;
                    --typost-bg-section: #152030;
                    --typost-bg-info: #162540;
                    --typost-bg-header: #243348;
                    --typost-bg-header-hover: #2d3d55;
                    --typost-bg-muted: #1c2a3e;
                    --typost-bg-code: #1f2d44;
                    --typost-bg-adobe-card: #162238;
                    --typost-border-default: #2e4562;
                    --typost-border-strong: #3a5575;
                    --typost-border-container: #2a3f5a;
                    --typost-border-subtle: #253750;
                    --typost-border-input: #3a5575;
                    --typost-text-primary: #f0f4f8;
                    --typost-text-secondary: #c4d0dc;
                    --typost-text-muted: #8fa4b8;
                    --typost-text-on-primary: #0f1729;
                    --typost-color-danger: #f58080;
                    --typost-color-danger-hover: #f89090;
                    --typost-color-danger-bright: #ff9999;
                    --typost-color-support-bg: #1a2510;
                    --typost-color-warning-bg: #2a2510;
                    --typost-color-warning-text: #e8b830;
                    --typost-color-highlight-bg: #2e3520;
                }';
                break;

            case 'high-contrast':
                $css = '.typost-admin-wrap {
                    --typost-color-primary: #0050a0;
                    --typost-color-primary-dark: #003870;
                    --typost-color-primary-focus: rgba(0, 80, 160, 0.4);
                    --typost-bg-page: #ffffff;
                    --typost-bg-surface: #ffffff;
                    --typost-bg-surface-alt: #f5f5f5;
                    --typost-bg-section: #f0f0f0;
                    --typost-bg-info: #e8f0f8;
                    --typost-bg-header: #e0e0e0;
                    --typost-bg-header-hover: #d0d0d0;
                    --typost-bg-muted: #ebebeb;
                    --typost-bg-code: #e0e0e0;
                    --typost-bg-adobe-card: #f0f5fa;
                    --typost-border-default: #333333;
                    --typost-border-strong: #222222;
                    --typost-border-container: #333333;
                    --typost-border-subtle: #444444;
                    --typost-border-input: #222222;
                    --typost-text-primary: #000000;
                    --typost-text-secondary: #333333;
                    --typost-text-muted: #444444;
                    --typost-color-danger: #b00000;
                    --typost-color-danger-hover: #990000;
                    --typost-color-danger-bright: #b00000;
                }';
                break;
        }

        return $css;
    }

    /**
     * Generate CSS variable overrides from the user's WordPress admin color scheme
     *
     * @return string CSS string with variable overrides.
     */
    private function get_admin_colors_css() {
        global $_wp_admin_css_colors;

        $scheme_name = get_user_option('admin_color');
        if (empty($scheme_name) || empty($_wp_admin_css_colors[$scheme_name])) {
            return ''; // Fall back to default
        }

        $scheme = $_wp_admin_css_colors[$scheme_name];
        $colors = $scheme->colors;

        // WordPress admin color schemes provide 4 base colors:
        // [0] = base (sidebar bg), [1] = highlight (hover/accent), [2] = notification, [3] = action/link
        $base    = isset($colors[0]) ? $colors[0] : '#23282d';
        $accent  = isset($colors[1]) ? $colors[1] : '#0073aa';
        $notify  = isset($colors[2]) ? $colors[2] : '#0073aa';
        $action  = isset($colors[3]) ? $colors[3] : '#00a0d2';

        // Use action color as primary, accent as primary-dark. WP admin
        // scheme action colors are often too light for AA text/badge use
        // (e.g. default's #00a0d2 is 2.5:1 against white), so darken until
        // the color holds 4.5:1 against white — which also guarantees it as
        // readable text on the scheme's light tinted backgrounds below.
        $primary      = $this->darken_to_contrast($action, 4.5);
        $primary_dark = $this->darken_to_contrast($accent, 4.5);

        // Derive lighter variants by mixing with white
        $info_bg   = $this->mix_hex_color($primary, '#ffffff', 0.9);
        $header_bg = $this->mix_hex_color($primary, '#ffffff', 0.85);
        $hover_bg  = $this->mix_hex_color($primary, '#ffffff', 0.78);
        $muted_bg  = $this->mix_hex_color($primary, '#ffffff', 0.88);

        return ".typost-admin-wrap {
            --typost-color-primary: {$primary};
            --typost-color-primary-dark: {$primary_dark};
            --typost-bg-page: #f0f0f1;
            --typost-bg-info: {$info_bg};
            --typost-bg-header: {$header_bg};
            --typost-bg-header-hover: {$hover_bg};
            --typost-bg-muted: {$muted_bg};
            --typost-bg-code: {$header_bg};
            --typost-bg-adobe-card: {$info_bg};
            --typost-text-primary: #1d2327;
            --typost-border-default: #c3c4c7;
        }";
    }

    /**
     * Mix two hex colors at a given ratio
     *
     * @param string $color1 First hex color (e.g., '#2271b1').
     * @param string $color2 Second hex color (e.g., '#ffffff').
     * @param float  $ratio  Ratio of color2 (0.0 = all color1, 1.0 = all color2).
     * @return string Mixed hex color.
     */
    private function mix_hex_color($color1, $color2, $ratio) {
        $c1 = array_map('hexdec', str_split(ltrim($color1, '#'), 2));
        $c2 = array_map('hexdec', str_split(ltrim($color2, '#'), 2));

        $r = round($c1[0] * (1 - $ratio) + $c2[0] * $ratio);
        $g = round($c1[1] * (1 - $ratio) + $c2[1] * $ratio);
        $b = round($c1[2] * (1 - $ratio) + $c2[2] * $ratio);

        return sprintf('#%02x%02x%02x', min(255, $r), min(255, $g), min(255, $b));
    }

    /**
     * WCAG relative luminance of a hex color.
     *
     * @param string $color Hex color (e.g., '#2271b1').
     * @return float Relative luminance (0-1).
     */
    private function relative_luminance($color) {
        $rgb = array_map('hexdec', str_split(ltrim($color, '#'), 2));
        $channels = array_map(function ($v) {
            $v /= 255;
            return $v <= 0.03928 ? $v / 12.92 : pow(($v + 0.055) / 1.055, 2.4);
        }, $rgb);
        return 0.2126 * $channels[0] + 0.7152 * $channels[1] + 0.0722 * $channels[2];
    }

    /**
     * Darken a color (by mixing toward black) until it reaches the target
     * WCAG contrast ratio against white. Colors already meeting the target
     * are returned unchanged.
     *
     * @param string $color  Hex color to adjust.
     * @param float  $target Minimum contrast ratio against white (e.g., 4.5).
     * @return string Adjusted hex color.
     */
    private function darken_to_contrast($color, $target) {
        $adjusted = $color;
        for ($i = 0; $i < 20; $i++) {
            $ratio = 1.05 / ($this->relative_luminance($adjusted) + 0.05);
            if ($ratio >= $target) {
                return $adjusted;
            }
            $adjusted = $this->mix_hex_color($adjusted, '#000000', 0.08);
        }
        return $adjusted;
    }

    /**
     * Enqueue custom fonts for admin page preview
     *
     * Delegates to Typost_Assets::enqueue_custom_fonts_for_admin().
     */
    public function enqueue_custom_fonts_for_admin() {
        return $this->assets()->enqueue_custom_fonts_for_admin();
    }

    /**
     * Get the combined @font-face CSS for uploaded font kits and adopted
     * WP Font Library fonts on admin pages.
     *
     * Public so the admin refresh REST endpoint can return updated font CSS
     * after fonts are added or removed without a page reload. Adopted
     * Library fonts are included unconditionally (like the kits, and unlike
     * the frontend): admin pages only get WordPress's own @font-face for
     * activated families, and this transient is cleared by clear_cache()
     * rather than keyed on activation state.
     *
     * @return string Combined, sanitized, minified CSS (may be empty).
     */
    public function get_admin_font_css() {
        $fonts = $this->get_custom_fonts();
        $adopted_fonts = $this->get_adopted_fonts_for_face_printing();

        if (empty($fonts) && empty($adopted_fonts)) {
            return '';
        }

        // Cache combined font CSS. The key carries the plugin version, so an
        // update builds the CSS again (#549).
        $cache_key = 'typost_admin_font_css_' . TYPOST_VERSION;
        $combined_css = get_transient($cache_key);

        if (false === $combined_css) {
            $combined_css = $this->get_adopted_font_face_css($adopted_fonts);
            foreach ($fonts as $font) {
                if (!empty($font['css_content'])) {
                    // Sanitize CSS before adding and ensure URLs are relative
                    $combined_css .= "\n" . $this->ensure_relative_font_urls($this->sanitize_css_content($font['css_content']));
                }
            }

            // Minify (remove CSS comments, then collapse whitespace)
            $combined_css = preg_replace('/\/\*.*?\*\//s', '', $combined_css);
            $combined_css = preg_replace('/\s+/', ' ', $combined_css);
            $combined_css = trim($combined_css);

            // Cache for 24 hours
            set_transient($cache_key, $combined_css, DAY_IN_SECONDS);
        }

        return $combined_css;
    }

    /**
     * Enqueue custom fonts for block rendering in editor canvas iframe
     * This is called by enqueue_block_assets hook
     *
     * Delegates to Typost_Assets::enqueue_custom_fonts_for_blocks().
     */
    public function enqueue_custom_fonts_for_blocks() {
        return $this->assets()->enqueue_custom_fonts_for_blocks();
    }

    /**
     * Enqueue custom fonts for block editor (deprecated - keeping for popover preview)
     *
     * Delegates to Typost_Assets::enqueue_custom_fonts_for_editor().
     */
    public function enqueue_custom_fonts_for_editor() {
        return $this->assets()->enqueue_custom_fonts_for_editor();
    }

    /**
     * Register settings
     */
    public function register_settings() {
        register_setting('typost_settings', 'typost_presets', array(
            'type' => 'array',
            'default' => $this->get_default_presets(),
            'sanitize_callback' => array($this, 'sanitize_presets')
        ));

        register_setting('typost_settings', 'typost_global_settings', array(
            'type' => 'array',
            'default' => array(),
            'sanitize_callback' => array($this, 'sanitize_global_settings')
        ));

        register_setting('typost_settings', 'typost_custom_fonts', array(
            'type' => 'array',
            'default' => array(),
            'sanitize_callback' => array($this, 'sanitize_custom_fonts')
        ));

        register_setting('typost_settings', 'typost_adobe_fonts', array(
            'type' => 'array',
            'default' => array(),
            'sanitize_callback' => array($this, 'sanitize_adobe_fonts')
        ));

        register_setting('typost_settings', 'typost_manual_fonts', array(
            'type' => 'array',
            'default' => array(),
            'sanitize_callback' => array($this, 'sanitize_manual_fonts')
        ));

        register_setting('typost_settings', 'typost_auto_register_wp_fonts', array(
            'type' => 'boolean',
            'default' => true,
            'sanitize_callback' => 'rest_sanitize_boolean'
        ));

        register_setting('typost_settings', 'typost_font_replacements', array(
            'type' => 'array',
            'default' => array(
                'mappings' => array(),
                'global_load' => array(),
                'next_id' => array(
                    'custom' => 10,
                    'adobe' => 20,
                    'manual' => 30
                )
            ),
            'sanitize_callback' => array($this, 'sanitize_font_replacements')
        ));
    }

    /**
     * Load the plugin text domain.
     *
     * Registers the bundled languages/ directory with WordPress so the
     * shipped .mo files are found on every supported version, not only those
     * new enough to discover the directory on their own.
     *
     * @return void
     */
    public function load_textdomain() {
        load_plugin_textdomain(
            'typography-stylist',
            false,
            dirname(TYPOST_PLUGIN_BASENAME) . '/languages'
        );
    }

    /**
     * Register custom block
     */
    public function register_block() {
        add_filter('block_type_metadata', array($this, 'filter_block_splitting_support'));
        register_block_type(TYPOST_PLUGIN_DIR . 'blocks/typography-stylist');

        // Point the block's editor script at this plugin's languages folder.
        //
        // register_block_type() already calls wp_set_script_translations() for
        // us when block.json declares a textdomain, but it passes no path (see
        // register_block_script_handle() in wp-includes/blocks.php), so core
        // looks only in wp-content/languages/plugins/ and never finds the JSON
        // files bundled here. Calling it again with the path is what makes the
        // block's strings translatable from the plugin's own catalogue.
        wp_set_script_translations(
            'typost-block-editor-script',
            'typography-stylist',
            TYPOST_PLUGIN_DIR . 'languages'
        );
        remove_filter('block_type_metadata', array($this, 'filter_block_splitting_support'));
    }

    /**
     * Add core's `splitting` block support when Enter should start a new block.
     *
     * WordPress decides the Enter key entirely from this support flag: with it,
     * writing-flow runs __unstableSplitSelection() and Enter starts a new block;
     * without it RichText inserts a line break instead. Shift+Enter inserts a
     * line break either way, so only the plain-Enter behaviour changes.
     *
     * Applied server-side rather than through a JS `blocks.registerBlockType`
     * filter so the flag is present in the bootstrapped block definition before
     * any editor script runs — the block script and the typostData localization
     * belong to different handles with no guaranteed order between them.
     *
     * block.json is deliberately left alone: the default (line break) stays the
     * static, no-configuration behaviour.
     *
     * @since 2.3.0
     * @param array $metadata Block metadata read from block.json.
     * @return array Metadata, with supports.splitting added when the option is off.
     */
    public function filter_block_splitting_support($metadata) {
        if (!isset($metadata['name']) || 'typost/block' !== $metadata['name']) {
            return $metadata;
        }

        if (get_option('typost_block_enter_line_break', true)) {
            return $metadata;
        }

        if (!isset($metadata['supports']) || !is_array($metadata['supports'])) {
            $metadata['supports'] = array();
        }
        $metadata['supports']['splitting'] = true;

        return $metadata;
    }

    /**
     * Allow the plugin's CSS properties through kses (#277).
     *
     * When a user without the unfiltered_html capability saves a post (an
     * Author or a Contributor, and every user but a super admin on
     * multisite), WordPress runs the content through kses, and
     * safecss_filter_attr() drops each style declaration whose property is
     * not on this list. Without this filter those users lost OpenType
     * features, variable font axes and small caps on save, in inline spans
     * and in Typography Stylist blocks (whose `content` attribute is kses
     * filtered too). A block whose saved style no longer matches its save()
     * output then shows as invalid in the editor.
     *
     * Only the property names are added: kses still checks every value. It
     * rejects \ ( & } = and comments outside the CSS functions it knows
     * (var(), calc(), clamp() and others), and url() is allowed only on its
     * own list of properties, which none of these are on.
     *
     * Limit: features and axes survive only on WordPress 7.0.1 and later.
     * Their values carry quotes ("liga" 1), which the serializer writes as
     * &quot;. From 7.0.1, wp_kses_attr_check() decodes the attribute before
     * safecss_filter_attr(); before that, the raw value goes in, explode(';')
     * cuts it inside &quot;, and the pieces fail the & check, filter or not.
     * No hook runs before that split, so on older versions this filter keeps
     * only font-variant-caps and font-synthesis-small-caps.
     *
     * @since 2.3.3
     * @param mixed $properties The allowed CSS property names.
     * @return mixed The list with the plugin's properties added, or the
     *               input unchanged when it is not an array.
     */
    public function allow_typography_css_properties($properties) {
        if (!is_array($properties)) {
            return $properties;
        }
        return array_values(array_unique(array_merge($properties, self::SAFE_CSS_PROPERTIES)));
    }

    /**
     * Write a Typography Stylist block's sidebar settings to its wrapper.
     *
     * The block supports color, spacing, line height, alignment, an anchor and
     * a CSS class. In the editor useBlockProps() applies them, but save.js
     * writes a bare wrapper, and core skips blocks.getSaveContent.extraProps
     * for an apiVersion above 1, so they never reach the saved markup. This
     * filter asks core's block supports API for what the editor shows and adds
     * it at render time. Saved markup does not change (no deprecation), content
     * already saved is covered, and the frontend loads no script. A block with
     * none of these settings comes back byte for byte. A Line indent is also
     * repeated as --typost-text-indent (#364, add_text_indent_property()).
     *
     * With Boldguard on (#466), every Typography Stylist block also gets
     * font-synthesis-weight: none and font-synthesis-style: none, after the
     * other declarations, so the browser shows the nearest real face of the
     * font and draws no fake bold or italic. Both properties inherit, so the
     * declaration covers the text, its spans and core Bold inside. They are
     * written only here, never into the saved markup, so turning Boldguard
     * off takes them away from old and new content alike. The longhands only:
     * the font-synthesis shorthand would also reset font-synthesis-small-caps
     * (the Case setting) and font-synthesis-position. A browser without the
     * longhands (Firefox before 111, Safari before 16.4) ignores them.
     *
     * Runs on `render_block`, because a static block has no render callback, so
     * core does not set WP_Block_Supports::$block_to_render for it. The value is
     * restored afterwards, because this can run inside a dynamic parent.
     *
     * @since 2.4.0
     * @param string $block_content The rendered block HTML.
     * @param array  $block         The parsed block.
     * @return string The HTML, with the settings on the wrapper.
     */
    public function add_block_support_attributes($block_content, $block) {
        if (!is_string($block_content) || !is_array($block)
            || !isset($block['blockName']) || 'typost/block' !== $block['blockName']) {
            return $block_content;
        }
        $boldguard = $this->is_boldguard_enabled();
        // A block with no attributes has no sidebar settings: core would give it
        // only its generated class, which is dropped below
        $has_settings = !empty($block['attrs']) && is_array($block['attrs']) && class_exists('WP_Block_Supports');
        if (!$has_settings && !$boldguard) {
            return $block_content;
        }

        $support = array();
        if ($has_settings) {
            $previous = WP_Block_Supports::$block_to_render;
            WP_Block_Supports::$block_to_render = $block;
            $support = WP_Block_Supports::get_instance()->apply_block_supports();
            WP_Block_Supports::$block_to_render = $previous;
        }

        $classes = isset($support['class']) ? preg_split('/\s+/', trim((string) $support['class'])) : array();
        // Core's generated class is not one of the settings, and the block's
        // CSS does not use it, so a block with nothing set stays as it was saved
        $classes = array_diff($classes, array('', 'wp-block-typost', 'wp-block-typost-block'));
        $style = self::add_text_indent_property(isset($support['style']) ? trim((string) $support['style']) : '');
        if ($boldguard) {
            $style .= ('' === $style || preg_match('/;\s*$/', $style) ? '' : ';') . 'font-synthesis-weight:none;font-synthesis-style:none;';
        }
        // WordPress before 7.0 has no anchor support on the server. block.json
        // declares supports.anchor, so the attribute is the block's own, and it is
        // escaped below
        $id = !empty($support['id']) ? $support['id'] : (isset($block['attrs']['anchor']) ? $block['attrs']['anchor'] : '');
        if (empty($classes) && '' === $style && '' === (string) $id) {
            return $block_content;
        }

        // The wrapper save.js writes, which has only a class. Core's own filters
        // run first at this priority and can add a class to it: its layout support
        // adds wp-container-content-* to a block in a Row. Any other form is not
        // this block's wrapper, so it is left alone.
        return preg_replace_callback(
            '/^(\s*)<div class="([^"]*)">/',
            function ($matches) use ($id, $style, $classes) {
                $existing = preg_split('/\s+/', trim($matches[2]), -1, PREG_SPLIT_NO_EMPTY);
                if (!in_array('wp-block-typost', $existing, true)) {
                    return $matches[0];
                }
                return $matches[1] . '<div'
                    . ('' !== (string) $id ? ' id="' . esc_attr($id) . '"' : '')
                    . ' class="' . esc_attr(implode(' ', array_values(array_unique(array_merge($existing, $classes))))) . '"'
                    . ('' !== $style ? ' style="' . esc_attr($style) . '"' : '')
                    . '>';
            },
            $block_content,
            1
        );
    }

    /**
     * Repeat the Line indent core wrote as --typost-text-indent (#364).
     *
     * style.css gives the block's visual copy `text-indent: var(...)`, so an
     * em value resolves against the text's own size, not the wrapper's. The
     * value is taken from the declarations core's block supports produced
     * (WordPress 7.0 and later write `text-indent:24px;`), not from the block
     * attribute: only a value core accepted is repeated, in the form it wrote
     * it, and the caller escapes the whole attribute. The editor writes the
     * same pair (withBlockTextIndentProperty() in the block's utils.js).
     * When the string holds more than one text-indent (an attribute edited by
     * hand can make core write two), the last one that has a value is
     * repeated, because that is the one the browser applies to the wrapper.
     *
     * @since 2.4.0
     * @param string $style The wrapper's inline style from core.
     * @return string The style, with the property added after core's
     *                declarations when they hold a text-indent.
     */
    private static function add_text_indent_property($style) {
        if (!preg_match_all('/(?:^|;)\s*text-indent\s*:\s*([^;]*)/i', $style, $matches)) {
            return $style;
        }
        $values = array_values(array_filter(array_map('trim', $matches[1]), 'strlen'));
        $value  = empty($values) ? '' : end($values);
        if ('' === $value) {
            return $style;
        }
        return $style . (preg_match('/;\s*$/', $style) ? '' : ';') . '--typost-text-indent:' . $value . ';';
    }

    /**
     * Give each fit-to-width line of a rendered Typography Stylist block the
     * values the plain typography switch needs (#315).
     *
     * A hung fit line is sized so that its ink minus the hang fills the
     * block. When a theme turns the switch on (`.typost-plain` or
     * `--typost-plain: 1`), style.css removes the hang and divides the line's
     * size by (1 + ratio × hang), which needs the ratio and the size. Both are
     * only literals in the line's inline font-size, so this filter copies them
     * into `--typost-fit-ratio` and `--typost-fit-size` at render time. Saved
     * markup does not change (no deprecation), content saved before #315 is
     * covered, and the frontend loads no script. With the switch off the
     * divisor is 1, so the rendered size is unchanged.
     *
     * @since 2.3.5
     * @param string $block_content The rendered block HTML.
     * @param array  $block         The parsed block.
     * @return string The HTML, with the properties on each fit line.
     */
    public function add_fit_line_plain_properties($block_content, $block) {
        if (!is_string($block_content) || !is_array($block)
            || !isset($block['blockName']) || 'typost/block' !== $block['blockName']
            || false === strpos($block_content, 'typost-line')) {
            return $block_content;
        }
        // Only tags that mention typost-line reach the callback, which then
        // checks the class word exactly
        $result = preg_replace_callback('/<span\b[^>]*typost-line[^>]*>/i', function ($match) {
            return self::add_plain_properties_to_fit_line_tag($match[0]);
        }, $block_content);
        return null === $result ? $block_content : $result;
    }

    /**
     * Add the plain typography properties to one opening tag, when it is a
     * fit line (class `typost-line` with a ratio-based font-size).
     *
     * The values are copied as raw attribute text: they came from the same
     * attribute, so they need no new escaping. A tag that already has the
     * properties, or whose size does not start with `calc(R *`, is returned
     * unchanged.
     *
     * @since 2.3.5
     * @param string $tag An opening `<span …>` tag.
     * @return string The tag.
     */
    public static function add_plain_properties_to_fit_line_tag($tag) {
        if (!preg_match('/\sclass="(?:[^"]*\s)?typost-line(?:\s[^"]*)?"/i', $tag)
            || !preg_match('/\sstyle="([^"]*)"/i', $tag, $style, PREG_OFFSET_CAPTURE)) {
            return $tag;
        }
        $css = $style[1][0];
        if (false !== strpos($css, '--typost-fit-ratio')
            || !preg_match('/(?:^|;)\s*font-size\s*:\s*([^;]+?)\s*(?:;|$)/i', $css, $size)
            || !preg_match('/^(?:min\(\s*)?calc\(\s*(\d*\.?\d+)\s*\*/i', $size[1], $ratio)
            || !((float) $ratio[1] > 0)) {
            return $tag;
        }
        $added = rtrim($css, "; \t") . ';--typost-fit-ratio:' . $ratio[1] . ';--typost-fit-size:' . $size[1];
        return substr_replace($tag, $added, $style[1][1], strlen($css));
    }

    /**
     * Give the fit-to-width heading of a rendered Typography Stylist block
     * its letter spacing as `--typost-fit-letter-spacing` (#458).
     *
     * save.js writes the block's letter spacing in em on the heading. An em
     * value is resolved where it is declared, so every fit line inherited
     * it at the heading's fallback font size, not at the line's own size,
     * and lines with letter spacing were wider or narrower than the block.
     * A custom property inherits the em value unresolved; style.css sets
     * each line's letter-spacing from it. The value is copied from the
     * heading's own declaration, so it is what save() wrote, also for
     * content saved before #458: saved markup does not change (no
     * deprecation). A block with a paragraph style has no inline letter
     * spacing, and the style's class rule sets the property, unless the
     * block overrides the letter spacing (#451): then save() writes its own
     * em value, or `letter-spacing: normal` for an override to none, and
     * this filter copies either one, so the lines do not take the style's
     * value. The editor sets it in buildEditorStyle().
     *
     * @since 2.4.0
     * @param string $block_content The rendered block HTML.
     * @param array  $block         The parsed block.
     * @return string The HTML, with the property on the fit heading.
     */
    public function add_fit_letter_spacing_property($block_content, $block) {
        if (!is_string($block_content) || !is_array($block)
            || !isset($block['blockName']) || 'typost/block' !== $block['blockName']
            || false === strpos($block_content, 'typost-fit')
            || false === stripos($block_content, 'letter-spacing')) {
            return $block_content;
        }
        // Only opening tags that mention typost-fit reach the callback, which
        // then checks the class word exactly
        $result = preg_replace_callback('/<[a-z][a-z0-9]*\s[^>]*typost-fit[^>]*>/i', function ($match) {
            return self::add_letter_spacing_property_to_fit_tag($match[0]);
        }, $block_content);
        return null === $result ? $block_content : $result;
    }

    /**
     * Add `--typost-fit-letter-spacing` to one opening tag, when it is a fit
     * heading (class `typost-fit`) whose inline style sets an em letter
     * spacing, or `normal`.
     *
     * Only a number in em or the keyword `normal` is copied (save.js writes
     * no other form: `normal` is an override to none on top of a paragraph
     * style, #451), so the value needs no new escaping. A tag that already
     * has the property, or has no such declaration, is returned unchanged.
     *
     * @since 2.4.0
     * @param string $tag An opening tag.
     * @return string The tag.
     */
    public static function add_letter_spacing_property_to_fit_tag($tag) {
        if (!preg_match('/\sclass="(?:[^"]*\s)?typost-fit(?:\s[^"]*)?"/i', $tag)
            || !preg_match('/\sstyle="([^"]*)"/i', $tag, $style, PREG_OFFSET_CAPTURE)) {
            return $tag;
        }
        $css = $style[1][0];
        if (false !== strpos($css, '--typost-fit-letter-spacing')
            || !preg_match('/(?:^|;)\s*letter-spacing\s*:\s*(-?(?:\d+(?:\.\d+)?|\.\d+)em|normal)\s*(?:;|$)/i', $css, $spacing)) {
            return $tag;
        }
        $added = rtrim($css, "; \t") . ';--typost-fit-letter-spacing:' . $spacing[1];
        return substr_replace($tag, $added, $style[1][1], strlen($css));
    }

    /**
     * The unit new content writes its font sizes in.
     *
     * rem by default (#233), so new headings follow the reader's default font
     * size. A theme that changes the root font size (html { font-size: 62.5% })
     * makes rem sizes smaller than the px value the author entered, so the
     * Options tab can switch new content to px (#248). Only new content follows
     * the setting: a block stores its unit when it is inserted, a paragraph
     * style when it is saved, and an inline span in its own declaration.
     * block.json's fontSizeUnit default stays 'rem' because it also decides how
     * saved blocks parse.
     *
     * @since 2.3.2
     * @return string 'px' or 'rem'
     */
    public function get_new_font_size_unit() {
        return get_option('typost_new_font_sizes_px', false) ? 'px' : 'rem';
    }

    /**
     * Whether Boldguard is on (#466).
     *
     * When it is on, the CSS the plugin writes for the text it styles carries
     * font-synthesis-weight: none and font-synthesis-style: none, so the
     * browser shows the nearest real face of the font and draws no fake bold
     * or italic, and the weight controls warn about a weight the font has no
     * face for. On for a new install and for a site that never saved it;
     * every save path stores '1' or '0' (Typost_Admin_Options::sanitize()).
     *
     * @since 2.4.0
     * @return bool
     */
    public function is_boldguard_enabled() {
        return (bool) get_option('typost_boldguard', true);
    }

    /**
     * The Boldguard rule the plugin prints (#466), or '' when it is off.
     *
     * Inline spans (.typost-styled) in any block get the declarations from
     * this rule. On the frontend, a Typography Stylist block gets them on its
     * wrapper at render time (add_block_support_attributes()); the editor
     * canvas has no render_block, so there the rule covers the block's
     * wrapper too. Nothing is written into post content. The longhands only:
     * the font-synthesis shorthand would also reset font-synthesis-small-caps,
     * which the Case setting writes.
     *
     * @since 2.4.0
     * @param bool $with_block_wrapper Also cover .wp-block-typost (editor canvas).
     * @return string The CSS, or ''.
     */
    public function get_boldguard_css($with_block_wrapper = false) {
        if (!$this->is_boldguard_enabled()) {
            return '';
        }
        return ($with_block_wrapper ? '.wp-block-typost,' : '') . '.typost-styled{font-synthesis-weight:none;font-synthesis-style:none}';
    }

    /**
     * Whether a font entry has an italic face (Boldguard, #466).
     *
     * The Font Style controls warn when italic is chosen in a font known to
     * have no italic face. Known for an uploaded kit (its parsed faces; or,
     * when WordPress prints the kit's registered family, activated in global
     * styles, the Library's faces only, because the plugin then omits the
     * kit's own @font-face; entry_faces_printed_by_wordpress()) and for an
     * adopted WordPress Font Library font (the Library's faces, by
     * `wp_slug`). Adobe Fonts and manual fonts store no faces: unknown.
     *
     * @since 2.4.0
     * @param mixed $font A font entry (uploaded kit, adopted, Adobe, manual).
     * @return bool|null True or false, or null when unknown.
     */
    public function get_font_has_italic($font) {
        if (!is_array($font)) {
            return null;
        }
        if (!empty($font['font_faces']) && is_array($font['font_faces'])) {
            // A kit registered in the Font Library whose family WordPress
            // prints (activated in global styles): the plugin then omits the
            // kit's own @font-face (enqueue_custom_fonts_optimized()), so the
            // page has only the Library faces, which can differ from the
            // kit's (an author can add or remove faces there). Otherwise the
            // page has only the kit's faces (PR #538 review, rounds 1-3).
            if (!empty($font['wp_slug'])) {
                $bridge = $this->font_library_bridge();
                if (method_exists($bridge, 'entry_faces_printed_by_wordpress') && $bridge->entry_faces_printed_by_wordpress($font)) {
                    return $this->font_sources()->derive_has_italic_from_faces($bridge->get_library_font_face_styles($font['wp_slug']));
                }
            }
            return $this->font_sources()->derive_has_italic_from_faces($font['font_faces']);
        }
        $is_adopted = isset($font['id']) && 0 === strpos((string) $font['id'], 'wpl-');
        if ($is_adopted && !empty($font['wp_slug'])) {
            $bridge = $this->font_library_bridge();
            if (method_exists($bridge, 'is_available') && !$bridge->is_available()) {
                return null;
            }
            return $this->font_sources()->derive_has_italic_from_faces($bridge->get_library_font_face_styles($font['wp_slug']));
        }
        return null;
    }

    /**
     * Register REST API routes
     *
     * Delegates to Typost_Rest_Controller::register_rest_routes().
     */
    public function register_rest_routes() {
        return $this->rest_controller()->register_rest_routes();
    }

    /**
     * Check REST API permissions with rate limiting
     *
     * Delegates to Typost_Rest_Controller::check_permissions().
     *
     * @param WP_REST_Request|null $request Request, or null for a plain capability check.
     * @return true|false|WP_Error
     */
    public function check_permissions($request = null) {
        return $this->rest_controller()->check_permissions($request);
    }

    /**
     * Apply the REST write limit to every route in the typost/v1 namespace.
     *
     * Delegates to Typost_Rest_Controller::enforce_rest_rate_limit().
     *
     * @since 2.3.2
     * @param mixed           $result  Dispatch result from an earlier filter; null to continue.
     * @param WP_REST_Request $request Request.
     * @param string          $route   Matched route, e.g. /typost/v1/fonts.
     * @param array           $handler Route handler (unused).
     * @return mixed The earlier result, null to continue, or a 429 WP_Error.
     */
    public function enforce_rest_rate_limit($result, $request, $route, $handler) {
        return $this->rest_controller()->enforce_rest_rate_limit($result, $request, $route, $handler);
    }

    /**
     * Get presets with object caching
     */
    public function get_presets() {
        if (null === $this->presets_cache) {
            $this->presets_cache = get_option('typost_presets', $this->get_default_presets());
        }

        /**
         * Filter the presets list (saved and default presets combined).
         *
         * Allows extension plugins to inject additional presets or modify existing ones.
         *
         * @since 2.0.0
         * @param array $presets Array of preset objects.
         */
        return apply_filters('typost_presets', $this->presets_cache);
    }

    /**
     * Get default presets (empty by default - users create their own)
     */
    private function get_default_presets() {
        return array();
    }

    /**
     * Get sample text for feature demonstrations
     */
    public function get_feature_demo_text($feature_id) {
        $demo_texts = array(
            // Ligatures
            'liga' => 'fi fl ff ffi ffl',
            'dlig' => 'ct st sp Th',
            'calt' => 'Beautiful Typography',

            // Stylistic Sets (generic - works for most)
            'ss01' => 'AaBbGgQqRr 1234567890',
            'ss02' => 'AaBbGgQqRr 1234567890',
            'ss03' => 'AaBbGgQqRr 1234567890',
            'ss04' => 'AaBbGgQqRr 1234567890',
            'ss05' => 'AaBbGgQqRr 1234567890',
            'ss06' => 'AaBbGgQqRr 1234567890',
            'ss07' => 'AaBbGgQqRr 1234567890',
            'ss08' => 'AaBbGgQqRr 1234567890',
            'ss09' => 'AaBbGgQqRr 1234567890',
            'ss10' => 'AaBbGgQqRr 1234567890',
            'ss11' => 'AaBbGgQqRr 1234567890',
            'ss12' => 'AaBbGgQqRr 1234567890',
            'ss13' => 'AaBbGgQqRr 1234567890',
            'ss14' => 'AaBbGgQqRr 1234567890',
            'ss15' => 'AaBbGgQqRr 1234567890',
            'ss16' => 'AaBbGgQqRr 1234567890',
            'ss17' => 'AaBbGgQqRr 1234567890',
            'ss18' => 'AaBbGgQqRr 1234567890',
            'ss19' => 'AaBbGgQqRr 1234567890',
            'ss20' => 'AaBbGgQqRr 1234567890',

            // Swashes & Alternates
            'swsh' => 'Elegant Flourish',
            'cswh' => 'Beautiful Swashes',
            'salt' => 'Alternative Glyphs',
            'titl' => 'TITLING CAPS',
            'hist' => 'Long ſ and hiſtoric',
            'ornm' => '* § ¶ † ‡ • ◆',

            // Additional Ligatures
            'clig' => 'ffi ffl ct st',
            'hlig' => 'ct ſt ſi ſl',

            // Numerals & Figures
            'pnum' => '0123456789',
            'tnum' => '0123456789',
            'lnum' => '0123456789',
            'onum' => '0123456789',
            'frac' => '1/2 3/4 5/8 7/16',
            'zero' => 'O0 l1 Z2 S5',

            // Capitals & Case
            'smcp' => 'Small Capitals',
            'c2sc' => 'CAPITALS TO SMALL CAPS',
            'pcap' => 'Petite Capitals',
            'case' => 'H[A]R{D} (CAPS)',

            // Positional Forms
            'init' => 'Initial',
            'medi' => 'Medium',
            'fina' => 'Final',
            'isol' => 'Isolated',

            // Superscript & Ordinals
            'sups' => 'H2O x2 1st',
            'subs' => 'H2O CO2 x1',
            'ordn' => '1st 2nd 3rd 4th',

            // Other Features
            'kern' => 'AV To WA Ty',
            'locl' => 'Localized Forms',
            'rand' => 'Handwritten Style'
        );

        return isset($demo_texts[$feature_id]) ? $demo_texts[$feature_id] : 'Sample Text';
    }

    /**
     * Display titles for the feature categories used by get_available_features().
     *
     * Passed to admin-page.js as typostAdmin.featureCategoryTitles: the font
     * cards' Feature Visibility checkboxes are built in the browser when the
     * section is first opened (#226 — rendered in PHP they were ~24 KB per
     * font, 3.2 MB of the page on a site with 134 fonts).
     *
     * @since 2.3.1
     * @return array Category slug => translated title.
     */
    public function get_feature_category_titles() {
        return array(
            'ligatures'      => __('Ligatures', 'typography-stylist'),
            'stylistic-sets' => __('Stylistic Sets', 'typography-stylist'),
            'alternates'     => __('Swashes & Alternates', 'typography-stylist'),
            'decorative'     => __('Decorative', 'typography-stylist'),
            'numerals'       => __('Numerals & Figures', 'typography-stylist'),
            'capitals'       => __('Capitals & Case', 'typography-stylist'),
            'positional'     => __('Positional Forms', 'typography-stylist'),
            'super-sub'      => __('Superscript & Ordinals', 'typography-stylist'),
            'other'          => __('Other Features', 'typography-stylist'),
        );
    }

    /**
     * Get available OpenType features with object caching
     */
    public function get_available_features() {
        if (null === $this->features_cache) {
            $this->features_cache = require __DIR__ . '/includes/available-features.php';
        }
        /**
         * Filter the available OpenType features list.
         *
         * Allows extension plugins to add custom features or modify the features list.
         * Each feature should have: id, name, category, description.
         *
         * @since 2.0.0
         * @param array $features Array of feature objects.
         */
        return apply_filters('typost_available_features', $this->features_cache);
    }

    /**
     * Sanitize presets
     */
    public function sanitize_presets($presets) {
        if (!is_array($presets)) {
            return $this->get_default_presets();
        }

        $sanitized = array();
        $available_features = array_column($this->get_available_features(), 'id');

        foreach ($presets as $preset) {
            // Skip invalid entries early
            if (!is_array($preset) ||
                !isset($preset['id'], $preset['name'], $preset['features']) ||
                !is_array($preset['features'])) {
                continue;
            }

            // Validate feature IDs
            $valid_features = array();
            foreach ($preset['features'] as $feature) {
                if (in_array($feature, $available_features, true)) {
                    $valid_features[] = sanitize_key($feature);
                }
            }

            if (empty($valid_features)) {
                continue;
            }

            $sanitized_preset = array(
                'id' => sanitize_key($preset['id']),
                'name' => sanitize_text_field($preset['name']),
                'features' => $valid_features,
                'description' => !empty($preset['description']) ? sanitize_text_field($preset['description']) : ''
            );

            // Add optional font-family field
            if (!empty($preset['fontFamily'])) {
                $sanitized_preset['fontFamily'] = sanitize_text_field($preset['fontFamily']);
            }

            $sanitized[] = $sanitized_preset;
        }

        return $sanitized;
    }

    /**
     * Sanitize global settings
     */
    public function sanitize_global_settings($settings) {
        if (!is_array($settings)) {
            return array();
        }

        $sanitized = array();

        // Define expected settings and their sanitization
        $allowed_keys = array(
            'enable_frontend_css' => 'absint',
            'default_features' => 'array',
            'allowed_blocks' => 'array',
        );

        foreach ($settings as $key => $value) {
            if (!isset($allowed_keys[$key])) {
                continue; // Skip unknown keys
            }

            switch ($allowed_keys[$key]) {
                case 'absint':
                    $sanitized[$key] = absint($value);
                    break;
                case 'array':
                    $sanitized[$key] = is_array($value) ? array_map('sanitize_text_field', $value) : array();
                    break;
                default:
                    $sanitized[$key] = sanitize_text_field($value);
            }
        }

        return $sanitized;
    }

    /**
     * REST endpoint: Get presets
     *
     * Delegates to Typost_Rest_Controller::get_presets_endpoint().
     */
    public function get_presets_endpoint($request) {
        return $this->rest_controller()->get_presets_endpoint($request);
    }

    /**
     * REST endpoint: Get features
     *
     * Delegates to Typost_Rest_Controller::get_features_endpoint().
     */
    public function get_features_endpoint($request) {
        return $this->rest_controller()->get_features_endpoint($request);
    }

    /**
     * REST endpoint: Save preset
     *
     * Delegates to Typost_Rest_Controller::save_preset_endpoint().
     */
    public function save_preset_endpoint($request) {
        return $this->rest_controller()->save_preset_endpoint($request);
    }

    /**
     * REST endpoint: Delete preset
     *
     * Delegates to Typost_Rest_Controller::delete_preset_endpoint().
     */
    public function delete_preset_endpoint($request) {
        return $this->rest_controller()->delete_preset_endpoint($request);
    }

    /**
     * Convert features array to CSS font-feature-settings string
     */
    public function features_to_css($features) {
        if (empty($features) || !is_array($features)) {
            return '';
        }

        $settings = array();
        foreach ($features as $feature) {
            $settings[] = '"' . sanitize_key($feature) . '"';
        }

        return implode(', ', $settings);
    }

    /**
     * Get custom fonts with object caching
     */
    public function get_custom_fonts() {
        return $this->font_sources()->get_custom_fonts();
    }

    /**
     * Get manual fonts with object caching
     */
    public function get_manual_fonts() {
        return $this->font_sources()->get_manual_fonts();
    }

    /**
     * Get per-font feature visibility settings.
     *
     * Returns an associative array keyed by numeric font_id, each containing
     * a 'disabled_features' array. Missing entry = all features enabled (backward compatible).
     *
     * @since 2.0.0
     * @return array
     */
    public function get_font_feature_visibility() {
        return get_option('typost_font_feature_visibility', array());
    }

    /**
     * REST callback: GET /font-feature-visibility
     *
     * Delegates to Typost_Rest_Controller::rest_get_font_feature_visibility().
     *
     * @since 2.0.0
     */
    public function rest_get_font_feature_visibility() {
        return $this->rest_controller()->rest_get_font_feature_visibility();
    }

    /**
     * REST callback: POST /font-feature-visibility/{font_id}
     *
     * Delegates to Typost_Rest_Controller::rest_update_font_feature_visibility().
     *
     * @since 2.0.0
     * @param WP_REST_Request $request
     */
    public function rest_update_font_feature_visibility(WP_REST_Request $request) {
        return $this->rest_controller()->rest_update_font_feature_visibility($request);
    }

    /**
     * Get the saved font display order.
     *
     * Returns an array of font keys like ['font-12', 'adobe-34', 'manual-56', 'wpl-78'].
     * Fonts not present in the array are appended at the end when building the list.
     *
     * @since 2.0.0
     * @return array
     */
    public function get_font_order() {
        return get_option('typost_font_order', array());
    }

    /**
     * REST callback: GET /font-order
     *
     * Delegates to Typost_Rest_Controller::rest_get_font_order().
     *
     * @since 2.0.0
     */
    public function rest_get_font_order() {
        return $this->rest_controller()->rest_get_font_order();
    }

    /**
     * REST callback: POST /font-order
     *
     * Delegates to Typost_Rest_Controller::rest_update_font_order().
     *
     * @since 2.0.0
     * @param WP_REST_Request $request
     */
    public function rest_update_font_order(WP_REST_Request $request) {
        return $this->rest_controller()->rest_update_font_order($request);
    }

    /**
     * REST callback: GET /admin/refresh
     *
     * Delegates to Typost_Rest_Controller::rest_get_admin_refresh().
     *
     * @since 2.3.0
     */
    public function rest_get_admin_refresh() {
        return $this->rest_controller()->rest_get_admin_refresh();
    }

    /**
     * Option keys for extension checkboxes rendered into the Options tab.
     *
     * Modules and extension plugins that echo a settings row on the
     * `typost_admin_options_rows` action register the option key here so both
     * the REST save and the no-JavaScript POST fallback persist it. Values are
     * always stored as '1'/'0'.
     *
     * Keys must start with `typost_`: an extension may add its own settings,
     * not rewrite arbitrary WordPress options through this plugin's form.
     *
     * @since 2.3.0
     * @return array List of option names.
     */
    public function get_extension_option_checkboxes() {
        /**
         * Filter the extension checkbox options saved with the Options tab.
         *
         * @since 2.3.0
         * @param array $options List of option names (must be prefixed `typost_`).
         */
        $options = apply_filters('typost_admin_options_checkboxes', array());

        if (!is_array($options)) {
            return array();
        }

        $valid = array();
        foreach ($options as $option_key) {
            if (is_string($option_key) && 0 === strpos($option_key, 'typost_')) {
                $valid[] = $option_key;
            }
        }

        return array_values(array_unique($valid));
    }

    /**
     * REST callback: POST /admin/options
     *
     * Delegates to Typost_Rest_Controller::rest_save_admin_options().
     *
     * @since 2.3.0
     * @param WP_REST_Request $request
     */
    public function rest_save_admin_options(WP_REST_Request $request) {
        return $this->rest_controller()->rest_save_admin_options($request);
    }

    /**
     * REST callback: POST /admin/accessibility
     *
     * Delegates to Typost_Rest_Controller::rest_save_accessibility_options().
     *
     * @since 2.3.0
     * @param WP_REST_Request $request
     */
    public function rest_save_accessibility_options(WP_REST_Request $request) {
        return $this->rest_controller()->rest_save_accessibility_options($request);
    }

    /**
     * REST callback: POST /admin/clear-cache
     *
     * Delegates to Typost_Rest_Controller::rest_clear_font_cache().
     *
     * @since 2.3.0
     */
    public function rest_clear_font_cache() {
        return $this->rest_controller()->rest_clear_font_cache();
    }

    /**
     * Get fonts from the WordPress Font Library (WP 6.5+).
     *
     * Returns an empty array on older WordPress versions.
     * Results are read-only — the WP Font Library manages its own CRUD.
     *
     * @since 2.0.0
     * @return array Normalized font entries with keys: post_id, name, font_family, slug.
     */
    public function get_wp_font_library_fonts() {
        return $this->font_library_bridge()->get_wp_font_library_fonts();
    }

    /**
     * Get WP Font Library fonts for display surfaces (admin list, pickers)
     *
     * Excludes families the plugin itself registered — those are already
     * represented by their uploaded font card / picker entry.
     *
     * @since 2.1.0
     * @return array Same shape as get_wp_font_library_fonts().
     */
    public function get_wp_font_library_fonts_for_display() {
        return $this->font_library_bridge()->get_wp_font_library_fonts_for_display();
    }

    /**
     * Get adopted WP Font Library fonts keyed by slug (for editor data)
     *
     * @since 2.1.0
     * @return array
     */
    public function get_adopted_wp_fonts_by_slug() {
        $by_slug = array();
        foreach ($this->font_sources()->get_adopted_wp_fonts() as $font) {
            if (isset($font['wp_slug'])) {
                $by_slug[$font['wp_slug']] = $font;
            }
        }
        return $by_slug;
    }

    /**
     * Get Library slugs of fonts the plugin itself registered (for editor
     * data — the picker skips these in the WP Font Library group because
     * they already appear as uploaded kit fonts)
     *
     * @since 2.1.0
     * @return array
     */
    public function get_plugin_registered_slugs() {
        $slugs = array();
        foreach ($this->get_custom_fonts() as $font) {
            if (!empty($font['wp_slug'])) {
                $slugs[] = $font['wp_slug'];
            }
        }
        return $slugs;
    }

    /**
     * Clear object cache (call after updating options)
     */
    private function clear_cache() {
        $this->presets_cache = null;
        $this->font_sources()->clear_runtime_cache();
        $this->font_library_bridge()->clear_snapshot_cache();

        // Clear all font CSS caches
        delete_transient('typost_combined_font_css');
        delete_transient('typost_admin_font_css_' . TYPOST_VERSION);
        delete_transient('typost_editor_font_css_' . TYPOST_VERSION);
        delete_transient('typost_block_font_css_' . TYPOST_VERSION);
        delete_transient('typost_css_variable_decls');

        // Clear per-page font caches (all cached variations)
        $this->clear_font_detection_cache();

        // Clear editor data cache for all users
        $this->invalidate_editor_data_cache();

        /**
         * Fires after all Typography Stylist caches are cleared.
         *
         * Allows extension plugins to clear their own caches when
         * the core plugin clears its caches.
         *
         * @since 2.0.0
         */
        do_action('typost_cache_clear');
    }

    /**
     * Clear every plugin cache, as the save routes do after a write.
     *
     * Public for code outside this class that writes plugin options, such
     * as import (#205): presets, options and Feature Visibility.
     *
     * @since 2.3.5
     */
    public function clear_caches() {
        $this->clear_cache();
    }

    /**
     * Clear the per-page font detection caches.
     *
     * Drops every cached "which fonts does this page use" answer (per-post
     * and archive `typost_used_fonts_*`, `typost_has_styled_*`) and the
     * per-page font CSS built from them. Public so modules whose data feeds
     * detection through `typost_content_font_ids` (paragraph styles) can
     * invalidate it when that data changes — a style that switches font
     * would otherwise keep serving the old @font-face for up to 12 hours.
     *
     * Under a persistent object cache (Redis, Memcached) the wildcard row
     * deletes cannot reach the transients, and the object cache cannot
     * delete keys by prefix. Every key that this clear exists for carries a
     * cache group generation there (core's `last_changed` pattern): the
     * detection keys that of `typost_font_detection`
     * (get_post_font_cache_key(), get_archive_font_cache_key(), #486), the
     * font CSS keys that of `typost_font_css` (get_font_css_cache_key()).
     * This clear deletes both generations, so the next request misses and
     * builds the answers again, and the other cached values of the site
     * stay (#505). Call it on data changes, not on every request.
     *
     * @since 2.3.0
     */
    public function clear_font_detection_cache() {
        // Direct database call is required here for bulk deletion of transients with wildcard patterns.
        // No caching needed as this is a delete operation.
        global $wpdb;
        // phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like('_transient_typost_font_css_') . '%'));
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like('_transient_timeout_typost_font_css_') . '%'));
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like('_transient_typost_has_styled_') . '%'));
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like('_transient_timeout_typost_has_styled_') . '%'));
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like('_transient_typost_used_fonts_') . '%'));
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like('_transient_timeout_typost_used_fonts_') . '%'));
        // phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching

        // The row deletes above do not reach a persistent object cache, where
        // get_transient() would keep answering from the cached copy. Deleting
        // the generations in the keys makes every cached copy unreachable
        // without a flush of the whole object cache (#505). Without a
        // persistent object cache the keys have no generation and the row
        // deletes are enough.
        if (wp_using_ext_object_cache()) {
            wp_cache_delete('last_changed', 'typost_font_detection');
            wp_cache_delete('last_changed', 'typost_font_css');
        }
    }

    /**
     * Cache key of a user's localized editor data (`typostData`).
     *
     * Without a persistent object cache the key is the name it had before
     * 2.4.0, `typost_editor_data_<user>`: there `last_changed` lives for one
     * request only, so a generation would miss on every editor load and
     * leave an orphan row each time. With one (Redis, Memcached), where the
     * object cache cannot delete keys by prefix, the key also carries the
     * generation of the `typost_editor_data` cache group after the user ID,
     * as the first 8 characters of its md5 (core's value holds a space,
     * which some object cache back ends refuse in a key).
     * invalidate_editor_data_cache() deletes that generation instead of
     * flushing the whole object cache (#505). The prefix stays first, so
     * the `typost_editor_data_%` row deletes still find the key.
     *
     * @since 2.4.0
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     *
     * @param int $user_id User ID.
     * @return string Transient name.
     */
    public function get_editor_data_cache_key($user_id) {
        $key = 'typost_editor_data_' . (int) $user_id;
        if (wp_using_ext_object_cache()) {
            $key .= '_' . substr(md5((string) wp_cache_get_last_changed('typost_editor_data')), 0, 8);
        }
        return $key;
    }

    /**
     * Invalidate editor data cache
     *
     * With a user ID, deletes that user's key of the current generation.
     * Without one, deletes the rows of every user and, under a persistent
     * object cache, the generation in the keys (get_editor_data_cache_key()),
     * so every user's next editor load builds the data again without a
     * flush of the whole object cache (#505).
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     *
     * @param int|null $user_id User ID, or null for every user.
     */
    public function invalidate_editor_data_cache($user_id = null) {
        if ($user_id) {
            $key = $this->get_editor_data_cache_key($user_id);
            delete_transient($key);
            wp_cache_delete($key, 'transient');
        } else {
            // Clear for all users
            // Direct database call is required for bulk deletion of user-specific transients.
            // No caching needed as this is a delete operation.
            global $wpdb;
            // phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
            $wpdb->query(
                $wpdb->prepare(
                    "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
                    $wpdb->esc_like('_transient_typost_editor_data_') . '%',
                    $wpdb->esc_like('_transient_timeout_typost_editor_data_') . '%'
                )
            );
            // phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching

            // The row deletes do not reach a persistent object cache, where
            // get_transient() would keep answering from the cached copy.
            // Deleting the generation in the keys makes every user's cached
            // copy unreachable without a flush of the whole object cache
            // (#505); without one the keys have no generation (review of
            // E-16).
            if (wp_using_ext_object_cache()) {
                wp_cache_delete('last_changed', 'typost_editor_data');
            }
        }
    }

    /**
     * Handle post save: clear per-post and archive font detection caches.
     *
     * Clears stale font detection transients when post content changes,
     * ensuring the frontend re-detects fonts on the next page load.
     *
     * A save of any status clears the post's own caches (#480): a draft,
     * pending or scheduled post kept the fonts of its first view for 12
     * hours. The archive caches (a wildcard delete, and under a persistent
     * object cache a new key generation, which also ages the per-post caches
     * of the pages that show the post) are cleared only for a published or
     * private post, because archives list no other status
     * (clear_font_caches_for_status()). Autosaves and revisions clear
     * nothing.
     * An autosave of a draft by its author updates the draft itself, but a
     * draft is seen only in Preview, which reads no per-post cache.
     *
     * A published or private save of a synced pattern also clears the
     * caches of the posts that use it (clear_synced_pattern_user_caches(),
     * #487).
     *
     * Only a post type whose content the frontend scan reads clears (#483):
     * a type with a frontend view (is_post_type_viewable(): posts, pages,
     * attachments, public custom post types) and synced patterns
     * (wp_block), which have no view but render in the posts that reference
     * them. Menu items, Font Library faces and families, global styles,
     * templates, template parts, navigation menus and other internal types
     * clear nothing: a menu save or a font family install saves one post per
     * item or face, and each published save ran a wildcard delete and an
     * object cache flush. A block theme reads the fonts of its templates and
     * template parts as they render, with no cache (#481).
     *
     * Posts can render content from elsewhere (a Query Loop, a template
     * part, a registered pattern), and a save of that content does not name
     * them (#506). Such a post checks its cached answer against the content
     * version (read_post_font_cache()), which these saves change: a
     * published or private save of a content type or a synced pattern
     * (clear_font_caches_for_status()), a change from publish or private to
     * another status (on_post_status_transition(): it leaves the lists that
     * showed it), and any save of a template part but an auto-draft. A
     * template part save changes only the version: it still clears no cache
     * and runs no wildcard delete.
     *
     * @since 1.1.9
     * @since 2.4.0 Clears the post's own caches for every status, and only
     *              for content post types. Changes the content version
     *              (#506).
     *
     * @param int          $post_id Post ID.
     * @param WP_Post|null $post    Post object. Its post type is read;
     *                              without one, get_post_type() is asked.
     * @param bool         $_update Whether this is an update to an existing post. Unused but required by the hook.
     */
    public function on_post_save($post_id, $post, $_update) {
        if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) {
            return;
        }

        if (wp_is_post_revision($post_id)) {
            return;
        }

        $post_type = (is_object($post) && isset($post->post_type)) ? $post->post_type : get_post_type($post_id);

        // A template part keeps no cache and clears none (#483), but it
        // renders in the posts that hold a template-part block (#506)
        if ('wp_template_part' === $post_type) {
            if ('auto-draft' !== get_post_status($post_id)) {
                $this->bump_content_version();
            }
            return;
        }

        if (!$this->is_font_cache_post_type($post_type)) {
            return;
        }

        $this->clear_font_caches_for_status($post_id, $post_type);
    }

    /**
     * Change the content version when a post leaves publish or private (#506)
     *
     * A post that is unpublished, made pending or scheduled, or trashed
     * leaves the Query Loops and Latest Posts lists that showed it, and
     * another post can take its place. save_post sees only the new status,
     * so on_post_save() cannot tell such a save from a save of a draft. A
     * synced pattern counts too: WordPress renders it only while it is
     * published. A change between two other statuses (draft to trash, for
     * example) changes nothing: no list showed the post. The delete that
     * empties the trash later changes nothing more (on_post_delete()).
     *
     * @since 2.4.0
     *
     * @param string       $new_status New post status.
     * @param string       $old_status Old post status.
     * @param WP_Post|null $post       Post object.
     */
    public function on_post_status_transition($new_status, $old_status, $post) {
        $listed = array('publish', 'private');
        if (!in_array($old_status, $listed, true) || in_array($new_status, $listed, true)) {
            return;
        }
        if (!is_object($post) || !isset($post->post_type) || !$this->is_font_cache_post_type($post->post_type)) {
            return;
        }
        $this->bump_content_version();
    }

    /**
     * Clear the font caches that a save or delete of this post changes
     *
     * A published or private post: its own two caches and the archive
     * caches (clear_post_content_caches()); for a synced pattern, also the
     * caches of the posts that use it (clear_synced_pattern_user_caches(),
     * #487); and a new content version, so the posts that show it from
     * elsewhere (a Query Loop, a template part) scan again (#506). Any other
     * status (draft, pending, future, auto-draft, trash): only its own two
     * caches (its own key and its key for content from elsewhere,
     * get_elsewhere_font_cache_key()), by exact key, because archives list
     * no other status (#480), and WordPress renders a synced pattern only
     * while it is published (a post that leaves publish or private also
     * changes the content version: on_post_status_transition()).
     *
     * @since 2.4.0
     *
     * @param int    $post_id   Post ID.
     * @param string $post_type Post type of the post.
     */
    private function clear_font_caches_for_status($post_id, $post_type) {
        // A render of this post's content earlier in the request is old now (#515)
        $this->forget_detection_renders();
        if (in_array(get_post_status($post_id), array('publish', 'private'), true)) {
            $this->clear_post_content_caches($post_id);
            if ('wp_block' === $post_type) {
                $this->clear_synced_pattern_user_caches($post_id);
            }
            // The posts that show this one from elsewhere (a Query Loop, a
            // template part that holds this pattern) scan again (#506)
            $this->bump_content_version();
            return;
        }

        // Exact keys: no wildcard delete, and safe under a persistent object
        // cache, where they are the keys of the current generation (#486).
        // The generation stays: no archive or other page lists this post.
        $post_id = absint($post_id);
        if ($post_id) {
            delete_transient($this->get_post_font_cache_key('typost_has_styled_', $post_id));
            delete_transient($this->get_elsewhere_font_cache_key('typost_has_styled_', $post_id));
            delete_transient($this->get_post_font_cache_key('typost_used_fonts_', $post_id));
            delete_transient($this->get_elsewhere_font_cache_key('typost_used_fonts_', $post_id));
        }
    }

    /**
     * Whether a save or delete of this post type clears the font caches (#483)
     *
     * True for a type with a frontend view (is_post_type_viewable()) and for
     * synced patterns (wp_block), whose content renders in the posts that
     * reference them. False for internal types and for anything that is not
     * a post type name (get_post_type() of a missing post is false).
     *
     * @since 2.4.0
     *
     * @param mixed $post_type Post type name.
     * @return bool
     */
    private function is_font_cache_post_type($post_type) {
        if (!is_string($post_type) || '' === $post_type) {
            return false;
        }
        return 'wp_block' === $post_type || is_post_type_viewable($post_type);
    }

    /**
     * Clear the per-post font caches of the posts that use a synced pattern (#487)
     *
     * The content scan renders synced patterns (core/block), so the fonts of
     * a pattern are in the typost_used_fonts_<ID> and typost_has_styled_<ID>
     * caches of each post that uses it, for 12 hours. A post saves only the
     * reference (<!-- wp:block {"ref":N} /-->), so a save of the pattern
     * changes no post, and the posts kept loading the old fonts. This
     * deletes the same two caches that a save of each of those posts
     * deletes. Without a persistent object cache, a post with no "ref":N in
     * its content keeps its caches.
     *
     * The posts are found by the saved reference: "ref":N followed by "}"
     * or ",", so pattern 12 does not match 123 or 1234. The match does not
     * read the block name, so a post where another block saves a "ref":N
     * attribute is cleared too and scans its content once more on its next
     * view: a wrong match costs one scan, a missed one leaves old fonts.
     * The block serializer writes the attributes with no spaces and the ID
     * as a number; a hand-written "ref": 12 or "ref":"12" is not found. A
     * pattern can be inside another pattern, and a post that uses the outer
     * pattern names only that one, so the search follows the references up
     * through other synced patterns. A visited set searches each pattern
     * once, so patterns that hold each other cannot loop, and the search
     * stops at the first level that finds no new pattern. The page render
     * (render_block_core_block()) has no depth limit, so the search has
     * only a cost ceiling of 20 levels, deeper than real sites nest
     * patterns. The search runs for an unsynced pattern too: core renders a
     * "ref" whatever the pattern's sync status, and the status can change
     * after posts reference the pattern.
     *
     * A post that shows the pattern through a template part or a registered
     * pattern does not name it and is not found here; the same save changes
     * the content version, which such a post checks (#506).
     *
     * A synced pattern has no view, so it keeps no cache of its own here.
     * Revisions are not searched. Posts of types without a frontend view
     * (is_font_cache_post_type()), for example templates and template parts,
     * are found but keep no per-post cache: a block theme reads their fonts
     * as they render (#481).
     *
     * Under a persistent object cache this searches nothing. The same save
     * runs clear_post_content_caches() first, which makes the per-post cache
     * of every post stale (#486), so every post scans again on its next view
     * and the search would find nothing left to clear.
     *
     * Cost: one SELECT of IDs and post types per level of nesting (one level
     * for a pattern that no other pattern holds). Each SELECT reads the
     * post_content column of the posts table with LIKE, as a search of the
     * site does. A first LIKE on '"ref":' leaves out the posts that hold no
     * reference, so a level with many patterns costs about as much as a level
     * with one. Then one DELETE for each 100 posts found.
     *
     * @since 2.4.0
     *
     * @param int $pattern_id ID of the saved or deleted wp_block post.
     * @return int[] IDs of the posts whose caches were deleted.
     */
    private function clear_synced_pattern_user_caches($pattern_id) {
        $pattern_id = absint($pattern_id);
        if (!$pattern_id) {
            return array();
        }

        // clear_post_content_caches() of the same save has already made every
        // per-post cache stale under a persistent object cache (#486)
        if (wp_using_ext_object_cache()) {
            return array();
        }

        global $wpdb;

        $visited = array($pattern_id => true);
        $frontier = array($pattern_id);
        $post_ids = array();
        $clears_type = array();

        // A cost ceiling only: the visited set ends every search, and real
        // sites stop after a level or two
        for ($level = 0; $level < 20 && !empty($frontier); $level++) {
            $likes = array();
            $args = array('revision', '%' . $wpdb->esc_like('"ref":') . '%');
            foreach ($frontier as $ref) {
                $likes[] = 'post_content LIKE %s OR post_content LIKE %s';
                $args[] = '%' . $wpdb->esc_like('"ref":' . $ref . '}') . '%';
                $args[] = '%' . $wpdb->esc_like('"ref":' . $ref . ',') . '%';
            }
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- one placeholder per LIKE, built above
            $rows = $wpdb->get_results($wpdb->prepare("SELECT ID, post_type FROM {$wpdb->posts} WHERE post_type <> %s AND post_content LIKE %s AND (" . implode(' OR ', $likes) . ')', ...$args));

            $frontier = array();
            foreach ((array) $rows as $row) {
                $id = isset($row->ID) ? absint($row->ID) : 0;
                $type = isset($row->post_type) ? (string) $row->post_type : '';
                if (!$id || '' === $type) {
                    continue;
                }
                if ('wp_block' === $type) {
                    if (!isset($visited[$id])) {
                        $visited[$id] = true;
                        $frontier[] = $id;
                    }
                    continue;
                }
                if (!isset($clears_type[$type])) {
                    $clears_type[$type] = $this->is_font_cache_post_type($type);
                }
                if ($clears_type[$type]) {
                    $post_ids[$id] = true;
                }
            }
        }

        $post_ids = array_keys($post_ids);
        if (empty($post_ids)) {
            return array();
        }

        $keys = array();
        foreach ($post_ids as $id) {
            $keys[] = 'typost_has_styled_' . $id;
            $keys[] = 'typost_used_fonts_' . $id;
        }

        // 100 posts per DELETE: two caches, each a value row and a timeout row
        foreach (array_chunk($keys, 200) as $chunk) {
            $names = array();
            foreach ($chunk as $key) {
                $names[] = '_transient_' . $key;
                $names[] = '_transient_timeout_' . $key;
            }
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- one placeholder per name, built here
            $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name IN (" . implode(', ', array_fill(0, count($names), '%s')) . ')', ...$names));
            // The row delete skips the per-request cache, which can still
            // hold a value that this request read
            foreach ($names as $name) {
                wp_cache_delete($name, 'options');
            }
        }

        return $post_ids;
    }

    /**
     * Handle post deletion: clear per-post and archive font detection caches.
     *
     * The same rules as on_post_save() (#483). Only a content post type
     * clears: deleting a menu deletes each of its items, and deleting a Font
     * Library family deletes each face, and each delete ran a full clear.
     * Only a published or private post clears the archive caches; any other
     * status clears only the post's own caches. WordPress deletes old
     * auto-drafts every day (wp_delete_auto_drafts()) and "Empty Trash"
     * deletes trashed posts one by one, and each of those deletes ran a
     * full clear. before_delete_post fires while the post still exists, so
     * get_post_type() and get_post_status() read it; a missing post clears
     * nothing.
     *
     * The content version (#506) changes for a published or private delete,
     * as for a save, and for the delete of a template part's post (the
     * theme's own file renders again). A trashed post's delete does not
     * change it: the save that trashed the post did.
     *
     * @since 1.1.9
     * @since 2.4.0 Only for content post types, and the archive caches only
     *              for a published or private post. Changes the content
     *              version (#506).
     *
     * @param int $post_id Post ID being deleted.
     */
    public function on_post_delete($post_id) {
        if (wp_is_post_revision($post_id)) {
            return;
        }

        $post_type = get_post_type($post_id);

        // Deleting a template part's post (clearing its customizations)
        // brings back the theme's file, which posts render (#506)
        if ('wp_template_part' === $post_type) {
            $this->bump_content_version();
            return;
        }

        if (!$this->is_font_cache_post_type($post_type)) {
            return;
        }

        $this->clear_font_caches_for_status($post_id, $post_type);
    }

    /**
     * deleted_post handler: roll back Font Library registration fields when a
     * plugin-registered wp_font_family post is deleted (e.g. via the
     * Appearance > Font Library UI). CSS emission falls back to the
     * plugin-managed path on the next request.
     *
     * @since 2.1.0
     * @param int          $post_id Deleted post ID
     * @param WP_Post|null $post    Deleted post object
     */
    public function on_wp_font_family_deleted($post_id, $post = null) {
        if ($this->font_library_bridge()->handle_deleted_post($post_id, $post)) {
            $this->clear_cache();
            return;
        }
        // Any other deleted family still leaves the picker list stale for an
        // hour (QA 2026-09 E-16): drop the localized editor data so the next
        // editor load rebuilds it.
        if ($post && isset($post->post_type) && 'wp_font_family' === $post->post_type) {
            $this->invalidate_editor_data_cache();
            return;
        }
        // A deleted face must leave the printed CSS the same way a saved one
        // enters it (PR #194 review)
        if ($post && isset($post->post_type) && 'wp_font_face' === $post->post_type) {
            $this->invalidate_font_face_css();
        }
    }

    /**
     * Drop the caches that hold adopted Library faces.
     *
     * Shared by the wp_font_face save and delete handlers. Deliberately cheap
     * (see on_wp_font_face_saved()): the three static CSS transients go by
     * name, and the per-page frontend keys rotate through a fresh face
     * version folded into get_font_css_cache_key().
     *
     * @since 2.3.0
     */
    private function invalidate_font_face_css() {
        delete_transient('typost_admin_font_css_' . TYPOST_VERSION);
        delete_transient('typost_editor_font_css_' . TYPOST_VERSION);
        delete_transient('typost_block_font_css_' . TYPOST_VERSION);
        // A UUID rather than a timestamp: two saves in the same instant
        // must not share a version (PR #194 review)
        update_option('typost_font_face_version', wp_generate_uuid4(), false);
        $this->font_library_bridge()->clear_snapshot_cache();
    }

    /**
     * save_post_wp_font_family handler: a family installed or edited in the
     * Font Library appears in the editor picker on the next load.
     *
     * The picker reads `wpFontLibraryFonts` from the per-user localized-data
     * transient (typost_editor_data_{user}, one hour), which nothing else
     * invalidated on a Library install (QA 2026-09 finding E-16).
     *
     * @since 2.3.0
     * @param int     $post_id Post ID
     * @param WP_Post $post    Post object
     * @param bool    $update  Whether this is an update
     */
    public function on_wp_font_family_saved($post_id, $post = null, $update = false) {
        if (wp_is_post_revision($post_id) || wp_is_post_autosave($post_id)) {
            return;
        }
        if ($post && isset($post->post_status) && 'auto-draft' === $post->post_status) {
            return;
        }
        $this->invalidate_editor_data_cache();
    }

    /**
     * save_post_wp_font_face handler: a face added to or changed on a Library
     * family reaches the plugin-printed @font-face CSS (adopted families that
     * WordPress does not print) on the next request.
     *
     * Face posts only feed the adopted-font CSS, so this is deliberately
     * cheap: WordPress saves every variant of an installed family as its own
     * wp_font_face post, and a full clear_cache() per face (wildcard row
     * deletes, and on a Redis/Memcached site a new generation for every
     * plugin cache; an object-cache flush before #505) would stampede the
     * site during one install (review of E-16). The three static CSS
     * transients are deleted by name (cache-safe), and the per-page frontend
     * CSS keys are rotated through the face version folded into
     * get_font_css_cache_key() whenever adopted faces are printed.
     *
     * @since 2.3.0
     * @param int     $post_id Post ID
     * @param WP_Post $post    Post object
     * @param bool    $update  Whether this is an update
     */
    public function on_wp_font_face_saved($post_id, $post = null, $update = false) {
        if (wp_is_post_revision($post_id) || wp_is_post_autosave($post_id)) {
            return;
        }
        if ($post && isset($post->post_status) && 'auto-draft' === $post->post_status) {
            return;
        }
        $this->invalidate_font_face_css();
    }

    /**
     * Clear font detection caches related to a specific post.
     *
     * Removes per-post transients for styled content detection and used fonts,
     * plus all archive page caches (which cannot be targeted by post ID because
     * they use MD5 hashes of serialized post ID arrays as cache keys).
     *
     * The archive caches go with a wildcard row delete. Under a persistent
     * object cache (Redis, Memcached) the transients are not in the options
     * table, so this also deletes the generation of the archive and per-post
     * keys (get_archive_font_cache_key(), get_post_font_cache_key()); it does
     * not flush the object cache (#484, #486). The generation also ages the
     * per-post keys of the pages that show this post in a Query Loop or a
     * synced pattern.
     *
     * Does NOT clear global font CSS caches (admin_font_css, editor_font_css,
     * block_font_css, css_variable_decls) because those only change when fonts
     * themselves are added/removed/modified. Does NOT clear font_css_* caches
     * because they are keyed by font combination -- when a post's used fonts
     * change, a new cache key is generated automatically.
     *
     * @since 1.1.9
     * @since 2.4.0 Deletes the font detection key generation in place of an
     *              object cache flush, and only under a persistent object
     *              cache.
     * @access private
     *
     * @param int $post_id Post ID whose caches should be cleared.
     */
    private function clear_post_content_caches($post_id) {
        $post_id = absint($post_id);
        if (!$post_id) {
            return;
        }

        // Clear per-post transients (exact key, no wildcard needed). Under a
        // persistent object cache the generation delete below also ages
        // them, and the per-post keys of every other page (#486).
        $has_styled_key = $this->get_post_font_cache_key('typost_has_styled_', $post_id);
        $used_fonts_key = $this->get_post_font_cache_key('typost_used_fonts_', $post_id);
        delete_transient($has_styled_key);
        delete_transient($used_fonts_key);
        wp_cache_delete($has_styled_key, 'transient');
        wp_cache_delete($used_fonts_key, 'transient');

        // Clear all archive page caches.
        // Archive cache keys use MD5(serialized post IDs), so we cannot target
        // specific archives containing this post. Wildcard delete is required.
        // Direct database call is required for bulk deletion of transients with wildcard patterns.
        // No caching needed as this is a delete operation.
        global $wpdb;
        // phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
        $wpdb->query(
            $wpdb->prepare(
                "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s",
                $wpdb->esc_like('_transient_typost_has_styled_archive_') . '%',
                $wpdb->esc_like('_transient_timeout_typost_has_styled_archive_') . '%',
                $wpdb->esc_like('_transient_typost_used_fonts_archive_') . '%',
                $wpdb->esc_like('_transient_timeout_typost_used_fonts_archive_') . '%'
            )
        );
        // phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching

        // The row delete does not reach a persistent object cache, where the
        // archive transients live, and the object cache cannot delete keys by
        // prefix. Deleting the generation in their keys
        // (get_archive_font_cache_key(), get_post_font_cache_key()) makes
        // every archive answer stale, and the per-post answer of every page,
        // which can show this post in a Query Loop or a synced pattern,
        // without a flush of the other cached values of the site (#486).
        // Without a persistent object cache the keys have no generation and
        // the row delete is enough for the archives (#484).
        if (wp_using_ext_object_cache()) {
            wp_cache_delete('last_changed', 'typost_font_detection');
        }
    }

    /**
     * Get upload directory for fonts
     */
    public function get_fonts_upload_dir() {
        $upload_dir = wp_upload_dir();
        $font_dir = $upload_dir['basedir'] . '/typography-stylist/fonts';
        $font_url = $upload_dir['baseurl'] . '/typography-stylist/fonts';

        return array(
            'path' => $font_dir,
            'url' => $font_url
        );
    }

    /**
     * Parse webfont kit CSS file
     */
    public function parse_webfont_kit($css_content) {
        $fonts = array();

        // Extract @font-face rules
        // Updated regex to properly handle multi-line @font-face with nested braces
        preg_match_all('/@font-face\s*\{((?:[^{}]+|\{[^{}]*\})*)\}/is', $css_content, $matches);

        foreach ($matches[1] as $font_face) {
            $font_data = array();

            // Extract font-family (handle both quoted and unquoted values)
            if (preg_match('/font-family:\s*["\']([^"\']+)["\']/i', $font_face, $family_match)) {
                // Quoted value (most common)
                $font_data['family'] = trim($family_match[1]);
            } elseif (preg_match('/font-family:\s*([^;\\s]+)/i', $font_face, $family_match)) {
                // Unquoted value (fallback)
                $font_data['family'] = trim($family_match[1]);
            }

            // Extract src URLs
            if (preg_match('/src:\s*([^;]+);/i', $font_face, $src_match)) {
                $font_data['src'] = trim($src_match[1]);
            }

            // Extract font-weight
            if (preg_match('/font-weight:\s*([^;]+);/i', $font_face, $weight_match)) {
                $font_data['weight'] = trim($weight_match[1]);
            } else {
                $font_data['weight'] = 'normal';
            }

            // Extract font-style
            if (preg_match('/font-style:\s*([^;]+);/i', $font_face, $style_match)) {
                $font_data['style'] = trim($style_match[1]);
            } else {
                $font_data['style'] = 'normal';
            }

            if (!empty($font_data['family'])) {
                $fonts[] = $font_data;
            }
        }

        return $fonts;
    }

    /**
     * One url() in font CSS; group 1 is its value (#549)
     *
     * A double- or single-quoted value can hold white space and ")", but no
     * backslash and no line break. The last branch reads an unquoted value
     * (and stray quotes) as the plugin always did.
     *
     * Twin: Typost_Font_Kit_Upload::CSS_URL_PATTERN, used when a kit is
     * uploaded. Change both in the same commit.
     *
     * Public, not private (#428): Typost_Font_Metadata::detect_entry_features()
     * and the Variable Fonts module's Typost_Font_Parser read the src values
     * of stored font faces with it, so no third copy exists.
     *
     * @since 2.4.0
     */
    const FONT_CSS_URL_PATTERN = '/url\s*\(\s*(?|"([^"\\\\\r\n\f]*)"|\'([^\'\\\\\r\n\f]*)\'|[\'"]?([^)\'"\s]+)[\'"]?)\s*\)/i';

    /**
     * Whether FONT_CSS_URL_PATTERN reads every "url(" in a piece of CSS (#549)
     *
     * Twin: Typost_Font_Kit_Upload::css_urls_are_readable().
     *
     * @since 2.4.0
     * @param string $css CSS text
     * @return bool False when a "url(" does not start a url() that the pattern reads
     */
    private static function font_css_urls_are_readable($css) {
        preg_match_all('/url\s*\(/i', $css, $opens, PREG_OFFSET_CAPTURE);
        preg_match_all(self::FONT_CSS_URL_PATTERN, $css, $urls, PREG_OFFSET_CAPTURE);

        $starts = array();
        foreach ($urls[0] as $url) {
            $starts[$url[1]] = true;
        }
        foreach ($opens[0] as $open) {
            if (!isset($starts[$open[1]])) {
                return false;
            }
        }
        return true;
    }

    /**
     * Sanitize CSS content to prevent XSS
     *
     * Font CSS never needs angle brackets: an @font-face rule that has one is
     * removed, and any other "<" or ">" is removed too. Kit CSS stored before
     * the upload refused such rules is printed the same way. An @font-face
     * rule with a url() that FONT_CSS_URL_PATTERN cannot read is removed, and
     * the pattern also reads quoted values with white space (#549).
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function sanitize_css_content($css) {
        if (is_string($css) && false !== strpbrk($css, '<>')) {
            $css = preg_replace_callback(
                '/@font-face\s*\{(?:[^{}]+|\{[^{}]*\})*\}/is',
                function ($matches) {
                    return false !== strpbrk($matches[0], '<>') ? '' : $matches[0];
                },
                $css
            );
            $css = str_replace(array('<', '>'), '', (string) $css);
        }
        if (is_string($css) && preg_match('/url\s*\(/i', $css)) {
            $css = (string) preg_replace_callback(
                '/@font-face\s*\{(?:[^{}]+|\{[^{}]*\})*\}/is',
                function ($matches) {
                    return self::font_css_urls_are_readable($matches[0]) ? $matches[0] : '';
                },
                $css
            );
        }

        // Remove dangerous CSS expressions
        $css = preg_replace('/expression\s*\(/i', '', $css);
        $css = preg_replace('/-moz-binding\s*:/i', '', $css);

        // Remove javascript: protocol
        $css = preg_replace('/javascript\s*:/i', '', $css);

        // Only allow @font-face rules, remove other @ rules
        $css = preg_replace('/@(?!font-face)[a-z-]+/i', '', $css);

        // Validate URL schemes in url() - only allow http, https, data for fonts
        $css = preg_replace_callback(
            self::FONT_CSS_URL_PATTERN,
            function($matches) {
                $url = $matches[1];
                // Allow relative URLs, http, https, data URIs for fonts
                if (preg_match('/^(https?:|data:font\/|data:application\/font|\/)/i', $url)) {
                    return $matches[0];
                }
                return ''; // Remove invalid URLs
            },
            $css
        );

        return $css;
    }

    /**
     * Sanitize custom fonts
     */
    public function sanitize_custom_fonts($fonts) {
        if (!is_array($fonts)) {
            return array();
        }

        $sanitized = array();
        foreach ($fonts as $font) {
            if (isset($font['id']) && isset($font['name'])) {
                // Sanitize CSS content
                $css_content = isset($font['css_content']) ? $font['css_content'] : '';
                $sanitized_css = $this->sanitize_css_content($css_content);

                $sanitized_font = array(
                    'id' => sanitize_key($font['id']),
                    'name' => sanitize_text_field($font['name']),
                    'font_id' => isset($font['font_id']) ? absint($font['font_id']) : 0,
                    'css_content' => $sanitized_css,
                    'font_faces' => isset($font['font_faces']) ? $this->sanitize_font_faces($font['font_faces']) : array(),
                    'uploaded_date' => isset($font['uploaded_date']) ? sanitize_text_field($font['uploaded_date']) : current_time('mysql'),
                    'fallbacks' => isset($font['fallbacks']) ? sanitize_text_field($font['fallbacks']) : '',
                    'load_on_all_pages' => isset($font['load_on_all_pages']) ? (bool) $font['load_on_all_pages'] : false
                );

                // Add path/url fields if they exist
                if (isset($font['upload_path'])) {
                    $sanitized_font['upload_path'] = sanitize_text_field($font['upload_path']);
                }
                if (isset($font['upload_url'])) {
                    $sanitized_font['upload_url'] = esc_url_raw($font['upload_url']);
                }
                if (isset($font['file_count'])) {
                    $sanitized_font['file_count'] = absint($font['file_count']);
                }

                // Kit grouping fields (present on all kit uploads)
                if (isset($font['kit_id'])) {
                    $sanitized_font['kit_id'] = sanitize_key($font['kit_id']);
                }
                if (isset($font['kit_name'])) {
                    $sanitized_font['kit_name'] = sanitize_text_field($font['kit_name']);
                }
                if (isset($font['available_weights']) && is_array($font['available_weights'])) {
                    $sanitized_font['available_weights'] = array_map('sanitize_text_field', $font['available_weights']);
                }

                // WP Font Library registration fields (@since 2.1.0)
                if (!empty($font['wp_slug'])) {
                    $sanitized_font['wp_slug'] = sanitize_title($font['wp_slug']);
                }
                if (!empty($font['wp_post_id'])) {
                    $sanitized_font['wp_post_id'] = absint($font['wp_post_id']);
                }
                if (!empty($font['wp_registered_date'])) {
                    $sanitized_font['wp_registered_date'] = sanitize_text_field($font['wp_registered_date']);
                }

                // Auto-generate font_id if missing
                if ($sanitized_font['font_id'] === 0) {
                    $sanitized_font['font_id'] = $this->generate_font_id();
                }

                $sanitized[] = $sanitized_font;
            }
        }

        return $sanitized;
    }

    /**
     * Sanitize font_faces array
     *
     * Ensures all fields in font face definitions are properly sanitized
     * to prevent XSS when displayed in admin interface.
     *
     * Weights outside the 100-900 hundreds are accepted (1-1000, for
     * variable fonts) only when the `typost_allow_variable_weights` option
     * is truthy. That option has NO admin UI and nothing in the plugin
     * writes it; it is kept, default false, so a site that set it directly
     * (wp-config, WP-CLI, a filter on `option_typost_allow_variable_weights`)
     * keeps its behavior. The Variable Fonts module handles variable weights
     * through its own axis definitions and does not depend on it.
     *
     * @param array $font_faces Array of font face definitions
     * @return array Sanitized font faces
     */
    private function sanitize_font_faces($font_faces) {
        if (!is_array($font_faces)) {
            return array();
        }

        $sanitized = array();
        foreach ($font_faces as $face) {
            if (!is_array($face)) {
                continue;
            }

            $sanitized_face = array();

            // Sanitize family name (most critical - could be rendered in UI)
            if (isset($face['family'])) {
                $sanitized_face['family'] = sanitize_text_field($face['family']);
            }

            // Sanitize weight
            if (isset($face['weight'])) {
                // Weight should be numeric (100-900 by default, 1-1000 for variable fonts) or keyword (normal, bold)
                $weight = sanitize_text_field($face['weight']);

                // Check if variable weights are enabled
                $allow_variable = get_option('typost_allow_variable_weights', false);

                // Validate it's a known weight value
                $valid_weights = array('normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900');

                if (!in_array($weight, $valid_weights, true)) {
                    // Try to coerce to number
                    $weight_num = absint($weight);

                    if ($allow_variable) {
                        // Variable fonts: accept any weight 1-1000
                        if ($weight_num >= 1 && $weight_num <= 1000) {
                            $sanitized_face['weight'] = (string) $weight_num;
                        } else {
                            $sanitized_face['weight'] = 'normal'; // Default fallback
                        }
                    } else {
                        // Standard fonts: only multiples of 100 between 100-900
                        if ($weight_num >= 100 && $weight_num <= 900 && $weight_num % 100 === 0) {
                            $sanitized_face['weight'] = (string) $weight_num;
                        } else {
                            $sanitized_face['weight'] = 'normal'; // Default fallback
                        }
                    }
                } else {
                    $sanitized_face['weight'] = $weight;
                }
            }

            // Sanitize style
            if (isset($face['style'])) {
                $style = sanitize_text_field($face['style']);
                // Style should be normal, italic, or oblique
                $valid_styles = array('normal', 'italic', 'oblique');
                if (!in_array($style, $valid_styles, true)) {
                    $sanitized_face['style'] = 'normal';
                } else {
                    $sanitized_face['style'] = $style;
                }
            }

            // Sanitize src (this is CSS, needs careful handling)
            if (isset($face['src'])) {
                // Use specialized sanitization for font src (preserves url(), format(), data URIs)
                $sanitized_face['src'] = $this->sanitize_font_src($face['src']);
            }

            $sanitized[] = $sanitized_face;
        }

        return $sanitized;
    }

    /**
     * REST endpoint: Get fonts
     *
     * Delegates to Typost_Rest_Controller::get_fonts_endpoint().
     */
    public function get_fonts_endpoint($request) {
        return $this->rest_controller()->get_fonts_endpoint($request);
    }

    /**
     * REST endpoint: Upload font kit
     *
     * Delegates to Typost_Rest_Controller::upload_font_endpoint().
     */
    public function upload_font_endpoint($request) {
        return $this->rest_controller()->upload_font_endpoint($request);
    }

    /**
     * REST endpoint: Delete font
     *
     * Delegates to Typost_Rest_Controller::delete_font_endpoint().
     */
    public function delete_font_endpoint($request) {
        return $this->rest_controller()->delete_font_endpoint($request);
    }

    /**
     * Process uploaded font kit ZIP file
     *
     * Delegates to Typost_Font_Kit_Upload::process_font_kit_zip().
     *
     * @param array  $uploaded_file The $_FILES-style upload array.
     * @param string $kit_name      User-provided kit name.
     * @return array|WP_Error Array of per-family font entries, or WP_Error.
     */
    public function process_font_kit_zip($uploaded_file, $kit_name) {
        return $this->font_kit_upload()->process_font_kit_zip($uploaded_file, $kit_name);
    }

    /**
     * Get non-fatal warnings from the most recent font kit upload
     *
     * Delegates to Typost_Font_Kit_Upload::get_font_kit_warnings().
     *
     * @since 2.1.0
     * @return string[] Translated warning messages (empty when none).
     */
    public function get_font_kit_warnings() {
        return $this->font_kit_upload()->get_font_kit_warnings();
    }

    /**
     * Convert absolute font URLs to relative URLs dynamically
     * Handles legacy fonts without needing migration
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function ensure_relative_font_urls($css_content) {
        return preg_replace_callback(
            self::FONT_CSS_URL_PATTERN,
            function($matches) {
                $url = $matches[1];

                // Skip data URIs
                if (strpos($url, 'data:') === 0) {
                    return $matches[0];
                }

                // Only process absolute URLs (http://, https://) and protocol-relative URLs (//)
                // Skip everything else (relative paths like /path/to/font.woff, ../fonts/file.woff, etc.)
                if (!preg_match('/^(https?:)?\/\//', $url)) {
                    return $matches[0];
                }

                // Convert absolute to relative (extract path only)
                $parsed = parse_url($url);

                // If parsing fails or no path, keep original
                if ($parsed === false || !isset($parsed['path'])) {
                    return $matches[0];
                }

                // Build path with sanitized query string and fragment if present
                $path = $parsed['path'];

                // Add query string if present and safe (validate against injection)
                if (isset($parsed['query']) && $parsed['query'] !== '') {
                    // Allow only safe URL query characters (alphanumeric, dash, underscore, percent, equals, ampersand, dot)
                    if (preg_match('/^[a-zA-Z0-9_\-=&%.]+$/', $parsed['query'])) {
                        $path .= '?' . $parsed['query'];
                    }
                }

                // Add fragment if present and safe (common in font URLs like #iefix)
                if (isset($parsed['fragment']) && $parsed['fragment'] !== '') {
                    // Allow alphanumeric, dash, underscore (covers #iefix, #svg-id, etc.)
                    if (preg_match('/^[a-zA-Z0-9_\-]+$/', $parsed['fragment'])) {
                        $path .= '#' . $parsed['fragment'];
                    }
                }

                // A double-quoted value can hold "'" (#549)
                $path = str_replace("'", '%27', $path);
                return "url('" . $path . "')";
            },
            $css_content
        );
    }

    /**
     * Rewrite relative URLs in CSS to absolute WordPress URLs
     *
     * Delegates to Typost_Font_Kit_Upload::rewrite_css_urls().
     */
    public function rewrite_css_urls($css_content, $base_url) {
        return $this->font_kit_upload()->rewrite_css_urls($css_content, $base_url);
    }

    /**
     * Secure upload directory
     */
    public function secure_upload_directory() {
        $upload_dir = wp_upload_dir();
        $font_dir = $upload_dir['basedir'] . '/typography-stylist/fonts';

        if (!file_exists($font_dir)) {
            wp_mkdir_p($font_dir);
        }

        // Add .htaccess to prevent PHP execution - Compatible with Apache 2.2 and 2.4+
        $htaccess_file = $font_dir . '/.htaccess';
        if (!file_exists($htaccess_file)) {
            $htaccess_content = $this->get_htaccess_content();

            // Initialize WP_Filesystem for secure file writing
            global $wp_filesystem;
            if (empty($wp_filesystem)) {
                require_once ABSPATH . 'wp-admin/includes/file.php';
                WP_Filesystem();
            }

            // Write .htaccess file using WP_Filesystem API
            $wp_filesystem->put_contents($htaccess_file, $htaccess_content, FS_CHMOD_FILE);
        }

        // Add index.php to prevent directory listing
        $index_file = $font_dir . '/index.php';
        if (!file_exists($index_file)) {
            @file_put_contents($index_file, '<?php // Silence is golden');
        }
    }

    /**
     * Get .htaccess content for font directory protection
     *
     * @return string .htaccess file content
     */
    private function get_htaccess_content() {
        $content = "# Prevent PHP execution\n";
        $content .= "# Apache 2.4+\n";
        $content .= "<IfModule mod_authz_core.c>\n";
        $content .= "    <FilesMatch \"\\.php$\">\n";
        $content .= "        Require all denied\n";
        $content .= "    </FilesMatch>\n";
        $content .= "</IfModule>\n";
        $content .= "# Apache 2.2\n";
        $content .= "<IfModule !mod_authz_core.c>\n";
        $content .= "    <FilesMatch \"\\.php$\">\n";
        $content .= "        Deny from all\n";
        $content .= "    </FilesMatch>\n";
        $content .= "</IfModule>\n";
        $content .= "# Prevent directory listing\n";
        $content .= "Options -Indexes\n";

        return $content;
    }

    /**
     * Get Adobe Fonts scripts
     */
    public function get_adobe_fonts() {
        return $this->font_sources()->get_adobe_fonts();
    }

    /**
     * Sanitize Adobe Fonts data
     */
    public function sanitize_adobe_fonts($fonts) {
        if (!is_array($fonts)) {
            return array();
        }

        $sanitized = array();
        foreach ($fonts as $font) {
            if (isset($font['id']) && isset($font['css_url'])) {
                $sanitized_font = array(
                    'id' => sanitize_key($font['id']),
                    'name' => isset($font['name']) ? sanitize_text_field($font['name']) : '',
                    'font_id' => isset($font['font_id']) ? absint($font['font_id']) : 0,
                    'css_url' => esc_url_raw($font['css_url'], array('https')),
                    'font_families' => isset($font['font_families']) && is_array($font['font_families'])
                        ? array_map('sanitize_text_field', $font['font_families'])
                        : array(),
                    'added_date' => isset($font['added_date']) ? sanitize_text_field($font['added_date']) : current_time('mysql'),
                    'fallbacks' => isset($font['fallbacks']) ? sanitize_text_field($font['fallbacks']) : '',
                    'load_on_all_pages' => isset($font['load_on_all_pages']) ? (bool) $font['load_on_all_pages'] : false
                );

                // Preserve key absence: entries without available_weights predate
                // weight detection and are candidates for the bulk detect action
                if (isset($font['available_weights']) && is_array($font['available_weights'])) {
                    $sanitized_font['available_weights'] = $this->sanitize_available_weights($font['available_weights']);
                }

                // Auto-generate font_id if missing
                if ($sanitized_font['font_id'] === 0) {
                    $sanitized_font['font_id'] = $this->generate_font_id();
                }

                // Only add if CSS URL is valid https
                if (!empty($sanitized_font['css_url']) && strpos($sanitized_font['css_url'], 'https://') === 0) {
                    $sanitized[] = $sanitized_font;
                }
            }
        }

        return $sanitized;
    }

    /**
     * Sanitize manual fonts
     */
    public function sanitize_manual_fonts($fonts) {
        if (!is_array($fonts)) {
            return array();
        }

        $sanitized = array();
        foreach ($fonts as $font) {
            if (isset($font['id']) && isset($font['font_family'])) {
                $sanitized_font = array(
                    'id' => sanitize_key($font['id']),
                    'name' => isset($font['name']) ? sanitize_text_field($font['name']) : '',
                    'font_id' => isset($font['font_id']) ? absint($font['font_id']) : 0,
                    'font_family' => sanitize_text_field($font['font_family']),
                    'fallbacks' => isset($font['fallbacks']) ? sanitize_text_field($font['fallbacks']) : '',
                    'added_date' => isset($font['added_date']) ? sanitize_text_field($font['added_date']) : current_time('mysql')
                );

                // Preserve user-saved weight selections (key absence preserved too)
                if (isset($font['available_weights']) && is_array($font['available_weights'])) {
                    $sanitized_font['available_weights'] = $this->sanitize_available_weights($font['available_weights']);
                }

                // Auto-generate font_id if missing
                if ($sanitized_font['font_id'] === 0) {
                    $sanitized_font['font_id'] = $this->generate_font_id();
                }

                // Only add if font_family is not empty
                if (!empty($sanitized_font['font_family'])) {
                    $sanitized[] = $sanitized_font;
                }
            }
        }

        return $sanitized;
    }

    /**
     * Parse Adobe Fonts embed code to extract CSS URL and kit ID
     *
     * Extracts the CSS URL and kit ID from Adobe Fonts (Typekit) embed code.
     * Supports both modern <link> tag format and legacy <script> tag format,
     * as well as direct URLs with or without HTML tags.
     *
     * @since 1.0.0
     *
     * @param string $embed_code The Adobe Fonts embed code (HTML or URL).
     * @return array|false Array with 'css_url' and 'kit_id' on success, false on failure.
     */
    public function parse_adobe_fonts_code($embed_code) {
        // Try modern <link> tag format first
        if (preg_match('/<link[^>]+href=["\']([^"\']+)["\'][^>]*>/i', $embed_code, $matches)) {
            $css_url = $matches[1];
        }
        // Try legacy <script> tag format
        else if (preg_match('/<script[^>]+src=["\']([^"\']+)["\'][^>]*>/i', $embed_code, $matches)) {
            $css_url = $matches[1];
        }
        // Try direct CSS URL without tags
        else if (preg_match('/https:\/\/use\.typekit\.net\/[a-z0-9]+\.css/i', $embed_code, $matches)) {
            $css_url = $matches[0];
        }
        // Try direct JS URL without tags (legacy)
        else if (preg_match('/https:\/\/use\.typekit\.net\/[a-z0-9]+\.js/i', $embed_code, $matches)) {
            $css_url = $matches[0];
        } else {
            return false;
        }

        // Validate it's an Adobe Fonts/Typekit URL and extract kit ID
        if (preg_match('/^https:\/\/use\.typekit\.net\/([a-z0-9]+)\.(css|js)$/i', $css_url, $kit_matches)) {
            $kit_id = $kit_matches[1];
            // Normalize to CSS URL format
            $css_url = 'https://use.typekit.net/' . $kit_id . '.css';
        } else {
            return false;
        }

        return array(
            'css_url' => $css_url,
            'kit_id' => $kit_id
        );
    }

    /**
     * REST endpoint: Bulk auto-detect available weights
     *
     * Delegates to Typost_Rest_Controller::bulk_detect_weights_endpoint().
     *
     * @since 2.1.2
     * @param WP_REST_Request $request The REST request object.
     * @return WP_REST_Response Summary: updated (weights narrowed), defaulted
     *                          (nothing narrowed — all weights kept), failed
     *                          (stylesheet unreachable).
     */
    public function bulk_detect_weights_endpoint($request) {
        return $this->rest_controller()->bulk_detect_weights_endpoint($request);
    }

    /**
     * REST endpoint: Read the OpenType features of an uploaded font (#428)
     *
     * Delegates to Typost_Rest_Controller::detect_font_features_endpoint().
     *
     * @since 2.4.0
     * @param WP_REST_Request $request The REST request object.
     * @return WP_REST_Response|WP_Error
     */
    public function detect_font_features_endpoint($request) {
        return $this->rest_controller()->detect_font_features_endpoint($request);
    }

    /**
     * REST endpoint: Get Adobe Fonts
     *
     * Delegates to Typost_Rest_Controller::get_adobe_fonts_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request The REST request object.
     * @return WP_REST_Response REST response containing array of Adobe Fonts projects.
     */
    public function get_adobe_fonts_endpoint($request) {
        return $this->rest_controller()->get_adobe_fonts_endpoint($request);
    }

    /**
     * REST endpoint: Add Adobe Font
     *
     * Delegates to Typost_Rest_Controller::add_adobe_font_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'embed_code', 'name', and 'font_families' params.
     * @return WP_REST_Response|WP_Error REST response with success status and font data, or error.
     */
    public function add_adobe_font_endpoint($request) {
        return $this->rest_controller()->add_adobe_font_endpoint($request);
    }

    /**
     * Build one Adobe Fonts entry (one family of a project)
     *
     * Shared by the add endpoint and import (#205), so both store the same
     * shape. Allocates a font ID.
     *
     * @since 2.3.5
     * @param string     $kit_id   Stored kit ID ("adobe-{project}").
     * @param string     $kit_name Project name for display.
     * @param string     $css_url  Normalized Typekit stylesheet URL.
     * @param string     $family   Family name.
     * @param array|null $weights  Available weights, null = all.
     * @return array
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function build_adobe_font_entry($kit_id, $kit_name, $css_url, $family, $weights = null) {
        $font_entry = array(
            'id' => sanitize_key($kit_id . '-' . sanitize_title($family)),
            'name' => sanitize_text_field($family), // Use family name as font name
            'font_id' => $this->generate_font_id(),
            'font_family' => sanitize_text_field($family), // Single family per entry
            'kit_id' => sanitize_key($kit_id),       // Link back to original kit
            'kit_name' => sanitize_text_field($kit_name), // For display/grouping
            'css_url' => $css_url,                   // Same CSS URL for all fonts in kit
            'added_date' => current_time('mysql')
        );

        if (is_array($weights)) {
            $font_entry['available_weights'] = $weights;
        }

        return $font_entry;
    }

    /**
     * Add one Adobe Fonts family from an import file (#205)
     *
     * The project's stylesheet URL comes from the file, checked against the
     * same Typekit URL rule as the add endpoint. A project already on this
     * site keeps its stored URL and name; the family is added to it.
     *
     * @since 2.3.5
     * @param array $descriptor Sanitized font descriptor (Typost_Export_Fonts::sanitize_descriptor()).
     * @return array|false The stored entry, or false when the URL is not a Typekit stylesheet.
     */
    public function add_adobe_font_entry($descriptor) {
        $parsed = $this->parse_adobe_fonts_code(isset($descriptor['cssUrl']) ? (string) $descriptor['cssUrl'] : '');
        if (!$parsed || empty($descriptor['family'])) {
            return false;
        }
        $kit_id = 'adobe-' . $parsed['kit_id'];
        $css_url = $parsed['css_url'];
        $kit_name = !empty($descriptor['kitName']) ? $descriptor['kitName'] : 'Adobe Fonts ' . $parsed['kit_id'];

        $fonts = $this->get_adobe_fonts();
        foreach ($fonts as $font) {
            if (isset($font['kit_id']) && $font['kit_id'] === $kit_id) {
                $css_url = isset($font['css_url']) ? $font['css_url'] : $css_url;
                $kit_name = isset($font['kit_name']) ? $font['kit_name'] : $kit_name;
                break;
            }
        }

        $weights = !empty($descriptor['availableWeights']) ? $this->sanitize_available_weights($descriptor['availableWeights']) : null;
        $entry = $this->build_adobe_font_entry($kit_id, $kit_name, $css_url, $descriptor['family'], $weights ? $weights : null);
        $fonts[] = $entry;
        update_option('typost_adobe_fonts', $fonts);
        $this->clear_cache();

        return $entry;
    }

    /**
     * REST endpoint: Delete Adobe Font
     *
     * Delegates to Typost_Rest_Controller::delete_adobe_font_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter.
     * @return WP_REST_Response|WP_Error REST response with success status, or error if not found.
     */
    public function delete_adobe_font_endpoint($request) {
        return $this->rest_controller()->delete_adobe_font_endpoint($request);
    }

    /**
     * REST endpoint: Update Adobe Font fallback
     *
     * Delegates to Typost_Rest_Controller::update_adobe_font_fallback_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter and 'fallbacks' in body.
     * @return WP_REST_Response|WP_Error REST response with updated font data, or error if not found.
     */
    public function update_adobe_font_fallback_endpoint($request) {
        return $this->rest_controller()->update_adobe_font_fallback_endpoint($request);
    }

    /**
     * REST endpoint: Update Adobe Font load on all pages setting
     *
     * Delegates to Typost_Rest_Controller::update_adobe_font_load_on_all_pages_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter and 'load_on_all_pages' in body.
     * @return WP_REST_Response|WP_Error REST response with updated font data, or error if not found.
     */
    public function update_adobe_font_load_on_all_pages_endpoint($request) {
        return $this->rest_controller()->update_adobe_font_load_on_all_pages_endpoint($request);
    }

    /**
     * REST endpoint: Update font fallback (uploaded fonts)
     *
     * Delegates to Typost_Rest_Controller::update_font_fallback_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter and 'fallbacks' in body.
     * @return WP_REST_Response|WP_Error REST response with updated font data, or error if not found.
     */
    public function update_font_fallback_endpoint($request) {
        return $this->rest_controller()->update_font_fallback_endpoint($request);
    }

    /**
     * REST endpoint: Update font load on all pages setting (uploaded fonts)
     *
     * Delegates to Typost_Rest_Controller::update_font_load_on_all_pages_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter and 'load_on_all_pages' in body.
     * @return WP_REST_Response|WP_Error REST response with updated font data, or error if not found.
     */
    public function update_font_load_on_all_pages_endpoint($request) {
        return $this->rest_controller()->update_font_load_on_all_pages_endpoint($request);
    }

    /**
     * REST endpoint: Register an uploaded font in the WP Font Library
     *
     * Delegates to Typost_Rest_Controller::register_font_in_library_endpoint().
     *
     * @since 2.1.0
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function register_font_in_library_endpoint($request) {
        return $this->rest_controller()->register_font_in_library_endpoint($request);
    }

    /**
     * REST endpoint: Remove an uploaded font from the WP Font Library
     *
     * Delegates to Typost_Rest_Controller::unregister_font_from_library_endpoint().
     *
     * @since 2.1.0
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function unregister_font_from_library_endpoint($request) {
        return $this->rest_controller()->unregister_font_from_library_endpoint($request);
    }

    /**
     * REST endpoint: Register all unregistered uploaded fonts in the Library
     *
     * Delegates to Typost_Rest_Controller::bulk_register_fonts_in_library_endpoint().
     *
     * @since 2.1.0
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function bulk_register_fonts_in_library_endpoint($request) {
        return $this->rest_controller()->bulk_register_fonts_in_library_endpoint($request);
    }

    /**
     * REST endpoint: Adopt a WP Font Library font for editor use
     *
     * Delegates to Typost_Rest_Controller::adopt_wp_font_endpoint().
     *
     * @since 2.1.0
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function adopt_wp_font_endpoint($request) {
        return $this->rest_controller()->adopt_wp_font_endpoint($request);
    }

    /**
     * REST endpoint: Dismiss the Font Library migration admin notice
     *
     * Delegates to Typost_Rest_Controller::dismiss_wp_library_notice_endpoint().
     *
     * @since 2.1.0
     * @return WP_REST_Response
     */
    public function dismiss_wp_library_notice_endpoint() {
        return $this->rest_controller()->dismiss_wp_library_notice_endpoint();
    }

    /**
     * REST endpoint: Get manual fonts
     *
     * Delegates to Typost_Rest_Controller::get_manual_fonts_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request The REST request object.
     * @return WP_REST_Response REST response containing array of manual fonts.
     */
    public function get_manual_fonts_endpoint($request) {
        return $this->rest_controller()->get_manual_fonts_endpoint($request);
    }

    /**
     * REST endpoint: Add manual font
     *
     * Delegates to Typost_Rest_Controller::add_manual_font_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'name', 'font_family', and optional 'fallbacks' params.
     * @return WP_REST_Response|WP_Error REST response with success status and font data, or error.
     */
    public function add_manual_font_endpoint($request) {
        return $this->rest_controller()->add_manual_font_endpoint($request);
    }

    /**
     * Store a manual font definition and allocate its font ID
     *
     * Shared by the add endpoint and import (#205).
     *
     * @since 2.3.5
     * @param string $name        Display name.
     * @param string $font_family CSS font-family name.
     * @param string $fallbacks   Fallback stack.
     * @return array The stored entry.
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function store_manual_font_entry($name, $font_family, $fallbacks) {
        // Generate unique ID
        $font_id = 'manual-' . sanitize_key(strtolower(str_replace(' ', '-', $name))) . '-' . time();

        $new_font = array(
            'id' => $font_id,
            'name' => sanitize_text_field($name),
            'font_id' => $this->generate_font_id(),
            'font_family' => sanitize_text_field($font_family),
            'fallbacks' => sanitize_text_field($fallbacks),
            'added_date' => current_time('mysql')
        );

        $fonts = $this->get_manual_fonts();
        $fonts[] = $new_font;
        update_option('typost_manual_fonts', $fonts);

        // Clear cache
        $this->clear_cache();

        return $new_font;
    }

    /**
     * Add a manual font definition from an import file (#205)
     *
     * @since 2.3.5
     * @param array $descriptor Sanitized font descriptor (Typost_Export_Fonts::sanitize_descriptor()).
     * @return array|false The stored entry, or false without a name and family.
     */
    public function add_manual_font_entry($descriptor) {
        $family = !empty($descriptor['fontFamily']) ? $descriptor['fontFamily'] : (isset($descriptor['family']) ? $descriptor['family'] : '');
        if (empty($descriptor['name']) || '' === $family) {
            return false;
        }
        return $this->store_manual_font_entry($descriptor['name'], $family, isset($descriptor['fallbacks']) ? $descriptor['fallbacks'] : '');
    }

    /**
     * REST endpoint: Delete manual font
     *
     * Delegates to Typost_Rest_Controller::delete_manual_font_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter.
     * @return WP_REST_Response|WP_Error REST response with success status, or error if not found.
     */
    public function delete_manual_font_endpoint($request) {
        return $this->rest_controller()->delete_manual_font_endpoint($request);
    }

    /**
     * REST endpoint: Update manual font
     *
     * Delegates to Typost_Rest_Controller::update_manual_font_endpoint().
     *
     * @since 1.0.0
     * @param WP_REST_Request $request REST request with 'id' parameter and 'font_family', 'fallbacks' in body.
     * @return WP_REST_Response|WP_Error REST response with updated font data, or error if not found.
     */
    public function update_manual_font_endpoint($request) {
        return $this->rest_controller()->update_manual_font_endpoint($request);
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
        $adobe_fonts = $this->get_adobe_fonts();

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
        $forced_font_ids = $this->get_forced_font_ids();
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
        if (!$is_editor && !empty($css_urls_to_load) && 'swap' === $this->get_adobe_fonts_loading()) {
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

        if (!empty($this->adobe_kit_handles_shown_first) && !has_filter('style_loader_tag', array($this, 'filter_adobe_kit_style_tag'))) {
            add_filter('style_loader_tag', array($this, 'filter_adobe_kit_style_tag'), 10, 2);
        }

        // Preconnect to the host of each kit this page loads (#433), in
        // both loading modes. Not in the editor (should_preload_fonts()).
        if (!$is_editor && !empty($css_urls_to_load) && $this->should_preload_fonts()) {
            foreach ($css_urls_to_load as $css_url) {
                $this->font_preload()->add_origin(esc_url($css_url, array('https')));
            }
        }
    }

    /**
     * How Adobe Fonts kits load on the frontend (#488).
     *
     * 'wait' (the default): every kit stylesheet blocks the first paint.
     * 'swap' ("Show text first"): a kit blocks only when the page uses one
     * of its fonts for text whose layout was measured with that font.
     *
     * @since 2.4.0
     * @return string 'wait' or 'swap'.
     */
    public function get_adobe_fonts_loading() {
        return Typost_Admin_Options::sanitize(Typost_Admin_Options::ADOBE_FONTS_LOADING, get_option('typost_adobe_fonts_loading', 'wait'));
    }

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
        if (preg_match_all(self::FONT_VARIABLE_PATTERN, $markup, $matches)) {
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
            if (preg_match_all(self::FONT_VARIABLE_PATTERN, $raw, $matches)) {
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
     * @since 2.3.1
     * @param string $content  Block content.
     * @param array  $visited  Pattern IDs already read (by reference), so a
     *                         pattern that references itself cannot loop.
     * @param int    $depth    Nesting depth (stops at 5).
     * @return string The patterns' content, newline-separated ('' if none).
     */
    private function get_synced_pattern_content($content, array &$visited, $depth = 0) {
        if ($depth > 5 || !is_string($content) || false === strpos($content, 'wp:block') || !function_exists('parse_blocks')) {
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
     * Collect the `ref` IDs of core/block (synced pattern) blocks.
     *
     * @since 2.3.1
     * @param array $blocks Parsed blocks.
     * @param array $refs   Positive pattern IDs (by reference).
     */
    private function collect_synced_pattern_refs($blocks, array &$refs) {
        foreach ((array) $blocks as $block) {
            if (isset($block['blockName']) && 'core/block' === $block['blockName'] && !empty($block['attrs']['ref'])) {
                $ref = absint($block['attrs']['ref']);
                if ($ref > 0) {
                    $refs[] = $ref;
                }
            }
            if (!empty($block['innerBlocks'])) {
                $this->collect_synced_pattern_refs($block['innerBlocks'], $refs);
            }
        }
    }

    /**
     * =========================================================================
     * FONT ID AND REPLACEMENT MANAGEMENT
     * =========================================================================
     */

    /**
     * REST API: Get all font replacements
     *
     * Delegates to Typost_Rest_Controller::get_font_replacements_endpoint().
     */
    public function get_font_replacements_endpoint($request) {
        return $this->rest_controller()->get_font_replacements_endpoint($request);
    }

    /**
     * REST API: Add font replacement
     *
     * Delegates to Typost_Rest_Controller::add_font_replacement_endpoint().
     */
    public function add_font_replacement_endpoint($request) {
        return $this->rest_controller()->add_font_replacement_endpoint($request);
    }

    /**
     * REST API: Update font replacement
     *
     * Delegates to Typost_Rest_Controller::update_font_replacement_endpoint().
     */
    public function update_font_replacement_endpoint($request) {
        return $this->rest_controller()->update_font_replacement_endpoint($request);
    }

    /**
     * REST API: Delete font replacement
     *
     * Delegates to Typost_Rest_Controller::delete_font_replacement_endpoint().
     */
    public function delete_font_replacement_endpoint($request) {
        return $this->rest_controller()->delete_font_replacement_endpoint($request);
    }

    /**
     * REST API: Get unassigned fonts
     *
     * Delegates to Typost_Rest_Controller::get_unassigned_fonts_endpoint().
     */
    public function get_unassigned_fonts_endpoint($request) {
        return $this->rest_controller()->get_unassigned_fonts_endpoint($request);
    }

    /**
     * Get font replacements data
     *
     * @return array Font replacement mappings and settings
     */
    private function get_font_replacements() {
        return $this->font_sources()->get_font_replacements();
    }

    /**
     * Generate next available font ID
     *
     * Uses simple sequential allocation starting from 1
     * All fonts (custom, adobe, manual) share the same ID sequence
     *
     * @return int Next available ID
     */
    private function generate_font_id() {
        return $this->font_sources()->generate_font_id();
    }

    /**
     * Get all font IDs currently in use
     *
     * @return array Array of all active font IDs
     */
    private function get_all_active_font_ids() {
        return $this->font_sources()->get_all_active_font_ids();
    }

    /**
     * Flatten replacement chain
     *
     * If A→B and B→C exist, this updates to A→C (removes intermediate mappings)
     * Prevents circular references
     *
     * @param array $mappings Current replacement mappings
     * @return array Flattened mappings
     */
    private function flatten_replacement_chain($mappings) {
        $flattened = array();
        $seen = array();

        foreach ($mappings as $deleted_id => $replacement_id) {
            // Detect circular references
            if (isset($seen[$deleted_id])) {
                continue; // Skip circular reference
            }

            $seen[$deleted_id] = true;
            $current = $replacement_id;
            $depth = 0;
            $max_depth = 10; // Safety limit

            // Follow the chain to the end
            while (isset($mappings[$current]) && $depth < $max_depth) {
                $current = $mappings[$current];
                $depth++;
            }

            // Store the final target
            $flattened[$deleted_id] = $current;
        }

        return $flattened;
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
     * Get font IDs that must always be loaded on the frontend
     *
     * Applies the typost_force_enqueue_font_ids filter, which lets themes and
     * extensions force @font-face and --font-N variable loading for fonts that
     * are referenced only from theme/extension CSS and are therefore invisible
     * to the post-content scan (e.g. a theme assigning fonts per color scheme).
     *
     * The result is memoized for the request because it feeds transient cache
     * keys — filter callbacks must return stable output within a request.
     *
     * @since 2.1.0
     * @return array Unique positive integer font IDs
     */
    public function get_forced_font_ids() {
        if (null === $this->forced_font_ids) {
            $ids = apply_filters('typost_force_enqueue_font_ids', array());
            if (!is_array($ids)) {
                $ids = array();
            }
            $ids = array_map('intval', $ids);
            $ids = array_filter($ids, function ($id) {
                return $id > 0;
            });
            $this->forced_font_ids = array_values(array_unique($ids));
        }
        return $this->forced_font_ids;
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
        return $this->font_sources()->resolve_used_font_replacements($used_font_ids);
    }

    /**
     * Add or update font replacement mapping
     *
     * @param int $deleted_id Font ID that was deleted
     * @param int $replacement_id Font ID to use as replacement
     * @param bool $global_load Whether to load this replacement globally
     * @return bool Success
     */
    public function add_font_replacement($deleted_id, $replacement_id, $global_load = false) {
        // Validate IDs are not 0
        if ((int) $deleted_id === 0 || (int) $replacement_id === 0) {
            return false;
        }

        $replacements = $this->get_font_replacements();

        // Add mapping
        $replacements['mappings'][$deleted_id] = $replacement_id;

        // Flatten chains
        $replacements['mappings'] = $this->flatten_replacement_chain($replacements['mappings']);

        // Update global load setting
        if ($global_load) {
            if (!in_array($deleted_id, $replacements['global_load'])) {
                $replacements['global_load'][] = $deleted_id;
            }
        } else {
            $replacements['global_load'] = array_diff($replacements['global_load'], array($deleted_id));
        }

        $this->font_sources()->save_font_replacements($replacements);
        $this->clear_cache();

        return true;
    }

    /**
     * Remove font replacement mapping
     *
     * @param int $deleted_id Font ID to remove mapping for
     * @return bool Success
     */
    public function remove_font_replacement($deleted_id) {
        $replacements = $this->get_font_replacements();

        unset($replacements['mappings'][$deleted_id]);
        $replacements['global_load'] = array_diff($replacements['global_load'], array($deleted_id));

        $this->font_sources()->save_font_replacements($replacements);
        $this->clear_cache();

        return true;
    }

    /**
     * Get unassigned font IDs
     *
     * Returns font IDs that are referenced in replacement mappings
     * but no longer exist as active fonts
     *
     * @return array Array of unassigned font IDs
     */
    public function get_unassigned_font_ids() {
        $replacements = $this->get_font_replacements();
        $active_ids = $this->get_all_active_font_ids();
        $unassigned = array();

        // Check both deleted IDs (keys) and replacement IDs (values) in mappings
        foreach ($replacements['mappings'] as $deleted_id => $replacement_id) {
            // Check if replacement target still exists as an active font
            if (!in_array($replacement_id, $active_ids)) {
                // Replacement ID no longer exists - this mapping is broken
                $unassigned[] = $deleted_id;
            }
        }

        return $unassigned;
    }

    /**
     * Get CSS variables string for all fonts, or for the fonts of one page
     *
     * Returns CSS string with :root { --font-ID: "Family Name", fallback; } declarations
     * Includes aliases for deleted fonts with replacements
     *
     * The editor callers (the typost-block-fonts handle of the editor canvas,
     * the REST fontVariablesCss field, admin_head) pass no list and get every
     * font. The frontend passes the fonts of the page (#474,
     * get_frontend_variable_font_ids()). A deleted font in the list prints
     * its alias line; the font it points to prints only when it is in the
     * list too.
     *
     * @since 2.4.0 The $font_ids parameter.
     * @param int[]|null $font_ids Font IDs to declare, or null for every font.
     * @return string CSS variables string ('' when no font is declared)
     */
    public function get_font_css_variables($font_ids = null) {
        // The transient holds one declaration per font for every font, so a
        // page selects its fonts after the read and all pages share one
        // cache entry. Before 2.4.0 the key typost_css_variables held the
        // joined string; the new key keeps the two shapes apart.
        $cache_key = 'typost_css_variable_decls';
        $cached_vars = get_transient($cache_key);

        if (is_array($cached_vars)) {
            return $this->join_font_css_declarations($cached_vars, $font_ids);
        }

        $css_vars = array();
        $replacements = $this->get_font_replacements();

        // Process custom fonts
        $custom_fonts = $this->get_custom_fonts();
        foreach ($custom_fonts as $font) {
            if (isset($font['font_id']) && !empty($font['font_faces'][0])) {
                // Use first face for main variable - sanitize for CSS context
                $family = $this->sanitize_css_value($font['font_faces'][0]['family']);
                $fallback = !empty($font['fallbacks']) ? ', ' . $this->sanitize_css_value($font['fallbacks']) : '';

                // Fonts registered in the WP Font Library alias to the
                // slug-based preset variable, with the literal family as the
                // var() fallback so contexts without preset variables (plain
                // admin pages) and stale registrations still render.
                //
                // The font's own fallbacks go AFTER the var(), not inside it.
                // WordPress always defines the preset variable, so a stack
                // inside var() never applied, and the wp_font_family post
                // gets the fallbacks only at registration
                // (build_font_family_post_content): a fallback added later in
                // the font's settings never reached the page.
                if ($this->font_library_bridge()->entry_has_live_registration($font)) {
                    $css_vars[] = sprintf(
                        '--font-%d: var(--wp--preset--font-family--%s, "%s")%s',
                        $font['font_id'],
                        sanitize_title($font['wp_slug']),
                        $family,
                        $fallback
                    );
                    continue;
                }

                $css_vars[] = sprintf('--font-%d: "%s"%s', $font['font_id'], $family, $fallback);
            }
        }

        // Process Adobe fonts
        $adobe_fonts = $this->get_adobe_fonts();
        foreach ($adobe_fonts as $font) {
            if (isset($font['font_id'])) {
                $family = '';

                // New structure: font_family (single string) - sanitize for CSS context
                if (!empty($font['font_family'])) {
                    $family = $this->sanitize_css_value($font['font_family']);
                }
                // Legacy structure: font_families (array, use first)
                elseif (!empty($font['font_families'][0])) {
                    $family = $this->sanitize_css_value($font['font_families'][0]);
                }

                if ($family) {
                    $fallback = !empty($font['fallbacks']) ? ', ' . $this->sanitize_css_value($font['fallbacks']) : '';
                    $css_vars[] = sprintf('--font-%d: "%s"%s', $font['font_id'], $family, $fallback);
                }
            }
        }

        // Process manual fonts
        $manual_fonts = $this->get_manual_fonts();
        foreach ($manual_fonts as $font) {
            if (isset($font['font_id']) && !empty($font['font_family'])) {
                $family_raw = $font['font_family'];

                // Check if font_family already contains commas (indicating fallbacks are included)
                // and whether there are separate fallbacks defined - sanitize for CSS context
                if (!empty($font['fallbacks'])) {
                    if (strpos($family_raw, ',') === false) {
                        // Separate fallbacks provided and font_family is a single family
                        $family = '"' . $this->sanitize_css_value($family_raw) . '", ' . $this->sanitize_css_value($font['fallbacks']);
                    } else {
                        // font_family already provides a stack; append additional fallbacks
                        $family = $this->sanitize_css_value($family_raw) . ', ' . $this->sanitize_css_value($font['fallbacks']);
                    }
                } else {
                    // No separate fallbacks defined; use font_family as provided
                    $family = $this->sanitize_css_value($family_raw);
                }

                $css_vars[] = sprintf('--font-%d: %s', $font['font_id'], $family);
            }
        }

        // Process adopted WP Font Library fonts: alias to the slug-based
        // preset variable with the literal family as fallback (covers plain
        // admin pages and fonts later removed from the Library)
        $adopted_fonts = $this->font_sources()->get_adopted_wp_fonts();
        foreach ($adopted_fonts as $font) {
            if (isset($font['font_id']) && !empty($font['wp_slug']) && !empty($font['font_family'])) {
                $family = $this->sanitize_css_value($font['font_family']);
                $css_vars[] = sprintf(
                    '--font-%d: var(--wp--preset--font-family--%s, %s)',
                    $font['font_id'],
                    sanitize_title($font['wp_slug']),
                    $family
                );
            }
        }

        // Add replacement aliases
        foreach ($replacements['mappings'] as $deleted_id => $replacement_id) {
            $css_vars[] = sprintf('--font-%d: var(--font-%d)', (int) $deleted_id, (int) $replacement_id);
        }

        // Cache for 24 hours (an empty list too: a site with no fonts reads
        // it like any other)
        set_transient($cache_key, $css_vars, DAY_IN_SECONDS);

        return $this->join_font_css_declarations($css_vars, $font_ids);
    }

    /**
     * Join --font-N declarations into the one :root block that
     * sanitize_output_css() accepts
     *
     * Every declaration starts with `--font-N:` (the sprintf formats in
     * get_font_css_variables()), so the font ID of each one is read from
     * that prefix. The order of the declarations does not change.
     *
     * @since 2.4.0
     * @param array      $css_vars Declarations, without the closing semicolon.
     * @param int[]|null $font_ids Font IDs to keep, or null to keep all.
     * @return string CSS, or '' when no declaration is left
     */
    private function join_font_css_declarations(array $css_vars, $font_ids = null) {
        $wanted = null;
        if (null !== $font_ids) {
            $wanted = array_flip(array_map('intval', (array) $font_ids));
        }

        $kept = array();
        foreach ($css_vars as $declaration) {
            if (!is_string($declaration)) {
                continue;
            }
            if (null === $wanted
                || (preg_match('/^--font-(\d+):/', $declaration, $matches) && isset($wanted[(int) $matches[1]]))) {
                $kept[] = $declaration;
            }
        }

        if (empty($kept)) {
            return '';
        }

        return ":root {\n    " . implode(";\n    ", $kept) . ";\n}";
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
            if ('swap' === $this->get_adobe_fonts_loading()) {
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
            $patterns = array('--font-' => self::FONT_VARIABLE_PATTERN, 'data-font-id' => '/data-font-id=["\'](\d+)["\']/');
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

        $ids = array_merge($ids, $this->get_forced_font_ids(), $this->get_rendered_block_font_ids());

        foreach (array($this->get_custom_fonts(), $this->get_adobe_fonts()) as $fonts) {
            foreach ((array) $fonts as $font) {
                if (!empty($font['load_on_all_pages']) && isset($font['font_id'])) {
                    $ids[] = (int) $font['font_id'];
                }
            }
        }

        $replacements = $this->get_font_replacements();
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

        $css = $this->get_font_css_variables($font_ids);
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

    /**
     * Sanitize CSS value for use in font-family and similar CSS properties
     *
     * Removes HTML tags, dangerous CSS characters, and potential injection vectors
     * while preserving valid font family syntax.
     *
     * @param string $value Raw CSS value
     * @return string Sanitized CSS value
     */
    private function sanitize_css_value($value) {
        // Remove any HTML tags
        $value = wp_strip_all_tags($value);

        // Remove dangerous CSS metacharacters that could break CSS syntax
        // Parentheses are removed for security (prevent CSS function injection like url(), calc(), expression())
        // Font names containing parentheses should be properly quoted per CSS specifications
        $value = str_replace(array('{', '}', ';', '<', '>', '(', ')', '[', ']', '\\'), '', $value);

        // Only allow letters, numbers, spaces, commas, hyphens, underscores, single quotes, and double quotes
        // Underscores and hyphens are valid in CSS font-family names per CSS spec
        // Periods are not allowed because: (1) they're invalid in unquoted CSS identifiers, and
        // (2) they often indicate file extensions (e.g., "Arial.ttf") which should not be in font-family names
        $value = preg_replace('/[^a-zA-Z0-9\s,\-_\'"]/', '', $value);

        // Return trimmed value (esc_attr removed - output is in <style> tag, not HTML attribute)
        // Multiple sanitization layers above prevent injection: wp_strip_all_tags, character filtering,
        // plus sanitize_output_css() and wp_kses() when output. HTML entities not decoded in CSS context.
        return trim($value);
    }

    /**
     * Sanitize font src value for @font-face declarations
     *
     * Font src values can contain url() functions with URLs, data URIs, format() specifications,
     * and local() references. This function validates the structure while preventing XSS.
     *
     * @param string $src_value Raw font src value (e.g., "url('font.woff2') format('woff2')")
     * @return string Sanitized src value or empty string if invalid
     */
    private function sanitize_font_src($src_value) {
        // Remove any HTML tags
        $src_value = wp_strip_all_tags($src_value);

        // Remove dangerous CSS that could break out of context
        $src_value = str_replace(array('{', '}', '<', '>'), '', $src_value);

        // Validate URLs within url() functions
        // Extract and validate each url() and keep the rest of the syntax
        $sanitized = preg_replace_callback(
            '/url\s*\(\s*[\'"]?([^\)\'"\s]+)[\'"]?\s*\)/i',
            function($matches) {
                $url = $matches[1];
                // Allow only safe protocols for fonts
                // - http/https for external fonts
                // - data: for embedded fonts (data:font/woff2;charset=utf-8;base64,...)
                // - Relative paths starting with / or ../
                if (preg_match('/^(https?:|data:(?:font\/|application\/(?:font-)?(?:woff2?|opentype|truetype))(?:[^,]*)[;,]|\.\.?\/)/i', $url)) {
                    // URL seems valid, return original match
                    return $matches[0];
                }
                // Invalid or potentially dangerous URL
                return '';
            },
            $src_value
        );

        // Remove any remaining script: or javascript: protocols that might have escaped
        $sanitized = preg_replace('/(?:javascript|script|vbscript|data:(?!font\/|application\/(?:font-)?(?:woff2?|opentype|truetype)))\s*:/i', '', $sanitized);

        // Validate format() and local() functions - they should only contain safe values
        $sanitized = preg_replace_callback(
            '/(format|local)\s*\(\s*[\'"]?([^\)\'"\s]+)[\'"]?\s*\)/i',
            function($matches) {
                $func = $matches[1];
                $value = $matches[2];
                // Allow only alphanumeric, hyphens, and underscores in format/local values
                if (preg_match('/^[a-zA-Z0-9_-]+$/', $value)) {
                    return $matches[0];
                }
                return '';
            },
            $sanitized
        );

        // Escape for safe output in style context
        return esc_attr(trim($sanitized));
    }

    /**
     * Sanitize fallback fonts for CSS use
     *
     * @param string $fallbacks Comma-separated fallback font list
     * @return string Sanitized fallback fonts
     */
    private function sanitize_fallback_fonts($fallbacks) {
        if (empty($fallbacks)) {
            return '';
        }

        // Remove HTML
        $fallbacks = sanitize_text_field($fallbacks);

        // Use CSS-specific sanitization
        return $this->sanitize_css_value($fallbacks);
    }

    /**
     * Sanitize available font weights
     *
     * Validates and filters an array of font weight values against the standard
     * CSS font-weight scale (100-900). Returns empty array if all 9 weights are
     * provided (meaning "all weights available").
     *
     * @since 2.0.0
     *
     * @param mixed $weights Input weights array.
     * @return array Sanitized array of weight strings, or empty array for "all weights".
     *
     * @internal Public only for the services split out of this class (#360).
     *           Not part of the extension API; it may change without notice.
     */
    public function sanitize_available_weights($weights) {
        if (!is_array($weights)) {
            return array();
        }

        $allowed = array('100', '200', '300', '400', '500', '600', '700', '800', '900');
        $sanitized = array_values(array_intersect(
            array_map('sanitize_text_field', $weights),
            $allowed
        ));

        // If all 9 weights selected, store empty array (= "all weights available")
        if (count($sanitized) === 9) {
            return array();
        }

        sort($sanitized);
        return $sanitized;
    }

    /**
     * Derive the available weights for a font from its parsed @font-face data
     *
     * Thin delegating wrapper — the logic lives in Typost_Font_Sources so the
     * Font Library bridge can share it at adoption time.
     *
     * @since 2.1.2
     *
     * @param array $font_faces Parsed font faces, each optionally carrying a 'weight' key.
     * @return array Sorted array of weight strings, or empty array for "all weights".
     */
    private function derive_available_weights_from_faces(array $font_faces) {
        return $this->font_sources()->derive_available_weights_from_faces($font_faces);
    }

    /**
     * Sanitize font replacements data
     *
     * @param array $input Input data
     * @return array Sanitized data
     */
    public function sanitize_font_replacements($input) {
        if (!is_array($input)) {
            return array(
                'mappings' => array(),
                'global_load' => array(),
                'next_id' => array(
                    'custom' => 10,
                    'adobe' => 20,
                    'manual' => 30
                )
            );
        }

        $sanitized = array(
            'mappings' => array(),
            'global_load' => array(),
            'next_id' => isset($input['next_id']) ? $input['next_id'] : array(
                'custom' => 10,
                'adobe' => 20,
                'manual' => 30
            )
        );

        // Sanitize mappings
        if (isset($input['mappings']) && is_array($input['mappings'])) {
            foreach ($input['mappings'] as $deleted_id => $replacement_id) {
                $sanitized['mappings'][(int) $deleted_id] = (int) $replacement_id;
            }
        }

        // Sanitize global_load
        if (isset($input['global_load']) && is_array($input['global_load'])) {
            foreach ($input['global_load'] as $id) {
                $sanitized['global_load'][] = (int) $id;
            }
        }

        return $sanitized;
    }





    /**
     * Render admin page
     *
     * Displays the plugin's settings page in the WordPress admin.
     * Includes presets, font management, and configuration options.
     *
     * @since 1.0.0
     *
     * @return void
     */
    public function render_admin_page() {
        // Verify user has permission
        if (!current_user_can('manage_options')) {
            wp_die(esc_html__('You do not have sufficient permissions to access this page.', 'typography-stylist'));
        }

        // Save settings (with proper sanitization)
        if (isset($_POST['typost_save_settings']) &&
            check_admin_referer('typost_settings_nonce') &&
            current_user_can('manage_options')) {

            // Use proper sanitization via registered settings
            if (isset($_POST['typost_presets'])) {
                $sanitized = $this->sanitize_presets(wp_unslash($_POST['typost_presets'])); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
                update_option('typost_presets', $sanitized);

                // Clear cache
                $this->clear_cache();

                echo '<div class="notice notice-success"><p>' .
                     esc_html__('Settings saved successfully.', 'typography-stylist') .
                     '</p></div>';
            }
        }

        // Handle manual cache clear (separate form with dedicated nonce)
        if (isset($_POST['typost_clear_cache']) &&
            check_admin_referer('typography_stylist_clear_cache_nonce') &&
            current_user_can('manage_options')) {

            $this->clear_cache();

            echo '<div class="notice notice-success"><p>' .
                 esc_html__('Font cache cleared successfully. Fonts will be re-detected on the next page load.', 'typography-stylist') .
                 '</p></div>';
        }

        // Save options settings
        if (isset($_POST['typost_save_options_settings']) &&
            check_admin_referer('typography_stylist_options_settings_nonce') &&
            current_user_can('manage_options')) {

            // A checkbox is in the POST only when checked. Values go through
            // Typost_Admin_Options::sanitize(), shared with REST and import.
            // typost_allow_variable_weights is deliberately NOT written here:
            // the Options tab renders no control for it, and a no-JS save must
            // not reset an option that has no checkbox (see sanitize_font_faces()).
            $checkboxes = array(
                'typost_show_clear_confirmation',
                'typost_archive_full_content_check',
                'typost_block_enter_line_break',
                'typost_new_font_sizes_px', // #248
                'typost_boldguard', // #466
                'typost_preload_fonts', // #433
            );
            // The Font Library checkbox is rendered only when the Library is available.
            if ($this->font_library_bridge()->is_available()) {
                $checkboxes[] = 'typost_auto_register_wp_fonts';
            }
            // Adobe Fonts loading (#488) is a pair of radio buttons, not a
            // checkbox: one of them is always in a full form POST. Without
            // it the form had no control, so the stored value stays.
            if (isset($_POST['typost_adobe_fonts_loading'])) {
                update_option('typost_adobe_fonts_loading', Typost_Admin_Options::sanitize('typost_adobe_fonts_loading', wp_unslash($_POST['typost_adobe_fonts_loading'])));
            }
            // Extension-registered checkbox options (see typost_admin_options_rows).
            // A full form POST always carries every rendered checkbox, so an
            // absent field genuinely means unchecked here.
            $checkboxes = array_merge($checkboxes, $this->get_extension_option_checkboxes());
            foreach ($checkboxes as $option_key) {
                update_option($option_key, Typost_Admin_Options::sanitize($option_key, isset($_POST[$option_key])));
            }

            // Save color scheme setting
            $color_scheme = isset($_POST['typost_admin_color_scheme'])
                ? sanitize_key(wp_unslash($_POST['typost_admin_color_scheme']))
                : 'default';
            update_option('typost_admin_color_scheme', $this->sanitize_color_scheme($color_scheme));

            // Clear cache for all users when options change
            // Archive content check changes require cache refresh to take effect
            $this->clear_cache();

            echo '<div class="notice notice-success"><p>' .
                 esc_html__('Options saved successfully.', 'typography-stylist') .
                 '</p></div>';
        }

        // Save accessibility settings
        if (isset($_POST['typost_save_accessibility_settings']) &&
            check_admin_referer('typography_stylist_accessibility_settings_nonce') &&
            current_user_can('manage_options')) {

            // Store checkbox values explicitly as '1' (enabled) or '0' (disabled)
            update_option('typost_disable_accessibility_warning', Typost_Admin_Options::sanitize('typost_disable_accessibility_warning', isset($_POST['typost_disable_accessibility_warning'])));

            // Clear cache when accessibility settings change
            $this->clear_cache();

            echo '<div class="notice notice-success"><p>' .
                 esc_html__('Accessibility settings saved successfully.', 'typography-stylist') .
                 '</p></div>';
        }

        // Prepare template data
        $template_data = array(
            'instance' => $this,
            'presets' => $this->get_presets(),
            'custom_fonts' => get_option('typost_custom_fonts', array()),
            'adobe_fonts' => $this->get_adobe_fonts(),
            'manual_fonts' => $this->get_manual_fonts(),
        );

        // Include template file and render (include_once: the admin refresh
        // REST endpoint loads the same file for its fragment renderers)
        include_once TYPOST_PLUGIN_DIR . 'includes/admin-page.php';
        typost_render_admin_template(
            $template_data['instance'],
            $template_data['presets'],
            $template_data['custom_fonts'],
            $template_data['adobe_fonts'],
            $template_data['manual_fonts']
        );
    }
}

/**
 * Initialize plugin
 *
 * Returns the singleton instance of the Typost plugin class.
 * Called on 'plugins_loaded' hook.
 *
 * @since 1.0.0
 *
 * @return Typost The plugin instance.
 */
function typost_init() {
    $instance = Typost::get_instance();

    // Load the bundled Glyphs Panel module (integrated into core in v2.0).
    // Guarded so a still-active standalone copy of the former extension wins
    // gracefully instead of triggering a fatal class redeclare.
    if ( ! class_exists( 'Typost_Glyphs_Panel' ) ) {
        require_once TYPOST_PLUGIN_DIR . 'glyphs-panel/glyphs-panel.php';
        Typost_Glyphs_Panel::get_instance();
    }

    // Load the Variable Fonts module (added in v2.1).
    // Same guard pattern: the final class must never fatally redeclare if
    // this file is reached twice.
    if ( ! class_exists( 'Typost_Variable_Fonts' ) ) {
        require_once TYPOST_PLUGIN_DIR . 'variable-fonts/variable-fonts.php';
        Typost_Variable_Fonts::get_instance();
    }

    // Load the Paragraph Styles module (integrated into core in v2.3).
    // Guarded so a still-active standalone copy of the former extension wins
    // gracefully instead of triggering a fatal class redeclare.
    if ( ! class_exists( 'Typost_Paragraph_Styles' ) ) {
        require_once TYPOST_PLUGIN_DIR . 'paragraph-styles/paragraph-styles.php';
        Typost_Paragraph_Styles::get_instance();
    }

    return $instance;
}

// Start plugin
add_action('plugins_loaded', 'typost_init');
