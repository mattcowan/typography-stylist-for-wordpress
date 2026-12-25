<?php
/**
 * Plugin Name: Typography Stylist
 * Plugin URI: https://wordpress.org/plugins/typography-stylist/
 * Description: Add advanced OpenType features (ligatures, stylistic sets, swashes) to headlines with inline text selection and live preview.
 * Version: 2.4.2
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
    define('TYPOST_VERSION', '2.4.2');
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
require_once __DIR__ . '/includes/class-typost-font-detection.php';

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
     * Core callbacks that the font scan's render takes off their hooks
     * (#531). The list and the code that uses it are in
     * Typost_Font_Detection (#378); this alias keeps the constant that this
     * class had since 2.4.0.
     *
     * @since 2.4.0
     * @internal Not part of the extension API; it may change without notice.
     */
    const DETECTION_PAGE_CSS_CALLBACKS = Typost_Font_Detection::DETECTION_PAGE_CSS_CALLBACKS;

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
     * Frontend font detection, its caches and the frontend font output
     * (#378, lazily instantiated)
     * @since 2.4.1
     * @var Typost_Font_Detection|null
     */
    private $font_detection = null;

    /**
     * Font IDs forced to load via the typost_force_enqueue_font_ids filter
     * (memoized per request)
     * @since 2.1.0
     */
    private $forced_font_ids = null;

    /**
     * Hook suffix of the Settings → Typography Stylist page (set in
     * add_admin_menu(), matched in maybe_enqueue_admin_assets()).
     * @since 2.3.1
     */
    private $admin_page_hook = '';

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
     * @since 2.4.1 Public, for the font detection service (#378).
     * @return Typost_Font_Preload
     *
     * @internal Public only for the services split out of this class (#378):
     *           Typost_Font_Detection adds the page's preloads and
     *           preconnects to the instance that init_hooks() hooked.
     *           Not part of the extension API; it may change without notice.
     */
    public function font_preload() {
        if (null === $this->font_preload) {
            $this->font_preload = new Typost_Font_Preload();
        }
        return $this->font_preload;
    }

    /**
     * Get the frontend font detection service (#378): the content scan, its
     * caches, and the frontend font output (the frontend stylesheet with its
     * @font-face rules, the Adobe Fonts kit links and the --font-N
     * variables)
     *
     * Private: the hooked methods on this class, which stay hooked here,
     * delegate to it.
     *
     * @since 2.4.1
     * @return Typost_Font_Detection
     */
    private function font_detection() {
        if (null === $this->font_detection) {
            $this->font_detection = new Typost_Font_Detection($this);
        }
        return $this->font_detection;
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

        // Give screen readers the links (#613) and the language marks (#612)
        // of the block, and the keyboard its links. Before the nested and
        // GREP styles (8 and 9) and before extensions (10), so it reads the
        // markup as save.js wrote it.
        add_filter('render_block', array($this, 'mark_up_screen_reader_copy'), 7, 2);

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
     *
     * Marks the one-time .htaccess check done only when the file is there
     * with the full rules (2.4.1), as maybe_create_htaccess() does. If the
     * write fails here, the check runs again on the next admin page.
     */
    public function activate_plugin() {
        if ($this->secure_upload_directory()) {
            update_option('typost_htaccess_verified', self::HTACCESS_CHECK_DONE, false);
        }
    }

    /**
     * The value of `typost_htaccess_verified` once the one-time check has
     * seen the file (2.4.1). Before 2.4.1 the flag was `true` also when the
     * folder did not exist yet, so a stored `true` (read back as '1') runs
     * the check once more.
     *
     * @since 2.4.1
     */
    const HTACCESS_CHECK_DONE = 2;

    /**
     * Ensure .htaccess exists for existing installations
     *
     * Uses a one-time flag to avoid unnecessary file system checks on every admin page load.
     * Adds the file to installations that were created before the plugin wrote it.
     * The flag is set only when the .htaccess exists with the full rules (2.4.1), so a site
     * whose fonts folder does not exist yet, or whose write failed, checks again on the next
     * admin page.
     * A flag stored before 2.4.1 counts as not done (HTACCESS_CHECK_DONE).
     */
    public function maybe_create_htaccess() {
        // Check if we've already verified .htaccess (one-time check)
        if (self::HTACCESS_CHECK_DONE === (int) get_option('typost_htaccess_verified', 0)) {
            return;
        }

        $upload_dir = wp_upload_dir();
        $font_dir = $upload_dir['basedir'] . '/typography-stylist/fonts';
        $htaccess_file = $font_dir . '/.htaccess';

        // If directory exists but .htaccess doesn't, create it
        if (is_dir($font_dir) && !file_exists($htaccess_file)) {
            $this->secure_upload_directory();
        }

        // Mark as verified only when the file is there with the full rules
        // (2.4.1): before the first upload there is no folder, and a write
        // can fail or stop part way. Until then the check runs again on the
        // next admin page, and each upload makes sure of the file too
        // (Typost_Font_Kit_Upload::process_font_kit_zip()).
        if ($this->htaccess_is_complete($htaccess_file)) {
            update_option('typost_htaccess_verified', self::HTACCESS_CHECK_DONE, false);
        }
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
        $this->font_detection()->forget_detection_renders();
    }

    /**
     * Detect fonts needed on archive pages (runs on template_redirect hook)
     *
     * Delegates to Typost_Font_Detection::detect_frontend_fonts().
     *
     * @since 1.1.9
     */
    public function detect_frontend_fonts() {
        return $this->font_detection()->detect_frontend_fonts();
    }

    /**
     * Enqueue frontend assets
     *
     * Delegates to Typost_Font_Detection::enqueue_frontend_assets().
     */
    public function enqueue_frontend_assets() {
        return $this->font_detection()->enqueue_frontend_assets();
    }

    /**
     * Optimized font enqueuing with caching - only loads fonts used on current page
     *
     * Delegates to Typost_Font_Detection::enqueue_custom_fonts_optimized().
     */
    public function enqueue_custom_fonts_optimized() {
        return $this->font_detection()->enqueue_custom_fonts_optimized();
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
        add_filter('block_type_metadata', array($this, 'filter_block_version'));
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
        remove_filter('block_type_metadata', array($this, 'filter_block_version'));
    }

    /**
     * Give the block's stylesheets the version of the plugin (#613).
     *
     * With no version in the metadata, core puts the version of WordPress in
     * the address of style.css, so a browser kept its old copy after an
     * update of the plugin. The markup of a link needs the new rules: with the
     * old ones, the focus is on a link that nothing shows. Not in block.json,
     * where a release would have one more version number to change.
     *
     * @since 2.5.0
     * @param array $metadata Block metadata read from block.json.
     * @return array Metadata, with the version for this plugin's block.
     */
    public function filter_block_version($metadata) {
        if (isset($metadata['name']) && 'typost/block' === $metadata['name']) {
            $metadata['version'] = TYPOST_VERSION;
        }
        return $metadata;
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
     * How many links of one block style.css can tell apart when it shows the
     * focus (#613). Link 11 has the number of link 1 again, so a block with
     * more links shows the focus on two links, never on none.
     *
     * style.css has one selector for each number; css-js-mirrors.test.js
     * compares the two.
     */
    const LINK_FOCUS_NUMBERS = 10;

    /**
     * The characters that the place of a link expects in a row of text, at
     * least (#613). A line that has fewer still is one row high.
     */
    const LINK_PLACE_ROW = 20;

    /**
     * Give the screen reader copy of a rendered Typography Stylist block the
     * links (#613) and the language marks (#612) of its text.
     *
     * save.js writes two copies of the text, and removes every tag from the
     * screen reader copy.
     *
     * Links: a link was plain text there, and the link in the styled copy was
     * a Tab stop inside aria-hidden="true": keyboard focus went to an element
     * that is not in the accessibility tree. This filter writes each link
     * into the screen reader copy, and takes the links of the styled copy out
     * of the Tab order (tabindex="-1"; a click still follows them). Both
     * copies of a link get the same data-typost-link number, and style.css
     * shows the focus of the hidden link on the styled one. The hidden link
     * also gets its place in the block, so the browser scrolls to the styled
     * one (add_link_places()).
     *
     * Language marks: text with core's Language format had its language in
     * the styled copy only, so screen readers read it in the language of the
     * page. This filter writes its lang and dir into the screen reader copy.
     *
     * At render time, like the block supports: saved markup does not change
     * (no deprecation), content already saved is covered, and the frontend
     * loads no script. kses before WordPress 7.1 also removes tabindex from
     * the content of a user without unfiltered_html.
     *
     * A block with no link and no language mark comes back byte for byte, and
     * so does a block that this filter already changed.
     *
     * @since 2.5.0
     * @param string $block_content The rendered block HTML.
     * @param array  $block         The parsed block.
     * @return string The HTML, with the links and the language marks in the
     *                screen reader copy.
     */
    public function mark_up_screen_reader_copy($block_content, $block) {
        if (!is_string($block_content) || !is_array($block)
            || !isset($block['blockName']) || 'typost/block' !== $block['blockName']
            || !preg_match('/<a\s|\slang\s*=/i', $block_content)) {
            return $block_content;
        }
        // The wrapper with the two copies that save.js writes. Any other form
        // is not this block's markup, so it is left alone.
        if (!preg_match('~^(\s*<div\b[^>]*>\s*<([a-z][a-z0-9]*)\b[^>]*>)(.*?)(</\2>\s*<\2\b[^>]*\saria-hidden="true"[^>]*>)(.*)(</\2>\s*</div>\s*)$~is', $block_content, $parts)) {
            return $block_content;
        }
        // save.js writes no tag in the screen reader copy, so a link there
        // comes from this filter
        if (preg_match('/<a\s/i', $parts[3])) {
            return $block_content;
        }
        $copies = self::build_text_copies($parts[5]);
        if (null === $copies) {
            return $block_content;
        }
        return $parts[1] . $copies['screen_reader'] . $parts[4] . $copies['styled'] . $parts[6];
    }

    /**
     * Elements with no end tag.
     */
    const VOID_ELEMENTS = array('area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr');

    /**
     * Build the content of both copies of a block that has links (#613) or
     * language marks (#612).
     *
     * The screen reader copy is the styled copy with its links, its language
     * marks and no other tag, and a space for each line break, as save.js
     * writes it. An image inside a link gives its alternative text, so a link
     * that holds only an image has a name. A language mark is an element with
     * a lang: it keeps its lang and dir only, and is a <bdo>, which core's
     * Language format writes, or a <span> for any other element. A link with a
     * lang is no mark: it keeps its lang with its other attributes.
     *
     * A fit-to-width block has no line breaks: each line is a typost-line
     * element, and a link or a mark that runs over two lines is in both. The
     * editor also writes a link or a mark in parts when a style or Bold starts
     * or ends inside it. The parts are one element in the screen reader copy (a
     * link is one Tab stop), and the parts of a link have the same number in
     * the styled copy. So two links to one address become one when nothing, or
     * only the start of a fit line, is between them: the styled copy is the
     * same.
     *
     * @since 2.5.0
     * @param string $styled The content of the styled copy.
     * @return array|null The content of both copies ('screen_reader',
     *                    'styled'), or null when there is no link and no
     *                    language mark.
     */
    private static function build_text_copies($styled) {
        // Text and tags in turn. A ">" inside a quoted attribute does not end
        // a tag.
        $parts = preg_split('~(<(?:[^<>"\']|"[^"]*"|\'[^\']*\')*>)~', $styled, -1, PREG_SPLIT_DELIM_CAPTURE);
        if (!is_array($parts)) {
            return null;
        }
        $text   = '';      // The screen reader copy
        $space  = '';      // The space before a new fit line, until $text needs it
        $lines  = 0;       // Fit lines
        $links  = 0;       // Links in the screen reader copy
        $marks  = 0;       // Language marks in the styled copy
        $number = array(); // The last link's number
        $open   = array(); // The open elements. 'end' is '' for one that the screen reader copy leaves out.
        $ended  = array(); // Length of $text where an element ended => its 'start'
        $lengths = array(0); // Characters in each line, <br> or fit
        $sizes   = array();  // The size of each fit line, with the key it has in $lengths
        $places  = array();  // For each link: the end of its start tag in $text, its line, the characters before it
        foreach ($parts as $i => $part) {
            // The name of a tag, with the "/" of an end tag. '' for text and
            // for a comment.
            $name = $i % 2 && preg_match('~^<(/?[a-z][a-z0-9-]*)~i', $part, $tag) ? strtolower($tag[1]) : '';
            $add  = $i % 2 ? '' : $part;
            if (0 === $i % 2) {
                $lengths[count($lengths) - 1] += mb_strlen(html_entity_decode($part, ENT_QUOTES, 'UTF-8'), 'UTF-8');
            } elseif ('br' === $name) {
                $add       = ' ';
                $lengths[] = 0;
            } elseif ('img' === $name && in_array('</a>', array_column($open, 'end'), true)) {
                $add = str_replace(array('<', '>'), array('&lt;', '&gt;'), (string) self::tag_attribute($part, 'alt'));
            }
            if ('' !== $add) {
                $text .= $space . $add;
                $space = '';
            }
            if ('' === $name || in_array($name, self::VOID_ELEMENTS, true)) {
                continue;
            }

            if ('/' === $name[0]) {
                // Ends every element up to the one with this name. With no
                // such element, the tag has no effect.
                $name = substr($name, 1);
                if (!in_array($name, array_column($open, 'name'), true)) {
                    continue;
                }
                do {
                    $element = array_pop($open);
                    if ('' !== $element['end']) {
                        $text .= $space . $element['end'];
                        $space = '';
                        $ended[strlen($text)] = $element['start'];
                    }
                } while ($name !== $element['name']);
                continue;
            }

            $start = '';
            $end   = '';
            // (An <a> with no href is an anchor, not a link or a Tab stop)
            $is_link  = 'a' === $name && null !== self::tag_attribute($part, 'href');
            $language = $is_link ? '' : self::language_attributes($part);
            if ($is_link) {
                $start = $part;
                $end   = '</a>';
            } elseif ('' !== $language) {
                $marks++;
                $mark  = 'bdo' === $name ? 'bdo' : 'span';
                $start = '<' . $mark . $language . '>';
                $end   = '</' . $mark . '>';
            } elseif (preg_match('~^<span\b.*\sclass="(?:[^"]*\s)?typost-line(?:\s[^"]*)?"~is', $part)) {
                if (++$lines > 1) {
                    $space    .= ' ';
                    $lengths[] = 0;
                }
                $sizes[count($lengths) - 1] = self::fit_line_size($part);
            }
            $open[] = array('name' => $name, 'start' => $start, 'end' => $end);
            if ('' === $end) {
                continue;
            }

            $length = strlen($text);
            if (isset($ended[$length]) && $start === $ended[$length]) {
                // The link or the mark just before, or of the line before, goes on
                $text = substr($text, 0, -strlen($end));
                unset($ended[$length]);
            } else {
                if ($is_link) {
                    $number = array('data-typost-link' => (string) ($links % self::LINK_FOCUS_NUMBERS + 1));
                    $start  = self::set_tag_attributes($part, array('style', 'tabindex'), $number);
                    $links++;
                    $places[] = array(strlen($text . $space . $start) - 1, count($lengths) - 1, end($lengths));
                }
                $text .= $space . $start;
                $space = '';
            }
            if ($is_link) {
                // An id can be on one element only, and a jump to it must not
                // put focus in the hidden copy
                $parts[$i] = self::set_tag_attributes($part, array('id'), array('tabindex' => '-1') + $number);
            }
        }
        if (0 === $links + $marks) {
            return null;
        }
        return array(
            'screen_reader' => self::add_link_places($text, $places, $lengths, $sizes) . implode('', array_reverse(array_column($open, 'end'))),
            'styled'        => implode('', $parts),
        );
    }

    /**
     * Give each link of the screen reader copy its place in the block (#613).
     *
     * That copy is one row of text at the top of the block, so a browser that
     * scrolls to the focused link shows the top of the block. The visible link
     * can be far below that. style.css moves the hidden link down to its
     * place, in percent of the height of the block. PHP does not know where
     * the text wraps, so the place is an estimate, and style.css also scrolls
     * to the area around it.
     *
     * The height of a line is its number of characters, and at least one row.
     * A link starts anywhere in its row, so half a row is taken off. A
     * fit-to-width line has its size in its own style. One with no size there
     * fills the width, so a line with half the characters is two times as
     * high (2000 / characters: a character is about half as wide as it is
     * high, and the block is 1000px wide in fit_line_size()).
     *
     * @since 2.5.0
     * @param string $text    The screen reader copy.
     * @param array  $places  For each link in $text: the offset of the ">" of
     *                        its start tag, the index of its line, and the
     *                        characters before it in that line.
     * @param int[]  $lengths The characters in each line.
     * @param array  $sizes   The size of each fit-to-width line, or 0. Empty for
     *                        a block with no such lines.
     * @return string The copy, with --typost-link-place on each link.
     */
    private static function add_link_places($text, $places, $lengths, $sizes) {
        $heights = array();
        foreach ($lengths as $line => $length) {
            if (!$sizes) {
                $heights[] = max($length, self::LINK_PLACE_ROW);
            } else {
                $heights[] = !empty($sizes[$line]) ? $sizes[$line] : 2000 / ($length ? $length : self::LINK_PLACE_ROW);
            }
        }
        // The last one first, so that the other offsets stay correct
        foreach (array_reverse($places) as $place) {
            list($offset, $line, $before) = $place;
            $top  = array_sum(array_slice($heights, 0, $line)) + ($sizes ? 0 : max(0, $before - self::LINK_PLACE_ROW / 2));
            $text = substr_replace($text, ' style="--typost-link-place:' . (int) round(100 * $top / array_sum($heights)) . '"', $offset, 0);
        }
        return $text;
    }

    /**
     * The font size of a fit-to-width line in a block that is 1000px wide
     * (#613).
     *
     * buildFitFontSize() in utils.js writes the size: a ratio of the width,
     * and the "Maximum font size", in px or rem, as the last value of
     * min(). With that limit, a line of one letter can be as high as a line
     * of 20. The width of the page is not known here. 1000px is near that of
     * most content, and the limit has an effect on a wide block only.
     *
     * @since 2.5.0
     * @param string $tag The start tag of the line.
     * @return float The size in px, or 0 when the tag has no such size.
     */
    private static function fit_line_size($tag) {
        if (!preg_match('~font-size\s*:\s*(?:min\(\s*)?calc\(\s*(\d*\.?\d+)\s*\*[^;"]*~i', $tag, $size)) {
            return 0.0;
        }
        $px = 1000 * (float) $size[1];
        if (preg_match('~,\s*(\d*\.?\d+)(px|rem)\s*\)~i', $size[0], $limit)) {
            $px = min($px, (float) $limit[1] * ('rem' === strtolower($limit[2]) ? 16 : 1));
        }
        return $px;
    }

    /**
     * Matches one attribute of a start tag: its name, and its value with the
     * quotes. Read from the start of the tag, so text inside a quoted value
     * is never taken for an attribute.
     */
    const TAG_ATTRIBUTE_PATTERN = '~\s+([^\s=>"\'/]+)(?:\s*=\s*("[^"]*"|\'[^\']*\'|[^\s"\'>]+))?~';

    /**
     * The value of an attribute of a start tag, as it is written there.
     *
     * @since 2.5.0
     * @param string $tag  A start tag.
     * @param string $name The attribute, in lower case.
     * @return string|null The raw value (entities not decoded), '' for an
     *                     attribute with no value, or null when the tag does
     *                     not have it.
     */
    private static function tag_attribute($tag, $name) {
        preg_match_all(self::TAG_ATTRIBUTE_PATTERN, $tag, $attributes, PREG_SET_ORDER);
        foreach ($attributes as $attribute) {
            if (strtolower($attribute[1]) === $name) {
                $value = isset($attribute[2]) ? $attribute[2] : '';
                return '' !== $value && false !== strpos('"\'', $value[0]) ? substr($value, 1, -1) : $value;
            }
        }
        return null;
    }

    /**
     * The lang and dir of a start tag.
     *
     * Always lang first, because build_text_copies() compares the result to
     * join the parts of one marked word. The editor writes lang first and
     * kses writes dir first; markup written by hand can have both.
     *
     * Each value keeps its own quotes, so a value in single quotes that holds
     * a double quote stays one value.
     *
     * @since 2.5.0
     * @param string $tag A start tag.
     * @return string The attributes with a space before each, or '' when the
     *                tag has no lang.
     */
    private static function language_attributes($tag) {
        preg_match_all(self::TAG_ATTRIBUTE_PATTERN, $tag, $attributes, PREG_SET_ORDER);
        $kept = array();
        foreach ($attributes as $attribute) {
            $name = strtolower($attribute[1]);
            // The first one counts when a tag has an attribute two times
            if (!isset($kept[$name])) {
                $kept[$name] = ' ' . $name . (isset($attribute[2]) ? '=' . $attribute[2] : '');
            }
        }
        if (!isset($kept['lang'])) {
            return '';
        }
        return $kept['lang'] . (isset($kept['dir']) ? $kept['dir'] : '');
    }

    /**
     * Remove attributes from a start tag, and add attributes at its end.
     *
     * An attribute to add replaces the one the tag has. Every other attribute
     * stays as it is written.
     *
     * @since 2.5.0
     * @param string   $tag    A start tag.
     * @param string[] $remove Names to remove, in lower case.
     * @param string[] $add    Name => value, both safe to write as they are.
     * @return string The tag.
     */
    private static function set_tag_attributes($tag, $remove, $add) {
        $remove = array_merge($remove, array_keys($add));
        $tag    = preg_replace_callback(self::TAG_ATTRIBUTE_PATTERN, function ($attribute) use ($remove) {
            return in_array(strtolower($attribute[1]), $remove, true) ? '' : $attribute[0];
        }, $tag);
        foreach ($add as $name => $value) {
            $tag = preg_replace('~\s*>$~', ' ' . $name . '="' . $value . '">', $tag);
        }
        return $tag;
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
     * It also empties the per-request memos of the detection service
     * (forget_detection_renders()), so a scan later in the same request
     * does not reuse font references from before the change.
     *
     * @since 2.3.0
     * @since 2.4.1 Also empties the per-request detection memos.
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

        // The font references of a list page that stores no list answer are
        // kept for the request, with the IDs that extensions add. Empty them
        // with the renders, so a scan later in this request reads the
        // changed data.
        $this->font_detection()->forget_detection_renders();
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
        $this->font_detection()->forget_detection_renders();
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
            delete_transient($this->font_detection()->get_post_font_cache_key('typost_has_styled_', $post_id));
            delete_transient($this->font_detection()->get_elsewhere_font_cache_key('typost_has_styled_', $post_id));
            delete_transient($this->font_detection()->get_post_font_cache_key('typost_used_fonts_', $post_id));
            delete_transient($this->font_detection()->get_elsewhere_font_cache_key('typost_used_fonts_', $post_id));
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
        $has_styled_key = $this->font_detection()->get_post_font_cache_key('typost_has_styled_', $post_id);
        $used_fonts_key = $this->font_detection()->get_post_font_cache_key('typost_used_fonts_', $post_id);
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
     *
     * Makes the fonts folder and writes its .htaccess and index.php when
     * they are missing.
     *
     * @since 2.4.1 Returns whether the .htaccess file is there afterward,
     *              with the full rules (htaccess_is_complete()). A font kit
     *              upload stops when it is not.
     *
     * @return bool True when the fonts folder has its .htaccess file with
     *              the full rules and no write of it failed in this call.
     */
    public function secure_upload_directory() {
        $upload_dir = wp_upload_dir();
        $font_dir = $upload_dir['basedir'] . '/typography-stylist/fonts';

        if (!file_exists($font_dir)) {
            wp_mkdir_p($font_dir);
        }

        // Add .htaccess to prevent PHP execution - Compatible with Apache 2.2 and 2.4+
        $htaccess_file = $font_dir . '/.htaccess';
        $write_failed = false;
        if (!file_exists($htaccess_file)) {
            $htaccess_content = $this->get_htaccess_content();

            // Initialize WP_Filesystem for secure file writing. When it
            // fails (no credentials for an FTP method), WP_Filesystem()
            // still sets the global, with errors, and returns false before
            // it defines FS_CHMOD_FILE: write nothing then.
            global $wp_filesystem;
            $filesystem_ready = !empty($wp_filesystem)
                && !(isset($wp_filesystem->errors) && is_wp_error($wp_filesystem->errors) && $wp_filesystem->errors->has_errors());
            if (!$filesystem_ready) {
                require_once ABSPATH . 'wp-admin/includes/file.php';
                $filesystem_ready = (bool) WP_Filesystem();
            }

            // Write .htaccess file using WP_Filesystem API. A short write
            // returns false but leaves a partial file: remove it, and report
            // false for this call even if the removal fails.
            if ($filesystem_ready && defined('FS_CHMOD_FILE')
                && !$wp_filesystem->put_contents($htaccess_file, $htaccess_content, FS_CHMOD_FILE)) {
                $write_failed = true;
                wp_delete_file($htaccess_file);
            }
        }

        // Add index.php to prevent directory listing
        $index_file = $font_dir . '/index.php';
        if (!file_exists($index_file)) {
            @file_put_contents($index_file, '<?php // Silence is golden');
        }

        return !$write_failed && $this->htaccess_is_complete($htaccess_file);
    }

    /**
     * Whether the fonts folder's .htaccess file holds the full rules that
     * secure_upload_directory() writes
     *
     * A short write leaves only the start of the rules, which fails this
     * check. Lines that a site adds before or after the rules are kept.
     * The rules have not changed since the plugin started to write the
     * file, so every file the plugin wrote passes.
     *
     * @since 2.4.1
     *
     * @param string $htaccess_file Path of the .htaccess file.
     * @return bool True when the file is there and holds the rules.
     */
    private function htaccess_is_complete($htaccess_file) {
        if (!is_file($htaccess_file)) {
            return false;
        }
        $contents = file_get_contents($htaccess_file);
        if (!is_string($contents)) {
            return false;
        }
        return false !== strpos(str_replace("\r\n", "\n", $contents), $this->get_htaccess_content());
    }

    /**
     * Get .htaccess content for font directory protection
     *
     * Do not change this text without a migration: htaccess_is_complete()
     * looks for it as written here, so a file written with older rules
     * would fail, font kit uploads would stop, and the admin check would
     * never be marked done. To change the rules, accept every earlier text
     * in htaccess_is_complete(), or rewrite the file on upgrade.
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
     * Delegates to Typost_Font_Detection::enqueue_adobe_fonts().
     *
     * @since 1.0.0
     *
     * @return void
     */
    public function enqueue_adobe_fonts() {
        return $this->font_detection()->enqueue_adobe_fonts();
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
     * Load a "Show text first" kit stylesheet without blocking the first
     * paint (#488).
     *
     * Hooked to style_loader_tag only on a request that has such a kit
     * (Typost_Font_Detection::enqueue_adobe_fonts() adds this method).
     * Delegates to Typost_Font_Detection::filter_adobe_kit_style_tag().
     *
     * @since 2.4.0
     * @param string $tag    The link tag.
     * @param string $handle The style handle.
     * @return string
     */
    public function filter_adobe_kit_style_tag($tag, $handle) {
        return $this->font_detection()->filter_adobe_kit_style_tag($tag, $handle);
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
     * Hooked to render_block. Delegates to
     * Typost_Font_Detection::collect_rendered_block_font_ids().
     *
     * @since 2.4.0
     * @param string $block_content The rendered block HTML.
     * @param array  $block         The parsed block.
     * @return string The HTML, unchanged.
     */
    public function collect_rendered_block_font_ids($block_content, $block) {
        return $this->font_detection()->collect_rendered_block_font_ids($block_content, $block);
    }

    /**
     * Start collect_rendered_block_font_ids() when a block theme's template
     * loads (#481)
     *
     * Hooked late to template_include. Delegates to
     * Typost_Font_Detection::start_collecting_rendered_block_fonts().
     *
     * @since 2.4.0
     * @param string $template The template file that loads.
     * @return string The template, unchanged.
     */
    public function start_collecting_rendered_block_fonts($template) {
        return $this->font_detection()->start_collecting_rendered_block_fonts($template);
    }

    /**
     * Output CSS variables for the fonts of this page
     *
     * Hooked to wp_head and admin_head (priority 5). Delegates to
     * Typost_Font_Detection::output_font_css_variables().
     */
    public function output_font_css_variables() {
        return $this->font_detection()->output_font_css_variables();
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
