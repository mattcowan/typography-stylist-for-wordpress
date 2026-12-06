/**
 * Quick Feature Toggles helpers (qft-preview.js, moved out of edit.js in
 * #356): the range an apply wraps, and the cleanup of the preview spans
 * that versions before 1.2.0 could save. The live preview that wrote them
 * (applyPreviewStyles) was removed in #371.
 */

import { removePreviewSpans, getRangeForOffsets } from '../qft-preview';

function parse(html) {
	const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
	return { doc, container: doc.body.firstChild };
}

describe('removePreviewSpans', () => {
	it('unwraps preview spans and keeps their children', () => {
		expect(removePreviewSpans('Hello <span class="typost-preview-temp" style="letter-spacing: 0.05em">Beautiful <em>big</em></span> World'))
			.toBe('Hello Beautiful <em>big</em> World');
	});

	it('leaves other spans alone', () => {
		const html = 'A <span class="typost-styled" data-features="ss01">B</span> C';
		expect(removePreviewSpans(html)).toBe(html);
	});

	it('returns an empty value unchanged', () => {
		expect(removePreviewSpans('')).toBe('');
		expect(removePreviewSpans(null)).toBe(null);
		expect(removePreviewSpans(undefined)).toBe(undefined);
	});
});

describe('getRangeForOffsets', () => {
	it('covers the text between two offsets', () => {
		const { doc, container } = parse('Hello <b>Beautiful</b> World');
		const range = getRangeForOffsets(container, 6, 15, doc);
		expect(range.toString()).toBe('Beautiful');
	});

	it('counts a <br> as one character', () => {
		const { doc, container } = parse('Line1<br>Line2');
		expect(getRangeForOffsets(container, 6, 11, doc).toString()).toBe('Line2');
	});

	it('returns null past the end of the text', () => {
		const { doc, container } = parse('Short');
		expect(getRangeForOffsets(container, 10, 12, doc)).toBeNull();
	});
});

// The comments in qft-preview.js and edit.js say that no current code writes
// a preview span, so removePreviewSpans only cleans old content (#371). Read
// every source file of the block (tests and the build left out) and find a
// writer: a class name set to typost-preview-temp, in JS or in markup.
describe('preview span writers', () => {
	const fs = require('fs');
	const path = require('path');
	const BLOCK = path.join(__dirname, '..');
	const SKIP = new Set(['__tests__', '__mocks__', 'build', 'node_modules']);

	const sources = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return SKIP.has(entry.name) ? [] : sources(full);
		}
		return /\.jsx?$/.test(entry.name) ? [{ name: path.relative(BLOCK, full), source: fs.readFileSync(full, 'utf8') }] : [];
	});

	const writers = (files) => files
		.filter(({ source }) => /className\s*=\s*['"`][^'"`]*typost-preview-temp|class=\\?['"][^'"]*typost-preview-temp/.test(source))
		.map(({ name }) => name);

	it('no source file of the block writes a preview span', () => {
		const files = sources(BLOCK);
		expect(files.map((f) => f.name)).toEqual(expect.arrayContaining(['edit.js', 'qft-preview.js', path.join('qft', 'spacing-actions.js')]));
		expect(writers(files)).toEqual([]);
	});

	it('finds a writer (control)', () => {
		expect(writers([
			{ name: 'a.js', source: "const span = doc.createElement('span');\nspan.className = 'typost-preview-temp';" },
			{ name: 'b.js', source: 'const html = `<span class="typost-preview-temp">x</span>`;' },
			{ name: 'c.js', source: "container.querySelectorAll('span.typost-preview-temp');" },
		])).toEqual(['a.js', 'b.js']);
	});
});
