<?php
namespace TypographyStylist\Tests\Support;

/**
 * Loads WordPress's block parser (WP_Block_Parser) for the tests that run
 * parse_blocks() on real content: the synced pattern readers (#358, #392).
 *
 * The plugin does not bundle WordPress. Point TYPOST_WP_DIR at a WordPress
 * checkout (the directory that holds wp-includes); CI fetches the parser
 * files with a sparse clone (.github/workflows/ci.yml). Without it the
 * tests that need the parser are skipped.
 */
final class BlockParser {

    /**
     * Load the parser classes once.
     *
     * @return bool Whether WP_Block_Parser is there.
     */
    public static function load() {
        if (class_exists('WP_Block_Parser', false)) {
            return true;
        }
        $root = getenv('TYPOST_WP_DIR');
        $dir  = is_string($root) && '' !== $root ? rtrim($root, '/\\') . '/wp-includes/' : '';
        if ('' === $dir || !is_file($dir . 'class-wp-block-parser.php')) {
            return false;
        }
        // WordPress 7.2's parser uses WP_Block_Processor, which uses
        // WP_HTML_Span; older versions do not have or need these files
        foreach (array('html-api/class-wp-html-span.php', 'class-wp-block-processor.php', 'class-wp-block-parser-block.php', 'class-wp-block-parser-frame.php', 'class-wp-block-parser.php') as $file) {
            if (is_file($dir . $file)) {
                require_once $dir . $file;
            }
        }
        return class_exists('WP_Block_Parser', false);
    }

    /**
     * Parse content as parse_blocks() does with the default parser class.
     *
     * @param string $content Block content.
     * @return array Parsed blocks.
     */
    public static function parse($content) {
        $parser = new \WP_Block_Parser();
        return $parser->parse($content);
    }
}
