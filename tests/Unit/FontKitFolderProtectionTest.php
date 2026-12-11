<?php
/**
 * The fonts folder keeps its .htaccess (2.4.1).
 *
 * - A font kit file with a second extension such as .php before the font
 *   extension (name.php.woff2) is left out.
 * - An upload first makes sure that the fonts folder has its .htaccess and
 *   index.php, also on a site where the activation hook did not run, and
 *   stops when the .htaccess cannot be written.
 * - The one-time check on admin_init marks itself done only when the
 *   .htaccess is there.
 *
 * @package Typography_Stylist
 */

namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;
use Brain\Monkey\Functions;

class FontKitFolderProtectionTest extends TestCase {

    /** @var string A fonts base folder of this test only */
    private $base = '';

    protected function setUp(): void {
        parent::setUp();
        require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-kit-upload.php';
        // As in WordPress: remove the file if it is there
        Functions\when('wp_delete_file')->alias(function ($file) {
            @unlink($file);
        });
    }

    /**
     * The rules that secure_upload_directory() writes to the .htaccess file
     *
     * @return string
     */
    private function htaccessRules() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $method = new \ReflectionMethod(\Typost::class, 'get_htaccess_content');
        $method->setAccessible(true);
        return $method->invoke((new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor());
    }

    protected function tearDown(): void {
        if ('' !== $this->base && is_dir($this->base)) {
            $fonts = $this->base . '/typography-stylist/fonts';
            @unlink($fonts . '/.htaccess');
            @unlink($fonts . '/index.php');
            @rmdir($fonts);
            @rmdir($this->base . '/typography-stylist');
            @rmdir($this->base);
        }
        parent::tearDown();
    }

    public function test_a_name_with_a_second_extension_before_the_font_extension_is_left_out() {
        $names = array(
            'kit.php.woff2',
            'kit.PHP.woff',
            'kit.php5.ttf',
            'kit.phtml.otf',
            'kit.phar.eot',
            'kit.pht.css',
            'kit.phps.woff2',
            'kit.cgi.woff2',
            'kit.shtml.woff2',
            'kit.asp.ttf',
            'kit.ASPX.otf',
            'kit.jsp.woff',
            'kit.php.v2.woff2',
            'fonts/sub/kit.php.woff2',
        );
        foreach ($names as $name) {
            $this->assertTrue(\Typost_Font_Kit_Upload::has_script_extension_before_last($name), $name);
        }
    }

    public function test_a_font_name_with_other_dots_is_kept() {
        $names = array(
            'Inter.var.woff2',
            // A language code, not a server page extension
            'NotoSans.pl.woff2',
            'Font.aspen.woff2',
            'font.woff2',
            'php.woff2',
            'phpfont.woff2',
            'kit.phpx.woff2',
            'kit.php-font.woff2',
            // The last extension: the allowed-extension check decides
            'kit.php',
            // A folder name is not served as a file
            'kit.php/font.woff2',
        );
        foreach ($names as $name) {
            $this->assertFalse(\Typost_Font_Kit_Upload::has_script_extension_before_last($name), $name);
        }
    }

    public function test_an_upload_protects_the_fonts_folder_first() {
        $typost = new class {
            public $secured = 0;
            public function secure_upload_directory() {
                $this->secured++;
                return true;
            }
        };
        Functions\when('wp_generate_password')->justReturn('abcdefgh');
        // The kit folder cannot be made: the upload stops right after it
        Functions\expect('wp_mkdir_p')->once()->andReturn(false);

        $result = (new \Typost_Font_Kit_Upload($typost))->process_font_kit_zip(array('tmp_name' => 'kit.zip'), 'Kit');

        $this->assertInstanceOf(\WP_Error::class, $result);
        $this->assertSame('mkdir_failed', $result->get_error_code());
        $this->assertSame(1, $typost->secured, 'The fonts folder is protected before the kit folder is made');
    }

    public function test_an_upload_stops_when_the_fonts_folder_has_no_htaccess() {
        $typost = new class {
            public function secure_upload_directory() {
                return false;
            }
        };
        // Nothing is made or unpacked
        Functions\expect('wp_mkdir_p')->never();
        Functions\expect('unzip_file')->never();

        $result = (new \Typost_Font_Kit_Upload($typost))->process_font_kit_zip(array('tmp_name' => 'kit.zip'), 'Kit');

        $this->assertInstanceOf(\WP_Error::class, $result);
        $this->assertSame('fonts_folder_not_ready', $result->get_error_code());
    }

    public function test_the_folder_guard_reports_whether_the_htaccess_is_there() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-guard-' . uniqid();
        $base = $this->base;
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        Functions\when('wp_mkdir_p')->alias(function ($dir) {
            return is_dir($dir) || mkdir($dir, 0777, true);
        });
        $previous_filesystem = isset($GLOBALS['wp_filesystem']) ? $GLOBALS['wp_filesystem'] : null;
        $filesystem = new class {
            public $can_write = false;
            public function put_contents($file, $contents) {
                return $this->can_write && false !== file_put_contents($file, $contents);
            }
        };
        $GLOBALS['wp_filesystem'] = $filesystem;
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();

        try {
            // The write fails
            $this->assertFalse($typost->secure_upload_directory());

            // The write works
            $filesystem->can_write = true;
            $this->assertTrue($typost->secure_upload_directory());

            // The file is already there
            $filesystem->can_write = false;
            $this->assertTrue($typost->secure_upload_directory());
        } finally {
            $GLOBALS['wp_filesystem'] = $previous_filesystem;
        }
    }

    public function test_a_short_htaccess_write_leaves_no_file() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-short-' . uniqid();
        $base = $this->base;
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        Functions\when('wp_mkdir_p')->alias(function ($dir) {
            return is_dir($dir) || mkdir($dir, 0777, true);
        });
        $previous_filesystem = isset($GLOBALS['wp_filesystem']) ? $GLOBALS['wp_filesystem'] : null;
        // Like WP_Filesystem_Direct::put_contents() on a full disk: the file
        // is opened and part of it is written, then the method returns false
        $GLOBALS['wp_filesystem'] = new class {
            public function put_contents($file, $contents) {
                file_put_contents($file, substr($contents, 0, 10));
                return false;
            }
        };
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();

        try {
            $this->assertFalse($typost->secure_upload_directory());
            $this->assertFileDoesNotExist($base . '/typography-stylist/fonts/.htaccess');
        } finally {
            $GLOBALS['wp_filesystem'] = $previous_filesystem;
        }
    }

    /**
     * When the partial file cannot be removed, the call still reports
     * false, so the upload that called it stops.
     */
    public function test_a_short_write_reports_false_when_the_file_stays() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-stays-' . uniqid();
        $base = $this->base;
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        Functions\when('wp_mkdir_p')->alias(function ($dir) {
            return is_dir($dir) || mkdir($dir, 0777, true);
        });
        $previous_filesystem = isset($GLOBALS['wp_filesystem']) ? $GLOBALS['wp_filesystem'] : null;
        $GLOBALS['wp_filesystem'] = new class {
            public function put_contents($file, $contents) {
                file_put_contents($file, substr($contents, 0, 10));
                return false;
            }
        };
        // The removal fails: the partial file stays
        Functions\when('wp_delete_file')->justReturn(null);
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();

        try {
            $this->assertFalse($typost->secure_upload_directory());
            $this->assertFileExists($base . '/typography-stylist/fonts/.htaccess');
            // A later call does not write (the file is there) and still
            // reports false: the file does not hold the full rules
            $this->assertFalse($typost->secure_upload_directory());
        } finally {
            $GLOBALS['wp_filesystem'] = $previous_filesystem;
        }
    }

    /**
     * An existing .htaccess passes when it holds the full rules, also with
     * lines a site added around them or with Windows line ends. A file with
     * only the start of the rules, or with other rules, does not pass, and
     * the admin check does not mark it done.
     */
    public function test_an_existing_htaccess_passes_only_with_the_full_rules() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-rules-' . uniqid();
        $base = $this->base;
        $fonts = $base . '/typography-stylist/fonts';
        mkdir($fonts, 0777, true);
        file_put_contents($fonts . '/index.php', '<?php // Silence is golden');
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        Functions\when('get_option')->justReturn(false);
        $written = array();
        Functions\when('update_option')->alias(function ($name, $value) use (&$written) {
            $written[$name] = $value;
            return true;
        });
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();
        $rules = $this->htaccessRules();

        $cases = array(
            'the rules'              => array($rules, true),
            'lines around the rules' => array("# Host rule\nOptions -MultiViews\n" . $rules . "# End\n", true),
            'Windows line ends'      => array(str_replace("\n", "\r\n", $rules), true),
            'the start of the rules' => array(substr($rules, 0, 40), false),
            'all but the last line'  => array(substr($rules, 0, strrpos(rtrim($rules), "\n") + 1), false),
            'other rules'            => array("Options -Indexes\n", false),
            'an empty file'          => array('', false),
        );
        foreach ($cases as $label => $case) {
            file_put_contents($fonts . '/.htaccess', $case[0]);
            $written = array();
            $this->assertSame($case[1], $typost->secure_upload_directory(), $label);
            $typost->maybe_create_htaccess();
            $this->assertSame($case[1], isset($written['typost_htaccess_verified']), "$label: check marked done");
        }
    }

    public function test_the_htaccess_check_is_done_only_when_the_file_is_there() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-htaccess-' . uniqid();
        $base = $this->base;
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        Functions\when('get_option')->justReturn(false);
        $written = array();
        Functions\when('update_option')->alias(function ($name, $value) use (&$written) {
            $written[$name] = $value;
            return true;
        });
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();

        // No kit was uploaded yet, so there is no fonts folder: check again later
        $typost->maybe_create_htaccess();
        $this->assertArrayNotHasKey('typost_htaccess_verified', $written);

        // The folder has its .htaccess: the check is done
        mkdir($base . '/typography-stylist/fonts', 0777, true);
        file_put_contents($base . '/typography-stylist/fonts/.htaccess', $this->htaccessRules());
        $typost->maybe_create_htaccess();
        $this->assertSame(\Typost::HTACCESS_CHECK_DONE, $written['typost_htaccess_verified']);
    }

    public function test_a_flag_stored_before_2_4_1_runs_the_check_once_more() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-legacy-' . uniqid();
        $base = $this->base;
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        $stored = '1';
        Functions\when('get_option')->alias(function ($name, $default = false) use (&$stored) {
            return 'typost_htaccess_verified' === $name ? $stored : $default;
        });
        $checks = 0;
        Functions\when('update_option')->alias(function ($name, $value) use (&$stored, &$checks) {
            $checks++;
            $stored = (string) $value;
            return true;
        });
        mkdir($base . '/typography-stylist/fonts', 0777, true);
        file_put_contents($base . '/typography-stylist/fonts/.htaccess', $this->htaccessRules());
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();

        // The `true` of an older version (read back as '1') is checked again
        $typost->maybe_create_htaccess();
        $this->assertSame(1, $checks);
        $this->assertSame('2', $stored);

        // Then the check is done
        $typost->maybe_create_htaccess();
        $this->assertSame(1, $checks);
    }

    public function test_activation_marks_the_check_done_only_when_the_file_is_there() {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        $this->base = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-activate-' . uniqid();
        $base = $this->base;
        Functions\when('wp_upload_dir')->alias(function () use ($base) {
            return array('basedir' => $base, 'baseurl' => 'http://localhost/wp-content/uploads');
        });
        Functions\when('wp_mkdir_p')->alias(function ($dir) {
            return is_dir($dir) || mkdir($dir, 0777, true);
        });
        $written = array();
        Functions\when('update_option')->alias(function ($name, $value) use (&$written) {
            $written[$name] = $value;
            return true;
        });
        $previous_filesystem = isset($GLOBALS['wp_filesystem']) ? $GLOBALS['wp_filesystem'] : null;
        $filesystem = new class {
            public $can_write = false;
            public function put_contents($file, $contents) {
                return $this->can_write && false !== file_put_contents($file, $contents);
            }
        };
        $GLOBALS['wp_filesystem'] = $filesystem;
        $typost = (new \ReflectionClass(\Typost::class))->newInstanceWithoutConstructor();

        try {
            // The .htaccess write fails: the admin check must run again
            $typost->activate_plugin();
            $this->assertArrayNotHasKey('typost_htaccess_verified', $written);

            // The write works: the check is done
            $filesystem->can_write = true;
            $typost->activate_plugin();
            $this->assertFileExists($base . '/typography-stylist/fonts/.htaccess');
            $this->assertSame(\Typost::HTACCESS_CHECK_DONE, $written['typost_htaccess_verified']);
        } finally {
            $GLOBALS['wp_filesystem'] = $previous_filesystem;
        }
    }
}
