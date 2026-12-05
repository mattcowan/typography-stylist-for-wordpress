<?php
namespace TypographyStylist\Tests\Unit;

use TypographyStylist\Tests\TestCase;

/**
 * Reading the OpenType features of an uploaded font from its files (#428).
 *
 * Typost_Font_Metadata reads the feature tags of the GSUB and GPOS tables
 * (and a legacy kern table) of each font file, and the files of a font entry
 * are found from its @font-face src URLs, only inside the entry's own kit
 * folder. The fixtures are small sfnt and WOFF binaries built with pack(), so
 * no font file is in the repository.
 */
class FontFeatureDetectionTest extends TestCase {

    /** @var string|null Temporary fonts folder */
    private $fontsDir = null;

    public static function setUpBeforeClass(): void {
        parent::setUpBeforeClass();
        require_once TYPOST_PLUGIN_DIR . '/includes/class-typost-font-metadata.php';
    }

    protected function setUp(): void {
        parent::setUp();
        $this->fontsDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'typost-features-' . uniqid('', true);
        mkdir($this->fontsDir, 0777, true);
    }

    protected function tearDown(): void {
        if ($this->fontsDir !== null && is_dir($this->fontsDir)) {
            $iterator = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($this->fontsDir, \RecursiveDirectoryIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($iterator as $item) {
                if ($item->isDir()) {
                    rmdir($item->getPathname());
                } else {
                    unlink($item->getPathname());
                }
            }
            rmdir($this->fontsDir);
        }
        $this->fontsDir = null;
        parent::tearDown();
    }

    // -----------------------------------------------------------------
    // Fixture builders
    // -----------------------------------------------------------------

    /**
     * Build a GSUB or GPOS table with the given feature tags.
     *
     * Layout: header, an empty ScriptList, the FeatureList (records, then
     * one empty Feature table per record), an empty LookupList and, for
     * version 1.1, an empty FeatureVariations table.
     *
     * @param string[] $tags  Feature tags, in FeatureList order.
     * @param int      $minor Minor version (0 or 1).
     * @return string
     */
    private function buildLayout(array $tags, $minor = 0) {
        $header_size = ($minor === 1) ? 14 : 10;
        $script_list = pack('n', 0);
        $count = count($tags);
        $feature_list = pack('n', $count);
        $tables = '';
        foreach ($tags as $i => $tag) {
            $feature_list .= $tag . pack('n', 2 + 6 * $count + 4 * $i);
            $tables .= pack('nn', 0, 0); // featureParamsOffset, lookupIndexCount
        }
        $feature_list .= $tables;
        $lookup_list = pack('n', 0);

        $script_offset = $header_size;
        $feature_offset = $script_offset + strlen($script_list);
        $lookup_offset = $feature_offset + strlen($feature_list);
        $variations_offset = $lookup_offset + strlen($lookup_list);

        $header = pack('nnnnn', 1, $minor, $script_offset, $feature_offset, $lookup_offset);
        $body = $script_list . $feature_list . $lookup_list;
        if ($minor === 1) {
            $header .= pack('N', $variations_offset);
            $body .= pack('nnN', 1, 0, 0); // FeatureVariations 1.0 with no records
        }
        return $header . $body;
    }

    /**
     * Build an sfnt (TTF/OTF) binary from raw tables.
     *
     * @param array $tables tag => raw table bytes
     * @return string
     */
    private function buildSfnt(array $tables) {
        $count = count($tables);
        $header = pack('N', 0x00010000) . pack('nnnn', $count, 0, 0, 0);
        $offset = 12 + 16 * $count;
        $directory = '';
        $blob = '';
        foreach ($tables as $tag => $bytes) {
            $directory .= str_pad($tag, 4, ' ') . pack('NNN', 0, $offset, strlen($bytes));
            $pad = (4 - (strlen($bytes) % 4)) % 4;
            $blob .= $bytes . str_repeat("\0", $pad);
            $offset += strlen($bytes) + $pad;
        }
        return $header . $directory . $blob;
    }

    /**
     * Build a WOFF (v1) binary with zlib-compressed tables.
     *
     * @param array $tables tag => raw table bytes
     * @return string
     */
    private function buildWoff(array $tables) {
        $count = count($tables);
        $offset = 44 + 20 * $count;
        $directory = '';
        $blob = '';
        foreach ($tables as $tag => $bytes) {
            $compressed = gzcompress($bytes);
            if (strlen($compressed) >= strlen($bytes)) {
                $compressed = $bytes;
            }
            $directory .= str_pad($tag, 4, ' ') . pack('NNNN', $offset, strlen($compressed), strlen($bytes), 0);
            $pad = (4 - (strlen($compressed) % 4)) % 4;
            $blob .= $compressed . str_repeat("\0", $pad);
            $offset += strlen($compressed) + $pad;
        }
        $header = 'wOFF' . pack('N', 0x00010000) . pack('N', 44 + 20 * $count + strlen($blob))
            . pack('nn', $count, 0) . pack('N', 0) . pack('nn', 1, 0) . pack('NNNNN', 0, 0, 0, 0, 0);
        return $header . $directory . $blob;
    }

    /**
     * Write a file under the temporary fonts folder.
     *
     * @param string $relative Path relative to the fonts folder.
     * @param string $bytes    File content.
     * @return string Absolute path.
     */
    private function writeFont($relative, $bytes) {
        $path = $this->fontsDir . '/' . $relative;
        if (!is_dir(dirname($path))) {
            mkdir(dirname($path), 0777, true);
        }
        file_put_contents($path, $bytes);
        return $path;
    }

    /**
     * A font entry of kit folder $kit whose faces have the given src values.
     *
     * @param string   $kit  Kit folder name.
     * @param string[] $srcs One CSS src value per face.
     * @return array
     */
    private function entry($kit, array $srcs) {
        $faces = array();
        foreach ($srcs as $src) {
            $faces[] = array('family' => 'Demo', 'weight' => '400', 'style' => 'normal', 'src' => $src);
        }
        return array(
            'id'          => 'kit-demo',
            'font_id'     => 7,
            'font_faces'  => $faces,
            'upload_path' => '/a/stale/path/from/another/server/typography-stylist/fonts/' . $kit,
            'upload_url'  => 'http://old.example/wp-content/uploads/typography-stylist/fonts/' . $kit,
        );
    }

    private function detect(array $entry) {
        // detect_entry_features() reads src values with Typost::FONT_CSS_URL_PATTERN.
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        return \Typost_Font_Metadata::detect_entry_features($entry, $this->fontsDir, '/wp-content/uploads/typography-stylist/fonts');
    }

    // -----------------------------------------------------------------
    // read_font_feature_tags(): one file
    // -----------------------------------------------------------------

    public function test_reads_gsub_and_gpos_feature_tags_as_a_union() {
        $file = $this->writeFont('one.ttf', $this->buildSfnt(array(
            'GPOS' => $this->buildLayout(array('kern', 'cpsp', 'kern')),
            'GSUB' => $this->buildLayout(array('liga', 'ss01', 'liga', 'smcp')),
        )));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame('ok', $result['status']);
        $this->assertSame(array('cpsp', 'kern', 'liga', 'smcp', 'ss01'), $result['tags']);
    }

    public function test_gpos_only_font_keeps_its_positioning_features() {
        $file = $this->writeFont('gpos.otf', $this->buildSfnt(array(
            'GPOS' => $this->buildLayout(array('kern', 'mark')),
        )));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame('ok', $result['status']);
        $this->assertSame(array('kern', 'mark'), $result['tags']);
    }

    public function test_layout_version_1_1_with_feature_variations_is_read() {
        $file = $this->writeFont('var.ttf', $this->buildSfnt(array(
            'GSUB' => $this->buildLayout(array('rvrn', 'ss02'), 1),
        )));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame('ok', $result['status']);
        $this->assertSame(array('rvrn', 'ss02'), $result['tags']);
    }

    public function test_a_legacy_kern_table_counts_as_the_kern_feature() {
        $file = $this->writeFont('legacy.ttf', $this->buildSfnt(array(
            'GSUB' => $this->buildLayout(array('liga')),
            'kern' => pack('nn', 0, 0),
        )));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame(array('kern', 'liga'), $result['tags']);
    }

    public function test_a_font_without_layout_tables_has_no_features() {
        $file = $this->writeFont('plain.ttf', $this->buildSfnt(array(
            'head' => str_repeat("\0", 54),
        )));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame('ok', $result['status']);
        $this->assertSame(array(), $result['tags']);
    }

    public function test_reads_a_compressed_woff_file() {
        $file = $this->writeFont('one.woff', $this->buildWoff(array(
            'GSUB' => $this->buildLayout(array('dlig', 'swsh', 'salt', 'ss03', 'ss04', 'ss05')),
            'GPOS' => $this->buildLayout(array('kern')),
        )));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame('ok', $result['status']);
        $this->assertSame(array('dlig', 'kern', 'salt', 'ss03', 'ss04', 'ss05', 'swsh'), $result['tags']);
    }

    public function test_a_woff2_file_is_reported_as_woff2() {
        $file = $this->writeFont('one.woff2', 'wOF2' . str_repeat("\0", 60));

        $this->assertSame('woff2', \Typost_Font_Metadata::read_font_feature_tags($file)['status']);
    }

    public function test_a_missing_file_is_reported_as_missing() {
        $result = \Typost_Font_Metadata::read_font_feature_tags($this->fontsDir . '/nothing.ttf');

        $this->assertSame('missing', $result['status']);
        $this->assertSame(array(), $result['tags']);
    }

    public function test_a_feature_list_past_the_end_of_the_table_is_unreadable() {
        $gsub = $this->buildLayout(array('liga', 'ss01', 'ss02'));
        // Cut the table inside the feature records.
        $file = $this->writeFont('cut.ttf', $this->buildSfnt(array('GSUB' => substr($gsub, 0, 18))));

        $result = \Typost_Font_Metadata::read_font_feature_tags($file);

        $this->assertSame('unreadable', $result['status']);
        $this->assertSame(array(), $result['tags']);
    }

    public function test_a_truncated_file_is_unreadable() {
        $bytes = $this->buildSfnt(array('GSUB' => $this->buildLayout(array('liga', 'ss01'))));
        $file = $this->writeFont('short.ttf', substr($bytes, 0, strlen($bytes) - 20));

        $this->assertSame('unreadable', \Typost_Font_Metadata::read_font_feature_tags($file)['status']);
    }

    public function test_an_unknown_layout_version_is_unreadable() {
        $gsub = $this->buildLayout(array('liga'));
        $gsub = pack('n', 2) . substr($gsub, 2);
        $file = $this->writeFont('v2.ttf', $this->buildSfnt(array('GSUB' => $gsub)));

        $this->assertSame('unreadable', \Typost_Font_Metadata::read_font_feature_tags($file)['status']);
    }

    public function test_garbage_and_empty_files_are_unreadable_without_a_warning() {
        $garbage = $this->writeFont('garbage.ttf', str_repeat("\xFF", 100));
        $empty = $this->writeFont('empty.ttf', '');

        $this->assertSame('unreadable', \Typost_Font_Metadata::read_font_feature_tags($garbage)['status']);
        $this->assertSame('unreadable', \Typost_Font_Metadata::read_font_feature_tags($empty)['status']);
    }

    public function test_a_tag_with_control_bytes_is_left_out() {
        $file = $this->writeFont('odd.ttf', $this->buildSfnt(array(
            'GSUB' => $this->buildLayout(array("\x01\x02ab", 'liga')),
        )));

        $this->assertSame(array('liga'), \Typost_Font_Metadata::read_font_feature_tags($file)['tags']);
    }

    // -----------------------------------------------------------------
    // resolve_kit_font_file(): paths stay in the kit folder
    // -----------------------------------------------------------------

    public function test_resolves_a_root_relative_url_with_encoded_spaces() {
        $path = $this->writeFont('kit-A1/Sub Dir/My Font.otf', 'x');

        $resolved = \Typost_Font_Metadata::resolve_kit_font_file(
            '/wp-content/uploads/typography-stylist/fonts/kit-A1/Sub%20Dir/My%20Font.otf',
            $this->fontsDir . '/kit-A1',
            array('/wp-content/uploads/typography-stylist/fonts/kit-A1')
        );

        $this->assertSame(realpath($path), $resolved);
    }

    public function test_resolves_an_absolute_url_by_its_path_and_a_kit_relative_url() {
        $path = $this->writeFont('kit-A1/a.ttf', 'x');
        $prefixes = array('/wp-content/uploads/typography-stylist/fonts/kit-A1');

        $this->assertSame(realpath($path), \Typost_Font_Metadata::resolve_kit_font_file(
            'https://cdn.example/wp-content/uploads/typography-stylist/fonts/kit-A1/a.ttf?v=2#iefix',
            $this->fontsDir . '/kit-A1',
            $prefixes
        ));
        $this->assertSame(realpath($path), \Typost_Font_Metadata::resolve_kit_font_file(
            './a.ttf',
            $this->fontsDir . '/kit-A1',
            $prefixes
        ));
    }

    public function test_refuses_paths_outside_the_kit_folder() {
        $this->writeFont('kit-A1/a.ttf', 'x');
        $this->writeFont('kit-B2/b.ttf', 'x');
        $this->writeFont('secret.ttf', 'x');
        $kit = $this->fontsDir . '/kit-A1';
        $prefixes = array('/wp-content/uploads/typography-stylist/fonts/kit-A1');

        $refused = array(
            '/wp-content/uploads/typography-stylist/fonts/kit-A1/../kit-B2/b.ttf',
            '/wp-content/uploads/typography-stylist/fonts/kit-A1/%2e%2e/secret.ttf',
            '/wp-content/uploads/typography-stylist/fonts/kit-B2/b.ttf',
            '../secret.ttf',
            '..%2Fsecret.ttf',
            '/wp-config.php',
            'data:font/ttf;base64,AAAA',
            '',
            '/wp-content/uploads/typography-stylist/fonts/kit-A1/missing.ttf',
            '/wp-content/uploads/typography-stylist/fonts/kit-A1/a.ttf%00.png',
        );
        foreach ($refused as $url) {
            $this->assertSame('', \Typost_Font_Metadata::resolve_kit_font_file($url, $kit, $prefixes), "Must refuse: $url");
        }
    }

    public function test_refuses_everything_when_the_kit_folder_does_not_exist() {
        $this->assertSame('', \Typost_Font_Metadata::resolve_kit_font_file('a.ttf', $this->fontsDir . '/kit-none', array()));
    }

    // -----------------------------------------------------------------
    // detect_entry_features(): every file of the font entry
    // -----------------------------------------------------------------

    public function test_the_features_of_every_face_are_a_union() {
        $this->writeFont('kit-A1/Demo-Regular.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('liga', 'ss01')))));
        $this->writeFont('kit-A1/Demo-Bold.otf', $this->buildSfnt(array(
            'GSUB' => $this->buildLayout(array('liga', 'swsh')),
            'GPOS' => $this->buildLayout(array('kern')),
        )));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('/wp-content/uploads/typography-stylist/fonts/kit-A1/Demo-Regular.ttf') format('truetype')",
            "url('/wp-content/uploads/typography-stylist/fonts/kit-A1/Demo-Bold.otf') format('opentype')",
        )));

        $this->assertTrue($result['readable']);
        $this->assertSame(array('kern', 'liga', 'ss01', 'swsh'), $result['features']);
        $this->assertSame(2, $result['files_read']);
        $this->assertSame(0, $result['files_unreadable']);
        $this->assertSame('', $result['reason']);
    }

    public function test_a_quoted_url_with_a_space_is_read() {
        // Since #549 a kit may keep a quoted url() with white space; the
        // src is read with the shared font CSS url() pattern.
        $this->writeFont('kit-A1/Sub Dir/My Font.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('ss07')))));
        $this->writeFont('kit-A1/Other Font.otf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('ornm')))));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('/wp-content/uploads/typography-stylist/fonts/kit-A1/Sub Dir/My Font.ttf') format('truetype')",
            'url("Other Font.otf") format("opentype")',
        )));

        $this->assertTrue($result['readable']);
        $this->assertSame(array('ornm', 'ss07'), $result['features']);
        $this->assertSame(2, $result['files_read']);
        $this->assertSame(0, $result['files_unreadable']);
    }

    public function test_an_encoded_url_with_a_space_is_read() {
        $this->writeFont('kit-A1/Sub Dir/My Font.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('ss07')))));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('/wp-content/uploads/typography-stylist/fonts/kit-A1/Sub%20Dir/My%20Font.ttf') format('truetype')",
        )));

        $this->assertSame(array('ss07'), $result['features']);
        $this->assertSame(1, $result['files_read']);
    }

    public function test_the_face_reader_uses_the_shared_font_css_url_pattern() {
        // docs/twins.md row 61: one url() pattern for font kit CSS. The
        // reader uses Typost::FONT_CSS_URL_PATTERN and keeps no copy.
        $source = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/class-typost-font-metadata.php');

        $this->assertStringContainsString('Typost::FONT_CSS_URL_PATTERN', $source);
        $this->assertStringNotContainsString('url\s*\(', $source);
    }

    public function test_one_file_per_face_is_read_and_woff2_is_skipped() {
        // The WOFF2 file of the face is listed first; the TTF of the same
        // face is read instead, and the face counts as read once.
        $this->writeFont('kit-A1/demo.woff2', 'wOF2' . str_repeat("\0", 60));
        $this->writeFont('kit-A1/demo.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('onum')))));
        $this->writeFont('kit-A1/demo.woff', $this->buildWoff(array('GSUB' => $this->buildLayout(array('onum')))));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('demo.woff2') format('woff2'), url('demo.woff') format('woff'), url('demo.ttf') format('truetype')",
        )));

        $this->assertTrue($result['readable']);
        $this->assertSame(array('onum'), $result['features']);
        $this->assertSame(1, $result['files_read']);
        $this->assertSame(0, $result['files_unreadable']);
    }

    public function test_a_woff2_only_font_cannot_be_read() {
        $this->writeFont('kit-A1/demo.woff2', 'wOF2' . str_repeat("\0", 60));
        $this->writeFont('kit-A1/demo-bold.woff2', 'wOF2' . str_repeat("\0", 60));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('demo.woff2') format('woff2')",
            "url('demo-bold.woff2') format('woff2')",
        )));

        $this->assertFalse($result['readable']);
        $this->assertSame(array(), $result['features']);
        $this->assertSame('woff2', $result['reason']);
        $this->assertSame(2, $result['files_unreadable']);
    }

    public function test_an_entry_without_font_files_reports_no_files() {
        $entry = $this->entry('kit-A1', array("url('data:font/woff2;base64,AAAA') format('woff2')"));
        mkdir($this->fontsDir . '/kit-A1');

        $result = $this->detect($entry);
        $this->assertFalse($result['readable']);
        $this->assertSame('no_files', $result['reason']);

        $no_faces = $this->entry('kit-A1', array());
        $this->assertSame('no_files', $this->detect($no_faces)['reason']);
    }

    public function test_missing_and_corrupt_files_make_the_font_unreadable() {
        $this->writeFont('kit-A1/broken.ttf', str_repeat("\xFF", 64));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('broken.ttf') format('truetype')",
            "url('gone.otf') format('opentype')",
        )));

        $this->assertFalse($result['readable']);
        $this->assertSame('unreadable', $result['reason']);
        $this->assertSame(2, $result['files_unreadable']);
    }

    public function test_a_partly_readable_font_reports_the_files_it_could_not_read() {
        $this->writeFont('kit-A1/good.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('liga')))));
        $this->writeFont('kit-A1/other.woff2', 'wOF2' . str_repeat("\0", 60));

        $result = $this->detect($this->entry('kit-A1', array(
            "url('good.ttf') format('truetype')",
            "url('other.woff2') format('woff2')",
        )));

        $this->assertTrue($result['readable']);
        $this->assertSame(array('liga'), $result['features']);
        $this->assertSame(1, $result['files_read']);
        $this->assertSame(1, $result['files_unreadable']);
    }

    public function test_a_src_that_names_another_kit_is_not_read() {
        $this->writeFont('kit-B2/theirs.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('ornm')))));
        mkdir($this->fontsDir . '/kit-A1');

        $result = $this->detect($this->entry('kit-A1', array(
            "url('/wp-content/uploads/typography-stylist/fonts/kit-B2/theirs.ttf') format('truetype')",
            "url('../kit-B2/theirs.ttf') format('truetype')",
        )));

        $this->assertFalse($result['readable']);
        $this->assertSame(array(), $result['features']);
    }

    public function test_the_entry_upload_url_path_is_accepted_as_a_prefix() {
        // A src written before the uploads URL changed still names the kit.
        $this->writeFont('kit-A1/a.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('titl')))));
        $entry = $this->entry('kit-A1', array(
            "url('/blog/wp-content/uploads/typography-stylist/fonts/kit-A1/a.ttf') format('truetype')",
        ));
        $entry['upload_url'] = 'http://old.example/blog/wp-content/uploads/typography-stylist/fonts/kit-A1';

        $result = $this->detect($entry);

        $this->assertSame(array('titl'), $result['features']);
    }

    // -----------------------------------------------------------------
    // GET /fonts/{id}/features
    // -----------------------------------------------------------------

    /**
     * A controller whose plugin instance holds the given uploaded fonts.
     *
     * @param array $fonts Uploaded font entries.
     * @return \Typost_Rest_Controller
     */
    private function controller(array $fonts) {
        require_once TYPOST_PLUGIN_DIR . '/typography-stylist.php';
        \Brain\Monkey\Functions\when('rest_ensure_response')->returnArg();
        $typost = new class($fonts) {
            private $fonts;
            public function __construct($fonts) {
                $this->fonts = $fonts;
            }
            public function get_custom_fonts() {
                return $this->fonts;
            }
        };
        return new \Typost_Rest_Controller($typost);
    }

    private function request($id) {
        return new class($id) {
            private $id;
            public function __construct($id) {
                $this->id = $id;
            }
            public function get_param($key) {
                return $key === 'id' ? $this->id : null;
            }
        };
    }

    public function test_the_endpoint_reads_the_font_from_the_uploads_fonts_folder() {
        // TestCase mocks wp_upload_dir(): <temp>/wp-content/uploads, URL path /wp-content/uploads.
        $kit = 'kit-' . uniqid();
        $uploads = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'wp-content' . DIRECTORY_SEPARATOR . 'uploads';
        $kit_dir = $uploads . '/typography-stylist/fonts/' . $kit;
        mkdir($kit_dir, 0777, true);
        file_put_contents($kit_dir . '/a.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('smcp', 'c2sc')))));

        try {
            $entry = $this->entry($kit, array("url('/wp-content/uploads/typography-stylist/fonts/$kit/a.ttf') format('truetype')"));
            $response = $this->controller(array($entry))->detect_font_features_endpoint($this->request('kit-demo'));
        } finally {
            unlink($kit_dir . '/a.ttf');
            rmdir($kit_dir);
        }

        $this->assertSame('kit-demo', $response['id']);
        $this->assertTrue($response['readable']);
        $this->assertSame(array('c2sc', 'smcp'), $response['features']);
    }

    public function test_the_endpoint_answers_404_for_an_unknown_font() {
        $response = $this->controller(array($this->entry('kit-A1', array())))
            ->detect_font_features_endpoint($this->request('kit-other'));

        $this->assertInstanceOf(\WP_Error::class, $response);
        $this->assertSame('font_not_found', $response->get_error_code());
    }

    // -----------------------------------------------------------------
    // The control on the font card
    // -----------------------------------------------------------------

    private function renderSection(array $font, $detect = null) {
        require_once TYPOST_PLUGIN_DIR . '/includes/admin-page.php';
        \Brain\Monkey\Functions\when('esc_html_e')->alias(function ($text) {
            echo $text;
        });
        ob_start();
        if ($detect === null) {
            typost_render_feature_visibility_checkboxes($font, null);
        } else {
            typost_render_feature_visibility_checkboxes($font, null, $detect);
        }
        return ob_get_clean();
    }

    public function test_the_section_of_an_uploaded_font_has_the_detect_control() {
        $html = $this->renderSection(array('font_id' => 36, 'id' => 'kit-abc-demo'), true);

        $this->assertMatchesRegularExpression(
            '#<button type="button" class="button button-secondary typost-form-detect-features" data-font-id="kit-abc-demo" aria-describedby="typost-detect-features-desc-kit-abc-demo">#',
            $html
        );
        $this->assertStringContainsString('id="typost-detect-features-desc-kit-abc-demo"', $html);
        // The control is in the row of Enable All and Disable All, before the
        // save indicator, whose aria-live region also speaks its messages.
        $this->assertLessThan(strpos($html, 'typost-form-visibility-save-indicator'), strpos($html, 'typost-form-detect-features'));
        $this->assertGreaterThan(strpos($html, 'typost-form-disable-all'), strpos($html, 'typost-form-detect-features'));
    }

    public function test_the_section_has_no_detect_control_by_default() {
        $html = $this->renderSection(array('font_id' => 36, 'id' => 'adobe-1'));

        $this->assertStringContainsString('typost-form-enable-all', $html);
        $this->assertStringNotContainsString('typost-form-detect-features', $html);
        $this->assertStringNotContainsString('typost-detect-features-desc', $html);
    }

    public function test_only_the_uploaded_font_card_asks_for_the_detect_control() {
        $source = file_get_contents(TYPOST_PLUGIN_DIR . '/includes/admin-page.php');
        preg_match_all('/typost_render_feature_visibility_checkboxes\(\$font, \$instance(, true)?\);/', $source, $calls);

        // Uploaded, Adobe Fonts and manual cards, in that order.
        $this->assertSame(array(', true', '', ''), $calls[1]);
        $uploaded = strpos($source, "if ('uploaded' === \$u_type)");
        $adobe = strpos($source, "elseif ('adobe' === \$u_type)");
        $this->assertGreaterThan($uploaded, strpos($source, 'typost_render_feature_visibility_checkboxes($font, $instance, true);'));
        $this->assertLessThan($adobe, strpos($source, 'typost_render_feature_visibility_checkboxes($font, $instance, true);'));
    }

    public function test_an_entry_with_an_unsafe_kit_folder_name_reads_nothing() {
        $this->writeFont('a.ttf', $this->buildSfnt(array('GSUB' => $this->buildLayout(array('liga')))));
        $entry = $this->entry('..', array("url('a.ttf') format('truetype')"));
        $entry['upload_path'] = '..';
        $entry['upload_url'] = '..';

        $result = $this->detect($entry);

        $this->assertFalse($result['readable']);
        $this->assertSame(array(), $result['features']);
    }
}
