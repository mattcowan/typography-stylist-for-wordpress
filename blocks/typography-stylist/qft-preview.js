/**
 * Typography Stylist Block - Quick Feature Toggles helpers: the range that
 * an apply wraps, and the cleanup of old live preview spans.
 *
 * Moved out of edit.js unchanged (#356). getRangeForOffsets was a closure
 * inside Edit that read nothing from it, so it lives at module level now.
 *
 * The live preview (applyPreviewStyles, which wrapped the selection in a
 * temporary span.typost-preview-temp and wrote it into the block content)
 * was removed in #371: no control had called it since 1.2.0, when the
 * controls started to apply their value directly. removePreviewSpans stays,
 * because versions before 1.2.0 called the preview from the controls, so
 * content saved by them can contain a preview span.
 */

import { buildTextOffsetMap } from './utils';

// Utility: Remove preview spans from content. Versions before 1.2.0 could
// save one (the live preview wrote it into the block content); no current
// code writes it.
const removePreviewSpans = (htmlContent) => {
	if (!htmlContent) return htmlContent;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;

	// Find all preview spans and unwrap them (preserving child nodes)
	const previewSpans = container.querySelectorAll('span.typost-preview-temp');
	previewSpans.forEach(span => {
		const parent = span.parentNode;
		if (!parent) return;

		// Move all child nodes out of the span (preserves nested elements)
		while (span.firstChild) {
			parent.insertBefore(span.firstChild, span);
		}

		// Remove the now-empty span
		parent.removeChild(span);
	});

	return container.innerHTML;
};

// Helper to create a Range for the given linear text offsets within a container
// Uses buildTextOffsetMap to account for <br> line breaks in offset calculations
const getRangeForOffsets = (rootNode, startOffset, endOffset, docContext) => {
	const textMap = buildTextOffsetMap(rootNode, document);
	let rangeStartNode = null;
	let rangeStartOffset = 0;
	let rangeEndNode = null;
	let rangeEndOffset = 0;

	for (const entry of textMap) {
		if (entry.end > startOffset && !rangeStartNode) {
			rangeStartNode = entry.node;
			rangeStartOffset = startOffset - entry.start;
		}

		if (entry.end >= endOffset && !rangeEndNode) {
			rangeEndNode = entry.node;
			rangeEndOffset = endOffset - entry.start;
			break;
		}
	}

	if (!rangeStartNode || !rangeEndNode) {
		return null;
	}

	const range = docContext.createRange();
	range.setStart(rangeStartNode, rangeStartOffset);
	range.setEnd(rangeEndNode, rangeEndOffset);

	return range;
};

export { removePreviewSpans, getRangeForOffsets };
