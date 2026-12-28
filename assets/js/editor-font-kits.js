/**
 * Typography Stylist - Adobe Fonts kits in the block editor (#230)
 *
 * The editor used to enqueue every Adobe Fonts kit stylesheet in the editor
 * page and again in the canvas iframe: 154 requests on a site with 77 kits,
 * for a post that used two. PHP now enqueues only the kits that the edited
 * post's saved content uses (enqueue_adobe_fonts()), and this script adds
 * the rest on demand:
 *
 * - fonts that the blocks use, read from the block editor store (attributes,
 *   inline spans, paragraph style references) for every block, including
 *   the children of synced patterns, template parts and post content, so
 *   picking a font, pasting, undo and inserting a pattern all load their kit;
 * - fonts that a preview shows before they are applied, through
 *   window.typostFontKits.ensureFontId() (the inline modal, the Paragraph
 *   Styles browser, the Glyphs panel).
 *
 * Every kit is added to the editor page and to each canvas iframe. The canvas
 * is rebuilt on device preview and zoom changes, with a fresh <head>, so the
 * store subscription re-checks the canvas documents on each change.
 *
 * Hand-written ES5 with no build step, like the bundled modules. The pure
 * helpers are exported for Jest.
 */
(function(root) {
    'use strict';

    /**
     * Adobe Fonts kit stylesheet URLs for a numeric font ID.
     *
     * Twin of typostAdobeCssUrlsForFontId() in admin-page.js (separate page,
     * separate script); editor-font-kits.test.js checks both give the same
     * result, so they cannot drift apart.
     *
     * @param {Array}         adobeFonts typostData.adobeFonts.
     * @param {number|string} fontId     Numeric font ID.
     * @return {string[]} Unique https stylesheet URLs (empty when none match).
     */
    function adobeCssUrlsForFontId(adobeFonts, fontId) {
        var id = parseInt(fontId, 10);
        var urls = [];
        if (!id || !Array.isArray(adobeFonts)) {
            return urls;
        }
        adobeFonts.forEach(function(font) {
            if (!font || parseInt(font.font_id, 10) !== id) {
                return;
            }
            var url = typeof font.css_url === 'string' ? font.css_url : '';
            if (/^https:\/\//i.test(url) && urls.indexOf(url) === -1) {
                urls.push(url);
            }
        });
        return urls;
    }

    /**
     * Font IDs and paragraph style references named in a piece of markup.
     *
     * Mirrors the PHP content scan: `data-font-id="N"`, `var(--font-N)`
     * (the whole custom property name only, tests/fixtures/font-variable-refs.json),
     * `data-style-id="…"` and `typost-ps-…`. Serialized block attributes can
     * escape the quotes, so the quote is optional.
     *
     * @param {string} html Markup or a class string.
     * @return {{fontIds: number[], styleRefs: string[]}}
     */
    function referencesFromHtml(html) {
        var out = { fontIds: [], styleRefs: [] };
        if (typeof html !== 'string' || '' === html) {
            return out;
        }
        var match;
        // --font-N only as a whole custom property name, as in the PHP
        // scans' Typost::FONT_VARIABLE_PATTERN (#485): a theme's
        // var(--wp--custom--font-2-size) is not font 2. This file ships
        // without a build, so the character before is matched by a group,
        // not a lookbehind (Safari before 16.4 rejects lookbehind).
        var fontPatterns = [/data-font-id=["'\\]*(\d+)/g, /(?:^|[^\w-])--font-(\d+)(?![\w-])/g];
        fontPatterns.forEach(function(pattern) {
            while ((match = pattern.exec(html)) !== null) {
                var id = parseInt(match[1], 10);
                if (id > 0 && out.fontIds.indexOf(id) === -1) {
                    out.fontIds.push(id);
                }
            }
        });
        var stylePatterns = [/data-style-id=["'\\]*([A-Za-z0-9_-]+)/g, /typost-ps-([A-Za-z0-9_-]+)/g];
        stylePatterns.forEach(function(pattern) {
            while ((match = pattern.exec(html)) !== null) {
                if (out.styleRefs.indexOf(match[1]) === -1) {
                    out.styleRefs.push(match[1]);
                }
            }
        });
        return out;
    }

    /**
     * An attribute value as text that can be searched for font references.
     *
     * RichText attributes are RichTextData objects since WordPress 6.5; their
     * toString() returns the HTML. Plain objects and arrays (a block's
     * `style` object, an extension's settings) are read as JSON, so a
     * `var(--font-N)` inside them is found too.
     *
     * @param {*} value Attribute value.
     * @return {string}
     */
    function attributeText(value) {
        if (typeof value === 'string') {
            return value;
        }
        if (!value || typeof value !== 'object') {
            return '';
        }
        try {
            if (!Array.isArray(value) && typeof value.toString === 'function' &&
                value.toString !== Object.prototype.toString) {
                var text = value.toString();
                return typeof text === 'string' ? text : '';
            }
            return JSON.stringify(value) || '';
        } catch (e) {
            // A throwing toString(), or a circular object
            return '';
        }
    }

    /**
     * Every font ID that a block tree uses.
     *
     * Flattens the tree and reads it with collectFontIdsFromAttributes().
     * The editor itself does not use this: getBlocks() leaves out the
     * children of synced patterns, template parts and post content, so the
     * editor wiring reads every block's attributes from the store instead.
     *
     * @param {Array} blocks          Block tree.
     * @param {Array} paragraphStyles typostData.paragraphStyles.
     * @return {number[]} Unique positive font IDs.
     */
    function collectFontIdsFromBlocks(blocks, paragraphStyles) {
        var list = [];
        (function walk(blocksList) {
            (Array.isArray(blocksList) ? blocksList : []).forEach(function(block) {
                if (!block) {
                    return;
                }
                list.push(block.attributes);
                walk(block.innerBlocks);
            });
        })(blocks);
        return collectFontIdsFromAttributes(list, paragraphStyles);
    }

    /**
     * Whether a paragraph style answers to one of the references in content:
     * its ID, its legacy ID, or the reference of a deleted style it replaces
     * (#203). Twin of styleRefs() in style-refs.js, which this file cannot
     * load: it ships without a build (docs/twins.md, row 66).
     *
     * @param {?Object}  style Stored style ({id, legacyId?, aliases?}).
     * @param {string[]} refs  References in content.
     * @return {boolean}
     */
    function styleAnswersTo(style, refs) {
        if (!style || style.id === undefined || style.id === null) {
            return false;
        }
        var own = [String(style.id)];
        if (style.legacyId) {
            own.push(String(style.legacyId));
        }
        return own.concat((Array.isArray(style.aliases) ? style.aliases : []).map(String)).some(function(ref) {
            return refs.indexOf(ref) !== -1;
        });
    }

    /**
     * Every font ID that a list of block attribute objects uses.
     *
     * Reads each block's `fontId`, its `paragraphStyleId`, and font and style
     * references in every attribute (inline spans in `content`, the
     * `styleClass` class, `var(--font-N)` in a `style` object). Paragraph
     * style references resolve to the style's `fontId` (styleAnswersTo()).
     *
     * @param {Array} attributesList  One attributes object per block.
     * @param {Array} paragraphStyles typostData.paragraphStyles.
     * @return {number[]} Unique positive font IDs.
     */
    function collectFontIdsFromAttributes(attributesList, paragraphStyles) {
        var ids = [];
        var styleRefs = [];

        function addId(id) {
            id = parseInt(id, 10);
            if (id > 0 && ids.indexOf(id) === -1) {
                ids.push(id);
            }
        }

        function addStyleRef(ref) {
            ref = String(ref);
            if (ref && ref !== '0' && styleRefs.indexOf(ref) === -1) {
                styleRefs.push(ref);
            }
        }

        (Array.isArray(attributesList) ? attributesList : []).forEach(function(attrs) {
            if (!attrs || typeof attrs !== 'object') {
                return;
            }
            addId(attrs.fontId);
            if (attrs.paragraphStyleId) {
                addStyleRef(attrs.paragraphStyleId);
            }
            Object.keys(attrs).forEach(function(key) {
                var refs = referencesFromHtml(attributeText(attrs[key]));
                refs.fontIds.forEach(addId);
                refs.styleRefs.forEach(addStyleRef);
            });
        });

        if (styleRefs.length && Array.isArray(paragraphStyles)) {
            paragraphStyles.forEach(function(style) {
                if (styleAnswersTo(style, styleRefs)) {
                    addId(style.properties && style.properties.fontId);
                    // The editor previews nested styles (#195), so the fonts of
                    // the styles their rules apply are in use too
                    (Array.isArray(style.nestedRules) ? style.nestedRules : []).forEach(function(rule) {
                        var targetId = rule && rule.styleId !== undefined ? String(rule.styleId) : '';
                        paragraphStyles.forEach(function(target) {
                            if (target && targetId && String(target.id) === targetId) {
                                addId(target.properties && target.properties.fontId);
                            }
                        });
                    });
                }
            });
        }

        return ids;
    }

    /**
     * Add the replacement targets of deleted font IDs.
     *
     * Content keeps a deleted font's ID; `--font-{deleted}` aliases the
     * replacement's variable, so the replacement's kit is the one to load.
     * Chains are followed with a visited set, so a cyclic mapping ends.
     *
     * @param {number[]} ids      Font IDs.
     * @param {Object}   mappings Deleted font ID => replacement font ID.
     * @return {number[]} The IDs plus every replacement target.
     */
    function withReplacements(ids, mappings) {
        var out = [];
        var map = mappings && typeof mappings === 'object' ? mappings : {};
        (Array.isArray(ids) ? ids : []).forEach(function(start) {
            var current = parseInt(start, 10);
            var visited = {};
            while (current > 0 && !visited[current]) {
                visited[current] = true;
                if (out.indexOf(current) === -1) {
                    out.push(current);
                }
                current = parseInt(map[current], 10);
            }
        });
        return out;
    }

    /**
     * Keeps a set of wanted kit stylesheets present in a group of documents.
     *
     * @param {Object}   options
     * @param {Function} options.getDocuments  Returns the documents to serve.
     * @param {Function} options.getAdobeFonts Returns the adobeFonts array.
     * @return {{ensureFontIds: Function, sync: Function, wantedUrls: Function}}
     */
    function createKitLoader(options) {
        var wanted = [];

        function baseUrl(href) {
            return String(href || '').split('?')[0].split('#')[0];
        }

        function hasKit(doc, url) {
            var links = doc.querySelectorAll('link[rel="stylesheet"]');
            var base = baseUrl(url);
            for (var i = 0; i < links.length; i++) {
                if (baseUrl(links[i].href) === base) {
                    return true;
                }
            }
            return false;
        }

        function addToDocument(doc) {
            if (!doc || !doc.head) {
                return 0;
            }
            // sync() runs on every store change (every key while typing).
            // A document that already has every wanted kit is skipped at
            // once; a rebuilt canvas is a new document without the marker.
            if (doc.__typostKitCount === wanted.length) {
                return 0;
            }
            var added = 0;
            wanted.forEach(function(url) {
                if (hasKit(doc, url)) {
                    return;
                }
                var link = doc.createElement('link');
                link.rel = 'stylesheet';
                link.href = url;
                link.setAttribute('data-typost-adobe-kit', '');
                doc.head.appendChild(link);
                added++;
            });
            doc.__typostKitCount = wanted.length;
            return added;
        }

        /**
         * Add every wanted kit to every document that lacks it.
         *
         * @return {number} Number of <link> elements added.
         */
        function sync() {
            var added = 0;
            (options.getDocuments() || []).forEach(function(doc) {
                added += addToDocument(doc);
            });
            return added;
        }

        /**
         * Want the kits for these font IDs, then sync.
         *
         * @param {Array} fontIds Numeric font IDs.
         * @return {number} Number of <link> elements added.
         */
        function ensureFontIds(fontIds) {
            var adobeFonts = options.getAdobeFonts() || [];
            (Array.isArray(fontIds) ? fontIds : [fontIds]).forEach(function(id) {
                adobeCssUrlsForFontId(adobeFonts, id).forEach(function(url) {
                    if (wanted.indexOf(url) === -1) {
                        wanted.push(url);
                    }
                });
            });
            return sync();
        }

        return {
            ensureFontIds: ensureFontIds,
            sync: sync,
            wantedUrls: function() { return wanted.slice(); }
        };
    }

    /**
     * Whether two lists differ in length or in any item (by reference).
     *
     * The store keeps a block's attributes object until that block changes,
     * so comparing the per-block attribute references finds an edit anywhere,
     * inside synced patterns and template parts too, without reading text.
     *
     * @param {Array|null} previous Last list seen (null on the first tick).
     * @param {Array}      next     Current list.
     * @return {boolean}
     */
    function listsDiffer(previous, next) {
        if (!previous || !next || previous.length !== next.length) {
            return true;
        }
        for (var i = 0; i < next.length; i++) {
            if (previous[i] !== next[i]) {
                return true;
            }
        }
        return false;
    }

    var api = {
        adobeCssUrlsForFontId: adobeCssUrlsForFontId,
        referencesFromHtml: referencesFromHtml,
        attributeText: attributeText,
        collectFontIdsFromBlocks: collectFontIdsFromBlocks,
        collectFontIdsFromAttributes: collectFontIdsFromAttributes,
        listsDiffer: listsDiffer,
        withReplacements: withReplacements,
        createKitLoader: createKitLoader
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }

    // ---------------------------------------------------------------------
    // Editor wiring
    // ---------------------------------------------------------------------

    if (typeof window === 'undefined' || typeof document === 'undefined' || !root.wp || !root.wp.data) {
        return;
    }

    // typostData is localized onto a script that prints after this one, so
    // read it at call time, never at load time.
    function data() {
        return root.typostData || {};
    }

    function canvasDocuments() {
        var docs = [document];
        var frames = document.querySelectorAll('iframe[name="editor-canvas"]');
        for (var i = 0; i < frames.length; i++) {
            try {
                if (frames[i].contentDocument) {
                    docs.push(frames[i].contentDocument);
                }
            } catch (e) { /* not ready */ }
            if (!frames[i].__typostKitLoadHooked) {
                // A rebuilt canvas fires load on the same iframe element
                frames[i].__typostKitLoadHooked = true;
                frames[i].addEventListener('load', function() { loader.sync(); });
            }
        }
        return docs;
    }

    var loader = createKitLoader({
        getDocuments: canvasDocuments,
        getAdobeFonts: function() { return data().adobeFonts || []; }
    });

    function ensureFontId(fontId) {
        return loader.ensureFontIds(withReplacements([fontId], data().fontReplacements));
    }

    root.typostFontKits = {
        ensureFontId: ensureFontId,
        ensureFontIds: function(ids) {
            return loader.ensureFontIds(withReplacements(ids, data().fontReplacements));
        },
        sync: loader.sync
    };
    // The Glyphs panel asks this name for a kit (it exists on the settings
    // page too, where admin-page.js defines it).
    if (!root.typostAdminFonts) {
        root.typostAdminFonts = { ensureFontId: ensureFontId };
    }

    var lastAttributes = null;
    var pending = null;

    /**
     * One attributes object per block in the editor, in order.
     *
     * getBlocks() is not enough: it leaves out the children of blocks that
     * manage their own (synced patterns, template parts, post content in
     * the template view). getClientIdsWithDescendants() includes them.
     *
     * @param {Object} editor select('core/block-editor').
     * @return {Array}
     */
    function allBlockAttributes(editor) {
        var clientIds = editor.getClientIdsWithDescendants() || [];
        var list = new Array(clientIds.length);
        for (var i = 0; i < clientIds.length; i++) {
            list[i] = editor.getBlockAttributes(clientIds[i]);
        }
        return list;
    }

    function blockEditor() {
        var editor = root.wp.data.select('core/block-editor');
        if (!editor || typeof editor.getClientIdsWithDescendants !== 'function' ||
            typeof editor.getBlockAttributes !== 'function') {
            return null;
        }
        return editor;
    }

    /**
     * Read every block's attributes and, when any changed, load the kits.
     * Runs from the throttle timer, never on each store dispatch.
     */
    function scanBlocks() {
        pending = null;
        var editor = blockEditor();
        if (!editor) {
            return;
        }
        var attributes = allBlockAttributes(editor);
        if (!listsDiffer(lastAttributes, attributes)) {
            return;
        }
        lastAttributes = attributes;
        var ids = collectFontIdsFromAttributes(attributes, data().paragraphStyles);
        loader.ensureFontIds(withReplacements(ids, data().fontReplacements));
    }

    root.wp.data.subscribe(function() {
        if (!blockEditor()) {
            return;
        }
        // Cheap on every tick: a rebuilt canvas has a fresh <head> without
        // the kits. sync() adds nothing when every document has them.
        loader.sync();
        // The subscription fires on every dispatch to any store. Reading
        // every block's attributes costs one lookup per block, so it runs at
        // most once per 250 ms. The timer is not reset on later dispatches,
        // so a steady stream of them cannot postpone the scan forever.
        if (!pending) {
            pending = setTimeout(scanBlocks, 250);
        }
    });
})(typeof window !== 'undefined' ? window : this);
