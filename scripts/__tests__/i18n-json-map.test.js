/**
 * The map that `wp i18n make-json --use-map` reads (RELEASING.md, step 2).
 * make-json drops each string whose script the map does not name, with no
 * warning, and the string then shows in English.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/i18n-json-map.json'), 'utf8'));

// The scripts that WordPress loads, by their name without .min
const LOADED = ['assets/js/block-editor.js', 'blocks/typography-stylist/build/index.js'];

const templateScripts = () => {
    const template = fs.readFileSync(path.join(ROOT, 'languages/typography-stylist.pot'), 'utf8');
    const references = template.match(/^#: \S+\.js(?=:\d+$)/gm) || [];
    return [...new Set(references.map((line) => line.slice(3)))];
};

describe('scripts/i18n-json-map.json', () => {
    test('names each script that the core template names', () => {
        const scripts = templateScripts();
        expect(scripts).toEqual(expect.arrayContaining(LOADED));
        expect(scripts.filter((file) => !map[file])).toEqual([]);
    });

    test('names each file of the inline editor, and sends it to the script that bundles it', () => {
        const files = fs.readdirSync(path.join(ROOT, 'assets/js/inline-editor')).filter((file) => file.endsWith('.js'));
        expect(files.length).toBeGreaterThan(0);
        files.forEach((file) => {
            expect([file, map[`assets/js/inline-editor/${file}`]]).toEqual([file, 'assets/js/block-editor.js']);
        });
    });

    test('sends strings only to scripts that WordPress loads', () => {
        expect([...new Set(Object.values(map))].sort()).toEqual(LOADED);
    });
});
