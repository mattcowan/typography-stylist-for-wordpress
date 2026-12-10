<?php
/**
 * The fonts folder keeps its .htaccess (2.4.1).
 *
 * - A font kit file with a second extension such as .php before the font
 *   extension (name.php.woff2) is left out.
 * - An upload first makes sure that the fonts folder has its .htaccess and
 *   index.php, also on a site where the activation hook did not run.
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
            'NotoSans.pl.woff2',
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
            }
        };
        Functions\when('wp_generate_password')->justReturn('abcdefgh');
        // The kit folder cannot be made: the upload stops right after it
        Functions\when('wp_mkdir_p')->justReturn(false);

        $result = (new \Typost_Font_Kit_Upload($typost))->process_font_kit_zip(array('tmp_name' => 'kit.zip'), 'Kit');

        $this->assertInstanceOf(\WP_Error::class, $result);
        $this->assertSame(1, $typost->secured, 'The fonts folder is protected before the kit folder is made');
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
        file_put_contents($base . '/typography-stylist/fonts/.htaccess', '# test');
        $typost->maybe_create_htaccess();
        $this->assertArrayHasKey('typost_htaccess_verified', $written);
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
            $this->assertArrayHasKey('typost_htaccess_verified', $written);
        } finally {
            $GLOBALS['wp_filesystem'] = $previous_filesystem;
        }
    }
}
