/**
 * Typography Stylist - Shared Utility Functions
 *
 * Pure functions extracted for reuse across edit.js, block-editor.js, and tests.
 * These functions have no side effects and can be tested independently.
 */

import { resolveFontSizeUnit, formatFontSizeLength, parseFixedFontSize, pxToRem, resolveStyleFontSizeUnit, resolveSpanFontSizeUnit, getNewFontSizeUnit, getResponsiveZoomNotice, buildResponsiveClamp as buildResponsiveClampForUnit, buildInlineFontSizeValue, buildInlineFontSizeAttributes, isInlineFontSize, sanitizeFontSizeSlider } from '../../assets/js/font-size-units.js';
import { resolveSpanStoredFontWeight } from '../../assets/js/inline-apply-rules.js';
import { TEXT_CASE_VALUES, CASE_DATA_ATTRIBUTES, CASE_CSS_PROPERTIES, normalizeTextCase, isSmallCapsCase, caseDeclarations, caseStyleObject, buildInlineCaseAttributes } from '../../assets/js/text-case.js';
import { buildTextOffsetMap, buildBreakOffsetMap } from '../../assets/js/text-offsets.js';
import { filterToolbarButtons } from '../../assets/js/toolbar-buttons.js';
import { getClosestWeight, normalizeRenderedWeight } from '../../assets/js/font-weights.js';
import { sanitizeFontVariationSettings } from '../../assets/js/font-variation-settings.js';

/**
 * Build a text offset map from a DOM container, accounting for <br> elements.
 *
 * Designed to match WordPress RichText's offset system, where each <br> element
 * (inserted via Shift+Enter) counts as 1 character position. Without this adjustment,
 * offsets from wp.data selectionStart.offset / selectionEnd.offset would be misaligned
 * with text node positions, causing styles to be applied to the wrong character.
 *
 * Returns only text node entries — <br> elements increment the running offset by 1
 * but do not produce entries in the returned array, since they cannot be split or
 * wrapped in <span> elements. Callers iterate the returned entries to find or wrap
 * text at a given offset range.
 *
 * buildBreakOffsetMap() gives the offsets of the <br> elements in the same
 * coordinate space. Both live in assets/js/text-offsets.js, shared with the
 * inline editor's separate build (#357).
 */
export { buildTextOffsetMap, buildBreakOffsetMap };

/**
 * Get the effective text length of a DOM node, counting <br> elements as 1 character.
 *
 * Unlike node.textContent.length which returns 0 for <br> elements,
 * this function counts each <br> as 1 character position to match
 * WordPress RichText's offset system.
 *
 * @param {Node} node - DOM node to measure
 * @return {number} Effective text length including BR characters
 */
export function getEffectiveTextLength(node) {
	if (node.nodeType === Node.TEXT_NODE) {
		return (node.textContent || '').length;
	}
	if (node.nodeName === 'BR') {
		return 1;
	}
	let length = 0;
	for (let i = 0; i < node.childNodes.length; i++) {
		length += getEffectiveTextLength(node.childNodes[i]);
	}
	return length;
}

/**
 * Parse inline features from HTML content at a specific cursor position
 *
 * Finds styled spans in HTML content and extracts OpenType features from the
 * smallest (innermost) span that contains the cursor position.
 *
 * @param {string} htmlContent - HTML content to parse
 * @param {number} cursorStart - Cursor/selection start offset (in text, not HTML)
 * @param {number} cursorEnd - Cursor/selection end offset (in text, not HTML)
 * @return {Array<string>} Array of feature codes (e.g., ['ss02', 'liga'])
 */
export function parseInlineFeaturesAtCursor(htmlContent, cursorStart, cursorEnd) {
	if (!htmlContent || cursorStart === undefined || cursorEnd === undefined) {
		return [];
	}

	// Parse HTML to find styled spans
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const styledSpans = container.querySelectorAll('span.typost-styled');

	// Find the smallest (innermost) span that matches the cursor/selection
	let smallestMatchingSpan = null;
	let smallestSpanSize = Infinity;

	// Build offset map once, reuse for all spans
	const textNodeMap = buildTextOffsetMap(container, doc);

	for (const span of styledSpans) {
		// Find this span's position in the text using pre-built map
		let spanStart = 0;
		let spanEnd = 0;
		let found = false;

		for (const entry of textNodeMap) {
			if (span.contains(entry.node)) {
				if (!found) {
					spanStart = entry.start;
					found = true;
				}
				spanEnd = entry.end;
			}
		}

		// Check if the cursor/selection overlaps with this span
		const isCursor = cursorStart === cursorEnd;
		const isInside = isCursor && found && cursorStart >= spanStart && cursorStart < spanEnd; // Fixed: < instead of <=
		const overlaps = !isCursor && found && cursorStart < spanEnd && cursorEnd > spanStart;

		if (found && (isInside || overlaps)) {
			const spanSize = spanEnd - spanStart;

			// Keep track of the smallest matching span
			if (spanSize < smallestSpanSize) {
				smallestMatchingSpan = span;
				smallestSpanSize = spanSize;
			}
		}
	}

	if (!smallestMatchingSpan) {
		return [];
	}

	// Collect ALL features from this span and any nested typost-styled spans
	// This handles the case where font-size/weight wraps feature spans:
	// <span data-fontsize="..." class="typost-styled"><span data-features="ss01" class="typost-styled">M</span></span>
	const allFeatures = new Set();

	// Extract features from data attribute (preferred - faster and more reliable)
	const dataFeatures = smallestMatchingSpan.getAttribute('data-features');
	if (dataFeatures) {
		dataFeatures.split(',').forEach(f => {
			const trimmed = f.trim();
			if (trimmed) allFeatures.add(trimmed);
		});
	}
	// Tags the raw value turns ON without listing them in data-features (an
	// indexed alternate, "salt" 2) are active too — otherwise their toggle
	// reads "off" while the glyph is visibly on and takes two clicks to clear
	(smallestMatchingSpan.getAttribute('data-feature-settings') || '').split(',').forEach((clause) => {
		const match = clause.trim().match(/^["']([^"']+)["']\s*(\S*)$/);
		if (match && match[2].toLowerCase() !== '0' && match[2].toLowerCase() !== 'off') {
			allFeatures.add(match[1]);
		}
	});

	// ALSO check for typost-styled spans INSIDE this one (nested case)
	// This fixes detection when font-sizing wraps a feature-styled span
	// BUT only include features if cursor is ACTUALLY inside the nested span
	const nestedStyledSpans = smallestMatchingSpan.querySelectorAll('span.typost-styled');
	for (const nested of nestedStyledSpans) {
		// Calculate the text position range for this nested span using pre-built map
		let nestedStart = 0;
		let nestedEnd = 0;
		let nestedFound = false;

		for (const entry of textNodeMap) {
			if (nested.contains(entry.node)) {
				if (!nestedFound) {
					nestedStart = entry.start;
					nestedFound = true;
				}
				nestedEnd = entry.end;
			}
		}

		// Only include features if cursor is inside this nested span
		const isCursor = cursorStart === cursorEnd;
		const isInsideNested = isCursor && nestedFound && cursorStart >= nestedStart && cursorStart < nestedEnd;
		const overlapsNested = !isCursor && nestedFound && cursorStart < nestedEnd && cursorEnd > nestedStart;

		if (nestedFound && (isInsideNested || overlapsNested)) {
			const nestedFeatures = nested.getAttribute('data-features');
			if (nestedFeatures) {
				nestedFeatures.split(',').forEach(f => {
					const trimmed = f.trim();
					if (trimmed) allFeatures.add(trimmed);
				});
			}
		}
	}

	// If we found features from data attributes, return them
	if (allFeatures.size > 0) {
		return Array.from(allFeatures);
	}

	// Fallback: parse from style attribute
	// For backward compatibility with content created before data-features attribute was added
	// All new content (since this attribute was introduced) will have data-features set
	const style = smallestMatchingSpan.getAttribute('style') || '';
	const featureMatch = style.match(/font-feature-settings:\s*([^;]+)/);

	if (featureMatch) {
		// Parse feature codes from CSS and collect into Set
		const styleFeaturesSet = new Set();
		featureMatch[1]
			.split(',')
			.forEach(f => {
				const match = f.trim().match(/["']([^"']+)["']|&quot;([^&]+)&quot;/);
				if (match) {
					const feature = match[1] || match[2];
					if (feature) {
						styleFeaturesSet.add(feature);
					}
				}
			});

		// Also check nested spans for style-based features (fallback)
		// Collect all style-based features from nested spans, consistent with data-attribute logic
		for (const nested of nestedStyledSpans) {
			const nestedStyle = nested.getAttribute('style') || '';
			const nestedMatch = nestedStyle.match(/font-feature-settings:\s*([^;]+)/);
			if (nestedMatch) {
				nestedMatch[1]
					.split(',')
					.forEach(f => {
						const match = f.trim().match(/["']([^"']+)["']|&quot;([^&]+)&quot;/);
						if (match) {
							const feature = match[1] || match[2];
							if (feature) {
								styleFeaturesSet.add(feature);
							}
						}
					});
			}
		}

		// Return combined style-based features if any were found
		if (styleFeaturesSet.size > 0) {
			return Array.from(styleFeaturesSet);
		}
	}

	return [];
}

/**
 * Parse inline font family ID at cursor position
 * Returns the font ID from the data-font-id attribute of the innermost span at the cursor
 * Used for showing correct font in feature previews
 *
 * @param {string} htmlContent - HTML content to parse
 * @param {number} cursorStart - Start offset of cursor/selection
 * @param {number} cursorEnd - End offset of cursor/selection
 * @returns {string|null} Font ID or null if no inline font found
 */
export function parseInlineFontFamilyAtCursor(htmlContent, cursorStart, cursorEnd) {
	if (!htmlContent || cursorStart === undefined || cursorEnd === undefined) {
		return null;
	}

	// Parse HTML to find styled spans with font-family
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const styledSpans = container.querySelectorAll('span[data-font-id]');

	// Find the smallest (innermost) span with data-font-id that matches the cursor/selection
	let smallestMatchingSpan = null;
	let smallestSpanSize = Infinity;

	// Build offset map once, reuse for all spans
	const textNodeMap = buildTextOffsetMap(container, doc);

	for (const span of styledSpans) {
		// Find this span's position in the text using pre-built map
		let spanStart = 0;
		let spanEnd = 0;
		let found = false;

		for (const entry of textNodeMap) {
			if (span.contains(entry.node)) {
				if (!found) {
					spanStart = entry.start;
					found = true;
				}
				spanEnd = entry.end;
			}
		}

		// Check if the cursor/selection overlaps with this span
		const isCursor = cursorStart === cursorEnd;
		const isInside = isCursor && found && cursorStart >= spanStart && cursorStart < spanEnd;
		const overlaps = !isCursor && found && cursorStart < spanEnd && cursorEnd > spanStart;

		if (found && (isInside || overlaps)) {
			const spanSize = spanEnd - spanStart;

			// Keep track of the smallest matching span
			if (spanSize < smallestSpanSize) {
				smallestMatchingSpan = span;
				smallestSpanSize = spanSize;
			}
		}
	}

	if (!smallestMatchingSpan) {
		return null;
	}

	// Return the font family ID
	return smallestMatchingSpan.getAttribute('data-font-id');
}

/**
 * Parse ALL inline style properties from HTML content at a specific cursor position
 *
 * Unified parser that detects features, fontId, fontWeight, fontSize (+ breakpoints),
 * letterSpacing, lineHeight, fitScale, fitShift, plus span boundaries
 * (spanText, spanStart, spanEnd). `disabledFeatures` lists the tags the
 * innermost span turns OFF through a raw data-feature-settings value
 * ("swsh" 0), so a toggle can show "off" for text inside a block that has
 * the feature on.
 *
 * @param {string} htmlContent - HTML content to parse
 * @param {number} cursorStart - Cursor/selection start offset (in text, not HTML)
 * @param {number} cursorEnd - Cursor/selection end offset (in text, not HTML)
 * @return {Object|null} Object with all properties, or null if no styled span at cursor
 */
export function parseInlineStylesAtCursor(htmlContent, cursorStart, cursorEnd) {
	if (!htmlContent || cursorStart === undefined || cursorEnd === undefined) {
		return null;
	}

	try {
		// Parse HTML
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;

		// Get all typost-styled spans
		const spans = container.querySelectorAll('span.typost-styled');
		if (!spans.length) {
			return null;
		}

		// Build text offset map (accounts for <br> line breaks)
		const textNodeMap = buildTextOffsetMap(container, doc);

		// Find spans that overlap cursor position
		let smallestMatchingSpan = null;
		let smallestSpanLength = Infinity;
		let spanStart = 0;
		let spanEnd = 0;

		spans.forEach(span => {
			// Calculate span's text range
			let spanTextStart = Infinity;
			let spanTextEnd = -1;

			textNodeMap.forEach(({ node, start, end }) => {
				if (span.contains(node)) {
					spanTextStart = Math.min(spanTextStart, start);
					spanTextEnd = Math.max(spanTextEnd, end);
				}
			});

			// Check if cursor overlaps this span
			// For collapsed cursor: cursorStart >= spanTextStart && cursorStart < spanTextEnd
			// For selection: cursorStart < spanTextEnd && cursorEnd > spanTextStart
			const overlaps = (cursorStart === cursorEnd)
				? (cursorStart >= spanTextStart && cursorStart < spanTextEnd)
				: (cursorStart < spanTextEnd && cursorEnd > spanTextStart);

			if (overlaps) {
				const spanLength = spanTextEnd - spanTextStart;
				// Keep the smallest (innermost) matching span
				// When lengths are equal, prefer the span that is a descendant of the current smallest
				const isSmallerOrInner = spanLength < smallestSpanLength ||
					(spanLength === smallestSpanLength && smallestMatchingSpan && smallestMatchingSpan.contains(span));

				if (isSmallerOrInner) {
					smallestMatchingSpan = span;
					smallestSpanLength = spanLength;
					spanStart = spanTextStart;
					spanEnd = spanTextEnd;
				}
			}
		});

		if (!smallestMatchingSpan) {
			return null;
		}

		// Extract properties from the innermost span and walk UP to collect inherited properties
		const result = {
			features: [],
			disabledFeatures: [],
			fontId: null,
			fontWeight: null,
			// The weight that renders, from the first span out from the
			// selection that decides one (resolveSpanStoredFontWeight, #254):
			// storedFontWeight is a data-fontweight that renders (no
			// data-style-id on its span, or an inline font-weight with it);
			// styleFontWeight is the weight of a paragraph style, which then
			// overrides any data-fontweight on its own span and further up.
			// fontWeight above stays the raw first data-fontweight.
			storedFontWeight: null,
			styleFontWeight: null,
			// True when the selected text sits in a <strong>/<b> inside the
			// span that gives styleFontWeight: the UA rule (bolder) then sets
			// the weight below the style's class (review of #254).
			boldInsideStyleSpan: false,
			fontStyle: null,
			// data-fontstyle only — never the <em>/<i> fallback below. Rendered
			// consumers (previews, Glyphs face pick) read fontStyle; consumers
			// that persist the value (paragraph style capture) read this, so a
			// selection inside semantic emphasis can't bake italic into a style.
			explicitFontStyle: null,
			fontSize: null,
			// Unit the detected size is written in now (#233): the zoom notice
			// (#234) describes px sizes that keep their slope differently
			fontSizeUnit: null,
			fontSizeMin: null,
			fontSizePreferred: null,
			fontSizeMax: null,
			letterSpacing: null,
			lineHeight: null,
			fitScale: null,
			fitShift: null,
			fontVariationSettings: null,
			// Case (#309): the data-textcase of the first span out from the
			// selection that has one, and its data-fakesmallcaps (absent =
			// allowed). null when no span sets a case.
			textCase: null,
			fakeSmallCaps: null,
			// True when that case only renders through a paragraph style's
			// class: the span has a data-style-id and declares no case
			// property, so the text has no case of its own to reset
			textCaseFromStyle: false,
			spanText: smallestMatchingSpan.textContent || '',
			spanStart: spanStart,
			spanEnd: spanEnd
		};

		// The span whose paragraph style gives styleFontWeight, if any
		let styleWeightSpan = null;

		// Walk up from innermost span to collect properties
		let currentSpan = smallestMatchingSpan;
		while (currentSpan) {
			// Features - ONLY from innermost span (not inherited)
			if (currentSpan === smallestMatchingSpan) {
				// Tags the span turns OFF ("swsh" 0 in data-feature-settings,
				// written by the Glyphs Panel base cell over a block-level
				// feature) — consumers use these to show the toggle as off
				// even though the block itself has the feature on
				// Tags the raw value turns ON without listing them in data-features
				// (an indexed alternate, "salt" 2, lives in the raw value alone)
				// count as active, so their toggle reads "on" and switches the
				// glyph off in one click.
				const rawSettings = currentSpan.getAttribute('data-feature-settings') || '';
				const rawOnTags = [];
				rawSettings.split(',').forEach((clause) => {
					const match = clause.trim().match(/^["']([^"']+)["']\s*(\S*)$/);
					if (!match) {
						return;
					}
					const value = match[2].toLowerCase();
					const list = (value === '0' || value === 'off') ? result.disabledFeatures : rawOnTags;
					if (list.indexOf(match[1]) === -1) {
						list.push(match[1]);
					}
				});
				const featuresAttr = currentSpan.getAttribute('data-features');
				if (featuresAttr) {
					result.features = featuresAttr.split(',').map(f => f.trim()).filter(f => f);
				} else {
					// Fallback: parse from style attribute
					const style = currentSpan.getAttribute('style') || '';
					const featureMatch = style.match(/font-feature-settings:\s*([^;]+)/);
					if (featureMatch) {
						const featureStr = featureMatch[1];
						const features = [];
						const regex = /"([^"]+)"\s+1/g;
						let match;
						while ((match = regex.exec(featureStr))) {
							features.push(match[1]);
						}
						result.features = features;
					}
				}
				rawOnTags.forEach((tag) => {
					if (result.features.indexOf(tag) === -1) {
						result.features.push(tag);
					}
				});
			}

			// FontId - inherited from first ancestor that has it
			if (result.fontId === null) {
				const fontId = currentSpan.getAttribute('data-font-id');
				if (fontId) {
					result.fontId = fontId;
				}
			}

			// FontWeight - inherited from first ancestor that has it
			// fontWeight keeps the raw data-fontweight (the QFT controls and
			// apply paths read it). The weight that renders is decided apart:
			// the first span out from the selection with a stored weight
			// (storedFontWeight) or a style weight (styleFontWeight) wins
			if (result.fontWeight === null) {
				const fontWeight = currentSpan.getAttribute('data-fontweight');
				if (fontWeight) {
					result.fontWeight = fontWeight;
				}
			}
			if (result.storedFontWeight === null && result.styleFontWeight === null) {
				const spanWeight = resolveSpanStoredFontWeight({
					dataWeight: currentSpan.getAttribute('data-fontweight'),
					styleAttr: currentSpan.getAttribute('style'),
					styleId: currentSpan.getAttribute('data-style-id')
				}, typeof window !== 'undefined' && window.typostData ? window.typostData.paragraphStyles : null);
				if (spanWeight.stored) {
					result.storedFontWeight = spanWeight.stored;
				} else if (spanWeight.styleWeight) {
					result.styleFontWeight = spanWeight.styleWeight;
					styleWeightSpan = currentSpan;
				}
			}

			// FontStyle - inherited from first ancestor that has it
			if (result.fontStyle === null) {
				const fontStyle = currentSpan.getAttribute('data-fontstyle');
				if (fontStyle) {
					result.fontStyle = fontStyle;
					result.explicitFontStyle = fontStyle;
				}
			}

			// FontSize - inherited from first ancestor that has it
			if (result.fontSize === null) {
				const fontSize = currentSpan.getAttribute('data-fontsize');
				if (fontSize) {
					result.fontSize = fontSize;
					result.fontSizeUnit = resolveSpanFontSizeUnit({
						sizeChanged: false,
						newUnit: getNewFontSizeUnit(),
						spanStyle: currentSpan.getAttribute('style'),
						styleId: currentSpan.getAttribute('data-style-id'),
						styles: typeof window !== 'undefined' && window.typostData ? window.typostData.paragraphStyles : null
					});
					// Also get breakpoints if responsive
					if (fontSize === 'responsive') {
						const min = currentSpan.getAttribute('data-fontsize-min');
						const preferred = currentSpan.getAttribute('data-fontsize-preferred');
						const max = currentSpan.getAttribute('data-fontsize-max');
						if (min) result.fontSizeMin = parseInt(min, 10);
						if (preferred) result.fontSizePreferred = parseInt(preferred, 10);
						if (max) result.fontSizeMax = parseInt(max, 10);
					}
				}
			}

			// LetterSpacing - inherited from first ancestor that has it
			if (result.letterSpacing === null) {
				const letterSpacingAttr = currentSpan.getAttribute('data-letterspacing');
				if (letterSpacingAttr) {
					result.letterSpacing = parseInt(letterSpacingAttr, 10);
				} else {
					// Fallback: parse from style attribute
					const style = currentSpan.getAttribute('style') || '';
					const lsMatch = style.match(/letter-spacing:\s*([-\d.]+)em/);
					if (lsMatch) {
						result.letterSpacing = Math.round(parseFloat(lsMatch[1]) * 1000);
					}
				}
			}

			// LineHeight - inherited from first ancestor that has it
			if (result.lineHeight === null) {
				const lineHeightAttr = currentSpan.getAttribute('data-lineheight');
				if (lineHeightAttr) {
					result.lineHeight = parseFloat(lineHeightAttr);
				} else {
					// Fallback: parse from style attribute
					const style = currentSpan.getAttribute('style') || '';
					const lhMatch = style.match(/line-height:\s*([\d.]+)/);
					if (lhMatch) {
						result.lineHeight = parseFloat(lhMatch[1]);
					}
				}
			}

			// FitScale - inherited from first ancestor that has it. Data-attr
			// only: a bare "font-size: Nem" declaration is ambiguous (could be
			// a hand-authored size), so no style-string fallback.
			if (result.fitScale === null) {
				const fitScaleAttr = currentSpan.getAttribute('data-fitscale');
				if (fitScaleAttr) {
					const parsed = parseFloat(fitScaleAttr);
					if (!isNaN(parsed)) {
						result.fitScale = parsed;
					}
				}
			}

			// FitShift - inherited from first ancestor that has it (data-attr only)
			if (result.fitShift === null) {
				const fitShiftAttr = currentSpan.getAttribute('data-fitshift');
				if (fitShiftAttr) {
					const parsed = parseFloat(fitShiftAttr);
					if (!isNaN(parsed)) {
						result.fitShift = parsed;
					}
				}
			}

			// FontVariationSettings - inherited from first ancestor that has it
			if (result.fontVariationSettings === null) {
				const fvsAttr = currentSpan.getAttribute('data-font-variation-settings');
				if (fvsAttr) {
					result.fontVariationSettings = fvsAttr;
				}
			}

			// Case - inherited from first ancestor that has it (#309)
			if (result.textCase === null) {
				const spanCase = normalizeTextCase(currentSpan.getAttribute('data-textcase'));
				if (spanCase) {
					result.textCase = spanCase;
					result.fakeSmallCaps = currentSpan.getAttribute('data-fakesmallcaps') !== 'false';
					const declared = parseStyleString(currentSpan.getAttribute('style'));
					result.textCaseFromStyle = !!currentSpan.getAttribute('data-style-id') &&
						!CASE_CSS_PROPERTIES.some((prop) => prop in declared);
				}
			}

			// Walk up to parent span.typost-styled (if any)
			// Use parentElement.closest() to skip the current span and find the next ancestor
			if (currentSpan.parentElement) {
				currentSpan = currentSpan.parentElement.closest('span.typost-styled');
			} else {
				currentSpan = null;
			}
		}

		// FontStyle fallback: semantic italic (<em>/<i>) around the selection
		// still renders the italic face — previews must know about it
		if (result.fontStyle === null && smallestMatchingSpan.closest('em, i')) {
			result.fontStyle = 'italic';
		}

		// <strong>/<b> below the style span: every selected text node's
		// closest bold element sits inside that span (same coverage rule as
		// detectStrongBoldAtRange). Bold outside the span loses to the class.
		if (styleWeightSpan) {
			let sawNode = false;
			let allBold = true;
			textNodeMap.forEach(({ node, start, end }) => {
				const overlaps = (cursorStart === cursorEnd)
					? (cursorStart >= start && cursorStart < end)
					: (cursorStart < end && cursorEnd > start);
				if (!overlaps) {
					return;
				}
				sawNode = true;
				const bold = node.parentElement ? node.parentElement.closest('strong, b') : null;
				if (!bold || !styleWeightSpan.contains(bold)) {
					allBold = false;
				}
			});
			result.boldInsideStyleSpan = sawNode && allBold;
		}

		return result;

	} catch (error) {
		return null;
	}
}

/**
 * Update a span property in-place (for collapsed cursor)
 *
 * @param {string} htmlContent - HTML content
 * @param {number} cursorOffset - Cursor position
 * @param {string} propertyDataAttr - Data attribute to check (e.g., 'data-letterspacing')
 * @param {string} newValue - New attribute value
 * @param {string} styleProperty - CSS property name
 * @param {string} styleValue - CSS value
 * @param {Object} [extraAttributes] - More attributes for the same span; a
 *        null value removes that attribute (the case's data-fakesmallcaps, #309)
 * @return {Object} { success: boolean, content: string }
 */
export function updateSpanPropertyInPlace(htmlContent, cursorOffset, propertyDataAttr, newValue, styleProperty, styleValue, extraAttributes) {
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;

		// Find span at cursor that has the property
		const spans = container.querySelectorAll('span.typost-styled');
		if (!spans.length) {
			return { success: false, content: htmlContent };
		}

		// Build text offset map (accounts for <br> line breaks)
		const textNodeMap = buildTextOffsetMap(container, doc);

		// Find span at cursor
		let targetSpan = null;
		spans.forEach(span => {
			let spanStart = Infinity, spanEnd = -1;
			textNodeMap.forEach(({ node, start, end }) => {
				if (span.contains(node)) {
					spanStart = Math.min(spanStart, start);
					spanEnd = Math.max(spanEnd, end);
				}
			});
			if (cursorOffset >= spanStart && cursorOffset < spanEnd) {
				if (!targetSpan) targetSpan = span;
			}
		});

		if (!targetSpan) {
			return { success: false, content: htmlContent };
		}

		// Walk up to find span that HAS the property, or use innermost span if none found
		let spanWithProperty = null;
		let current = targetSpan;
		while (current) {
			if (current.hasAttribute(propertyDataAttr)) {
				spanWithProperty = current;
				break;
			}
			current = current.parentElement?.closest('span.typost-styled');
		}

		// If no span has the property yet, add it to the innermost span at cursor
		if (!spanWithProperty) {
			spanWithProperty = targetSpan;
		}

		// Update the property
		const previousValue = spanWithProperty.getAttribute(propertyDataAttr);
		spanWithProperty.setAttribute(propertyDataAttr, newValue);
		Object.keys(extraAttributes || {}).forEach((name) => {
			const value = extraAttributes[name];
			if (value === null || value === undefined) {
				spanWithProperty.removeAttribute(name);
			} else {
				spanWithProperty.setAttribute(name, String(value));
			}
		});

		// A font CHANGE leaves any legacy family-name attribute stale
		// (rendering keys off data-font-id since v1.1.6); same-font re-applies
		// keep a still-accurate data-font
		if (propertyDataAttr === 'data-font-id' && String(newValue) !== String(previousValue || '')) {
			spanWithProperty.removeAttribute('data-font');
		}

		// Update style attribute
		const styleObj = parseStyleString(spanWithProperty.getAttribute('style'));
		styleObj[styleProperty] = styleValue;
		spanWithProperty.setAttribute('style', buildStyleString(styleObj));

		return { success: true, content: container.innerHTML };
	} catch (error) {
		return { success: false, content: htmlContent };
	}
}

/**
 * Split span into segments (for partial selection with same property)
 *
 * @param {string} htmlContent - HTML content
 * @param {number} startOffset - Selection start
 * @param {number} endOffset - Selection end
 * @param {string} propertyDataAttr - Data attribute to check
 * @param {Object} newAttributes - Attributes for selection segment
 * @param {string} newStyleString - Style for selection segment
 * @return {Object} { success: boolean, content: string }
 */
export function splitSpanAndApply(htmlContent, startOffset, endOffset, propertyDataAttr, newAttributes, newStyleString) {
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;

		// Find parent span with the property
		const spans = container.querySelectorAll('span.typost-styled');
		if (!spans.length) {
			return { success: false, content: htmlContent };
		}

		// Build text offset map (accounts for <br> line breaks). Breaks are
		// ranged too: a span's extent must include a trailing <br> (one
		// RichText position) or a selection of that break finds no parent
		// and the caller falls through to block-level handling (review of
		// PR #193). The segment builder below already treats <br> as an
		// atomic node of length 1.
		const textNodeMap = buildTextOffsetMap(container, doc);
		const offsetEntries = textNodeMap.concat(buildBreakOffsetMap(container, doc));

		// Find parent span that has the property and overlaps selection
		let parentSpan = null;
		let parentStart = 0, parentEnd = 0;

		spans.forEach(span => {
			if (!span.hasAttribute(propertyDataAttr)) return;

			let spanStart = Infinity, spanEnd = -1;
			offsetEntries.forEach(({ node, start, end }) => {
				if (span.contains(node)) {
					spanStart = Math.min(spanStart, start);
					spanEnd = Math.max(spanEnd, end);
				}
			});

			const overlaps = startOffset < spanEnd && endOffset > spanStart;
			if (overlaps && !parentSpan) {
				parentSpan = span;
				parentStart = spanStart;
				parentEnd = spanEnd;
			}
		});

		if (!parentSpan) {
			return { success: false, content: htmlContent };
		}

		// Check if selection covers entire span
		if (startOffset <= parentStart && endOffset >= parentEnd) {
			return { success: false, content: htmlContent };
		}

		// Check for nested child spans crossing boundaries
		const childSpans = parentSpan.querySelectorAll('span.typost-styled');
		for (let child of childSpans) {
			let childStart = Infinity, childEnd = -1;
			offsetEntries.forEach(({ node, start, end }) => {
				if (child.contains(node)) {
					childStart = Math.min(childStart, start);
					childEnd = Math.max(childEnd, end);
				}
			});
			// Child is safe if entirely within one segment
			const entirelyInBefore = childEnd <= startOffset;
			const entirelyInSelection = childStart >= startOffset && childEnd <= endOffset;
			const entirelyInAfter = childStart >= endOffset;
			const isEntirelyWithinOneSegment = entirelyInBefore || entirelyInSelection || entirelyInAfter;

			if (!isEntirelyWithinOneSegment) {
				return { success: false, content: htmlContent };
			}
		}

		// Clone parent attributes and parse styles
		const parentAttrs = {};
		for (let attr of parentSpan.attributes) {
			parentAttrs[attr.name] = attr.value;
		}

		// Parse parent + new styles and merge (new wins per property)
		const parentStyleObj = parseStyleString(parentAttrs.style);
		const newStyleObj = parseStyleString(newStyleString);
		const mergedStyleObj = { ...parentStyleObj, ...newStyleObj };
		const mergedAttrs = { ...parentAttrs, ...newAttributes };

		// Variation-axis values are font-specific: when this apply CHANGES the
		// font, the parent's axis settings must not carry into the new-font
		// segment (the before/after segments keep the old font and keep theirs)
		if (newAttributes['data-font-id'] !== undefined &&
			String(newAttributes['data-font-id']) !== String(parentAttrs['data-font-id'] || '')) {
			delete mergedAttrs['data-font-variation-settings'];
			delete mergedStyleObj['font-variation-settings'];
			// The legacy family-name attribute would likewise go stale on the
			// new-font segment (rendering keys off data-font-id since v1.1.6)
			if (newAttributes['data-font'] === undefined) {
				delete mergedAttrs['data-font'];
			}
		}
		const mergedStyleString = buildStyleString(mergedStyleObj);

		// Split by iterating through parent's childNodes and tracking text offsets
		const selStart = startOffset - parentStart;
		const selEnd = endOffset - parentStart;
		let currentPos = 0;
		const segments = { before: [], selection: [], after: [] };

		// Classify an atomic (unsplittable) node into a segment by its position
		function classifyAtomicNode(html, nodeStart, nodeLength) {
			const nodeEnd = nodeStart + nodeLength;
			if (nodeEnd <= selStart) {
				segments.before.push(html);
			} else if (nodeStart >= selEnd) {
				segments.after.push(html);
			} else if (nodeStart >= selStart && nodeEnd <= selEnd) {
				segments.selection.push(html);
			}
			// If node spans boundaries, it was already rejected by boundary check
			currentPos += nodeLength;
		}

		function processNode(node) {
			if (node.nodeType === Node.TEXT_NODE) {
				const text = node.textContent || '';
				const nodeStart = currentPos;
				const nodeEnd = currentPos + text.length;

				// Determine which segment(s) this text belongs to
				if (nodeEnd <= selStart) {
					segments.before.push(text);
				} else if (nodeStart >= selEnd) {
					segments.after.push(text);
				} else if (nodeStart >= selStart && nodeEnd <= selEnd) {
					segments.selection.push(text);
				} else {
					// Text spans multiple segments - split it
					if (nodeStart < selStart) {
						segments.before.push(text.substring(0, selStart - nodeStart));
					}
					const inSelStart = Math.max(0, selStart - nodeStart);
					const inSelEnd = Math.min(text.length, selEnd - nodeStart);
					if (inSelEnd > inSelStart) {
						segments.selection.push(text.substring(inSelStart, inSelEnd));
					}
					if (nodeEnd > selEnd) {
						segments.after.push(text.substring(selEnd - nodeStart));
					}
				}
				currentPos += text.length;
			} else if (node.nodeName === 'BR') {
				classifyAtomicNode(node.outerHTML, currentPos, 1);
			} else if (node.nodeType === Node.ELEMENT_NODE) {
				classifyAtomicNode(node.outerHTML, currentPos, getEffectiveTextLength(node));
			}
		}

		Array.from(parentSpan.childNodes).forEach(processNode);

		// Build replacement HTML. Attribute values MUST be escaped — variation
		// and feature settings contain double quotes ('"wght" 628') that would
		// otherwise terminate the attribute and corrupt the span.
		const escapeAttr = (value) => String(value)
			.replace(/&/g, '&amp;')
			.replace(/"/g, '&quot;');
		const spanOpen = (attrs, styleValue) => {
			let open = `<span class="typost-styled"`;
			for (let key in attrs) {
				if (key !== 'class' && key !== 'style') open += ` ${key}="${escapeAttr(attrs[key])}"`;
			}
			return open + ` style="${escapeAttr(styleValue || '')}">`;
		};

		let html = '';
		if (segments.before.length > 0) {
			html += spanOpen(parentAttrs, parentAttrs.style) + `${segments.before.join('')}</span>`;
		}

		html += spanOpen(mergedAttrs, mergedStyleString) + `${segments.selection.join('')}</span>`;

		if (segments.after.length > 0) {
			html += spanOpen(parentAttrs, parentAttrs.style) + `${segments.after.join('')}</span>`;
		}

		// Replace parent span
		const tempDiv = doc.createElement('div');
		tempDiv.innerHTML = html;
		parentSpan.replaceWith(...tempDiv.childNodes);

		return { success: true, content: container.innerHTML };
	} catch (error) {
		return { success: false, content: htmlContent };
	}
}

/**
 * Parse a CSS style string into a property→value object.
 *
 * The canonical style parser for the plugin (see
 * docs/decisions/archive/refactor-style-string-helpers.md). Splits declarations on ';' and each
 * declaration on the FIRST ':' only — values containing colons survive intact.
 * Property names are trimmed and lowercased; malformed declarations are
 * skipped. Duplicate properties collapse to the last value at the first
 * position (plugin-generated styles never contain duplicates).
 *
 * NOTE: save.js keeps its own inline parse on purpose — save output must stay
 * byte-stable for block validation.
 *
 * @since 2.2.0
 * @param {string} styleString CSS style string (e.g. "font-size: 20px; font-weight: 700")
 * @return {Object} Property→value map (insertion order preserved)
 */
export function parseStyleString(styleString) {
	const styleObj = {};
	String(styleString || '').split(';').forEach((decl) => {
		const colon = decl.indexOf(':');
		if (colon <= 0) {
			return;
		}
		const prop = decl.slice(0, colon).trim().toLowerCase();
		const value = decl.slice(colon + 1).trim();
		if (prop && value) {
			styleObj[prop] = value;
		}
	});
	return styleObj;
}

/**
 * Build a CSS style string from a property→value object.
 *
 * Inverse of parseStyleString(): "prop: value" pairs joined with "; ".
 *
 * @since 2.2.0
 * @param {Object} styleObj Property→value map
 * @return {string} CSS style string ('' for an empty object)
 */
export function buildStyleString(styleObj) {
	return Object.entries(styleObj || {})
		.map(([prop, value]) => `${prop}: ${value}`)
		.join('; ');
}

/**
 * Resolve the block-level font-family value for editor rendering.
 *
 * Must stay in parity with save.js: fontId wins and emits the CSS variable
 * (so font replacements keep working), the fontFamily string is the fallback
 * for legacy/custom fonts. The editor previously gated on the fontFamily
 * STRING attribute alone, so a block carrying only fontId — valid content the
 * frontend renders correctly — showed the theme's inherited font in the
 * editor, and fit measurement measured the wrong font's advance widths.
 *
 * @since 2.3.0
 * @param {number|string} fontId     Numeric font id attribute. Judged by JS
 *                                   truthiness, same as save.js: any falsy
 *                                   value (0, '', null, undefined) is unset,
 *                                   and a truthy string ('42', even '0')
 *                                   emits the variable — parity over lint.
 * @param {string}        fontFamily Font family string attribute
 * @return {string} CSS font-family value, or '' when neither is set
 */
export function resolveBlockFontFamilyStyle(fontId, fontFamily) {
	if (fontId) {
		return `var(--font-${fontId})`;
	}
	return fontFamily || '';
}

/**
 * Maximum number of nested typost-styled spans (font size wrapping weight
 * wrapping features, etc.). Conservative limit - can increase if the
 * approach proves reliable. Single source for the validation below AND the
 * message the editor shows when an apply hits it, so the two cannot drift.
 *
 * @since 2.3.0
 */
export const MAX_NESTING_DEPTH = 3;

/**
 * Validate nesting depth before applying styling
 * Prevents creating excessive nesting (max MAX_NESTING_DEPTH levels)
 *
 * @param {Element} element - Starting element to check depth from
 * @return {Object} { valid: boolean, depth: number, error: string|null }
 */
export function validateNestingDepth(element) {
	let depth = 0;
	let current = element;

	while (current && current.classList && current.classList.contains('typost-styled')) {
		depth++;
		if (depth > MAX_NESTING_DEPTH) {
			return {
				valid: false,
				depth: depth,
				error: `Maximum nesting depth (${MAX_NESTING_DEPTH}) exceeded`
			};
		}
		current = current.parentElement;
	}

	return { valid: true, depth: depth, error: null };
}

/**
 * Describe an inline apply that both application strategies refused, for
 * the Quick Feature Toggles modal to show and announce.
 *
 * Every apply path in edit.js ends in applyStylingSafeStringMethod(), whose
 * failure used to be a silent return: the content stayed as it was, the
 * control kept the value it never applied, and nothing was announced (QA
 * finding E-5). The nesting-limit error is the one an author can act on
 * (select the whole styled text so the merge path runs instead of a
 * fourth level), so it gets its own message; everything else gets a
 * generic one.
 *
 * Strings resolve through wp.i18n when it is loaded (the editor) and fall
 * back to the English source otherwise (Jest), matching the bundled
 * modules' pattern — utils.js stays importable without the i18n package.
 *
 * @since 2.3.0
 * @param {string|null|undefined} error Error string from the apply helpers
 * @return {{message: string, isNestingLimit: boolean}}
 */
export function describeInlineApplyFailure(error) {
	const i18n = (typeof window !== 'undefined' && window.wp && window.wp.i18n) || null;
	const __ = i18n && typeof i18n.__ === 'function' ? i18n.__ : (text) => text;
	const sprintf = i18n && typeof i18n.sprintf === 'function'
		? i18n.sprintf
		: (template, ...args) => template.replace(/%[ds]/g, () => String(args.shift()));

	const isNestingLimit = typeof error === 'string' && /nesting depth/i.test(error);

	if (isNestingLimit) {
		return {
			message: sprintf(
				/* translators: %d: maximum number of nested styled spans */
				__('Maximum nesting depth (%d) reached. Select the whole styled text to change it.', 'typography-stylist'),
				MAX_NESTING_DEPTH
			),
			isNestingLimit: true
		};
	}

	return {
		message: __('The styling could not be applied to this selection.', 'typography-stylist'),
		isNestingLimit: false
	};
}

/**
 * Whether a NEW nested typost-styled span may be created under this element.
 *
 * validateNestingDepth() validates an existing chain (depth 3 passes); this
 * asks the forward-looking question — creating a child span adds a level, so
 * an element already at depth 3 must refuse. Used by every wrap/nest path so
 * the max-3 rule holds regardless of which application strategy runs.
 *
 * @since 2.2.0
 * @param {Element} element Element the new span would be created under
 * @return {boolean}
 */
export function canCreateNestedSpan(element) {
	const check = validateNestingDepth(element);
	return check.valid && check.depth < MAX_NESTING_DEPTH;
}

/**
 * Merge new styling into an existing typost-styled span (entire-span apply).
 *
 * The single home for the merge rules previously duplicated between
 * applyOrMergeStyling() and applyStylingSafeStringMethod():
 * - attributes the caller doesn't set are preserved (font, sizes, weight,
 *   spacing, line-height, fit scale/shift), including their style declarations;
 * - data-features merge and deduplicate; font-feature-settings rebuilds from
 *   the merged set, honoring raw indexed alternates in data-feature-settings
 *   (e.g. '"salt" 2' — plain '"tag" 1' entries are added only for tags the
 *   raw value doesn't already cover), except that a tag the caller applies
 *   drops any '"tag" 0' clause the raw value held for it (see
 *   pruneRawFeatureSettings), so a toggle can undo a Glyphs Panel base-cell
 *   "off";
 * - a font CHANGE (explicit data-font-id differing from the span's) removes
 *   font-variation-settings (axis values are font-specific) and any legacy
 *   data-font family name (it would go stale; rendering keys off data-font-id).
 *
 * Mutates both the span and the passed attributes object (preservation writes
 * into it — callers construct fresh attribute literals per call).
 *
 * @since 2.2.0
 * @param {Element} span        Existing typost-styled span (entire text selected)
 * @param {Object}  attributes  Attributes to apply
 * @param {string}  styleString CSS style string to apply
 * @return {boolean} Always true (kept for caller return-contract symmetry)
 */
export function mergeTypostSpanStyling(span, attributes, styleString) {
	// Font change detection must precede preservation (preservation may copy
	// the span's own font id into attributes, which is not a "change")
	const fontChanging = Object.prototype.hasOwnProperty.call(attributes, 'data-font-id') &&
		attributes['data-font-id'] !== null && attributes['data-font-id'] !== undefined &&
		String(attributes['data-font-id']) !== String(span.getAttribute('data-font-id') || '');

	// PRESERVE existing inline attributes that caller isn't explicitly setting
	// This prevents losing inline font-family when applying line-height, etc.
	const attributesToPreserve = ['data-font-id', 'data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max', 'data-fontweight', 'data-fontstyle', 'data-letterspacing', 'data-lineheight', 'data-fitscale', 'data-fitshift'];
	const preservedAttributes = {};
	attributesToPreserve.forEach(attr => {
		if (!Object.prototype.hasOwnProperty.call(attributes, attr) && span.hasAttribute(attr)) {
			attributes[attr] = span.getAttribute(attr);
			preservedAttributes[attr] = true;
		}
	});

	// ALWAYS preserve existing features and merge with new ones
	const existingFeatures = span.getAttribute('data-features') || '';
	const existingFeaturesArray = existingFeatures ? existingFeatures.split(',').map(f => f.trim()).filter(f => f) : [];
	let mergedFeatures = [];

	Object.keys(attributes).forEach(key => {
		if (key === 'data-features') {
			// Merge features (combine existing + new, deduplicate)
			const newFeatures = attributes[key] ? attributes[key].split(',').map(f => f.trim()) : [];
			const combined = [...new Set([...existingFeaturesArray, ...newFeatures])].filter(f => f);
			if (combined.length > 0) {
				span.setAttribute('data-features', combined.join(','));
				mergedFeatures = combined;
			}
		} else {
			// For other attributes, new value overwrites old (or preserved value)
			if (attributes[key] !== null && attributes[key] !== undefined && attributes[key] !== '') {
				span.setAttribute(key, String(attributes[key]));
			}
		}
	});

	// If we didn't merge features but there are existing features, keep them for the style rebuild
	if (mergedFeatures.length === 0 && existingFeaturesArray.length > 0) {
		mergedFeatures = existingFeaturesArray;
	}

	if (fontChanging) {
		span.removeAttribute('data-font-variation-settings');
		// The legacy family-name attribute goes stale on a font change — the
		// QFT passes only data-font-id, so drop it unless explicitly re-set
		if (!Object.prototype.hasOwnProperty.call(attributes, 'data-font')) {
			span.removeAttribute('data-font');
		}
	}

	// Style merge — also runs on feature-only merges so font-feature-settings
	// rebuilds even without a style string
	if (styleString || mergedFeatures.length > 0 || fontChanging) {
		const newStyleObj = parseStyleString(span.getAttribute('style'));

		// Map of data attributes to their corresponding style properties
		// Used to prevent overwriting styles for preserved attributes
		const stylePropertyMap = {
			'data-font-id': 'font-family',
			'data-fontweight': 'font-weight',
			'data-fontstyle': 'font-style',
			'data-fontsize': 'font-size',
			'data-letterspacing': 'letter-spacing',
			'data-lineheight': 'line-height',
			'data-fitscale': 'font-size',
			'data-fitshift': 'vertical-align'
		};

		Object.entries(parseStyleString(styleString)).forEach(([prop, value]) => {
			// Special case: always override font-family when setting new font
			if (prop === 'font-family' && Object.prototype.hasOwnProperty.call(attributes, 'data-font-id')) {
				newStyleObj[prop] = value;
				return;
			}
			let shouldPreserveExisting = false;
			for (const [dataAttr, styleProp] of Object.entries(stylePropertyMap)) {
				if (preservedAttributes[dataAttr] && prop === styleProp) {
					shouldPreserveExisting = true;
					break;
				}
			}
			if (!shouldPreserveExisting) {
				newStyleObj[prop] = value;
			}
		});

		// Rebuild font-feature-settings from the merged feature set, honoring
		// raw indexed alternates (data-feature-settings)
		if (mergedFeatures.length > 0) {
			let raw = (attributes['data-feature-settings'] || span.getAttribute('data-feature-settings') || '');
			// A tag the caller is applying overrides an "off" clause the raw
			// value holds for it ("swsh" 0 from the Glyphs Panel base cell) —
			// the raw precedence below would otherwise make the toggle inert
			const incomingTags = attributes['data-features']
				? String(attributes['data-features']).split(',').map(f => f.trim()).filter(f => f)
				: [];
			const prunedRaw = incomingTags.reduce((value, tag) => pruneRawFeatureSettings(value, tag, true), raw);
			if (prunedRaw !== raw) {
				raw = prunedRaw;
				if (raw) {
					span.setAttribute('data-feature-settings', raw);
					attributes['data-feature-settings'] = raw;
				} else {
					span.removeAttribute('data-feature-settings');
					delete attributes['data-feature-settings'];
				}
			}
			const plain = mergedFeatures
				.filter(f => raw.indexOf(`"${f}"`) === -1)
				.map(f => `"${f}" 1`)
				.join(', ');
			newStyleObj['font-feature-settings'] = raw ? (plain ? `${raw}, ${plain}` : raw) : plain;
		}

		if (fontChanging) {
			delete newStyleObj['font-variation-settings'];
		}

		span.setAttribute('style', buildStyleString(newStyleObj));
	}

	return true;
}

/**
 * Apply or merge styling to a selection, avoiding nested typost-styled spans
 *
 * This function checks if the selected range is already inside an typost-styled span.
 * If yes, it merges the new attributes into the existing span.
 * If no, it creates a new span wrapper.
 *
 * @param {Range} range - DOM range representing the selection
 * @param {Object} attributes - Attributes to apply (data-features, data-fontsize, etc.)
 * @param {string} styleString - CSS style string to apply
 * @param {Document} doc - Document context for creating elements
 * @return {boolean} True if successful, false otherwise
 */
export function applyOrMergeStyling(range, attributes, styleString, doc) {
	try {
		// Check if the range is entirely within a single typost-styled span
		let commonAncestor = range.commonAncestorContainer;

		// If the common ancestor is a text node, get its parent element
		if (commonAncestor.nodeType === Node.TEXT_NODE) {
			commonAncestor = commonAncestor.parentElement;
		}

		// Find the closest typost-styled span (if any)
		const existingSpan = commonAncestor.closest('span.typost-styled');

		if (existingSpan) {
			// Check if the entire selection is within this span
			const isEntirelyWithin = existingSpan.contains(range.startContainer) &&
			                        existingSpan.contains(range.endContainer);

			if (isEntirelyWithin) {
				// Merge only when the selection covers the ENTIRE span text;
				// a partial selection falls through to create a nested span
				const spanText = existingSpan.textContent || '';
				const selectedText = range.toString();
				if (spanText === selectedText) {
					return mergeTypostSpanStyling(existingSpan, attributes, styleString);
				}
			}
		}

		// No merge target — a new wrapper span will be created. Refuse when
		// that would exceed the nesting limit (merges above are always fine)
		if (commonAncestor && !canCreateNestedSpan(commonAncestor)) {
			return false;
		}

		// No existing span found or selection spans multiple elements - create new wrapper
		const span = doc.createElement('span');
		span.className = 'typost-styled';

		Object.keys(attributes).forEach(key => {
			span.setAttribute(key, attributes[key]);
		});

		if (styleString) {
			span.setAttribute('style', styleString);
		}

		range.surroundContents(span);
		// Make the applied properties win inside any wrapped styled spans
		// (their own declarations would otherwise override the wrapper's)
		overrideStylingInDescendantSpans(span, attributes, styleString);
		return true;

	} catch (error) {
		return false;
	}
}

/**
 * Validate that a DOM Range matches the expected text selection
 *
 * Prevents bugs where invalid ranges wrap entire content instead of selection.
 *
 * @param {Range} range - The DOM range to validate
 * @param {string} expectedText - The text we expect the range to contain
 * @param {number} expectedLength - Expected character count
 * @return {Object} { valid: boolean, reason: string }
 */
export function validateRangeMatchesSelection(range, expectedText, expectedLength) {
	if (!range) {
		return { valid: false, reason: 'Range is null' };
	}

	if (!expectedText || expectedLength === 0) {
		return { valid: false, reason: 'Empty selection' };
	}

	try {
		const rangeText = range.toString();

		// Check exact match
		if (rangeText === expectedText) {
			return { valid: true, reason: 'Exact match' };
		}

		// Check trimmed match (handles whitespace differences)
		if (rangeText.trim() === expectedText.trim()) {
			return { valid: true, reason: 'Trimmed match' };
		}

		// Check length match (handles HTML entities)
		if (rangeText.length === expectedLength) {
			return { valid: true, reason: 'Length match' };
		}

		return {
			valid: false,
			reason: `Mismatch: expected "${expectedText}" (${expectedLength} chars), got "${rangeText}" (${rangeText.length} chars)`
		};
	} catch (error) {
		return { valid: false, reason: `Error: ${error.message}` };
	}
}

/**
 * Apply styling to a selection that covers only <br> elements.
 *
 * Two shapes: the breaks are the whole content of one typost span whose
 * range equals the selection (a paragraph style is being replaced on a
 * break-only span), which merges into that span like any whole-span
 * selection; or the breaks are contiguous siblings under one parent, which
 * get wrapped in a new span. Anything else (breaks under different
 * parents) is left to the caller's failure path.
 *
 * @param {Element}  container   Parsed content container
 * @param {Document} doc         Owning document
 * @param {number}   startOffset Selection start
 * @param {number}   endOffset   Selection end (exclusive)
 * @param {Object}   attributes  Attributes to apply
 * @param {string}   styleString Inline style to apply
 * @returns {{success: boolean, content: string, error: null}|null} null when
 *          the selection holds no breaks or they cannot be wrapped
 */
function applyStylingToBreaks(container, doc, startOffset, endOffset, attributes, styleString) {
	const breaks = buildBreakOffsetMap(container, doc).filter((entry) =>
		entry.start < endOffset && entry.end > startOffset
	);
	if (!breaks.length) {
		return null;
	}
	const parent = breaks[0].node.parentNode;
	if (!parent || breaks.some((entry) => entry.node.parentNode !== parent)) {
		return null;
	}
	const first = breaks[0].node;
	const last = breaks[breaks.length - 1].node;

	// Whole-span selection: the span holds exactly these breaks
	const isTypostSpan = parent.classList && parent.classList.contains('typost-styled');
	const spanHoldsOnlyTheseBreaks = isTypostSpan &&
		parent.childNodes.length === breaks.length &&
		breaks[0].start <= startOffset && breaks[breaks.length - 1].end >= endOffset;
	if (spanHoldsOnlyTheseBreaks) {
		mergeTypostSpanStyling(parent, attributes, styleString);
		return { success: true, content: container.innerHTML, error: null };
	}

	// Contiguous siblings: wrap them
	let node = first;
	while (node && node !== last) {
		node = node.nextSibling;
		if (!node || node.nodeName !== 'BR') {
			return null;
		}
	}
	if (!canCreateNestedSpan(parent)) {
		return null;
	}
	const span = doc.createElement('span');
	span.className = 'typost-styled';
	Object.keys(attributes).forEach((key) => {
		const value = attributes[key];
		if (value !== null && value !== undefined && value !== '') {
			span.setAttribute(key, String(value));
		}
	});
	if (styleString) {
		span.setAttribute('style', styleString);
	}
	parent.insertBefore(span, first);
	breaks.forEach((entry) => span.appendChild(entry.node));
	return { success: true, content: container.innerHTML, error: null };
}

/**
 * Apply styling using string manipulation (fallback when Range fails)
 *
 * This method works by:
 * 1. Finding text nodes and their positions
 * 2. Locating the exact text node containing the selection
 * 3. Manually splitting it and inserting a span
 *
 * @param {string} htmlContent - The HTML content
 * @param {number} startOffset - Start character offset
 * @param {number} endOffset - End character offset
 * @param {Object} attributes - Attributes to set on span
 * @param {string} styleString - CSS style string
 * @return {Object} { success: boolean, content: string, error: string|null }
 */
export function applyStylingSafeStringMethod(htmlContent, startOffset, endOffset, attributes, styleString) {
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;

		// Build text position map (accounts for <br> line breaks)
		const textMap = buildTextOffsetMap(container, doc);

		// Find affected text nodes
		const affectedNodes = textMap.filter(item =>
			item.start < endOffset && item.end > startOffset
		);

		if (affectedNodes.length === 0) {
			// A selection holding only line breaks (a lone <br>, or a styled
			// span that contains nothing else) has no text node to anchor on,
			// yet RichText gives each break a position (review of PR #193).
			const breakResult = applyStylingToBreaks(container, doc, startOffset, endOffset, attributes, styleString);
			if (breakResult) {
				return breakResult;
			}
			return { success: false, content: htmlContent, error: 'No text nodes in range' };
		}

		// Handle single text node case (most common, including single-letter bug)
		if (affectedNodes.length === 1) {
			const nodeInfo = affectedNodes[0];
			const textNode = nodeInfo.node;
			const parent = textNode.parentNode;

			// Calculate offsets within this text node
			const nodeRelativeStart = Math.max(0, startOffset - nodeInfo.start);
			const nodeRelativeEnd = Math.min(nodeInfo.text.length, endOffset - nodeInfo.start);

			// Split: before | selected | after
			const before = nodeInfo.text.substring(0, nodeRelativeStart);
			const selected = nodeInfo.text.substring(nodeRelativeStart, nodeRelativeEnd);
			const after = nodeInfo.text.substring(nodeRelativeEnd);

			// Check if parent is already a typost-styled span AND we're selecting the entire text
			// Only merge if the entire SPAN's text is selected — the textContent
			// comparison guards spans with element children, where before/after
			// being empty for this text node doesn't mean the whole span is selected
			const isInTypostSpan = parent.classList && parent.classList.contains('typost-styled');
			const isSelectingEntireSpanText = isInTypostSpan && before === '' && after === '' &&
				parent.textContent === selected;
			let span;

			if (isSelectingEntireSpanText) {
				// Entire span selected — shared merge (same rules as the Range method)
				mergeTypostSpanStyling(parent, attributes, styleString);
				return { success: true, content: container.innerHTML, error: null };
			} else {
				// A new nested span would be created — honor the nesting limit
				if (!canCreateNestedSpan(parent)) {
					return { success: false, content: htmlContent, error: 'Maximum nesting depth exceeded' };
				}

				// Build new span
				span = doc.createElement('span');
				span.className = 'typost-styled';

				Object.keys(attributes).forEach(key => {
					const value = attributes[key];
					if (value !== null && value !== undefined && value !== '') {
						span.setAttribute(key, String(value));
					}
				});

				if (styleString) {
					span.setAttribute('style', styleString);
				}

				span.textContent = selected;
			}

			// Replace text node with: before + span + after (only if we created a new span)
			if (!isSelectingEntireSpanText) {
				if (before) {
					parent.insertBefore(doc.createTextNode(before), textNode);
				}
				parent.insertBefore(span, textNode);
				if (after) {
					parent.insertBefore(doc.createTextNode(after), textNode);
				}
				parent.removeChild(textNode);
			}

			return { success: true, content: container.innerHTML, error: null };
		}

		// Multi-node selection - handle by preserving DOM structure
		// When selection spans multiple text nodes (e.g., plain text "M" + feature span "a"),
		// we need to wrap the ENTIRE DOM structure, not just text content.

		try {
			const firstNode = affectedNodes[0].node;
			const lastNode = affectedNodes[affectedNodes.length - 1].node;

			// Find common ancestor that contains all affected nodes
			let commonParent = firstNode.parentNode;
			while (commonParent && !commonParent.contains(lastNode)) {
				commonParent = commonParent.parentNode;
			}

			if (!commonParent) {
				return { success: false, content: htmlContent, error: 'No common parent found' };
			}

			// The wrapper is a new span under commonParent — honor the nesting limit
			if (!canCreateNestedSpan(commonParent)) {
				return { success: false, content: htmlContent, error: 'Maximum nesting depth exceeded' };
			}

			// Create range that encompasses all affected content
			const multiRange = doc.createRange();
			multiRange.setStart(firstNode, Math.max(0, startOffset - affectedNodes[0].start));
			const lastNodeOffset = Math.min(
				lastNode.length || 0,
				endOffset - affectedNodes[affectedNodes.length - 1].start
			);
			multiRange.setEnd(lastNode, lastNodeOffset);

			// Extract content (preserves nested structure)
			const fragment = multiRange.extractContents();

			// Wrap in new span
			const wrapper = doc.createElement('span');
			wrapper.className = 'typost-styled';
			Object.keys(attributes).forEach(key => {
				const value = attributes[key];
				if (value !== null && value !== undefined && value !== '') {
					wrapper.setAttribute(key, String(value));
				}
			});
			if (styleString) {
				wrapper.setAttribute('style', styleString);
			}

			wrapper.appendChild(fragment);
			multiRange.insertNode(wrapper);

			// Make the applied properties win inside any wrapped styled spans
			// (their own declarations would otherwise override the wrapper's)
			overrideStylingInDescendantSpans(wrapper, attributes, styleString);

			// Clean up any empty spans left behind by extractContents()
			const allSpans = container.querySelectorAll('span.typost-styled');
			allSpans.forEach(span => {
				if (!span.textContent || span.textContent.trim().length === 0) {
					span.remove();
				}
			});

			return { success: true, content: container.innerHTML, error: null };

		} catch (error) {
			return { success: false, content: htmlContent, error: `Multi-node error: ${error.message}` };
		}

	} catch (error) {
		return { success: false, content: htmlContent, error: error.message };
	}
}

/**
 * Detect block's computed font from DOM
 *
 * Finds a block's RichText element in the DOM and extracts its computed font-family.
 * Handles iframe context detection for WordPress block editor.
 *
 * @param {string} clientId - Block's client ID
 * @param {string} elementSelector - CSS selector for the text element (e.g., '.typost-block-content')
 * @return {string} Computed font-family (with quotes removed) or empty string if not found
 */
export function detectBlockComputedFont(clientId, elementSelector = '.typost-block-content') {
	if (!clientId) {
		return '';
	}

	try {
		// WordPress editor content is in an iframe
		const editorIframe = typeof document !== 'undefined' ? document.querySelector('iframe[name="editor-canvas"]') : null;
		const targetDocument = editorIframe?.contentDocument || (typeof document !== 'undefined' ? document : null);
		const targetWindow = editorIframe?.contentWindow || (typeof window !== 'undefined' ? window : null);

		if (!targetDocument || !targetWindow) {
			return '';
		}

		// Find the block wrapper in the correct document context
		const blockWrapper = targetDocument.querySelector(`[data-block="${clientId}"]`);
		if (!blockWrapper) {
			return '';
		}

		// Find the RichText element
		const richTextElement = blockWrapper.querySelector(elementSelector);
		if (!richTextElement) {
			return '';
		}

		// Get computed styles using the correct window context
		const computedStyle = targetWindow.getComputedStyle(richTextElement);
		const detectedFont = computedStyle.getPropertyValue('font-family');

		// Return the font (removing quotes)
		return detectedFont ? detectedFont.replace(/['"]/g, '') : '';
	} catch (error) {
		return '';
	}
}

/**
 * Detect the font-weight a block is actually rendering at.
 *
 * Themes make headings bold through CSS (`h2 { font-weight: 700 }`), never
 * through a stored attribute, so this is the only way to know what a core
 * heading looks like before converting it to a Typography Stylist block —
 * whose fontWeight attribute defaults to 400 and is always emitted, silently
 * lightening the text.
 *
 * The selector list covers both DOM shapes: WordPress 6.5+ puts data-block on
 * the text element itself, older versions wrap it.
 *
 * @since 2.3.0
 * @param {string} clientId - Block client ID
 * @param {string} elementSelector - Selector for the text element
 * @return {string} Computed weight as a numeric string (e.g. '700'), or '' when undetectable
 */
export function detectBlockComputedWeight(clientId, elementSelector = '.typost-block-content') {
	if (!clientId) {
		return '';
	}

	try {
		// WordPress editor content is in an iframe
		const editorIframe = typeof document !== 'undefined' ? document.querySelector('iframe[name="editor-canvas"]') : null;
		const targetDocument = editorIframe?.contentDocument || (typeof document !== 'undefined' ? document : null);
		const targetWindow = editorIframe?.contentWindow || (typeof window !== 'undefined' ? window : null);

		if (!targetDocument || !targetWindow) {
			return '';
		}

		const blockWrapper = targetDocument.querySelector(`[data-block="${clientId}"]`);
		if (!blockWrapper) {
			return '';
		}

		const textElement = blockWrapper.matches(elementSelector)
			? blockWrapper
			: blockWrapper.querySelector(elementSelector);
		if (!textElement) {
			return '';
		}

		// Some platforms report keywords; normalizeRenderedWeight() (shared
		// with the font pick rule) maps them, so the result is always a valid
		// block attribute value or ''.
		return normalizeRenderedWeight(
			targetWindow.getComputedStyle(textElement).getPropertyValue('font-weight')
		);
	} catch (error) {
		return '';
	}
}

/**
 * Analyze inline features in HTML content for block conversion
 *
 * This function determines whether inline OpenType features should be extracted
 * to block-level during conversion, or preserved as inline spans.
 *
 * Rules:
 * - If no inline features exist, return 'none' coverage
 * - If inline features cover less than 100% of text, return 'partial' coverage
 * - If inline features cover 100% AND all have the same features, extract to block level
 * - If inline features cover 100% BUT have different features, keep inline (mixed)
 *
 * @param {string} htmlContent - HTML content to analyze
 * @return {Object} Analysis result with:
 *   - hasInlineFeatures {boolean} - Whether any typost-styled spans with features exist
 *   - coverage {string} - 'none', 'partial', or 'full'
 *   - commonFeatures {Array<string>} - Features common to all text (if full coverage)
 *   - shouldExtractToBlock {boolean} - Whether features should be extracted to block level
 */
export function analyzeInlineFeatures(htmlContent) {
	// Default result for no features
	const defaultResult = {
		hasInlineFeatures: false,
		coverage: 'none',
		commonFeatures: [],
		shouldExtractToBlock: false
	};

	if (!htmlContent || typeof htmlContent !== 'string') {
		return defaultResult;
	}

	try {
		// Parse HTML
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;

		// Get total text length
		const totalText = container.textContent || '';
		const totalLength = totalText.trim().length;

		if (totalLength === 0) {
			return defaultResult;
		}

		// Find all typost-styled spans that have OpenType features
		const styledSpans = Array.from(container.querySelectorAll('span.typost-styled')).filter(span => {
			const features = span.getAttribute('data-features');
			return features && features.trim().length > 0;
		});

		if (styledSpans.length === 0) {
			return defaultResult;
		}

		// Calculate how much text is covered by styled spans with features
		let coveredLength = 0;
		const featureSets = [];

		styledSpans.forEach(span => {
			const spanText = span.textContent || '';
			const spanLength = spanText.trim().length;
			coveredLength += spanLength;

			// Extract features from this span
			const featuresAttr = span.getAttribute('data-features') || '';
			const features = featuresAttr.split(',').map(f => f.trim()).filter(f => f);
			featureSets.push(features.sort().join(',')); // Sort for comparison
		});

		// Determine coverage
		const coverageRatio = coveredLength / totalLength;
		let coverage = 'none';

		if (coverageRatio === 0) {
			coverage = 'none';
		} else if (coverageRatio < 0.95) { // Allow small rounding errors
			coverage = 'partial';
		} else {
			coverage = 'full';
		}

		// If not full coverage, return partial result
		if (coverage !== 'full') {
			return {
				hasInlineFeatures: true,
				coverage: coverage,
				commonFeatures: [],
				shouldExtractToBlock: false
			};
		}

		// Extraction strips the spans entirely, so it is only safe when the
		// spans carry NOTHING besides the feature tags being lifted. A span
		// with a font, weight, size, spacing, or raw feature-settings value
		// (indexed glyph alternates) must be preserved inline — extraction
		// would silently destroy that styling. Note: querySelectorAll over
		// the container also catches styling-only spans that the coverage
		// scan above ignores (it only counts spans with data-features).
		const allTypostSpans = Array.from(container.querySelectorAll('span.typost-styled'));
		const spansCarryOnlyFeatures = allTypostSpans.every((span) => {
			const extraDataAttr = Array.prototype.some.call(span.attributes, (attr) =>
				attr.name.indexOf('data-') === 0 && attr.name !== 'data-features');
			if (extraDataAttr) {
				return false;
			}
			// Any style beyond font-feature-settings is span-only styling too
			const styleObj = parseStyleString(span.getAttribute('style'));
			delete styleObj['font-feature-settings'];
			return Object.keys(styleObj).length === 0;
		});

		// Full coverage - check if all spans have the same features
		const uniqueFeatureSets = [...new Set(featureSets)];

		if (uniqueFeatureSets.length === 1 && spansCarryOnlyFeatures) {
			// All spans have the same features and nothing else - extract to block level
			const commonFeaturesAttr = styledSpans[0].getAttribute('data-features') || '';
			const commonFeatures = commonFeaturesAttr.split(',').map(f => f.trim()).filter(f => f);

			return {
				hasInlineFeatures: true,
				coverage: 'full',
				commonFeatures: commonFeatures,
				shouldExtractToBlock: true
			};
		} else {
			// Full coverage but mixed features - keep inline
			return {
				hasInlineFeatures: true,
				coverage: 'full',
				commonFeatures: [],
				shouldExtractToBlock: false
			};
		}

	} catch (error) {
		return defaultResult;
	}
}

/**
 * Detect whether a text range renders italic via <em>/<i> markup alone.
 *
 * parseInlineStylesAtCursor() only reports fontStyle when a typost-styled
 * span overlaps the selection — plain emphasized text (`<em>word</em>`) has
 * no such span, but its italic face is still what consumers like the Glyphs
 * panel should load. Returns 'italic' only when EVERY text node overlapping
 * the range sits inside an <em>/<i>, so a selection straddling the emphasis
 * boundary (mixed faces) reports null.
 *
 * @since 2.2.0
 * @param {string} htmlContent Block content HTML
 * @param {number} start Selection start offset
 * @param {number} end Selection end offset (may equal start for a caret)
 * @return {'italic'|null}
 */
export function detectEmItalicAtRange(htmlContent, start, end) {
	if (!htmlContent || typeof start !== 'number' || !isFinite(start)) {
		return null;
	}
	if (typeof end !== 'number' || !isFinite(end)) {
		end = start;
	}
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;
		if (!container.querySelector('em, i')) {
			return null;
		}
		const textNodeMap = buildTextOffsetMap(container, doc);
		let sawNode = false;
		for (const entry of textNodeMap) {
			const overlaps = (start === end)
				? (start >= entry.start && start < entry.end)
				: (start < entry.end && end > entry.start);
			if (!overlaps) {
				continue;
			}
			sawNode = true;
			const parent = entry.node.parentElement;
			if (!parent || !parent.closest('em, i')) {
				return null;
			}
		}
		return sawNode ? 'italic' : null;
	} catch (error) {
		return null;
	}
}

/**
 * The weight a range renders at by virtue of semantic bold markup.
 *
 * The weight twin of detectEmItalicAtRange(): text can be bold because it sits
 * in a <strong> or <b> — core's Bold button, Ctrl+B — with no Typography
 * Stylist weight span anywhere. Without this, such a selection reports the
 * block's weight, and consumers that write the reported weight onto markup
 * they create (the Glyphs Panel inserting a glyph, say) put light text inside
 * a bold run.
 *
 * Returns null unless *every* text node the range touches is inside bold
 * markup, so a selection straddling bold and plain text reports nothing rather
 * than guessing — matching the italic detection exactly.
 *
 * '700' rather than the keyword: consumers treat this as a weight value, and
 * 700 is the same mapping the inline editor applies when a browser reports the
 * `bold` keyword.
 *
 * @since 2.4.0
 * @param {string} htmlContent - Block content HTML
 * @param {number} start       - Range start offset
 * @param {number} end         - Range end offset
 * @return {string|null} '700' when the range is entirely bold, else null
 */
export function detectStrongBoldAtRange(htmlContent, start, end) {
	if (!htmlContent || typeof start !== 'number' || !isFinite(start)) {
		return null;
	}
	if (typeof end !== 'number' || !isFinite(end)) {
		end = start;
	}
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;
		if (!container.querySelector('strong, b')) {
			return null;
		}
		const textNodeMap = buildTextOffsetMap(container, doc);
		let sawNode = false;
		for (const entry of textNodeMap) {
			const overlaps = (start === end)
				? (start >= entry.start && start < entry.end)
				: (start < entry.end && end > entry.start);
			if (!overlaps) {
				continue;
			}
			sawNode = true;
			const parent = entry.node.parentElement;
			if (!parent || !parent.closest('strong, b')) {
				return null;
			}
		}
		return sawNode ? '700' : null;
	} catch (error) {
		return null;
	}
}

/**
 * Strip inline OpenType feature spans from HTML content
 *
 * Removes all <span class="typost-styled"> elements while preserving their text content
 * and any other non-typost-styled markup.
 *
 * Used during block conversion when features should be extracted to block level.
 *
 * @param {string} htmlContent - HTML content with inline typost-styled spans
 * @return {string} HTML content with typost-styled spans removed
 */
export function stripInlineFeatures(htmlContent) {
	if (!htmlContent || typeof htmlContent !== 'string') {
		return htmlContent || '';
	}

	try {
		// Parse HTML
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;

		// Find all typost-styled spans (including nested ones)
		const styledSpans = container.querySelectorAll('span.typost-styled');

		// Remove each span while keeping its content
		styledSpans.forEach(span => {
			// Get parent node before removing
			const parent = span.parentNode;

			if (parent) {
				// Move all child nodes out of the span
				while (span.firstChild) {
					parent.insertBefore(span.firstChild, span);
				}

				// Remove the now-empty span
				parent.removeChild(span);
			}
		});

		// Return the cleaned HTML
		return container.innerHTML;

	} catch (error) {
		return htmlContent;
	}
}

/**
 * Resolve the target text range for content insertion in the Typography Stylist
 * block (Quick Feature Toggles context).
 *
 * Priority order:
 * 1. capturedSelection — offsets captured before the QFT modal stole focus
 * 2. Block editor selection — when it belongs to this block
 * 3. End of content — degraded fallback (append)
 *
 * Offsets are clamped to [0, textLength] and normalized so start <= end.
 *
 * @param {Object|null} capturedSelection - {start, end} captured at modal open, or null
 * @param {Object|null} selectionStart - Block editor selection start {clientId, offset}
 * @param {Object|null} selectionEnd - Block editor selection end {clientId, offset}
 * @param {string} clientId - This block's client ID
 * @param {number} textLength - Plain text length of the block content
 * @return {{start: number, end: number}} Insertion range
 */
export function resolveQftInsertionRange(capturedSelection, selectionStart, selectionEnd, clientId, textLength) {
	const clamp = (n) => Math.max(0, Math.min(typeof n === 'number' && isFinite(n) ? n : 0, textLength));

	let start = null;
	let end = null;

	if (capturedSelection && Number.isFinite(capturedSelection.start) && Number.isFinite(capturedSelection.end)) {
		start = capturedSelection.start;
		end = capturedSelection.end;
	} else if (
		selectionStart && selectionEnd &&
		selectionStart.clientId === clientId &&
		selectionEnd.clientId === clientId
	) {
		start = selectionStart.offset || 0;
		end = selectionEnd.offset || 0;
	} else {
		start = textLength;
		end = textLength;
	}

	start = clamp(start);
	end = clamp(end);
	if (start > end) {
		const tmp = start;
		start = end;
		end = tmp;
	}

	return { start, end };
}

/**
 * Resolve the target text range for APPLYING styling in the Typography
 * Stylist block's Quick Feature Toggles.
 *
 * Deliberately a sibling of resolveQftInsertionRange, not a generalization:
 * insertion prefers the captured selection and degrades to append; applying
 * prefers the LIVE selection (the author may have re-selected while the
 * popover is open) and degrades to null (block-level/no-op is then the
 * caller's explicit decision, never an accident of lost focus).
 *
 * Priority order:
 * 1. Live block-editor selection in this block with an expanded range
 * 2. capturedSelection — offsets captured when the QFT popover opened,
 *    surviving the focus loss that collapses the live selection
 * 3. Live collapsed selection (caret) in this block — preserves the
 *    caret-based update-in-place behaviors
 * 4. null — no usable selection information
 *
 * @since 2.2.0
 * @param {Object|null} selectionStart - Block editor selection start {clientId, offset}
 * @param {Object|null} selectionEnd - Block editor selection end {clientId, offset}
 * @param {string} clientId - This block's client ID
 * @param {Object|null} capturedSelection - {start, end} captured at popover open, or null
 * @return {{start: number, end: number}|null} Apply range, or null
 */
export function resolveQftApplyRange(selectionStart, selectionEnd, clientId, capturedSelection) {
	const liveInBlock = selectionStart && selectionEnd &&
		selectionStart.clientId === clientId &&
		selectionEnd.clientId === clientId;
	const liveStart = liveInBlock ? (selectionStart.offset || 0) : null;
	const liveEnd = liveInBlock ? (selectionEnd.offset || 0) : null;

	if (liveInBlock && liveStart !== liveEnd) {
		return liveStart <= liveEnd
			? { start: liveStart, end: liveEnd }
			: { start: liveEnd, end: liveStart };
	}

	if (capturedSelection &&
		Number.isFinite(capturedSelection.start) && Number.isFinite(capturedSelection.end) &&
		capturedSelection.start !== capturedSelection.end) {
		return capturedSelection.start <= capturedSelection.end
			? { start: capturedSelection.start, end: capturedSelection.end }
			: { start: capturedSelection.end, end: capturedSelection.start };
	}

	if (liveInBlock) {
		return { start: liveStart, end: liveEnd };
	}

	return null;
}

/**
 * Resolve an expanded selection range inside this block from the block
 * editor's selectionStart/selectionEnd.
 *
 * Both ends must belong to this block: a selection that starts here and ends
 * in a sibling block is not a range this block may act on. A collapsed caret
 * returns null — callers that want the caret use resolveQftApplyRange().
 * Reversed offsets (selecting right-to-left) are normalized.
 *
 * @since 2.3.0
 * @param {Object|null} selectionStart - Block editor selection start {clientId, offset}
 * @param {Object|null} selectionEnd - Block editor selection end {clientId, offset}
 * @param {string} clientId - This block's client ID
 * @return {{start: number, end: number}|null} Normalized range, or null when there is no selection in this block
 */
export function resolveBlockSelectionRange(selectionStart, selectionEnd, clientId) {
	if (!selectionStart || !selectionEnd) {
		return null;
	}
	if (selectionStart.clientId !== clientId || selectionEnd.clientId !== clientId) {
		return null;
	}
	const start = selectionStart.offset || 0;
	const end = selectionEnd.offset || 0;
	if (start === end) {
		return null;
	}
	return start < end ? { start, end } : { start: end, end: start };
}

/**
 * The two weights the block reports for the selected text (#254).
 *
 * - rendered: the weight the text shows at. A paragraph style span closer
 *   to the selection than any rendering weight span sets it with its CSS
 *   class — unless the text is in a <strong>/<b> inside that style span,
 *   which renders bold ('700', the keyword convention). Then a stored
 *   weight, then semantic bold (<strong>/<b>, detected by the caller only
 *   when neither is set).
 * - stored: a data-fontweight on the selected text that renders (see
 *   resolveSpanStoredFontWeight). A weight from a style, <strong>, the block
 *   or the theme is inherited, not stored, so consumers that write a span
 *   into the selection do not copy it.
 *
 * @since 2.3.2
 * @param {Object|null} inlineStyles parseInlineStylesAtCursor() result
 * @param {string|null} strongBold   detectStrongBoldAtRange() result
 * @return {{rendered: (string|null), stored: (string|null)}} Weights, null when none
 */
export function resolveSelectionFontWeights(inlineStyles, strongBold) {
	const styleWeight = (inlineStyles && inlineStyles.styleFontWeight) || null;
	const stored = styleWeight ? null : ((inlineStyles && inlineStyles.storedFontWeight) || null);
	const styleRendered = styleWeight && inlineStyles.boldInsideStyleSpan ? '700' : styleWeight;
	return {
		rendered: styleRendered || stored || strongBold || null,
		stored
	};
}

/**
 * Build the shared editor-state object that the `typost_current_editor_state`
 * filter answers with for the 'qft' editor.
 *
 * Extracted so the state provider and the extension toolbar buttons (which
 * hand extensions a state snapshot directly, without going through the
 * filter) can never drift apart.
 *
 * @since 2.3.0
 * @param {Object} s - Raw block state (the qftStateRef payload in edit.js)
 * @return {Object} Editor state for extensions
 */
export function buildQftEditorState(s) {
	const source = s || {};
	const styleIdMatch = source.styleClass ? String(source.styleClass).match(/typost-ps-(\d+)/) : null;
	// Prefer the font of the inline span at the cursor (stored as a string
	// data-font-id) over the block-level font, so consumers like the Glyphs
	// panel reflect the actually-selected font. With neither set, fall back to
	// the font the block inherits from the theme — text with no plugin font is
	// still rendering in something, and reporting 0 leaves consumers to guess.
	const explicitFontId = source.inlineFontId
		? parseInt(source.inlineFontId, 10)
		: (source.fontId || 0);
	const activeFontId = explicitFontId || source.inheritedFontId || 0;
	// An expanded range the Quick Feature Toggles apply to (#303)
	const range = source.selectionRange;
	const hasSelection = !!(range && range.end > range.start);
	const styles = source.paragraphStyles ||
		(typeof window !== 'undefined' && window.typostData ? window.typostData.paragraphStyles : null);
	let selectionStyleId = parseInt(source.selectionStyleId, 10) || 0;
	if (source.selectionStyleId === undefined && hasSelection) {
		selectionStyleId = findCoveringParagraphStyleId(source.content, range.start, range.end);
	}

	return {
		editorType: 'qft',
		fontId: activeFontId,
		// Only a font set on the text: the span's or the block's, never the
		// theme's (#278). Persisting consumers (paragraph style capture/diff,
		// Detach) read this one, so they do not write the theme's font into
		// content or styles.
		explicitFontId,
		// Effective style at the selection wins over the block attribute
		fontStyle: source.inlineFontStyle || source.fontStyle || '',
		// Explicit only — a data-fontstyle span or the block attribute, never
		// the <em>/<i> derivation that fontStyle folds in. Persisting consumers
		// (paragraph style capture/diff) read this: semantic emphasis renders
		// italic on its own and a style's CSS could neither reproduce it
		// elsewhere nor reset it, so it must not be captured as if chosen.
		explicitFontStyle: source.inlineExplicitFontStyle || source.fontStyle || '',
		// Likewise the weight: the selection may sit inside a span that sets
		// one (or inside a nested span inheriting it from an ancestor, which
		// parseInlineStylesAtCursor resolves). Reporting the block attribute
		// there tells consumers the wrong weight — the Glyphs panel drew its
		// cells in it and inserted glyphs at it, so a glyph placed in a bold
		// run came out lighter than the text around it. A paragraph style on
		// the selected text counts too (#254).
		fontWeight: source.selectionRenderedFontWeight || source.fontWeight,
		// The weight set on the text: the paragraph style span's, a stored
		// span weight, else the block attribute. Never <strong> bold, which
		// renders on its own like <em> italic (#278). Persisting consumers
		// read this one.
		explicitFontWeight: String(source.selectionStyleFontWeight || source.selectionStoredFontWeight || source.fontWeight || ''),
		// The weight stored on the selected text itself (a data-fontweight
		// span not overridden by a closer paragraph style), '' when the text
		// inherits its weight from a style, <strong>, the block or the theme.
		// Consumers that write a span into the selection (the Glyphs panel)
		// write only this one: an inherited weight written inline would
		// override the style's class and stay behind when the style or the
		// block weight changes later (#254).
		selectionFontWeight: source.selectionStoredFontWeight ? String(source.selectionStoredFontWeight) : '',
		fontSize: source.fontSize,
		fontSizeMin: source.fontSizeMin,
		fontSizePreferred: source.fontSizePreferred,
		fontSizeMax: source.fontSizeMax,
		fitMaxSize: source.fitMaxSize || 0,
		letterSpacing: source.letterSpacing,
		lineHeight: source.lineHeight,
		features: source.features,
		paragraphStyleId: styleIdMatch ? parseInt(styleIdMatch[1], 10) : 0,
		// Style on the selected text itself (a data-style-id span), as
		// opposed to the block-level style above. Consumers that apply to a
		// selection (the toolbar style browser, the Quick Feature Toggles'
		// Paragraph Style panel) read this one, so they do not report the
		// block's style as "active" for text that carries none.
		selectionParagraphStyleId: selectionStyleId,
		// Text is selected in this block (#303). The Paragraph Style panel
		// in the Quick Feature Toggles then works on the selection: it
		// captures and diffs `selection` (the values set on the selected
		// text, resolveSelectionStyleState) and applies with applyTo
		// 'selection'. The other keys keep their meaning.
		hasSelection,
		selection: hasSelection ? resolveSelectionStyleState(source.content, range.start, range.end, styles) : null,
		// The block's own font, weight and font style, for the panels that
		// work on the whole block. The explicit keys above take them from
		// the selected text first, so the Inspector's panel showed
		// "(modified)" for a selected word with its own weight, and its
		// Save stored that weight for the whole block.
		block: {
			explicitFontId: source.fontId || 0,
			explicitFontWeight: String(source.fontWeight || ''),
			explicitFontStyle: source.fontStyle || ''
		},
		fontVariationSettings: source.fontVariationSettings || '',
		// Hanging initial (#242), block-level only: ::first-letter cannot
		// reach an inline span, so the inline editor never reports this key
		// and the Paragraph Styles diff skips it when absent.
		initialHang: normalizeHang(source.initialHang),
		// Case (#214): the block attribute. The case of the selected text
		// (#309) is in `selection`, which the Paragraph Style panel reads
		// when text is selected; the panels for the whole block read this.
		textCase: normalizeTextCase(source.textCase),
		fakeSmallCaps: source.fakeSmallCaps !== false,
		layeredConfigId: source.layeredConfigId || 0,
		animationConfigId: source.animationConfigId || 0,
		content: source.content || '',
		tagName: source.tagName || 'h2'
	};
}

/**
 * Filter extension-registered toolbar button descriptors down to the ones a
 * given editor should render, dropping malformed entries.
 *
 * A descriptor without an `editors` array is offered in every editor.
 *
 * Lives in assets/js/toolbar-buttons.js, shared with the inline editor's
 * separate build (#357).
 *
 * @since 2.3.0
 * @param {Array} buttons - Descriptors returned by the typost_editor_toolbar_buttons filter
 * @param {string} editor - Editor key ('qft' or 'inline')
 * @return {Array} Valid descriptors for this editor
 */
export { filterToolbarButtons };

/**
 * Checks if font size values are in valid order
 * Does not adjust values - only returns true/false
 *
 * @param {number} min - Minimum font size
 * @param {number} preferred - Preferred font size
 * @param {number} max - Maximum font size
 * @return {boolean} True if min <= preferred <= max
 */
export function isValidFontSizeRange(min, preferred, max) {
	return min <= preferred && preferred <= max;
}

/**
 * Debounce function - delays function execution until after delay milliseconds
 * have elapsed since the last time it was invoked
 *
 * The methods: cancel() drops a waiting call; pending() says whether a call
 * waits; flush() runs a waiting call now, with its arguments, and does
 * nothing when none waits (a closing modal applies a change that waits,
 * #554).
 *
 * @param {Function} func - Function to debounce
 * @param {number} delay - Delay in milliseconds
 * @return {Function} - Debounced function with cancel, pending and flush methods
 */
export function debounce(func, delay) {
	let timeoutId;
	// { context, args } of the call that waits, or null
	let waiting = null;

	const run = () => {
		const call = waiting;
		waiting = null;
		func.apply(call.context, call.args);
	};

	const debounced = function(...args) {
		clearTimeout(timeoutId);
		waiting = { context: this, args };
		timeoutId = setTimeout(run, delay);
	};

	debounced.cancel = () => {
		clearTimeout(timeoutId);
		waiting = null;
	};

	debounced.pending = () => waiting !== null;

	debounced.flush = () => {
		if (waiting === null) {
			return;
		}
		clearTimeout(timeoutId);
		run();
	};

	return debounced;
}

/**
 * Remove specific property from a typost-styled span
 * Checks if span should be unwrapped after removal
 *
 * @param {HTMLElement} span - The span element to modify
 * @param {string} dataAttribute - Data attribute to remove (e.g., 'data-letterspacing')
 * @param {string} styleProperty - Style property to remove (e.g., 'letter-spacing')
 * @return {boolean} - True if span should be unwrapped (no attributes remain)
 */
export function removePropertyFromSpan(span, dataAttribute, styleProperty) {
	// Remove data attribute
	span.removeAttribute(dataAttribute);

	// For responsive font-size, also remove related breakpoint attributes
	if (dataAttribute === 'data-fontsize') {
		span.removeAttribute('data-fontsize-min');
		span.removeAttribute('data-fontsize-preferred');
		span.removeAttribute('data-fontsize-max');
	}

	// Parse the style, drop the removed property, rebuild (or remove when empty)
	const styleObj = parseStyleString(span.getAttribute('style'));
	delete styleObj[styleProperty];

	// Case is one setting stored in two attributes and up to three
	// declarations (#309): removing it removes all of them
	if (dataAttribute === 'data-textcase') {
		CASE_DATA_ATTRIBUTES.forEach((attr) => span.removeAttribute(attr));
		CASE_CSS_PROPERTIES.forEach((prop) => {
			delete styleObj[prop];
		});
	}

	if (Object.keys(styleObj).length > 0) {
		span.setAttribute('style', buildStyleString(styleObj));
	} else {
		span.removeAttribute('style');
	}

	// Check if any typost attributes remain
	const hasFeatures = span.getAttribute('data-features');
	const hasFontId = span.getAttribute('data-font-id');
	const hasFontSize = span.getAttribute('data-fontsize');
	const hasFontWeight = span.getAttribute('data-fontweight');
	const hasLetterSpacing = span.getAttribute('data-letterspacing');
	const hasLineHeight = span.getAttribute('data-lineheight');
	const hasFitScale = span.getAttribute('data-fitscale');
	const hasFitShift = span.getAttribute('data-fitshift');

	// data-style-id counts: a paragraph style applied to a selection renders
	// entirely through the CSS class it implies, so a span carrying only that
	// has no inline style of its own — unwrapping it because "nothing is left"
	// would silently drop the style when some other property is removed.
	const hasStyleId = span.getAttribute('data-style-id');

	const hasAnyAttributes = hasFeatures || hasFontId || hasFontSize ||
	                         hasFontWeight || hasLetterSpacing || hasLineHeight ||
	                         hasFitScale || hasFitShift || hasStyleId;

	if (!hasAnyAttributes && Object.keys(styleObj).length === 0) {
		return true; // Signal to unwrap span
	}

	return false;
}

/**
 * The DOM position of a RichText offset inside an element, as a Range
 * boundary point (node, offset).
 *
 * The point is lifted out of every element that starts or ends exactly
 * there, up to `root`: a split there then makes no empty copy of such an
 * element. A <br> takes one position, as in buildBreakOffsetMap().
 *
 * @param {Element} root    Element the point must stay inside.
 * @param {Array}   entries Text and break entries of `root` (start, end, node).
 * @param {number}  offset  RichText offset.
 * @return {Array|null} [node, offset], or null when no entry reaches the offset.
 */
function boundaryPointAtOffset(root, entries, offset) {
	let point = null;
	for (const entry of entries) {
		if (entry.node.nodeType === Node.TEXT_NODE) {
			if (offset >= entry.start && offset <= entry.end) {
				point = [entry.node, offset - entry.start];
				break;
			}
		} else if (offset === entry.start || offset === entry.end) {
			const index = Array.prototype.indexOf.call(entry.node.parentNode.childNodes, entry.node);
			point = [entry.node.parentNode, offset === entry.start ? index : index + 1];
			break;
		}
	}
	if (!point) {
		return null;
	}
	let [node, at] = point;
	while (node !== root && node.parentNode) {
		const length = node.nodeType === Node.TEXT_NODE ? node.data.length : node.childNodes.length;
		if (at !== 0 && at !== length) {
			break;
		}
		const index = Array.prototype.indexOf.call(node.parentNode.childNodes, node);
		at = at === 0 ? index : index + 1;
		node = node.parentNode;
	}
	return [node, at];
}

/**
 * Split a span at the selection edges, so that the span itself holds only
 * the selected part.
 *
 * The text before `startOffset` and after `endOffset` moves into shallow
 * copies of the span (same attributes and style), placed before and after
 * it. A child element that crosses an edge is copied to both sides by the
 * Range (as splitSpanAndApply() keeps a child whole on one side, it refuses
 * that case; a removal must not). Text stays text: nothing is rebuilt from
 * an HTML string.
 *
 * @param {Element}  span        A span.typost-styled inside `container`.
 * @param {Element}  container   Root of the content.
 * @param {Document} doc         Document that owns `container`.
 * @param {number}   startOffset Selection start (RichText offset).
 * @param {number}   endOffset   Selection end (RichText offset).
 */
function splitSpanToSelection(span, container, doc, startOffset, endOffset) {
	const entries = buildTextOffsetMap(container, doc)
		.concat(buildBreakOffsetMap(container, doc))
		.filter(({ node }) => span.contains(node))
		.sort((a, b) => a.start - b.start);
	if (!entries.length) {
		return;
	}
	const spanStart = entries[0].start;
	const spanEnd = entries[entries.length - 1].end;

	// After first: the part before keeps its offsets
	if (endOffset < spanEnd) {
		const point = boundaryPointAtOffset(span, entries, endOffset);
		if (point) {
			const range = doc.createRange();
			range.setStart(point[0], point[1]);
			range.setEnd(span, span.childNodes.length);
			const copy = span.cloneNode(false);
			copy.appendChild(range.extractContents());
			span.parentNode.insertBefore(copy, span.nextSibling);
		}
	}
	if (startOffset > spanStart) {
		const point = boundaryPointAtOffset(span, entries, startOffset);
		if (point) {
			const range = doc.createRange();
			range.setStart(span, 0);
			range.setEnd(point[0], point[1]);
			const copy = span.cloneNode(false);
			copy.appendChild(range.extractContents());
			span.parentNode.insertBefore(copy, span);
		}
	}
}

/**
 * Remove specific property from selected text's spans
 * Unwraps spans that have no remaining attributes
 *
 * A span that the selection covers only in part is split first
 * (splitSpanToSelection): the text outside the selection keeps the
 * property, in a copy of the span with the same attributes and style.
 *
 * A collapsed range (startOffset === endOffset) removes the property from
 * the span at the caret — walking up to the ancestor that carries it —
 * mirroring how updateSpanPropertyInPlace applies at a caret.
 *
 * Case on a paragraph style span (#309 review): 'data-textcase' on a span
 * with a data-style-id removes the span's own case declarations and puts
 * back the style's case attributes (none when the style has no case or is
 * deleted), so detection reports the case the class still renders.
 *
 * @param {string} htmlContent - Block HTML content
 * @param {number} startOffset - Selection start offset
 * @param {number} endOffset - Selection end offset
 * @param {string} dataAttribute - Data attribute to remove (e.g., 'data-letterspacing')
 * @param {string} styleProperty - Style property to remove (e.g., 'letter-spacing')
 * @param {Array}  [styles] - Stored paragraph styles, for the case restore above
 * @return {Object} - { success: boolean, content: string }
 */
export function removePropertyFromSelection(htmlContent, startOffset, endOffset, dataAttribute, styleProperty, styles) {
	if (!htmlContent) {
		return { success: false, content: htmlContent };
	}

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;

	// Text and <br> entries share one coordinate space (a break is one
	// position, as in a RichText value). A span holding only a <br> has no
	// text entry, so the break entries are needed to find it at all —
	// the same gap the PR #193 rounds closed in the finder and the applier.
	const textNodeMap = buildTextOffsetMap(container, doc);
	const breakMap = buildBreakOffsetMap(container, doc);
	const offsetEntries = textNodeMap.concat(breakMap);
	const spansAtSelection = new Set();

	if (startOffset === endOffset) {
		// Collapsed caret: no text node can overlap a zero-width range, so
		// find the innermost span containing the caret instead — same
		// spanStart <= caret < spanEnd convention as updateSpanPropertyInPlace,
		// the apply-side counterpart — then walk up to the first ancestor that
		// actually carries the attribute.
		let targetSpan = null;
		let targetSize = Infinity;
		container.querySelectorAll('span.typost-styled').forEach(span => {
			let spanStart = Infinity, spanEnd = -1;
			offsetEntries.forEach(({ node, start, end }) => {
				if (span.contains(node)) {
					spanStart = Math.min(spanStart, start);
					spanEnd = Math.max(spanEnd, end);
				}
			});
			if (startOffset >= spanStart && startOffset < spanEnd && (spanEnd - spanStart) < targetSize) {
				targetSpan = span;
				targetSize = spanEnd - spanStart;
			}
		});
		let current = targetSpan;
		while (current && !current.getAttribute(dataAttribute)) {
			current = current.parentElement ? current.parentElement.closest('span.typost-styled') : null;
		}
		if (current) {
			spansAtSelection.add(current);
		}
	} else {
		// Walk through text and break entries and find spans that overlap
		// with the selection
		for (const entry of offsetEntries) {
			// Check if this entry overlaps with selection
			if (entry.end > startOffset && entry.start < endOffset) {
				// Find typost-styled spans containing this node
				let parent = entry.node.parentElement;
				while (parent && parent !== container) {
					if (parent.classList && parent.classList.contains('typost-styled')) {
						if (parent.getAttribute(dataAttribute)) {
							spansAtSelection.add(parent);
						}
					}
					parent = parent.parentElement;
				}
			}
		}

		// Keep the property on the text outside the selection. Outer spans
		// first: a split of an outer span leaves an inner span's original
		// element inside the selected part, with its outside text in the
		// copies, so the inner span's split then finds only what is left.
		Array.from(spansAtSelection)
			.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
			.forEach((span) => splitSpanToSelection(span, container, doc, startOffset, endOffset));
	}

	// Remove property from each span found in selection
	spansAtSelection.forEach(span => {
		if (dataAttribute === 'data-textcase' && span.getAttribute('data-style-id')) {
			const style = findParagraphStyleByClass(`typost-ps-${span.getAttribute('data-style-id')}`, styles);
			const props = (style && style.properties) || {};
			const declared = parseStyleString(span.getAttribute('style'));
			CASE_CSS_PROPERTIES.forEach((prop) => {
				delete declared[prop];
			});
			if (Object.keys(declared).length) {
				span.setAttribute('style', buildStyleString(declared));
			} else {
				span.removeAttribute('style');
			}
			const attrs = buildInlineCaseAttributes(props.textCase, props.fakeSmallCaps);
			CASE_DATA_ATTRIBUTES.forEach((name) => {
				if (attrs[name]) {
					span.setAttribute(name, attrs[name]);
				} else {
					span.removeAttribute(name);
				}
			});
			return; // The data-style-id stays, so the span stays
		}
		const shouldUnwrap = removePropertyFromSpan(span, dataAttribute, styleProperty);

		if (shouldUnwrap && span.parentNode) {
			// Unwrap span - move children to parent
			while (span.firstChild) {
				span.parentNode.insertBefore(span.firstChild, span);
			}
			span.parentNode.removeChild(span);
		}
	});

	return {
		success: true,
		content: container.innerHTML
	};
}

/**
 * What the Quick Feature Toggles write for a case on selected text (#309).
 *
 * The span form matches the inline format panel (#214): data-textcase, the
 * caseDeclarations() CSS, and data-fakesmallcaps="false" only with a small
 * caps value. Here data-fakesmallcaps is always given ('true' when fake small
 * caps are allowed), because the span writers merge new attributes over the
 * old ones: without it, a span that had "false" would keep it.
 * normalizeInlineCaseSpans() removes the 'true' afterwards.
 *
 * @since 2.3.5
 * @param {*}       textCase      Case value.
 * @param {boolean} fakeSmallCaps Allow fake small caps (false = off).
 * @return {{attributes: Object, styleString: string, firstDeclaration: Array<string>}|null}
 *         null for Default, which writes nothing (reset removes the case)
 */
export function buildInlineCaseApply(textCase, fakeSmallCaps) {
	const c = normalizeTextCase(textCase);
	if (!c) {
		return null;
	}
	const declarations = caseDeclarations(c, fakeSmallCaps);
	return {
		attributes: {
			'data-textcase': c,
			'data-fakesmallcaps': isSmallCapsCase(c) && fakeSmallCaps === false ? 'false' : 'true'
		},
		styleString: declarations.map(([prop, value]) => `${prop}: ${value}`).join('; '),
		firstDeclaration: declarations[0]
	};
}

/**
 * Make the case of the spans at a selection match their data attributes
 * (#309).
 *
 * The span writers merge declarations, so a case change can leave a
 * declaration of the old case behind (font-synthesis-small-caps after Small
 * Caps → All Caps), and they write data-fakesmallcaps="true" from
 * buildInlineCaseApply(). For each span.typost-styled with a data-textcase
 * that overlaps [start, end) (or holds the caret when start === end), the
 * case declarations are rebuilt from data-textcase and data-fakesmallcaps,
 * and data-fakesmallcaps is kept only as "false" with a small caps value.
 * A span with a data-style-id that declares no case property is left alone:
 * it stores the style's case for detection only, and its class renders it.
 *
 * @since 2.3.5
 * @param {string} htmlContent Block content
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @return {string} Content, unchanged when no span needed a change
 */
export function normalizeInlineCaseSpans(htmlContent, start, end) {
	if (!htmlContent) {
		return htmlContent;
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const textMap = buildTextOffsetMap(container, doc);
	const breakMap = buildBreakOffsetMap(container, doc);
	let changed = false;
	container.querySelectorAll('span.typost-styled[data-textcase]').forEach((span) => {
		const range = spanTextRange(span, textMap, breakMap);
		if (!range) {
			return;
		}
		const overlaps = start === end
			? start >= range.start && start < range.end
			: start < range.end && end > range.start;
		if (!overlaps) {
			return;
		}
		const declared = parseStyleString(span.getAttribute('style'));
		if (span.getAttribute('data-style-id') && !CASE_CSS_PROPERTIES.some((prop) => prop in declared)) {
			return;
		}
		const c = normalizeTextCase(span.getAttribute('data-textcase'));
		const fake = span.getAttribute('data-fakesmallcaps') !== 'false';
		const attrs = buildInlineCaseAttributes(c, fake);
		const wanted = {};
		caseDeclarations(c, fake).forEach(([prop, value]) => {
			wanted[prop] = value;
		});
		// A span already in the right form is left byte for byte
		const consistent = CASE_DATA_ATTRIBUTES.every((name) => span.getAttribute(name) === (attrs[name] || null)) &&
			CASE_CSS_PROPERTIES.every((prop) => (declared[prop] || null) === (wanted[prop] || null));
		if (consistent) {
			return;
		}
		// setAttribute keeps an attribute's position; only a stale one goes
		CASE_DATA_ATTRIBUTES.forEach((name) => {
			if (attrs[name]) {
				span.setAttribute(name, attrs[name]);
			} else {
				span.removeAttribute(name);
			}
		});
		CASE_CSS_PROPERTIES.forEach((prop) => {
			delete declared[prop];
		});
		Object.assign(declared, wanted);
		if (Object.keys(declared).length) {
			span.setAttribute('style', buildStyleString(declared));
		} else {
			span.removeAttribute('style');
		}
		changed = true;
	});
	return changed ? container.innerHTML : htmlContent;
}

/**
 * Screen reader classes the block's style.css already defines.
 */
export const SCREEN_READER_CLASS_PRESETS = ['visually-hidden', 'sr-only', 'screen-reader-text'];

/**
 * Derive the Screen Reader Class controls from the stored class.
 *
 * Anything that is not a bundled class is a custom class. Deriving the select
 * from the value (rather than storing the literal 'custom') keeps the text
 * field open while the author types. The old literal 'custom', saved by
 * blocks edited before this fix, reads as an empty custom name.
 *
 * `customMode` is true while the author has "Custom" chosen in this editing
 * session. Without it, typing "sr-only-wide" would match the bundled
 * "sr-only" one keystroke before the end, switch the select back to it and
 * unmount the text field mid-word.
 *
 * @param {string|null|undefined} value      The block's screenReaderClass attribute.
 * @param {boolean}               customMode Whether the author chose "Custom".
 * @return {{selectValue: string, isCustom: boolean, customValue: string}} Control state.
 */
export function resolveScreenReaderClassControl(value, customMode = false) {
	if (customMode) {
		return { selectValue: 'custom', isCustom: true, customValue: !value || value === 'custom' ? '' : value };
	}
	if (value === undefined || value === null) {
		return { selectValue: 'visually-hidden', isCustom: false, customValue: '' };
	}
	if (SCREEN_READER_CLASS_PRESETS.includes(value)) {
		return { selectValue: value, isCustom: false, customValue: '' };
	}
	return { selectValue: 'custom', isCustom: true, customValue: value === 'custom' ? '' : value };
}

/**
 * The attribute value to store when the Screen Reader Class select changes.
 *
 * Choosing "Custom" stores an empty class; save() falls back to
 * 'visually-hidden' for an empty value, so the copy stays hidden until a
 * class name is typed.
 *
 * @param {string} selected The selected option value.
 * @return {string} The screenReaderClass value to store.
 */
export function screenReaderClassForSelect(selected) {
	return selected === 'custom' ? '' : selected;
}

/**
 * Standard CSS font weight options.
 */
export const ALL_WEIGHT_OPTIONS = [
	{ label: '100 (Thin)', value: '100' },
	{ label: '200 (Extra Light)', value: '200' },
	{ label: '300 (Light)', value: '300' },
	{ label: '400 (Normal)', value: '400' },
	{ label: '500 (Medium)', value: '500' },
	{ label: '600 (Semi Bold)', value: '600' },
	{ label: '700 (Bold)', value: '700' },
	{ label: '800 (Extra Bold)', value: '800' },
	{ label: '900 (Black)', value: '900' }
];

/**
 * Get filtered font weight options based on a font's available weights.
 *
 * @param {number|string} targetFontId   The font ID to check weights for.
 * @param {Object}        fontIdMap      Map of font ID to font data (must include availableWeights).
 * @param {boolean}       includeInherit Whether to include an "Inherit from block" option.
 * @return {Array} Filtered weight options array with { label, value } objects.
 */
export function getFilteredWeightOptions(targetFontId, fontIdMap, includeInherit = false) {
	const options = includeInherit
		? [{ label: 'Inherit from block', value: 'inherit' }]
		: [];

	if (!targetFontId || !fontIdMap || !fontIdMap[targetFontId]) {
		return options.concat(ALL_WEIGHT_OPTIONS);
	}

	const available = fontIdMap[targetFontId].availableWeights;
	if (!available || available.length === 0) {
		return options.concat(ALL_WEIGHT_OPTIONS);
	}

	return options.concat(ALL_WEIGHT_OPTIONS.filter(w => available.includes(w.value)));
}

/**
 * Get the closest available weight to the given weight.
 *
 * Lives in assets/js/font-weights.js, shared with the inline editor's
 * separate build (#357).
 *
 * @param {string} currentWeight    The current weight value (e.g., '400').
 * @param {Array}  availableWeights Array of available weight strings (e.g., ['200', '700']).
 * @return {string} The closest available weight.
 */
export { getClosestWeight };

/**
 * Filter the full features list to only those enabled for a given font.
 *
 * @since 2.0.0
 * @param {Array}  allFeatures   Full array of feature objects from typostData.features
 * @param {number} fontId        Numeric font ID (0 or falsy = no filter applied)
 * @param {Object} visibilityMap typostData.fontFeatureVisibility keyed by font_id
 * @returns {Array} Filtered feature objects (same references, not copies)
 */
export function filterFeaturesByVisibility(allFeatures, fontId, visibilityMap) {
	if (!fontId || !visibilityMap) return allFeatures;
	const entry = visibilityMap[fontId];
	if (!entry || !Array.isArray(entry.disabled_features) || entry.disabled_features.length === 0) {
		return allFeatures;
	}
	return allFeatures.filter(f => !entry.disabled_features.includes(f.id));
}

/**
 * Remove a feature tag's clauses from a raw font-feature-settings value so a
 * toggle for that tag can take effect.
 *
 * Raw values (data-feature-settings) win over the comma-tag list whenever a
 * span's declaration is rebuilt — that is what keeps an indexed alternate
 * ("salt" 2) alive across re-applies. But a raw value can also turn a feature
 * OFF ("swsh" 0, written by the Glyphs Panel's base cell over a block-level
 * feature), and the same precedence would then make the popover toggle for
 * that feature inert. So a toggle prunes the raw value first:
 * - enabling a tag drops its "off" clauses ("tag" 0 / "tag" off); an indexed
 *   "on" clause ("salt" 2) is kept as the more specific setting;
 * - disabling a tag drops every clause for it.
 *
 * @since 2.3.0
 * @param {string}  raw     Raw font-feature-settings value ('' allowed)
 * @param {string}  tag     OpenType feature tag being toggled
 * @param {boolean} enabled Whether the tag is being turned on
 * @returns {string} Pruned raw value ('' when nothing remains)
 */
export function pruneRawFeatureSettings(raw, tag, enabled) {
	if (!raw || !tag) {
		return raw || '';
	}
	const kept = String(raw).split(',').map((clause) => clause.trim()).filter(Boolean).filter((clause) => {
		const match = clause.match(/^["']([^"']+)["']\s*(\S*)$/);
		if (!match || match[1] !== tag) {
			return true;
		}
		const value = match[2].toLowerCase();
		const isOff = value === '0' || value === 'off';
		return enabled ? !isOff : false;
	});
	return kept.join(', ');
}

/**
 * Merge an extension insertion's format attributes with the typost format the
 * insertion replaces, so unrelated styling survives.
 *
 * When an extension (e.g. the Glyphs Panel) inserts a glyph that needs its own
 * typost-styled span, applyFormat REPLACES any typost format on the inserted
 * range. The extension payload only expresses what it owns (features, font,
 * sometimes weight) — without a merge, the sizing/spacing of the span the
 * glyph lands in is lost. This carries over every inherited data-* attribute
 * and style declaration the payload doesn't set itself.
 *
 * Rules:
 * - Incoming attributes always win per-key.
 * - Identity/feature attributes (data-features, data-feature-settings,
 *   data-font, data-font-id) are owned by the payload and never inherited.
 * - Style declarations merge by property name; font-family and
 *   font-feature-settings are owned by the payload. font-variation-settings
 *   is inherited only when the font is unchanged (axes are font-specific).
 *
 * @since 2.2.0
 * @param {Object|null} incoming  Attributes from the insertion payload
 * @param {Object|null} inherited Attributes of the typost format being replaced
 * @returns {Object|null} Merged attributes (incoming unchanged when nothing to merge)
 */
export function mergeInsertionFormatAttributes(incoming, inherited) {
	if (!incoming || typeof incoming !== 'object') {
		return incoming;
	}
	if (!inherited || typeof inherited !== 'object') {
		return incoming;
	}

	const OWNED_ATTRS = ['data-features', 'data-feature-settings', 'data-font', 'data-font-id', 'style'];
	const merged = { ...incoming };

	Object.keys(inherited).forEach((key) => {
		if (OWNED_ATTRS.includes(key) || merged[key] !== undefined) {
			return;
		}
		if (key.indexOf('data-') === 0) {
			merged[key] = inherited[key];
		}
	});

	// Style declarations: incoming first, then inherited properties it doesn't set
	const sameFont =
		String(incoming['data-font-id'] || '') !== '' &&
		String(incoming['data-font-id']) === String(inherited['data-font-id'] || '');
	const ownedProps = ['font-family', 'font-feature-settings'];
	if (!sameFont) {
		// Variation axes are font-specific — don't carry them to a different font
		ownedProps.push('font-variation-settings');
	}

	const mergedStyle = parseStyleString(incoming.style);
	Object.entries(parseStyleString(inherited.style)).forEach(([prop, value]) => {
		if (!(prop in mergedStyle) && !ownedProps.includes(prop)) {
			mergedStyle[prop] = value;
		}
	});

	const styleOut = buildStyleString(mergedStyle);
	if (styleOut) {
		merged.style = styleOut;
	} else {
		delete merged.style;
	}

	return merged;
}

/**
 * Split a rich-text range into runs of identical typost formatting.
 *
 * Each run is a maximal span of consecutive characters whose typost format
 * attributes are identical (including "no typost format" runs, attributes:
 * null). Used to apply a single property change per-run across a mixed
 * selection instead of stamping one uniform format over everything.
 *
 * @since 2.2.0
 * @param {Array}  formats    value.formats from @wordpress/rich-text (per-char format arrays)
 * @param {number} start      Range start offset
 * @param {number} end        Range end offset (exclusive)
 * @param {string} formatType Format type name (e.g. 'typost/features')
 * @returns {Array} [{ start, end, attributes|null }]
 */
export function computeTypostFormatRuns(formats, start, end, formatType) {
	const runs = [];
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
		return runs;
	}
	const attrsAt = (i) => {
		const list = formats && formats[i];
		if (!list || !list.find) {
			return null;
		}
		const format = list.find((f) => f && f.type === formatType);
		return format ? (format.attributes || {}) : null;
	};
	let runStart = start;
	let runAttrs = attrsAt(start);
	let runKey = runAttrs === null ? null : JSON.stringify(runAttrs);
	for (let i = start + 1; i < end; i++) {
		const attrs = attrsAt(i);
		const key = attrs === null ? null : JSON.stringify(attrs);
		if (key !== runKey) {
			runs.push({ start: runStart, end: i, attributes: runAttrs });
			runStart = i;
			runAttrs = attrs;
			runKey = key;
		}
	}
	runs.push({ start: runStart, end: end, attributes: runAttrs });
	return runs;
}

// PARAGRAPH_STYLE_OWNED_ATTRS / PARAGRAPH_STYLE_OWNED_PROPS (declared with the
// HTML-side helpers below) also drive the rich-text twin here.

/**
 * Count the rich-text formatting runs inside a selection whose own styling
 * a paragraph style would replace — the inline-editor twin of
 * countParagraphStyleConflicts(), working on RichText `formats` rather than
 * HTML. The inline editor applies a style by re-applying its format over the
 * range, which drops every run's previous attributes, so the author is asked
 * first when this is non-zero (QA finding PS-2).
 *
 * A run that only carries a paragraph style (data-style-id) is not a
 * conflict; nor is a glyph-level raw alternate (data-feature-settings without
 * data-features) or a fit-relative scale, mirroring
 * spanHasParagraphStyleOverrides().
 *
 * @since 2.3.0
 * @param {Array}  formats    RichText value.formats
 * @param {number} start      Selection start
 * @param {number} end        Selection end (exclusive)
 * @param {string} formatType The typost format type name
 * @returns {number}
 */
export function countInlineParagraphStyleConflicts(formats, start, end, formatType) {
	return computeTypostFormatRuns(formats, start, end, formatType).filter((run) => {
		const attrs = run.attributes;
		if (!attrs) {
			return false;
		}
		if (PARAGRAPH_STYLE_OWNED_ATTRS.some((key) => attrs[key])) {
			return true;
		}
		// Legacy spans carried only a style attribute
		const hasDataAttrs = Object.keys(attrs).some((key) => key.indexOf('data-') === 0);
		if (hasDataAttrs || typeof attrs.style !== 'string') {
			return false;
		}
		// Double backslash: inside a string literal a single \s is just "s"
		return PARAGRAPH_STYLE_OWNED_PROPS.some((prop) => new RegExp('(^|;)\\s*' + prop + '\\s*:', 'i').test(attrs.style));
	}).length;
}

/**
 * Whether a range covers more than one distinct typost formatting run.
 *
 * A mixed selection is one where a wholesale format apply would destroy
 * per-run differences (the "select all + change font wipes my settings" bug).
 *
 * @since 2.2.0
 * @param {Array}  formats    value.formats from @wordpress/rich-text
 * @param {number} start      Range start offset
 * @param {number} end        Range end offset (exclusive)
 * @param {string} formatType Format type name
 * @returns {boolean}
 */
export function isMixedFormatSelection(formats, start, end, formatType) {
	return computeTypostFormatRuns(formats, start, end, formatType).length > 1;
}

/**
 * Patch a typost format's attributes with a single property change,
 * preserving everything the change doesn't touch.
 *
 * @since 2.2.0
 * @param {Object|null} existingAttrs Format attributes of the run (null = unformatted)
 * @param {Object} patch { dataAttrs: {name: value|null}, styleDecls: {prop: value|null},
 *                         featureToggles: [{tag, enabled}] } — null values remove
 * @returns {Object|null} New attributes, or null when nothing meaningful remains
 *                        (caller should remove the format from the run)
 */
export function patchTypostFormatAttributes(existingAttrs, patch) {
	const attrs = { ...(existingAttrs || {}) };
	const styleDecls = { ...((patch && patch.styleDecls) || {}) };

	// Feature toggles edit the run's own feature set (add/remove one tag),
	// then rebuild the font-feature-settings declaration — honoring any raw
	// indexed alternates stored in data-feature-settings
	const toggles = (patch && patch.featureToggles) || [];
	if (toggles.length > 0) {
		const features = (attrs['data-features'] || '')
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean);
		toggles.forEach((toggle) => {
			const index = features.indexOf(toggle.tag);
			if (toggle.enabled && index === -1) {
				features.push(toggle.tag);
			}
			if (!toggle.enabled && index > -1) {
				features.splice(index, 1);
			}
		});
		if (features.length > 0) {
			attrs['data-features'] = features.join(',');
		} else {
			delete attrs['data-features'];
		}
		// The toggled tags override the raw value's own clauses for them:
		// enabling drops a "tag" 0, disabling drops the tag entirely
		let raw = attrs['data-feature-settings'] || '';
		toggles.forEach((toggle) => {
			raw = pruneRawFeatureSettings(raw, toggle.tag, toggle.enabled);
		});
		if (raw) {
			attrs['data-feature-settings'] = raw;
		} else {
			delete attrs['data-feature-settings'];
		}
		const plain = features
			.filter((tag) => raw.indexOf(`"${tag}"`) === -1)
			.map((tag) => `"${tag}" 1`)
			.join(', ');
		const combined = raw ? (plain ? `${raw}, ${plain}` : raw) : plain;
		styleDecls['font-feature-settings'] = combined || null;
	}

	// Data attributes: set, or remove when null/empty
	const dataAttrs = (patch && patch.dataAttrs) || {};
	Object.keys(dataAttrs).forEach((name) => {
		const value = dataAttrs[name];
		if (value === null || value === undefined || value === '') {
			delete attrs[name];
		} else {
			attrs[name] = String(value);
		}
	});

	// Style: replace/remove patched declarations, keep the rest verbatim
	const styleObj = parseStyleString(attrs.style);
	Object.keys(styleDecls).forEach((prop) => {
		if (styleDecls[prop]) {
			styleObj[prop] = styleDecls[prop];
		} else {
			delete styleObj[prop];
		}
	});
	const styleOut = buildStyleString(styleObj);
	if (styleOut) {
		attrs.style = styleOut;
	} else {
		delete attrs.style;
	}

	const hasData = Object.keys(attrs).some((key) => key.indexOf('data-') === 0);
	return hasData ? attrs : null;
}

/**
 * After wrapping a multi-span selection in a new typost-styled span, make the
 * wrapped property actually take effect inside descendant spans.
 *
 * Without this, applying e.g. a font over a selection containing styled spans
 * produces an outer span whose font-family is overridden by every inner span's
 * own font-family — the change looks like it did nothing. For each single-value
 * property the wrapper applies, the same property is removed from descendant
 * spans (so the wrapper cascades); feature settings instead MERGE into
 * descendants that declare their own (an inner font-feature-settings
 * declaration replaces the outer one wholesale in CSS, so the wrapper's tags
 * must be added to it). Descendants left with no attributes are unwrapped.
 *
 * @since 2.2.0
 * @param {Element} wrapper     The newly created wrapping span
 * @param {Object}  attributes  The attributes applied to the wrapper
 * @param {string}  styleString The style string applied to the wrapper
 */
export function overrideStylingInDescendantSpans(wrapper, attributes, styleString) {
	const appliedDecls = parseStyleString(styleString);

	// Single-value properties cascade from the wrapper once descendants stop
	// declaring them; map each to the data attributes that must go with it
	const cascadeProps = {
		'font-family': ['data-font-id', 'data-font'],
		'font-weight': ['data-fontweight'],
		'font-style': ['data-fontstyle'],
		'font-size': ['data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max', 'data-fitscale'],
		'letter-spacing': ['data-letterspacing'],
		'line-height': ['data-lineheight'],
		'vertical-align': ['data-fitshift'],
		'font-variation-settings': ['data-font-variation-settings'],
		// Case (#309): one setting in three declarations, stripped together
		'text-transform': CASE_DATA_ATTRIBUTES,
		'font-variant-caps': [],
		'font-synthesis-small-caps': []
	};
	const strippedProps = Object.keys(cascadeProps).filter((prop) => prop in appliedDecls);
	// Axis values are font-specific: a font change also invalidates them
	if ('font-family' in appliedDecls && strippedProps.indexOf('font-variation-settings') === -1) {
		strippedProps.push('font-variation-settings');
	}
	// A case replaces an inner case as a whole: All Caps writes no
	// font-synthesis-small-caps, but an inner Small Caps one must still go
	if ('text-transform' in appliedDecls) {
		CASE_CSS_PROPERTIES.forEach((prop) => {
			if (strippedProps.indexOf(prop) === -1) {
				strippedProps.push(prop);
			}
		});
	}

	const appliedFeatures = (attributes && attributes['data-features'] ? String(attributes['data-features']) : '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);

	Array.prototype.slice.call(wrapper.querySelectorAll('span.typost-styled')).forEach((span) => {
		strippedProps.forEach((prop) => {
			cascadeProps[prop].forEach((attr) => span.removeAttribute(attr));
		});

		const kept = [];
		Object.entries(parseStyleString(span.getAttribute('style'))).forEach(([prop, valueIn]) => {
			let value = valueIn;
			if (strippedProps.indexOf(prop) !== -1) {
				return; // wrapper provides it now
			}
			if (prop === 'font-feature-settings' && appliedFeatures.length > 0) {
				// Inner declaration replaces the outer one in CSS — merge the
				// wrapper's tags in so they apply here too. An inner "tag" 0
				// (a Glyphs Panel base cell) would keep winning over the
				// wrapper's "tag" 1, so the applied tags' off-clauses go first —
				// from the declaration AND from the raw attribute it mirrors
				const pruned = appliedFeatures.reduce((v, tag) => pruneRawFeatureSettings(v, tag, true), value);
				if (pruned !== value) {
					value = pruned;
					const rawAttr = appliedFeatures.reduce(
						(v, tag) => pruneRawFeatureSettings(v, tag, true),
						span.getAttribute('data-feature-settings') || ''
					);
					if (rawAttr) {
						span.setAttribute('data-feature-settings', rawAttr);
					} else {
						span.removeAttribute('data-feature-settings');
					}
				}
				const missing = appliedFeatures.filter((tag) => value.indexOf(`"${tag}"`) === -1);
				if (missing.length > 0) {
					const added = missing.map((tag) => `"${tag}" 1`).join(', ');
					value = value ? `${value}, ${added}` : added;
					const own = (span.getAttribute('data-features') || '')
						.split(',')
						.map((t) => t.trim())
						.filter(Boolean);
					appliedFeatures.forEach((tag) => {
						if (own.indexOf(tag) === -1) {
							own.push(tag);
						}
					});
					span.setAttribute('data-features', own.join(','));
				}
			}
			kept.push(`${prop}: ${value}`);
		});
		if (kept.length > 0) {
			span.setAttribute('style', kept.join('; '));
		} else {
			span.removeAttribute('style');
		}

		// Nothing left on this span? Unwrap it to keep nesting flat
		const hasData = Array.prototype.some.call(span.attributes, (a) => a.name.indexOf('data-') === 0);
		if (!hasData && !span.getAttribute('style')) {
			const parent = span.parentNode;
			while (span.firstChild) {
				parent.insertBefore(span.firstChild, span);
			}
			parent.removeChild(span);
		}
	});
}

/**
 * Validate and sanitize a font-variation-settings value.
 *
 * Ensures each comma-separated entry matches the "axis" number format
 * (e.g. "wght" 700, "wdth" 100) and normalizes quoting. Returns '' for
 * any invalid input — the value can arrive via the public
 * typost-apply-block-properties CustomEvent (extensions), so it must
 * never reach a style string unvalidated (e.g. '"wght" 700; color:red'
 * would smuggle extra declarations in).
 *
 * Lives in assets/js/font-variation-settings.js, shared with the inline
 * editor's separate build (#357); save.js and deprecated.js intentionally
 * keep their own frozen copies for save-output byte-stability.
 *
 * @param {string} value - font-variation-settings string
 * @return {string} Validated and normalized value, or empty string
 */
export { sanitizeFontVariationSettings };

// ===== Fit-to-width sizing (fontSize: "fit") =====

/**
 * Split serialized RichText HTML into visual-line HTML strings on <br>
 * boundaries. Elements straddling a boundary (a styled span containing a
 * <br>) are cloned into both lines with all their attributes, via
 * Range.cloneContents(). The <br> elements themselves are not included in
 * any line.
 *
 * @param {string} html - Serialized RichText content
 * @return {string[]} One HTML string per visual line ('' for empty lines)
 */
export function splitContentIntoLines(html) {
	if (!html) {
		return [''];
	}

	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
		const container = doc.body.firstChild;

		const brs = container.querySelectorAll('br');
		if (!brs.length) {
			return [container.innerHTML];
		}

		const scratch = doc.createElement('div');
		const serializeRange = (range) => {
			scratch.innerHTML = '';
			scratch.appendChild(range.cloneContents());
			return scratch.innerHTML;
		};

		const lines = [];
		let prevBr = null;

		brs.forEach(br => {
			const range = doc.createRange();
			if (prevBr) {
				range.setStartAfter(prevBr);
			} else {
				range.setStart(container, 0);
			}
			range.setEndBefore(br);
			lines.push(serializeRange(range));
			prevBr = br;
		});

		const lastRange = doc.createRange();
		lastRange.setStartAfter(prevBr);
		lastRange.setEnd(container, container.childNodes.length);
		lines.push(serializeRange(lastRange));

		return lines;
	} catch (error) {
		return [html];
	}
}

/**
 * Compute the fit-to-width ratio for one line.
 *
 * R = referenceSize / measuredWidth, so that font-size: calc(R * 100cqi)
 * renders the line exactly as wide as its container (line width scales
 * linearly with font-size). Rounded to 4 decimals to keep serialization
 * stable; worst-case rendered-width error is sub-pixel.
 *
 * @param {number} referenceSize - Font size the line was measured at (px)
 * @param {number} measuredWidth - Natural width of the line at that size (px)
 * @return {number|null} Ratio rounded to 4 decimals, or null when unmeasurable
 */
export function computeFitRatio(referenceSize, measuredWidth) {
	if (!(referenceSize > 0) || !(measuredWidth > 0)) {
		return null;
	}
	return Math.round((referenceSize / measuredWidth) * 10000) / 10000;
}

/**
 * Build the CSS font-size value for a fit-to-width line.
 *
 * The ratio is interpolated as a bare multiplier (`calc(R * 100cqi)`)
 * rather than pre-multiplied, so the emitted string is exactly the stored
 * attribute value — no float artifacts, byte-stable for block validation.
 *
 * The cap is entered in px and written in the block's unit (#233): px for
 * blocks saved before rem existed, rem for new blocks.
 *
 * A new (rem) line also sizes itself from --typost-fit-width, which falls
 * back to 100cqi (#235). style.css sets it to a 32rem floor when browser
 * zoom has made the container narrow, so the line grows with zoom and
 * wraps at its spaces instead of staying the same size on screen. The word
 * cap, calc(C * 100cqi), stops that growth where the line's widest word
 * fills the container, so the wrap never has to break a word: C is W from
 * computeFitWordRatio() (fitWordSizes) when W > R, and R otherwise. A line
 * with C = R — one word, or W not measured yet — cannot grow without
 * breaking a word or overflowing, so it keeps filling its container.
 * At 100% zoom (no floor) var() is 100cqi and C >= R, so the size is
 * R × 100cqi and the line fills its container exactly as before.
 *
 * Every rem line has the var() form, also with C = R: it keeps rem output
 * distinct from px output, so a fit block saved before #233 with a
 * styleClass (no block-level size) still matches the v2 deprecation and is
 * migrated to px, rather than validating as a rem block. Px lines (blocks
 * saved before #233) keep calc(R * 100cqi).
 *
 * @param {number} ratio - Per-line ratio from computeFitRatio()
 * @param {number} fitMaxSize - Optional cap in px (0 = no cap)
 * @param {string} [unit='px'] - Unit the cap is written in ('px' or 'rem')
 * @param {number} [wordRatio] - Per-line widest-word ratio (fitWordSizes)
 * @return {string} CSS font-size value, or '' when ratio is unusable
 */
export function buildFitFontSize(ratio, fitMaxSize, unit, wordRatio) {
	if (!(ratio > 0)) {
		return '';
	}
	const sizes = resolveFontSizeUnit(unit) === 'rem'
		? [`calc(${ratio} * var(--typost-fit-width, 100cqi))`, `calc(${wordRatio > ratio ? wordRatio : ratio} * 100cqi)`]
		: [`calc(${ratio} * 100cqi)`];
	if (fitMaxSize > 0) {
		sizes.push(formatFontSizeLength(fitMaxSize, unit));
	}
	return sizes.length > 1 ? `min(${sizes.join(', ')})` : sizes[0];
}

/**
 * Classes for the fit-to-width measuring probe, from the block's visual
 * heading in the editor canvas.
 *
 * The probe must inherit what the rendered line inherits: the theme's
 * heading font, letter spacing, case and the paragraph style class. A probe
 * on the canvas body inherited the body font instead, so in a theme whose
 * headings use a different font every line of a fit block with no font of
 * its own was measured too narrow and overflowed its column (4.1% on the
 * test site). So the probe copies the heading's tag and classes, minus:
 * - typost-fit: its inline-size containment makes the probe's natural
 *   width 0;
 * - typost-hang: an editor-only text-indent that would change the width
 *   (the measurement accounts for hangs itself);
 * - RichText and block-editor classes (rich-text, block-editor-*, is-*),
 *   whose editor rules (white-space, min-width) are not frontend styles.
 *
 * @param {string} className - The heading's class attribute
 * @return {string} Class attribute for the probe
 */
export function buildFitProbeClassName(className) {
	return String(className || '')
		.split(/\s+/)
		.filter((name) => name && name !== 'typost-fit' && name !== 'typost-hang' && name !== 'rich-text' &&
			!/^block-editor-/.test(name) && !/^is-/.test(name))
		.join(' ');
}

/**
 * Fit-to-width ratio for the widest word of a line (#235 word cap).
 *
 * The widest word is the line's min-content width: the widest run the
 * browser cannot break, so a word split across inline spans counts as
 * one. A hang of h em widens every row of the line by h × size, as in
 * computeHungFitRatio(). Rounded DOWN to four decimals, unlike the line
 * ratio: a word sized one rounding step too large would overflow its
 * container when the line wraps.
 *
 * @param {number} referenceSize - Font size the line was measured at (px)
 * @param {number} wordWidth - Min-content width of the line at that size (px)
 * @param {number} hang - Hang in em (0 = none)
 * @return {number|null} Ratio, or null when unmeasurable
 */
export function computeFitWordRatio(referenceSize, wordWidth, hang) {
	const width = wordWidth - (normalizeHang(hang) * referenceSize);
	if (!(referenceSize > 0) || !(width > 0)) {
		return null;
	}
	return Math.floor((referenceSize / width) * 10000) / 10000;
}

/**
 * Compose the per-line wrapper HTML for a fit-to-width block's FRONTEND
 * markup (save.js): typost-line wrappers with no separators — display:
 * block does the line breaking. The editor's fit editing value is built
 * by wrapFitLinesBySizeProperty instead, which keeps the <br> separators so rich-text
 * offsets stay flat-model-identical. Lines without a valid ratio get no
 * font-size and inherit the block-level fallback clamp.
 *
 * @param {string} content - Serialized RichText content
 * @param {number[]} fitLineSizes - Per-line ratios (index = visual line)
 * @param {number} fitMaxSize - Optional cap in px (0 = no cap)
 * @param {number[]} [fitLineHangs] - Per-line hangs in em (index = visual line; index 0 is unused, see buildFitLineOpenTag)
 * @param {string} [unit='px'] - Unit the cap is written in ('px' or 'rem')
 * @param {number[]} [fitWordSizes] - Per-line widest-word ratios (see buildFitFontSize)
 * @return {string} HTML with each line wrapped in span.typost-line
 */
export function buildFitLinesHtml(content, fitLineSizes, fitMaxSize, fitLineHangs, unit, fitWordSizes) {
	const lines = splitContentIntoLines(content);
	const sizes = Array.isArray(fitLineSizes) ? fitLineSizes : [];
	const words = Array.isArray(fitWordSizes) ? fitWordSizes : [];

	return lines.map((lineHtml, i) => (
		`${buildFitLineOpenTag(sizes[i], fitMaxSize, fitLineHangs, i, unit, words[i])}${lineHtml}</span>`
	)).join('');
}

/**
 * Largest hanging-initial value the controls and the sanitizers accept, in
 * em. A swash rarely reaches past half the letter's size; one full em leaves
 * room for script capitals without letting a typo throw the text off screen.
 */
export const INITIAL_HANG_MAX = 1;

// Decimal number string, as PHP is_numeric() reads one (surrounding whitespace allowed)
const NUMERIC_STRING = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;

/**
 * Normalize a hanging-initial value (#242) to a number in em.
 *
 * Non-numeric, negative and empty input means "no hang" (0). Values are
 * capped at INITIAL_HANG_MAX and rounded to three decimals, so the value
 * written into markup and paragraph-style CSS is byte-stable (the PHP
 * sanitizer and CSS generator apply the same rounding).
 *
 * @param {*} value - Raw value (attribute, style property, control input)
 * @return {number} Hang in em, 0 when off
 */
export function normalizeHang(value) {
	// Accept what PHP is_numeric() accepts (the PHP sanitizer is the twin):
	// Number() alone would read '0x1A' as 26 and true as 1.
	if (typeof value === 'string' ? !NUMERIC_STRING.test(value) : typeof value !== 'number') {
		return 0;
	}
	const n = Number(value);
	// Below 0.0005 rounds to 0, and String() would print such a value in
	// exponent form ('1e-7'), which the textual shift below cannot read.
	if (!isFinite(n) || n < 0.0005) {
		return 0;
	}
	// Shift the decimal point textually rather than multiplying by 1000, so
	// a half-step such as 0.1235 rounds up as PHP's round() does (the
	// multiplication gives 123.49999…). Same form as roundLineHeight() in
	// the Paragraph Styles module.
	return Number(Math.round(Number(Math.min(n, INITIAL_HANG_MAX) + 'e3')) + 'e-3');
}

// Case (#214): TEXT_CASE_VALUES, normalizeTextCase(), isSmallCapsCase(),
// caseDeclarations() and caseStyleObject() live in assets/js/text-case.js,
// shared with the inline editor's separate build.
export { TEXT_CASE_VALUES, normalizeTextCase, isSmallCapsCase, caseDeclarations, caseStyleObject };

/**
 * A paragraph style's alignment (#207) as a block textAlign value, for
 * Detach (PR #329 review): the block keeps the alignment it showed under
 * the style, as it keeps the style's case and size unit.
 *
 * Start and End follow the text direction, so they become left or right.
 * Justify stays justify: the block stores and renders it, though the
 * toolbar has no Justify button. Twin: alignmentToBlockAlign() in the
 * Paragraph Styles module's ps-utils.js (core Paragraph and Heading).
 *
 * @param {string}  alignment The style's alignment ('', start, center, end, justify).
 * @param {boolean} isRtl     Right-to-left text.
 * @return {string} A textAlign value, '' for none.
 */
export function styleAlignmentToTextAlign(alignment, isRtl) {
	switch (alignment) {
		case 'center':
		case 'justify':
			return alignment;
		case 'start':
			return isRtl ? 'right' : 'left';
		case 'end':
			return isRtl ? 'left' : 'right';
		default:
			return '';
	}
}

/**
 * The alignment that decides whether the hang shows, as a textAlign value
 * for initialHangApplies() (PR #329 review).
 *
 * The block's own textAlign wins. Without one, a paragraph style's
 * alignment (#207) applies, except on a fit-to-width block, which the
 * style's guarded alignment rule skips. Start and Justify keep the hang;
 * End is the right edge in left-to-right text.
 *
 * @param {string}  textAlign      Block textAlign ('' when unset).
 * @param {string}  styleAlignment The style's alignment ('', start, center, end, justify).
 * @param {boolean} isFit          The block is fit to width.
 * @param {boolean} isRtl          Right-to-left text.
 * @return {string} A textAlign value, '' for start.
 */
export function resolveHangTextAlign(textAlign, styleAlignment, isFit, isRtl) {
	if (textAlign) {
		return textAlign;
	}
	// The style's guarded alignment rule skips fit blocks (.typost-fit)
	if (isFit) {
		return '';
	}
	if (styleAlignment === 'center') {
		return 'center';
	}
	if (styleAlignment === 'end') {
		return isRtl ? 'left' : 'right';
	}
	return '';
}

/**
 * Whether the block has its own Line indent (core's Text indent support,
 * WordPress 7.0+, #348), which core writes as an inline text-indent on the
 * wrapper. Every value core writes counts, the string '0' too, because
 * style.css matches the declaration, not its value: the visual copy then
 * takes the wrapper's indent and the First Letter Hang is off, as under a
 * style's first line indent. Core writes only a truthy value (PHP
 * is_valid_style_value(), JS generateRule()), so a number 0 does not count.
 * Fit-to-width blocks ignore it (style.css).
 *
 * @param {Object} style The block's style attribute.
 * @return {boolean}
 */
export function hasBlockTextIndent(style) {
	const typography = style && typeof style === 'object' ? style.typography : null;
	if (!typography || typeof typography !== 'object') {
		return false;
	}
	// Core's style engine writes only a truthy value (the string '0' is one,
	// a number 0 is not), so a falsy value never reaches the CSS test
	return !!typography.textIndent;
}

/**
 * The custom property that repeats the block's Line indent on its wrapper
 * (#364). style.css gives the visual copy `text-indent: var(…)`, so an em
 * value resolves against the text's own size (the theme's heading size, or
 * the block's), not the wrapper's. Unregistered, so it inherits as written.
 */
export const BLOCK_TEXT_INDENT_PROPERTY = '--typost-text-indent';

/**
 * The editor wrapper's props with the block's Line indent repeated as
 * --typost-text-indent (#364), the editor twin of
 * Typost::add_block_support_attributes() on the frontend. The value is the
 * one core's block supports already wrote into the props (style.textIndent,
 * from useBlockProps()), so only a value core renders is repeated, in the
 * form core wrote it. Core writes it only on WordPress 7.0 and later and only
 * for a truthy value (hasBlockTextIndent()), so there is nothing to add
 * otherwise. A number is left out: React writes it with px for text-indent
 * but as a bare number for a custom property, and the visual copy then
 * inherits the wrapper's value as before.
 *
 * @param {Object} blockProps The props useBlockProps() returned.
 * @return {Object} The same props, or a copy with the property added.
 */
export function withBlockTextIndentProperty(blockProps) {
	const style = blockProps && blockProps.style;
	const value = style && typeof style === 'object' ? style.textIndent : undefined;
	if (typeof value !== 'string' || !value.trim()) {
		return blockProps;
	}
	return { ...blockProps, style: { ...style, [BLOCK_TEXT_INDENT_PROPERTY]: value } };
}

/**
 * Whether a hanging initial shows for a given text alignment.
 *
 * The hang moves the first letter past the start edge, which only reads as
 * optical alignment when the text is aligned to that edge. style.css turns
 * it off (--typost-hang-on: 0) for centered text and for text aligned to
 * the end side; this is the JS mirror, used so fit-to-width measurement
 * subtracts the hang only when the CSS actually applies it.
 *
 * @param {string} textAlign - Block textAlign attribute ('' / undefined = start)
 * @param {boolean} isRtl - Whether the editor is right-to-left
 * @return {boolean} True when the hang applies
 */
export function initialHangApplies(textAlign, isRtl) {
	if (textAlign === 'center') {
		return false;
	}
	return textAlign !== (isRtl ? 'left' : 'right');
}

/**
 * The hang that applies to one fit-to-width line, in em.
 *
 * Every line hangs through a start margin on its own typost-line wrapper
 * (style.css; a fit block uses no ::first-letter). Line 1 takes the block
 * value (initialHang, the same value a paragraph style carries), lines 2+
 * take fitLineHangs.
 * Entry 0 of fitLineHangs is ignored, so line 1 has one source only.
 *
 * @param {number} index - Visual line index
 * @param {number} initialHang - Block hang (line 1)
 * @param {number[]} fitLineHangs - Per-line hangs (lines 2+)
 * @param {boolean} applies - Result of initialHangApplies()
 * @return {number} Hang in em, 0 when none
 */
export function resolveFitLineHang(index, initialHang, fitLineHangs, applies) {
	if (!applies) {
		return 0;
	}
	if (index === 0) {
		return normalizeHang(initialHang);
	}
	return normalizeHang(Array.isArray(fitLineHangs) ? fitLineHangs[index] : 0);
}

/**
 * Fit-to-width ratio for a line that hangs its first letter.
 *
 * A hang of h em pulls the line start left by h × font size, so the line
 * must be (width − h × size) wide at the reference size for its ink to end
 * at the right edge while the letter stems align with the left edge.
 *
 * @param {number} referenceSize - Font size the line was measured at (px)
 * @param {number} measuredWidth - Natural width of the line at that size (px)
 * @param {number} hang - Hang in em (0 = none)
 * @return {number|null} Ratio as computeFitRatio() returns it
 */
export function computeHungFitRatio(referenceSize, measuredWidth, hang) {
	return computeFitRatio(referenceSize, measuredWidth - (normalizeHang(hang) * referenceSize));
}

/**
 * Return a copy of fitLineHangs with one line's hang changed.
 *
 * Entries are normalized, index 0 stays 0 (line 1 uses initialHang), and
 * trailing zeros are dropped so a block whose hangs are all reset stores the
 * attribute default ([]) instead of a row of zeros.
 *
 * @param {number[]} fitLineHangs - Current per-line hangs
 * @param {number} index - Visual line index to change
 * @param {*} value - New hang in em
 * @return {number[]} New array
 */
export function setFitLineHang(fitLineHangs, index, value) {
	const next = Array.isArray(fitLineHangs) ? fitLineHangs.map(normalizeHang) : [];
	if (!(index >= 0)) {
		return next;
	}
	while (next.length <= index) {
		next.push(0);
	}
	next[index] = index > 0 ? normalizeHang(value) : 0;
	next[0] = 0;
	while (next.length && next[next.length - 1] === 0) {
		next.pop();
	}
	return next;
}

/**
 * Short plain-text start of each visual line, for the per-line hang
 * controls' labels ("Line 2: Moonlit…"). Empty lines give ''.
 *
 * @param {string} content - Serialized RichText content (br-model)
 * @param {number} [maxChars=16] - Characters kept before the ellipsis
 * @return {string[]} One label fragment per visual line
 */
export function buildFitLinePreviews(content, maxChars) {
	const limit = maxChars > 0 ? maxChars : 16;
	return splitContentIntoLines(content).map((lineHtml) => {
		let text;
		try {
			const doc = new DOMParser().parseFromString(`<div>${lineHtml}</div>`, 'text/html');
			text = doc.body.textContent || '';
		} catch (error) {
			text = String(lineHtml).replace(/<[^>]*>/g, '');
		}
		text = text.replace(/\s+/g, ' ').trim();
		return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
	});
}

/**
 * Opening tag for one typost-line wrapper, shared by the frontend markup
 * (buildFitLinesHtml) and the hang of the editing value
 * (wrapFitLinesBySizeProperty) so the two can never drift apart.
 *
 * Lines without a usable ratio and without a hang keep the bare tag, and a
 * line with a ratio but no hang keeps exactly `style="font-size:…"`, so fit
 * blocks saved before hangs existed serialize byte-identically (block
 * validation). Line 1 (index 0) never carries a hang here; it hangs through
 * the start margin of `.typost-fit > .typost-line:first-child` (style.css),
 * from the block's own hang. A fit block uses no ::first-letter.
 *
 * @param {number} ratio - Per-line ratio (fitLineSizes entry)
 * @param {number} fitMaxSize - Optional cap in px (0 = no cap)
 * @param {number[]} fitLineHangs - Per-line hangs in em
 * @param {number} index - Visual line index
 * @param {string} [unit='px'] - Unit the cap is written in ('px' or 'rem')
 * @param {number} [wordRatio] - Widest-word ratio (fitWordSizes entry)
 * @return {string} Opening span tag
 */
export function buildFitLineOpenTag(ratio, fitMaxSize, fitLineHangs, index, unit, wordRatio) {
	const declarations = [];
	const size = buildFitFontSize(ratio, fitMaxSize, unit, wordRatio);
	if (size) {
		declarations.push(`font-size:${size}`);
	}
	const hang = index > 0 && Array.isArray(fitLineHangs) ? normalizeHang(fitLineHangs[index]) : 0;
	if (hang > 0) {
		declarations.push(`--typost-line-hang:${hang}`);
	}
	return declarations.length
		? `<span class="typost-line" style="${declarations.join(';')}">`
		: '<span class="typost-line">';
}

/**
 * Name of the custom property that carries one fit line's font-size in the
 * editor (#388, see wrapFitLinesBySizeProperty).
 *
 * @param {number} index - Visual line index
 * @return {string} Custom property name
 */
export function fitLineSizeProperty(index) {
	return `--typost-fit-line-${index}`;
}

/**
 * The fit-to-width EDITING value, with the line sizes kept out of it (#388).
 *
 * Each non-empty visual line is wrapped in span.typost-line, and the lines
 * are joined with '<br>'. Unlike buildFitLinesHtml (frontend/preview
 * markup, no separators, display:block lines), the <br> separators are
 * KEPT so the rich-text record's text is byte-identical to the flat model
 * ("line1\nline2") — every stored selection offset and the whole QFT
 * offset convention carry over unchanged. Empty lines are NOT wrapped: a
 * zero-length span cannot exist as a format in the rich-text record —
 * create() turns it into an object-replacement character that would
 * occupy a text position and shift every following offset by one.
 *
 * Each wrapper's font-size is `var(--typost-fit-line-N)`, and the sizes are
 * set on an ancestor (buildFitLineSizeProperties). So the value changes
 * only with the content and the hangs, not with the measured ratios. That
 * matters because core's RichText marks the last block change as
 * persistent whenever its value changes and its text does not
 * (useMarkPersistent): with the ratios in the value, the measurement's
 * not-persistent write was turned into a persistent change, and a post
 * that was only opened became dirty. A line whose property is not set
 * gets no font-size (the declaration is invalid at computed-value time)
 * and inherits the block-level fallback, as an unmeasured line does on
 * the frontend.
 *
 * @param {string} content - Flat serialized RichText content (br-model)
 * @param {number[]} [fitLineHangs] - Per-line hangs in em (lines 2+)
 * @return {string} Wrapped editing value for RichText
 */
export function wrapFitLinesBySizeProperty(content, fitLineHangs) {
	if (!content) {
		return '';
	}
	return splitContentIntoLines(content).map((lineHtml, i) => {
		if (!lineHtml) {
			return '';
		}
		// The hang comes from the shared tag builder; with no ratio it
		// writes only the hang (or a bare tag)
		const size = `font-size:var(${fitLineSizeProperty(i)})`;
		const hangTag = buildFitLineOpenTag(undefined, 0, fitLineHangs, i);
		const openTag = hangTag.includes(' style="')
			? hangTag.replace(' style="', ` style="${size};`)
			: `<span class="typost-line" style="${size}">`;
		return `${openTag}${lineHtml}</span>`;
	}).join('<br>');
}

/**
 * The line sizes for wrapFitLinesBySizeProperty, as a React style object:
 * one custom property per line that has a usable ratio, each the same
 * font-size the frontend line gets (buildFitFontSize). Lines with no ratio
 * get no property. The var(--typost-fit-width, 100cqi) in a rem value is
 * substituted on the element that sets the property (the block wrapper),
 * not on the line, so a rule that set --typost-fit-width on .typost-line
 * in the editor would not reach it (none does: the style.css rule is for
 * the frontend only).
 *
 * @param {string} content - Flat serialized RichText content (br-model)
 * @param {number[]} fitLineSizes - Per-line ratios (index = visual line)
 * @param {number} fitMaxSize - Optional cap in px (0 = no cap)
 * @param {string} [unit='px'] - Unit the cap is written in ('px' or 'rem')
 * @param {number[]} [fitWordSizes] - Per-line widest-word ratios (see buildFitFontSize)
 * @return {Object} Custom properties, empty when no line has a size
 */
export function buildFitLineSizeProperties(content, fitLineSizes, fitMaxSize, unit, fitWordSizes) {
	const properties = {};
	if (!content) {
		return properties;
	}
	const sizes = Array.isArray(fitLineSizes) ? fitLineSizes : [];
	const words = Array.isArray(fitWordSizes) ? fitWordSizes : [];
	splitContentIntoLines(content).forEach((lineHtml, i) => {
		const size = lineHtml ? buildFitFontSize(sizes[i], fitMaxSize, unit, words[i]) : '';
		if (size) {
			properties[fitLineSizeProperty(i)] = size;
		}
	});
	return properties;
}

/**
 * Inverse of wrapFitLinesBySizeProperty: strip the span.typost-line wrappers from a
 * RichText onChange value, leaving flat br-model content for the stored
 * attribute. Only the wrappers are removed — inner markup, <br>s (both
 * the line separators and any the rich-text ops placed inside/around a
 * wrapper), and everything else pass through verbatim. Adjacent wrappers
 * with no <br> between them (rich-text's backspace-merge shape)
 * concatenate naturally into one line.
 *
 * @param {string} html - Wrapped editing value from RichText onChange
 * @return {string} Flat br-model content
 */
export function unwrapFitLines(html) {
	if (!html) {
		return '';
	}
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
		const container = doc.body.firstChild;

		container.querySelectorAll('span.typost-line').forEach(wrapper => {
			while (wrapper.firstChild) {
				wrapper.parentNode.insertBefore(wrapper.firstChild, wrapper);
			}
			wrapper.parentNode.removeChild(wrapper);
		});

		return container.innerHTML;
	} catch (error) {
		return html;
	}
}

/**
 * Remove data-fontsize attributes from spans that carry data-fitscale.
 *
 * A span cannot meaningfully hold both: the style attribute has one
 * font-size declaration (the fit-scale applier overwrites it with Nem),
 * and the fit-mode neutralization rule
 * (.typost-fit .typost-line [data-fontsize] { font-size: inherit !important })
 * would kill the scale. Called by the fit-scale applier after a
 * successful apply so the two attributes never durably share a span.
 *
 * @since 2.2.3
 * @param {string} content - Serialized RichText content
 * @return {string} Content with conflicting data-fontsize attrs removed
 */
export function stripRedundantFontSizeAttrs(content) {
	if (!content || content.indexOf('data-fitscale') === -1) {
		return content;
	}
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${content}</div>`, 'text/html');
		const container = doc.body.firstChild;
		container.querySelectorAll('span.typost-styled[data-fitscale][data-fontsize]').forEach(span => {
			['data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max']
				.forEach(attr => span.removeAttribute(attr));
		});
		return container.innerHTML;
	} catch (error) {
		return content;
	}
}

/**
 * Build the responsive clamp() font-size expression.
 *
 * Wrapper around buildResponsiveClamp() in assets/js/font-size-units.js,
 * which the inline editor shares. IMPORTANT: the px form must reproduce the
 * legacy inline expression byte-for-byte — including float artifacts like
 * 1.8124999999999998vw — because blocks saved before rem existed must keep
 * validating; a byte-identity test locks it in. The rem form (#233) is new
 * content: 16 / 32 / 64 gives clamp(1rem, 2rem + 3vw, 4rem).
 *
 * @param {number} fontSizeMin - Mobile size (px, at 320px viewport)
 * @param {number} fontSizePreferred - Preferred size (px, drives rem base)
 * @param {number} fontSizeMax - Desktop size (px, at 1920px viewport)
 * @param {string} [unit='px'] - 'px' or 'rem'
 * @return {string} clamp() expression
 */
export function buildResponsiveClamp(fontSizeMin, fontSizePreferred, fontSizeMax, unit) {
	return buildResponsiveClampForUnit(fontSizeMin, fontSizePreferred, fontSizeMax, unit);
}

export { resolveFontSizeUnit, formatFontSizeLength, parseFixedFontSize, pxToRem, getNewFontSizeUnit, getResponsiveZoomNotice };

/**
 * The font-size value save() writes for the block's visual copy, '' for
 * none (#363). Detach multiplies the style's em values by it: the values
 * move from the visual copy to the wrapper, whose font size is another, so
 * a responsive size becomes calc(N * clamp(…)) and matches at every width.
 * Same tests as save(): 'responsive' is the clamp, a positive number the
 * fixed length. A fit block gives '' (Detach keeps no indents on it), and
 * so does an inherited size, which is the theme's and not known here.
 *
 * @param {Object} attrs The block's size attributes after Detach
 *                       (fontSize, fontSizeMin, fontSizePreferred, fontSizeMax).
 * @param {string} unit  The block's font size unit after Detach ('px' or 'rem').
 * @return {string}
 */
export function buildBlockFontSizeCss(attrs, unit) {
	const a = attrs || {};
	if (a.fontSize === 'responsive') {
		return buildResponsiveClamp(a.fontSizeMin, a.fontSizePreferred, a.fontSizeMax, unit);
	}
	if (/^\d+(\.\d+)?$/.test(String(a.fontSize)) && Number(a.fontSize) > 0) {
		return formatFontSizeLength(a.fontSize, unit);
	}
	return '';
}

/**
 * Build the span attributes and style for an inline (selection-scoped)
 * font size, as applied by the Quick Feature Toggles "Font Size (for
 * selected text)" control.
 *
 * A span written now is new content, so its size is written in rem (#233);
 * spans already in post content are never rewritten by this function.
 * 'responsive' carries the three breakpoint values as data attributes and
 * renders through buildResponsiveClamp() — the same expression the block
 * level uses. A fixed px size (from a paragraph style saved in the inline
 * editor, '24px' or a bare 24) is converted to rem; data-fontsize keeps the
 * value as given. 'inherit' or an empty size means "no inline size": null.
 *
 * Only a size that a span can have is written (#553, isInlineFontSize() in
 * font-size-units.js, the inline editor's rule): 'responsive', 'fit', or a
 * positive decimal number, bare or in px. Any other size is null too: an
 * apply event (use-apply-block-properties.js) puts its size into the
 * state as it comes, and '64;color:red' was written as it was. 'fit' and a
 * decimal that parseFixedFontSize() does not read ('.5') are written as
 * they are, as before; no control here applies them. A slider value that
 * is not a positive number takes the block's default, 16, 32 or 64
 * (block.json, and the resets in qft/font-actions.js and
 * qft/control-actions.js).
 *
 * The caller passes the size explicitly rather than reading component state,
 * so applying right when the select changes cannot see a stale value (QA
 * finding E-6).
 *
 * @since 2.3.0
 * @param {string} size 'responsive', 'inherit', '' or a CSS font-size value
 * @param {number} fontSizeMin Mobile size (px)
 * @param {number} fontSizePreferred Preferred size (px)
 * @param {number} fontSizeMax Desktop size (px)
 * @param {string} [unit] Unit the size is written in. Defaults to the
 *   site's new-content unit (getNewFontSizeUnit, #248): rem unless the site
 *   writes px, so a caller that forgets it cannot write rem on a px site
 * @return {{attributes: Object, fontSize: string, styleString: string}|null}
 *   `attributes` are the data attributes for the span, `fontSize` the CSS
 *   value, `styleString` the full `font-size: …` declaration
 */
export function buildInlineFontSizeSpan(size, fontSizeMin, fontSizePreferred, fontSizeMax, unit = getNewFontSizeUnit()) {
	if (!isInlineFontSize(size)) {
		return null;
	}

	if (size === 'responsive') {
		const min = sanitizeFontSizeSlider(fontSizeMin, 16);
		const preferred = sanitizeFontSizeSlider(fontSizePreferred, 32);
		const max = sanitizeFontSizeSlider(fontSizeMax, 64);
		const fontSize = buildResponsiveClamp(min, preferred, max, unit);
		return {
			attributes: {
				'data-fontsize': 'responsive',
				'data-fontsize-min': String(min),
				'data-fontsize-preferred': String(preferred),
				'data-fontsize-max': String(max)
			},
			fontSize,
			styleString: `font-size: ${fontSize}`
		};
	}

	const fixedPx = parseFixedFontSize(size);
	const fontSize = fixedPx !== null
		? formatFontSizeLength(fixedPx, unit)
		: size;
	return {
		attributes: { 'data-fontsize': size },
		fontSize,
		styleString: `font-size: ${fontSize}`
	};
}

/**
 * Attributes and style declarations a paragraph style owns on the text it
 * is applied to. A style's apply payload is normalized — every one of these
 * keys arrives with an explicit value ("the applied result has to look like
 * the style", see the Paragraph Styles module) — so inline styling for any
 * of them inside the selection would keep beating the style's CSS class in
 * the cascade. Raw glyph alternates (data-feature-settings) and fit-relative
 * glyph adjustments (data-fitscale / data-fitshift) are glyph-level choices,
 * not typography the style describes, and are kept.
 */
// Case (#214) is style-owned too: a span's own case would otherwise stay
// in force over the style's class and count as no conflict.
const PARAGRAPH_STYLE_OWNED_ATTRS = [
	'data-font-id', 'data-font', 'data-fontweight', 'data-fontstyle',
	'data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max',
	'data-letterspacing', 'data-lineheight', 'data-features', 'data-font-variation-settings',
	...CASE_DATA_ATTRIBUTES
];
const PARAGRAPH_STYLE_OWNED_PROPS = [
	'font-family', 'font-weight', 'font-style', 'font-size',
	'letter-spacing', 'line-height', 'font-feature-settings', 'font-variation-settings',
	...CASE_CSS_PROPERTIES
];

/**
 * Text range covered by a typost span, from a prebuilt offset map.
 *
 * @param {Element} span
 * @param {Array}   textMap buildTextOffsetMap() output
 * @returns {{start: number, end: number}|null} null for a span with no text
 */
function spanTextRange(span, textMap, breakMap) {
	let spanStart = Infinity;
	let spanEnd = -Infinity;
	// Breaks count too: a selection that ends at a trailing <br> inside a
	// span (RichText offsets include it) must still be covered by that span,
	// and a span holding only a <br> still has a range (review of PR #193).
	(textMap || []).concat(breakMap || []).forEach((entry) => {
		if (span.contains(entry.node)) {
			spanStart = Math.min(spanStart, entry.start);
			spanEnd = Math.max(spanEnd, entry.end);
		}
	});
	return spanStart === Infinity ? null : { start: spanStart, end: spanEnd };
}

/**
 * Typost spans whose styling a selection-scoped paragraph style would have to
 * override: every span that intersects [start, end) except one that strictly
 * contains the whole range. A span equal to the range (the merge case) or
 * partly inside it ends up carrying the style itself or sitting inside its
 * wrapper, where its inline declarations beat the style's class.
 *
 * A strictly containing span is a different case. The wrapper is created
 * INSIDE it, so the class wins for the properties the style declares — but
 * the style's class is silent on everything the style leaves unset, and the
 * containing span's inline size, spacing, or features simply inherit into
 * the selection. That span is therefore handled by splitting it at the
 * selection (see applyParagraphStyleBySplit) so only the selected segment
 * is stripped; the innermost such span is returned separately here because
 * the strip must never touch it as a whole (text outside the selection).
 *
 * @param {Element} container Parsed content container
 * @param {number}  start     Selection start (text offset)
 * @param {number}  end       Selection end (text offset, exclusive)
 * @returns {{affected: Element[], container: Element|null}} container = the
 *          innermost span strictly containing the range, if any
 */
function findParagraphStyleAffectedSpans(container, start, end) {
	const doc = container.ownerDocument;
	const textMap = buildTextOffsetMap(container, doc);
	const breakMap = buildBreakOffsetMap(container, doc);
	const spans = Array.prototype.slice.call(container.querySelectorAll('span.typost-styled'));
	const affected = [];
	let innermostContainer = null;
	let innermostLength = Infinity;
	spans.forEach((span) => {
		const range = spanTextRange(span, textMap, breakMap);
		if (!range) {
			return;
		}
		const intersects = range.start < end && range.end > start;
		if (!intersects) {
			return;
		}
		const strictlyContains = range.start <= start && range.end >= end && (range.start < start || range.end > end);
		if (!strictlyContains) {
			affected.push(span);
			return;
		}
		const length = range.end - range.start;
		if (length < innermostLength) {
			innermostLength = length;
			innermostContainer = span;
		}
	});
	return { affected, container: innermostContainer };
}

/**
 * Whether a span carries inline styling a paragraph style owns.
 *
 * @param {Element} span
 * @returns {boolean}
 */
function spanHasParagraphStyleOverrides(span) {
	if (PARAGRAPH_STYLE_OWNED_ATTRS.some((attr) => span.hasAttribute(attr))) {
		return true;
	}
	const styleObj = parseStyleString(span.getAttribute('style'));
	return PARAGRAPH_STYLE_OWNED_PROPS.some((prop) => {
		if (!(prop in styleObj)) {
			return false;
		}
		// A declaration that only mirrors a raw glyph alternate (no plain
		// data-features tags) is glyph-level, not typography the style owns
		if (prop === 'font-feature-settings' && span.hasAttribute('data-feature-settings')) {
			return false;
		}
		// Likewise a fit-relative scale's "font-size: Nem" (no data-fontsize)
		if (prop === 'font-size' && span.hasAttribute('data-fitscale') && !span.hasAttribute('data-fontsize')) {
			return false;
		}
		return true;
	});
}

/**
 * Count the spans inside a selection whose own inline styling would beat a
 * paragraph style applied to that selection. The caller uses a non-zero
 * count to ask the author before that styling is replaced.
 *
 * @since 2.3.0
 * @param {string} htmlContent Block content
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @returns {number}
 */
export function countParagraphStyleConflicts(htmlContent, start, end) {
	if (!htmlContent || !(end > start)) {
		return 0;
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const found = findParagraphStyleAffectedSpans(container, start, end);
	// The innermost containing span counts too: it is split at the selection
	// and its selected segment loses the same styling
	const candidates = found.container ? found.affected.concat([found.container]) : found.affected;
	return candidates.filter(spanHasParagraphStyleOverrides).length;
}

/**
 * Whether the whole selection carries one set of styling (#303).
 *
 * True when every span.typost-styled that the selection touches covers the
 * whole selection, so a style saved from the selection's values
 * (resolveSelectionStyleState) describes all of it. Applying that style then
 * replaces nothing the author can see, and the conflict confirm is skipped.
 * A span's own case counts like any other value: the capture includes it
 * since the Quick Feature Toggles got a case control (#309).
 *
 * @since 2.3.4
 * @param {string} htmlContent Block content
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @returns {boolean}
 */
export function selectionHasOneStyleSet(htmlContent, start, end) {
	if (!htmlContent || !(end > start)) {
		return false;
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const textMap = buildTextOffsetMap(container, doc);
	const breakMap = buildBreakOffsetMap(container, doc);
	return Array.prototype.slice.call(container.querySelectorAll('span.typost-styled')).every((span) => {
		const range = spanTextRange(span, textMap, breakMap);
		if (!range || range.end <= start || range.start >= end) {
			return true;
		}
		return !(range.start > start || range.end < end);
	});
}

/**
 * The paragraph style that covers a whole selection: the data-style-id on
 * the innermost span containing [start, end) or on one of its ancestors.
 *
 * Containment, not overlap: a span that carries a style over only part of
 * the selection does not make that style "the selection's style", so the
 * toolbar browser must not mark it active or offer to detach it (review of
 * the 2026-09 QA scope-indicator fix). A span exactly equal to the range
 * counts as containing it.
 *
 * @since 2.3.0
 * @param {string} htmlContent Block content
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @returns {number} Style id, 0 when no single style covers the selection
 */
export function findCoveringParagraphStyleId(htmlContent, start, end) {
	if (!htmlContent || !(end > start)) {
		return 0;
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const textMap = buildTextOffsetMap(container, doc);
	const breakMap = buildBreakOffsetMap(container, doc);
	let innermost = null;
	let innermostLength = Infinity;
	Array.prototype.slice.call(container.querySelectorAll('span.typost-styled')).forEach((span) => {
		const range = spanTextRange(span, textMap, breakMap);
		if (!range || range.start > start || range.end < end) {
			return;
		}
		const length = range.end - range.start;
		if (length < innermostLength) {
			innermostLength = length;
			innermost = span;
		}
	});
	let node = innermost;
	while (node && node !== container) {
		const id = parseInt(node.getAttribute && node.getAttribute('data-style-id'), 10);
		if (id > 0) {
			return id;
		}
		node = node.parentNode;
	}
	return 0;
}

/**
 * The style values set on the selected text itself, as an editor state the
 * Paragraph Styles panel can capture and diff (#303).
 *
 * The Quick Feature Toggles style the selection, so their panel must save a
 * style from the selection, not from the block. Only values set on the text
 * count: a value the text inherits from the block or the theme is not
 * stored, in the same way the inline editor on a core block captures only
 * its span (#278).
 *
 * The values are read from the innermost span.typost-styled that overlaps
 * the selection (the rule parseInlineStylesAtCursor() uses, so a selection
 * across runs gives the values the controls show), then outward through its
 * ancestors. For each property the first span that renders it wins:
 *
 * - A span without a data-style-id renders its data-* attributes (and the
 *   letter-spacing, line-height and font-feature-settings declarations the
 *   parser also reads).
 * - On a span with a data-style-id a data-* attribute renders only when the
 *   span's style attribute declares the property, because that declaration
 *   beats the style's class (see resolveSpanStoredFontWeight). Then the
 *   style itself sets every property it stores. A span that the selection
 *   apply wrapped carries only the data-style-id, so its values come from
 *   the style and the "(modified)" check reads it as unmodified.
 *
 * Raw data-feature-settings (glyph alternates) and data-fitscale sizes are
 * glyph-level, as in spanHasParagraphStyleOverrides(), and are not read.
 * The hang key (block-only, #242) is left out, so the diff skips it and
 * Update Style keeps the style's own value. Case (#309) is read like the
 * others: a span renders its own data-textcase when it has no data-style-id,
 * or when it declares a case property over the style's class.
 *
 * @since 2.3.4
 * @param {string} htmlContent Block content
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @param {Array}  styles      Stored paragraph styles
 * @returns {Object|null} Editor state; null for no content or a caret only
 */
export function resolveSelectionStyleState(htmlContent, start, end, styles) {
	if (!htmlContent || !(end > start)) {
		return null;
	}
	const state = {
		fontId: 0,
		fontWeight: '',
		fontStyle: '',
		fontSize: 'inherit',
		fontSizeMin: 0,
		fontSizePreferred: 0,
		fontSizeMax: 0,
		fitMaxSize: 0,
		letterSpacing: 0,
		lineHeight: 0,
		features: [],
		fontVariationSettings: '',
		textCase: '',
		fakeSmallCaps: true
	};
	const done = {};
	try {
		const parser = new DOMParser();
		const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
		const container = doc.body.firstChild;
		const textMap = buildTextOffsetMap(container, doc);

		// The innermost overlapping span (same rule as parseInlineStylesAtCursor)
		let span = null;
		let spanLength = Infinity;
		container.querySelectorAll('span.typost-styled').forEach((candidate) => {
			let candidateStart = Infinity;
			let candidateEnd = -1;
			textMap.forEach(({ node, start: nodeStart, end: nodeEnd }) => {
				if (candidate.contains(node)) {
					candidateStart = Math.min(candidateStart, nodeStart);
					candidateEnd = Math.max(candidateEnd, nodeEnd);
				}
			});
			if (!(start < candidateEnd && end > candidateStart)) {
				return;
			}
			const length = candidateEnd - candidateStart;
			if (length < spanLength || (length === spanLength && span && span.contains(candidate))) {
				span = candidate;
				spanLength = length;
			}
		});

		while (span) {
			const styleAttr = span.getAttribute('style') || '';
			const declared = parseStyleString(styleAttr);
			const styleId = span.getAttribute('data-style-id');
			const hasStyle = !!styleId && styleId !== '0';
			const paragraphStyle = hasStyle ? findParagraphStyleByClass(`typost-ps-${styleId}`, styles) : null;
			const props = (paragraphStyle && paragraphStyle.properties) || {};
			const renders = (cssProperty) => !hasStyle || cssProperty in declared;

			if (!done.fontId) {
				const own = renders('font-family') ? parseInt(span.getAttribute('data-font-id'), 10) || 0 : 0;
				const fontId = own || parseInt(props.fontId, 10) || 0;
				if (fontId) {
					state.fontId = fontId;
					done.fontId = true;
				}
			}
			if (!done.fontWeight) {
				const weight = resolveSpanStoredFontWeight({
					dataWeight: span.getAttribute('data-fontweight'),
					styleAttr,
					styleId
				}, styles);
				if (weight.stored || weight.styleWeight) {
					state.fontWeight = String(weight.stored || weight.styleWeight);
					done.fontWeight = true;
				}
			}
			if (!done.fontStyle) {
				const fontStyle = (renders('font-style') && span.getAttribute('data-fontstyle')) || props.fontStyle || '';
				if (fontStyle) {
					state.fontStyle = fontStyle;
					done.fontStyle = true;
				}
			}
			if (!done.fontSize) {
				const ownSize = renders('font-size') ? span.getAttribute('data-fontsize') : null;
				if (ownSize === 'responsive') {
					state.fontSize = 'responsive';
					state.fontSizeMin = parseInt(span.getAttribute('data-fontsize-min'), 10) || 0;
					state.fontSizePreferred = parseInt(span.getAttribute('data-fontsize-preferred'), 10) || 0;
					state.fontSizeMax = parseInt(span.getAttribute('data-fontsize-max'), 10) || 0;
					done.fontSize = true;
				} else if (parseFixedFontSize(ownSize) !== null) {
					state.fontSize = parseFixedFontSize(ownSize);
					done.fontSize = true;
				} else if (props.fontSize === 'responsive' || props.fontSize === 'fit') {
					state.fontSize = props.fontSize;
					state.fontSizeMin = props.fontSizeMin || 0;
					state.fontSizePreferred = props.fontSizePreferred || 0;
					state.fontSizeMax = props.fontSizeMax || 0;
					state.fitMaxSize = props.fitMaxSize || 0;
					done.fontSize = true;
				} else if (parseFixedFontSize(props.fontSize) !== null) {
					state.fontSize = props.fontSize;
					done.fontSize = true;
				}
			}
			if (!done.letterSpacing) {
				const attr = renders('letter-spacing') ? span.getAttribute('data-letterspacing') : null;
				const declaredEm = !attr && declared['letter-spacing'] ? String(declared['letter-spacing']).match(/^(-?[\d.]+)em$/) : null;
				if (attr || declaredEm) {
					state.letterSpacing = attr ? parseInt(attr, 10) || 0 : Math.round(parseFloat(declaredEm[1]) * 1000);
					done.letterSpacing = true;
				} else if (props.letterSpacing) {
					state.letterSpacing = props.letterSpacing;
					done.letterSpacing = true;
				}
			}
			if (!done.lineHeight) {
				const attr = renders('line-height') ? span.getAttribute('data-lineheight') : null;
				const declaredValue = !attr && declared['line-height'] ? parseFloat(declared['line-height']) : NaN;
				if (attr || !isNaN(declaredValue)) {
					state.lineHeight = attr ? parseFloat(attr) || 0 : declaredValue;
					done.lineHeight = true;
				} else if (props.lineHeight) {
					state.lineHeight = props.lineHeight;
					done.lineHeight = true;
				}
			}
			if (!done.features) {
				const attr = renders('font-feature-settings') ? span.getAttribute('data-features') : null;
				// The parser's fallback: tags from the declaration, unless it
				// only mirrors a raw glyph alternate
				const declaredSettings = !attr && !span.hasAttribute('data-feature-settings') ? declared['font-feature-settings'] : null;
				if (attr || declaredSettings) {
					state.features = attr
						? attr.split(',').map((tag) => tag.trim()).filter(Boolean)
						: (String(declaredSettings).match(/"[^"]+"\s+1/g) || []).map((pair) => pair.match(/"([^"]+)"/)[1]);
					done.features = true;
				} else if (Array.isArray(props.features) && props.features.length) {
					state.features = props.features.slice();
					done.features = true;
				}
			}
			if (!done.fontVariationSettings) {
				const fvs = (renders('font-variation-settings') && span.getAttribute('data-font-variation-settings')) || props.fontVariationSettings || '';
				if (fvs) {
					state.fontVariationSettings = fvs;
					done.fontVariationSettings = true;
				}
			}
			if (!done.textCase) {
				// The case is one group: its own when the span renders it,
				// else the style's
				const rendersCase = !hasStyle || CASE_CSS_PROPERTIES.some((prop) => prop in declared);
				const ownCase = rendersCase ? normalizeTextCase(span.getAttribute('data-textcase')) : '';
				if (ownCase) {
					state.textCase = ownCase;
					state.fakeSmallCaps = span.getAttribute('data-fakesmallcaps') !== 'false';
					done.textCase = true;
				} else if (normalizeTextCase(props.textCase)) {
					state.textCase = normalizeTextCase(props.textCase);
					state.fakeSmallCaps = props.fakeSmallCaps !== false;
					done.textCase = true;
				}
			}

			span = span.parentElement ? span.parentElement.closest('span.typost-styled') : null;
		}
	} catch (error) {
		// Unparseable content: report the selection as setting nothing
	}

	// Set on the text only, so the explicit keys the panel reads (#278)
	// carry the same values as the rendered ones
	state.explicitFontId = state.fontId;
	state.explicitFontWeight = state.fontWeight;
	state.explicitFontStyle = state.fontStyle;
	return state;
}

// The span form of each style-owned property: the data attributes it is
// stored in and the CSS properties that render it. A span that declares one
// of the CSS properties keeps its own value of that property.
const DETACH_SPAN_GROUPS = [
	{ key: 'font', attrs: ['data-font-id', 'data-font'], css: ['font-family'] },
	{ key: 'fontWeight', attrs: ['data-fontweight'], css: ['font-weight'] },
	{ key: 'fontStyle', attrs: ['data-fontstyle'], css: ['font-style'] },
	{ key: 'fontSize', attrs: ['data-fontsize', 'data-fontsize-min', 'data-fontsize-preferred', 'data-fontsize-max'], css: ['font-size'] },
	{ key: 'letterSpacing', attrs: ['data-letterspacing'], css: ['letter-spacing'] },
	{ key: 'lineHeight', attrs: ['data-lineheight'], css: ['line-height'] },
	{ key: 'features', attrs: ['data-features'], css: ['font-feature-settings'] },
	{ key: 'fontVariationSettings', attrs: ['data-font-variation-settings'], css: ['font-variation-settings'] },
	{ key: 'textCase', attrs: CASE_DATA_ATTRIBUTES, css: CASE_CSS_PROPERTIES }
];

/**
 * A style's values in span form, per DETACH_SPAN_GROUPS key: the data
 * attributes and declarations the Quick Feature Toggles write for them.
 * Validated like the style CSS generators, so a value the style's CSS does
 * not render is not written either.
 *
 * @param {Object} props Style properties
 * @param {string} unit  Size unit of the style ('px' or 'rem')
 * @returns {Object} key → {attrs, declarations}
 */
function buildDetachedSpanValues(props, unit) {
	const p = props || {};
	const values = {};
	const fontId = Math.abs(parseInt(p.fontId, 10) || 0);
	if (fontId) {
		values.font = { attrs: { 'data-font-id': String(fontId) }, declarations: { 'font-family': `var(--font-${fontId})` } };
	}
	const weightText = String(p.fontWeight === undefined || p.fontWeight === null ? '' : p.fontWeight).trim();
	const weightNumber = Number(weightText);
	const weight = weightText !== '' && isFinite(weightNumber) && weightNumber >= 1 && weightNumber <= 1000
		? String(parseInt(weightText, 10))
		: (['normal', 'bold', 'lighter', 'bolder'].indexOf(weightText) !== -1 ? weightText : '');
	if (weight) {
		values.fontWeight = { attrs: { 'data-fontweight': weight }, declarations: { 'font-weight': weight } };
	}
	if (['normal', 'italic', 'oblique'].indexOf(p.fontStyle) !== -1) {
		values.fontStyle = { attrs: { 'data-fontstyle': p.fontStyle }, declarations: { 'font-style': p.fontStyle } };
	}
	const hasTrio = p.fontSizeMin !== undefined && p.fontSizePreferred !== undefined && p.fontSizeMax !== undefined;
	if (parseFixedFontSize(p.fontSize) !== null || ((p.fontSize === 'responsive' || p.fontSize === 'fit') && hasTrio)) {
		values.fontSize = {
			attrs: buildInlineFontSizeAttributes(p.fontSize, p.fontSizeMin, p.fontSizePreferred, p.fontSizeMax),
			declarations: { 'font-size': buildInlineFontSizeValue(p.fontSize, p.fontSizeMin, p.fontSizePreferred, p.fontSizeMax, unit) }
		};
	}
	const spacing = parseInt(p.letterSpacing, 10) || 0;
	if (spacing) {
		values.letterSpacing = { attrs: { 'data-letterspacing': String(spacing) }, declarations: { 'letter-spacing': `${spacing / 1000}em` } };
	}
	const lineHeight = parseFloat(p.lineHeight) || 0;
	if (lineHeight) {
		values.lineHeight = { attrs: { 'data-lineheight': String(lineHeight) }, declarations: { 'line-height': String(lineHeight) } };
	}
	const tags = (Array.isArray(p.features) ? p.features : []).filter((tag) => /^[a-z0-9_-]+$/i.test(String(tag)));
	if (tags.length) {
		values.features = {
			attrs: { 'data-features': tags.join(',') },
			declarations: { 'font-feature-settings': tags.map((tag) => `"${tag}" 1`).join(', ') }
		};
	}
	const axes = String(p.fontVariationSettings || '').split(',')
		.map((pair) => pair.trim().match(/^"([a-zA-Z]{4})"\s+(-?\d+(?:\.\d+)?)$/))
		.filter(Boolean)
		.map((match) => `"${match[1]}" ${parseFloat(match[2])}`);
	if (axes.length) {
		values.fontVariationSettings = {
			attrs: { 'data-font-variation-settings': axes.join(', ') },
			declarations: { 'font-variation-settings': axes.join(', ') }
		};
	}
	const caseRules = caseDeclarations(p.textCase, p.fakeSmallCaps);
	if (caseRules.length) {
		const declarations = {};
		caseRules.forEach(([prop, value]) => {
			declarations[prop] = value;
		});
		values.textCase = { attrs: buildInlineCaseAttributes(p.textCase, p.fakeSmallCaps), declarations };
	}
	return values;
}

/**
 * Detach a paragraph style from the selected text and keep its look (#303).
 *
 * Every span.typost-styled that the selection touches and that carries a
 * data-style-id loses it, and gets the style's values as its own data
 * attributes and declarations, in the form the Quick Feature Toggles write
 * (sizes in the style's unit, so they render as the style did). A property
 * the span declares itself keeps the span's value: that declaration beat
 * the style's class, so it is what the text shows. A data attribute the
 * span kept without its declaration rendered nothing and is replaced or
 * removed. Spans inside keep their own styling. A deleted style writes no
 * values (its span still loses those data attributes), and a span left with
 * nothing is unwrapped.
 *
 * A style span that reaches past the selection is detached as a whole
 * (removePropertyFromSelection() splits such a span instead; this does not). It looks the same afterwards. One
 * exception: in a fit-to-width block the written data-fontsize is ignored
 * (style.css), as every inline size is there, while the style's class size
 * was not.
 *
 * @since 2.3.4
 * @param {string} htmlContent Block content
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @param {Array}  styles      Stored paragraph styles
 * @returns {{success: boolean, content: string}} success: false when no
 *          style span is in the selection
 */
export function detachParagraphStyleFromSelection(htmlContent, start, end, styles) {
	if (!htmlContent || !(end > start)) {
		return { success: false, content: htmlContent };
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const entries = buildTextOffsetMap(container, doc).concat(buildBreakOffsetMap(container, doc));
	const targets = new Set();
	entries.forEach(({ node, start: nodeStart, end: nodeEnd }) => {
		if (!(nodeEnd > start && nodeStart < end)) {
			return;
		}
		let parent = node.parentElement;
		while (parent && parent !== container) {
			if (parent.classList && parent.classList.contains('typost-styled') && parent.getAttribute('data-style-id')) {
				targets.add(parent);
			}
			parent = parent.parentElement;
		}
	});
	if (!targets.size) {
		return { success: false, content: htmlContent };
	}

	targets.forEach((span) => {
		const style = findParagraphStyleByClass(`typost-ps-${span.getAttribute('data-style-id')}`, styles);
		span.removeAttribute('data-style-id');
		// A deleted style writes no values, but its span still loses the
		// data attributes that rendered nothing: read as the span's own
		// once the data-style-id is gone, a later capture would store them
		const values = style ? buildDetachedSpanValues(style.properties, resolveStyleFontSizeUnit(style)) : {};
		const declared = parseStyleString(span.getAttribute('style'));
		DETACH_SPAN_GROUPS.forEach((group) => {
			if (group.css.some((prop) => prop in declared)) {
				return;
			}
			group.attrs.forEach((attr) => span.removeAttribute(attr));
			const value = values[group.key];
			if (!value) {
				return;
			}
			Object.keys(value.attrs).forEach((attr) => span.setAttribute(attr, value.attrs[attr]));
			Object.assign(declared, value.declarations);
		});
		if (Object.keys(declared).length) {
			span.setAttribute('style', buildStyleString(declared));
		}
	});

	// A span with nothing left (a style without values) is unwrapped
	targets.forEach((span) => {
		const left = Array.prototype.some.call(span.attributes, (attr) => attr.name !== 'class');
		if (!left && span.parentNode) {
			while (span.firstChild) {
				span.parentNode.insertBefore(span.firstChild, span);
			}
			span.parentNode.removeChild(span);
		}
	});

	return { success: true, content: container.innerHTML };
}

/**
 * Apply a paragraph style to a selection that sits strictly INSIDE a styled
 * span, by splitting that span at the selection boundaries. The selected
 * segment gets the style id (and, being equal to the range, is then stripped
 * by stripParagraphStyleOverrides like any affected span); the text before
 * and after keeps the span's styling untouched. Without the split the style's
 * wrapper would nest inside the span and inherit every property the style
 * leaves unset — the selected word would keep the span's size or swash.
 *
 * Only the innermost containing span is split. Two nested containing spans
 * cannot be split in one pass (a child crossing a segment boundary makes the
 * splitter refuse), so that case reports success: false and the caller falls
 * back to the plain wrapper.
 *
 * @since 2.3.0
 * @param {string} htmlContent Block content BEFORE the style is applied
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @param {number|string} styleId Paragraph style ID to apply
 * @returns {{success: boolean, content: string}} success: false when there
 *          is no containing span worth splitting (caller uses the normal path)
 */
export function applyParagraphStyleBySplit(htmlContent, start, end, styleId) {
	if (!htmlContent || !(end > start) || !styleId) {
		return { success: false, content: htmlContent };
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const found = findParagraphStyleAffectedSpans(container, start, end);
	const target = found.container;
	// Nothing to split when the containing span carries neither styling the
	// style owns nor a style of its own to replace
	if (!target || !(spanHasParagraphStyleOverrides(target) || target.hasAttribute('data-style-id'))) {
		return { success: false, content: htmlContent };
	}
	// splitSpanAndApply() picks its parent by attribute presence in document
	// order; a temporary marker pins it to the innermost containing span
	const MARKER = 'data-typost-split-target';
	target.setAttribute(MARKER, '1');
	const split = splitSpanAndApply(container.innerHTML, start, end, MARKER, { 'data-style-id': String(styleId) }, '');
	if (!split.success) {
		return { success: false, content: htmlContent };
	}
	const outDoc = parser.parseFromString(`<div>${split.content}</div>`, 'text/html');
	const outContainer = outDoc.body.firstChild;
	Array.prototype.slice.call(outContainer.querySelectorAll(`[${MARKER}]`)).forEach((span) => {
		span.removeAttribute(MARKER);
		// The splitter always writes a style attribute, even an empty one
		if (!span.getAttribute('style')) {
			span.removeAttribute('style');
		}
	});
	return { success: true, content: outContainer.innerHTML };
}

/**
 * Strip the styling a paragraph style owns from one span (everything but its
 * data-style-id) and from every typost span inside it, so the style's CSS
 * class renders. Descendants left with nothing are unwrapped. A raw
 * data-feature-settings value is kept and becomes the whole declaration —
 * an indexed alternate the author picked in the Glyphs Panel survives.
 *
 * @param {Element} target   Span carrying the style (kept), or a descendant
 * @param {boolean} isTarget True for the span carrying data-style-id
 */
function stripParagraphStyleOverridesFromSpan(target, isTarget) {
	PARAGRAPH_STYLE_OWNED_ATTRS.forEach((attr) => target.removeAttribute(attr));
	if (!isTarget) {
		// A nested style inside the selection would keep its own class
		target.removeAttribute('data-style-id');
	}
	const styleObj = parseStyleString(target.getAttribute('style'));
	PARAGRAPH_STYLE_OWNED_PROPS.forEach((prop) => { delete styleObj[prop]; });
	const raw = target.getAttribute('data-feature-settings');
	if (raw) {
		styleObj['font-feature-settings'] = raw;
	}
	// A fit-relative scale renders through font-size too; put its own value back
	const fitScale = parseFloat(target.getAttribute('data-fitscale'));
	if (Number.isFinite(fitScale) && fitScale > 0) {
		styleObj['font-size'] = `${fitScale}em`;
	}
	const styleOut = buildStyleString(styleObj);
	if (styleOut) {
		target.setAttribute('style', styleOut);
	} else {
		target.removeAttribute('style');
	}
	if (!isTarget) {
		const hasData = Array.prototype.some.call(target.attributes, (a) => a.name.indexOf('data-') === 0);
		if (!hasData && !target.getAttribute('style')) {
			const parent = target.parentNode;
			while (target.firstChild) {
				parent.insertBefore(target.firstChild, target);
			}
			parent.removeChild(target);
		}
	}
}

/**
 * After a paragraph style has been applied to a selection, make it win: for
 * every span carrying that style within [start, end), remove the styling the
 * style owns from the span itself and from the typost spans inside it.
 *
 * @since 2.3.0
 * @param {string} htmlContent Block content AFTER the style span was applied
 * @param {number} start       Selection start (text offset)
 * @param {number} end         Selection end (text offset, exclusive)
 * @param {number|string} styleId Paragraph style ID that was applied
 * @returns {{content: string, stripped: number}} stripped = spans changed
 */
export function stripParagraphStyleOverrides(htmlContent, start, end, styleId) {
	if (!htmlContent || !(end > start) || !styleId) {
		return { content: htmlContent, stripped: 0 };
	}
	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
	const container = doc.body.firstChild;
	const id = String(styleId);
	// Never the containing span: stripping it would restyle text outside
	// the selection (that span is split beforehand, see applyParagraphStyleBySplit)
	const targets = findParagraphStyleAffectedSpans(container, start, end).affected
		.filter((span) => span.getAttribute('data-style-id') === id);
	let stripped = 0;
	targets.forEach((target) => {
		if (spanHasParagraphStyleOverrides(target)) {
			stripped++;
		}
		stripParagraphStyleOverridesFromSpan(target, true);
		Array.prototype.slice.call(target.querySelectorAll('span.typost-styled')).forEach((inner) => {
			if (!inner.parentNode) {
				return; // unwrapped by an earlier iteration
			}
			if (spanHasParagraphStyleOverrides(inner) || inner.hasAttribute('data-style-id')) {
				stripped++;
			}
			stripParagraphStyleOverridesFromSpan(inner, false);
		});
	});
	return { content: container.innerHTML, stripped };
}

/**
 * Adjust an insertion range around the glyph inserted last (GP-1).
 *
 * The Glyphs panel's alternates view inserts with `swap: true`, which keeps
 * the inserted glyph selected so the next alternate replaces it. Two cases
 * went wrong at the seams:
 *  - the author browses a *different* character next: the previous glyph
 *    was still selected only for swapping, so a plain insertion overwrote
 *    it ("Seq&" → "SeqW"). Such an insertion goes after it instead.
 *  - the author inserted from a caret (no swap, caret collapsed after the
 *    glyph) and then picks an alternate of that same glyph: the swap should
 *    replace the glyph just inserted, not append another.
 * `lastInsert` is what the editor recorded after its previous insertion
 * ({start, end, text, swap}); it is honored only while that text is still
 * at that position.
 *
 * @param {{start:number,end:number}} range      Range resolved from the selection.
 * @param {Object|null}               lastInsert Previous insertion record, if any.
 * @param {boolean}                   swap       Whether this insertion swaps alternates.
 * @param {string}                    fullText   Current plain text of the value.
 * @return {{start:number,end:number}} Possibly adjusted range.
 */
export function adjustInsertionRangeForSwap(range, lastInsert, swap, fullText) {
	const start = range.start;
	const end = range.end;
	if (!lastInsert || typeof lastInsert.start !== 'number' || typeof lastInsert.end !== 'number') {
		return { start, end };
	}
	const text = typeof fullText === 'string' ? fullText : '';
	if (text.slice(lastInsert.start, lastInsert.end) !== (lastInsert.text || '')) {
		return { start, end }; // content moved on; the record is stale
	}
	if (!swap && lastInsert.swap && start === lastInsert.start && end === lastInsert.end) {
		return { start: lastInsert.end, end: lastInsert.end };
	}
	if (swap && start === end && start === lastInsert.end) {
		return { start: lastInsert.start, end: lastInsert.end };
	}
	return { start, end };
}

/**
 * Find the paragraph style a block's `styleClass` attribute points at.
 *
 * @param {string} styleClass Block attribute, e.g. "typost-ps-4".
 * @param {Array}  styles     Localized style list (window.typostData.paragraphStyles).
 * @return {Object|null} The style, or null when the class names no known style.
 */
export function findParagraphStyleByClass(styleClass, styles) {
	if (!styleClass || !Array.isArray(styles)) {
		return null;
	}
	const match = String(styleClass).match(/typost-ps-([A-Za-z0-9_-]+)/);
	if (!match) {
		return null;
	}
	const ref = match[1];
	return styles.find((style) => style && (String(style.id) === ref || (style.legacyId && String(style.legacyId) === ref))) || null;
}

export { resolveStyleFontSizeUnit };

/**
 * The fontSizeUnit a block takes when it leaves its paragraph style (#233):
 * Detach, or clearing the class of a deleted style.
 *
 * Under a styleClass the block writes no size, so a block saved before
 * #233 validates against the current save and gets the 'rem' default while
 * the size it shows comes from the style's CSS. Once the class is gone the
 * block writes its sizes itself; taking the style's unit keeps them
 * rendering as they did. A deleted style gives px, the pre-#233 output.
 *
 * @param {string} styleClass The block's styleClass before it is cleared
 * @param {Array}  styles     Stored paragraph styles
 * @return {string|null} 'rem' or 'px', or null when styleClass is not a
 *   paragraph style class (an extension's class: leave the unit alone)
 */
export function resolveDetachFontSizeUnit(styleClass, styles) {
	if (!styleClass || !/typost-ps-[A-Za-z0-9_-]+/.test(String(styleClass))) {
		return null;
	}
	return resolveStyleFontSizeUnit(findParagraphStyleByClass(styleClass, styles));
}

/**
 * Does a block's `styleClass` point at a paragraph style that no longer
 * exists?
 *
 * save.js emits no inline styles under a styleClass and the class rule is
 * gone once the style is deleted, so such a block renders at the theme's
 * defaults on the frontend while the editor still shows its attribute copy.
 * The editor clears the orphaned class so the block behaves as detached:
 * both sides then render the attributes inline.
 *
 * Two preconditions, both answered false rather than guessed:
 *  - the class must carry a `typost-ps-<id>` token — `styleClass` is generic
 *    infrastructure and an extension may set a class of its own through the
 *    apply bridge, which is never ours to clear;
 *  - the style list must be available — with the module absent there is
 *    nothing to compare against and every paragraph-style class would look
 *    orphaned. An empty list is a real answer (every such class is orphaned).
 *
 * @param {string}     styleClass Block attribute.
 * @param {Array|null} styles     window.typostData.paragraphStyles, when present.
 * @return {boolean}
 */
export function isOrphanStyleClass(styleClass, styles) {
	if (!styleClass || !Array.isArray(styles)) {
		return false;
	}
	// styleClass is generic infrastructure: an extension may set a class of
	// its own through the apply bridge. Only paragraph-style classes are ours
	// to judge; anything without a typost-ps-<id> token is left alone.
	if (!/typost-ps-[A-Za-z0-9_-]+/.test(String(styleClass))) {
		return false;
	}
	return findParagraphStyleByClass(styleClass, styles) === null;
}

/**
 * Which style-owned block attributes differ from the paragraph style they
 * were copied from.
 *
 * Applying a style copies its properties into the block attributes, which the
 * Inspector then edits as a working copy ("(modified)" → Update Style). The
 * editor used to render every attribute inline, so a block kept showing its
 * copy after the style itself changed (PS-5), and a fixed px size the block
 * cannot express natively rendered at the theme size (PS-4). With the style's
 * class on the content element the class rule renders the style; only the
 * attributes that differ from it still need inline declarations, so an
 * in-progress edit previews without hiding the style. Comparison mirrors
 * ps-utils isStyleModified()/normalizeApplyProperties() defaults.
 *
 * @param {Object} attrs      Block attributes.
 * @param {Object} styleProps The style's stored properties.
 * @return {Object} Map of attribute key → true when it differs (fontSize covers min/preferred/max/fitMaxSize, textCase covers fakeSmallCaps).
 */
export function stylePropertyOverrides(attrs, styleProps) {
	const a = attrs || {};
	const s = styleProps || {};
	const overrides = {};

	if (String(a.fontId || 0) !== String(s.fontId || 0)) {
		overrides.fontId = true;
	}
	if (String(a.fontWeight || '400') !== String(s.fontWeight || '400')) {
		overrides.fontWeight = true;
	}
	if ((a.fontStyle || '') !== (s.fontStyle || '')) {
		overrides.fontStyle = true;
	}

	const attrSize = a.fontSize || 'inherit';
	const styleSize = s.fontSize || 'inherit';
	if (String(attrSize) !== String(styleSize)) {
		overrides.fontSize = true;
	} else if (attrSize === 'responsive' || attrSize === 'fit') {
		if ((a.fontSizeMin || 16) !== (s.fontSizeMin || 16)
			|| (a.fontSizePreferred || 24) !== (s.fontSizePreferred || 24)
			|| (a.fontSizeMax || 32) !== (s.fontSizeMax || 32)
			|| (attrSize === 'fit' && (a.fitMaxSize || 0) !== (s.fitMaxSize || 0))) {
			overrides.fontSize = true;
		}
	}

	if ((Number(a.letterSpacing) || 0) !== (Number(s.letterSpacing) || 0)) {
		overrides.letterSpacing = true;
	}
	// Tolerance absorbs float artifacts in stored values (1.6 vs 1.6000000000000001).
	if (Math.abs((Number(a.lineHeight) || 0) - (Number(s.lineHeight) || 0)) > 1e-6) {
		overrides.lineHeight = true;
	}

	const attrFeatures = (Array.isArray(a.features) ? a.features : []).slice().sort().join(',');
	const styleFeatures = (Array.isArray(s.features) ? s.features : []).slice().sort().join(',');
	if (attrFeatures !== styleFeatures) {
		overrides.features = true;
	}
	if ((a.fontVariationSettings || '') !== (s.fontVariationSettings || '')) {
		overrides.fontVariationSettings = true;
	}
	if (normalizeHang(a.initialHang) !== normalizeHang(s.initialHang)) {
		overrides.initialHang = true;
	}
	// One key for both case settings: they render as one set of declarations.
	// The fake small caps choice only matters with a small caps value.
	const attrCase = normalizeTextCase(a.textCase);
	if (attrCase !== normalizeTextCase(s.textCase)
		|| (isSmallCapsCase(attrCase) && (a.fakeSmallCaps !== false) !== (s.fakeSmallCaps !== false))) {
		overrides.textCase = true;
	}
	return overrides;
}

/**
 * The settings a Typography Stylist block can change on top of its
 * paragraph style (#451), in the order save() writes them. Each key is a
 * key of stylePropertyOverrides() and stands for the block attributes in
 * STYLE_OVERRIDE_ATTRIBUTES.
 *
 * The block lists the keys the author changed in its `overrideKeys`
 * attribute. Under a styleClass, save() and the editor write inline
 * declarations only for the listed keys; the style's class renders the
 * rest, so "Update Style" still restyles every setting that no block
 * overrides. A value counts as an override only when the author changed it:
 * a value that differs because the style changed later is a stale copy, not
 * an override (the class renders the style).
 */
export const STYLE_OVERRIDE_KEYS = ['features', 'fontId', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textCase', 'fontSize', 'fontVariationSettings', 'initialHang'];

/**
 * The block attributes of each override key. Fit line data (fitLineSizes,
 * fitWordSizes, fitLineHangs) is content and is in no key.
 */
export const STYLE_OVERRIDE_ATTRIBUTES = {
	features: ['features'],
	fontId: ['fontId', 'fontFamily'],
	fontWeight: ['fontWeight'],
	fontStyle: ['fontStyle'],
	letterSpacing: ['letterSpacing'],
	lineHeight: ['lineHeight'],
	textCase: ['textCase', 'fakeSmallCaps'],
	fontSize: ['fontSize', 'fontSizeMin', 'fontSizePreferred', 'fontSizeMax', 'fitMaxSize'],
	fontVariationSettings: ['fontVariationSettings'],
	initialHang: ['initialHang']
};

/**
 * A block's override list, cleaned: known keys only, each once, in the
 * order of STYLE_OVERRIDE_KEYS.
 *
 * @param {*} list The overrideKeys attribute (anything; not an array gives []).
 * @return {string[]} The keys.
 */
export function normalizeOverrideKeys(list) {
	if (!Array.isArray(list) || !list.length) {
		return [];
	}
	return STYLE_OVERRIDE_KEYS.filter((key) => list.indexOf(key) !== -1);
}

/**
 * The override list as a map (key → true), the form buildEditorStyle()
 * reads.
 *
 * @param {*} list The overrideKeys attribute.
 * @return {Object} Map of listed keys.
 */
export function overrideKeysToMap(list) {
	const map = {};
	normalizeOverrideKeys(list).forEach((key) => {
		map[key] = true;
	});
	return map;
}

function sameKeys(a, b) {
	return a.length === b.length && a.every((key, i) => key === b[i]);
}

function hasOwn(object, key) {
	return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * Values that mean "the theme's" and that no CSS keyword can write past a
 * paragraph style's class (round 1 of #451): the weight Theme default, the
 * font (Default) and the size Inherit. Choosing one of them under a style is
 * not an override, so the panel never says the block has its own value
 * while the canvas shows the style. (No letter spacing, no line height,
 * Inherit font style and no axes do have a keyword: `normal`.)
 */
const THEME_VALUE_WITHOUT_KEYWORD = {
	fontWeight: (a) => !a.fontWeight,
	fontId: (a) => !a.fontId && !a.fontFamily,
	fontSize: (a) => a.fontSize !== 'responsive' && a.fontSize !== 'fit'
		&& !(/^\d+(\.\d+)?$/.test(String(a.fontSize)) && Number(a.fontSize) > 0)
};

/**
 * Add the override list to an attribute change of a block (#451).
 *
 * Every setAttributes() call of the block's editor goes through this. Under
 * a paragraph style, each override key whose attributes the change sets is
 * listed when the new value differs from the style, and taken off the list
 * when it equals the style. Keys the change does not set keep their state,
 * so a later change of the style does not make a key an override. The
 * theme's weight, font or size (THEME_VALUE_WITHOUT_KEYWORD) is never
 * listed: no declaration can show it past the class, and the derived
 * re-sync (resolveDerivedStyleSync()) then gives the key the style's value.
 *
 * - A change that sets styleClass (a style apply, Detach, "Remove all
 *   styling") empties the list: the block then starts from the style's
 *   values, or has no style.
 * - A change that sets overrideKeys itself is left as it is.
 * - With no style (no styleClass, or a class that names no known style)
 *   nothing is listed.
 * - When the size becomes an override, the block takes the style's size
 *   unit (#233), as Detach does: the editor previews a size under a style
 *   in the style's unit, so save() writes the same.
 *
 * @param {Object}     current The block's attributes before the change.
 * @param {Object}     patch   The change.
 * @param {Array|null} styles  window.typostData.paragraphStyles.
 * @return {Object} The change, with overrideKeys (and fontSizeUnit) when they change.
 */
export function resolveOverrideKeysPatch(current, patch, styles) {
	if (!patch || typeof patch !== 'object') {
		return patch;
	}
	const attrs = current || {};
	if (hasOwn(patch, 'overrideKeys')) {
		return patch;
	}
	const listed = normalizeOverrideKeys(attrs.overrideKeys);
	if (hasOwn(patch, 'styleClass')) {
		return listed.length ? { ...patch, overrideKeys: [] } : patch;
	}
	const style = findParagraphStyleByClass(attrs.styleClass, styles);
	if (!style) {
		return patch;
	}
	const touched = STYLE_OVERRIDE_KEYS.filter((key) => STYLE_OVERRIDE_ATTRIBUTES[key].some((attr) => hasOwn(patch, attr)));
	if (!touched.length) {
		return patch;
	}
	const merged = { ...attrs, ...patch };
	const differs = stylePropertyOverrides(merged, style.properties);
	const isOverride = (key) => !!differs[key] && !(THEME_VALUE_WITHOUT_KEYWORD[key] && THEME_VALUE_WITHOUT_KEYWORD[key](merged));
	const next = STYLE_OVERRIDE_KEYS.filter((key) => (touched.indexOf(key) !== -1 ? isOverride(key) : listed.indexOf(key) !== -1));
	const result = sameKeys(next, listed) ? patch : { ...patch, overrideKeys: next };
	if (next.indexOf('fontSize') !== -1 && !hasOwn(patch, 'fontSizeUnit')) {
		const unit = resolveStyleFontSizeUnit(style);
		if (attrs.fontSizeUnit !== unit) {
			return { ...result, fontSizeUnit: unit };
		}
	}
	return result;
}

/**
 * The style's values for some override keys, as block attributes.
 *
 * @param {string[]} keys  Override keys.
 * @param {Object}   props The style's properties after normalizeApplyProperties().
 * @param {Object}   idMap fontIdMap (font id → { family }), for fontFamily.
 * @return {Object} Attributes; a property the style leaves undefined is left out.
 */
function styleValuesForKeys(keys, props, idMap) {
	const values = {};
	keys.forEach((key) => {
		STYLE_OVERRIDE_ATTRIBUTES[key].forEach((attr) => {
			if (attr !== 'fontFamily' && props[attr] !== undefined) {
				values[attr] = props[attr];
			}
		});
	});
	if (values.fontId !== undefined && idMap && idMap[values.fontId]) {
		values.fontFamily = idMap[values.fontId].family;
	} else if (values.fontId !== undefined && !values.fontId) {
		// A style with no font (#451 round 3): an old family would still
		// print as data-font and load its @font-face on the frontend. The
		// style's own family is kept if it ever carries one (stored styles
		// do not: sanitize_properties() has no fontFamily key).
		values.fontFamily = typeof props.fontFamily === 'string' ? props.fontFamily : '';
	}
	return values;
}

/**
 * Whether a re-sync may copy the style's value into an unlisted key (#451
 * rounds 1 and 2). Shared by resolveStyleSyncUpdate() (after Update Style)
 * and resolveDerivedStyleSync() (an old copy), so both follow one rule.
 *
 * The size never follows when the block or the style is fit to width: fit
 * writes the lines, their cap and the typost-fit class into the markup
 * under a styleClass, so a copy would turn a fit block into a non-fit block
 * (or back) at the next save. normalizeApplyProperties() gives a style with
 * no size 'inherit', which made Update Style anywhere in the post drop the
 * fit lines. The font does follow: under the class data-font-id and
 * data-font render nothing and only feed the PHP font scan, and the style's
 * own font loads through typost_content_font_ids.
 *
 * @param {string} key     Override key.
 * @param {Object} current The block's attributes.
 * @param {Object} style   The block's paragraph style.
 * @param {Object} props   The style's properties after normalizeApplyProperties().
 * @return {boolean} True when the key may follow the style.
 */
function syncsKey(key, current, style, props) {
	if (key !== 'fontSize') {
		return true;
	}
	const p = props || {};
	const styleProps = (style && style.properties) || {};
	return current.fontSize !== 'fit' && p.fontSize !== 'fit' && styleProps.fontSize !== 'fit';
}

/**
 * Whether this block is the one that ran "Update Style" (#451).
 *
 * The block whose settings the style took clears the keys it saved into
 * the style; every other block keeps its overrides. The Paragraph Styles
 * module asks the selected block for the settings to save, so the source
 * is the selected block. Since #452 the typost-paragraph-styles-updated
 * event can say which style changed and from which editor
 * (`detail: { styleId, editorSource }`); when it does, the style must be
 * this block's style and the editor the block's sidebar ('inspector') or
 * its Quick Feature Toggles ('qft'). Other senders fire the event with no
 * detail: then only the selection decides. resolveStyleSyncUpdate() clears
 * only keys whose value now equals the style, so a wrong guess clears
 * nothing that renders differently. One accepted case: Update Style from a
 * text selection in the Quick Feature Toggles ('qft') also clears a
 * block-level override whose value equals the new style value; it renders
 * the same, and later changes of the style then reach the block.
 *
 * @param {?Object} detail     The event's detail, if any.
 * @param {Object}  style      The block's paragraph style (after the update).
 * @param {boolean} isSelected The block is the selected block.
 * @return {boolean} True for the source block.
 */
export function isStyleUpdateSource(detail, style, isSelected) {
	if (!isSelected || !style) {
		return false;
	}
	if (!detail || typeof detail !== 'object') {
		return true;
	}
	if (detail.styleId !== undefined && detail.styleId !== null && String(detail.styleId) !== String(style.id)) {
		return false;
	}
	if (detail.editorSource !== undefined && detail.editorSource !== 'inspector' && detail.editorSource !== 'qft') {
		return false;
	}
	return true;
}

/**
 * The attribute change that brings a block back in line with its paragraph
 * style after the style changed (typost-paragraph-styles-updated).
 *
 * The block's attributes are a copy of the style's values, taken when the
 * style was applied. Every setting the block does not override takes the
 * style's values (PS-5), so the sidebar shows what the class renders.
 * Listed keys keep the block's own values (#451). The block that ran
 * "Update Style" (isSource) takes its listed keys off the list when the
 * style now has the same value: they are the style's now. A fit to width
 * size never follows (syncsKey(), round 2): a fit block keeps its fit lines.
 *
 * @param {Object}  current  The block's attributes.
 * @param {Object}  style    The block's paragraph style (after the update).
 * @param {Object}  props    The style's properties after normalizeApplyProperties().
 * @param {Object}  idMap    fontIdMap, for fontFamily.
 * @param {boolean} isSource The block ran Update Style (isStyleUpdateSource()).
 * @return {?Object} Attributes to set, or null when the block is in line.
 */
export function resolveStyleSyncUpdate(current, style, props, idMap, isSource) {
	if (!current || !style || !style.properties) {
		return null;
	}
	const listed = normalizeOverrideKeys(current.overrideKeys);
	const differs = stylePropertyOverrides(current, style.properties);
	const kept = isSource ? listed.filter((key) => differs[key]) : listed;
	const following = STYLE_OVERRIDE_KEYS.filter((key) => kept.indexOf(key) === -1 && syncsKey(key, current, style, props));
	const listChanged = !sameKeys(kept, listed);
	if (!listChanged && !following.some((key) => differs[key])) {
		return null;
	}
	const update = styleValuesForKeys(following, props || {}, idMap);
	if (listChanged) {
		update.overrideKeys = kept;
	}
	return update;
}

/**
 * The derived re-sync of a block with an active paragraph style (round 1 of
 * #451): its unlisted settings follow the style.
 *
 * A block saved before its style changed (in a post that was not open at
 * the time), or brought back by undo, holds old copies of the style's
 * values. They are not overrides, so the class renders the style; without
 * this the sidebar showed the old value with "(modified)", Detach wrote it,
 * the fit measurement measured it, and Update Style published it into the
 * style. The block editor applies this change as not persistent (no undo
 * step, the post is not marked as changed); the saved post takes it with
 * the next real edit. The list is never changed here.
 *
 * It copies only the keys that differ (so the family is not filled in
 * because another key changed), and follows syncsKey(): never the size
 * when the block or the style is fit to width (smoke post 17716: fit writes
 * the lines, their cap and the typost-fit class). An old font does follow
 * (round 2): under the class data-font-id and data-font render nothing, so
 * the markup changes at the next save only in those attributes, like the
 * block comment. A fit block whose old value changes its width (letter
 * spacing) is then measured again, so its line sizes change at the next
 * save too, through the same not persistent path (#388).
 *
 * Only real changes are returned: a style property that is not normalized
 * on apply (the size bounds) can leave a difference that no copy corrects,
 * and writing the same values again would only repeat.
 *
 * @param {Object} current The block's attributes.
 * @param {Object} style   The block's paragraph style.
 * @param {Object} props   The style's properties after normalizeApplyProperties().
 * @param {Object} idMap   fontIdMap, for fontFamily.
 * @return {?Object} Attributes that change, or null.
 */
export function resolveDerivedStyleSync(current, style, props, idMap) {
	if (!current || !style || !style.properties) {
		return null;
	}
	const p = props || {};
	const listed = normalizeOverrideKeys(current.overrideKeys);
	const differs = stylePropertyOverrides(current, style.properties);
	const keys = STYLE_OVERRIDE_KEYS.filter((key) => differs[key] && listed.indexOf(key) === -1 && syncsKey(key, current, style, p));
	const update = styleValuesForKeys(keys, p, idMap);
	const changed = {};
	Object.keys(update).forEach((key) => {
		if (JSON.stringify(update[key]) !== JSON.stringify(current[key])) {
			changed[key] = update[key];
		}
	});
	return Object.keys(changed).length ? changed : null;
}

/**
 * The attribute change of a reset control (#451): the setting follows the
 * paragraph style again. The key's attributes take the style's values and
 * the key leaves the list.
 *
 * @param {Object} current The block's attributes.
 * @param {string} key     The override key.
 * @param {Object} props   The style's properties after normalizeApplyProperties().
 * @param {Object} idMap   fontIdMap, for fontFamily.
 * @return {?Object} Attributes to set, or null for an unknown key.
 */
export function buildStyleOverrideReset(current, key, props, idMap) {
	if (!STYLE_OVERRIDE_ATTRIBUTES[key]) {
		return null;
	}
	const update = styleValuesForKeys([key], props || {}, idMap);
	update.overrideKeys = normalizeOverrideKeys((current || {}).overrideKeys).filter((listedKey) => listedKey !== key);
	return update;
}

/**
 * Selector for the plugin's own modal frames (inline modal, block QFT modal,
 * Glyphs panel, Paragraph Styles browser). All of them render through
 * wp.components.Modal with a `typost-` class on the frame.
 */
export const MODAL_FOCUS_GUARD_FRAME_SELECTOR = '.components-modal__frame[class*="typost-"]';

/**
 * Return focus to a modal after the editor moved it into the canvas.
 *
 * @param {Document} doc             Document the modal lives in.
 * @param {Element}  frame           The modal frame that contained the focus.
 * @param {Element}  target          The element that lost focus.
 * @param {Function} isCanvasFocused Returns true when the canvas iframe has focus.
 * @return {boolean} True when focus was moved back.
 */
export function restoreModalFocus(doc, frame, target, isCanvasFocused) {
	if (!frame || !frame.isConnected) {
		return false; // the modal closed — focus is allowed to leave
	}
	if (!isCanvasFocused()) {
		return false;
	}
	let el = target && target.isConnected && frame.contains(target) ? target : null;
	if (!el && target && target.id) {
		// The control re-rendered (a toggle after its state changed): the
		// replacement carries the same generated id.
		el = frame.querySelector('[id="' + target.id.replace(/"/g, '\\"') + '"]');
	}
	if (!el) {
		el = frame;
	}
	if (typeof el.focus !== 'function') {
		return false;
	}
	const focus = (node) => {
		try {
			node.focus({ preventScroll: true });
		} catch (e) {
			node.focus();
		}
	};
	focus(el);
	if (isCanvasFocused()) {
		// Firefox ignores focus() on the element it still records as the
		// outer document's focused node while a subframe holds focus. Move
		// focus to another node in the modal first, then back.
		if (el !== frame && typeof frame.focus === 'function') {
			focus(frame);
		} else if (typeof el.blur === 'function') {
			el.blur();
		}
		focus(el);
	}
	return true;
}

/**
 * Keep keyboard focus inside a plugin modal after the editor re-applies a
 * selection.
 *
 * Applying a format or inserting text hands RichText a value with a
 * selection; RichText writes that selection into the canvas iframe, and in
 * Firefox that moves focus into the iframe. A keyboard user who pressed Enter
 * on a glyph or Space on a feature toggle then sits outside a dialog that is
 * still open, and Escape no longer closes it. Mouse clicks refocus the
 * clicked control afterwards, which is why only keyboard use showed it.
 *
 * The modal's screen overlay means focus cannot reach the canvas by user
 * action while one of our modals is open, so any such move is programmatic
 * and safe to undo. Two signals catch it:
 *  - focusout inside one of our modal frames (Chrome-style, when the outer
 *    document sees the move), and
 *  - focusin inside the canvas iframe's own document. Firefox changes the
 *    outer document's activeElement to the iframe without firing any focus
 *    event there, so the guard attaches to the inner document on demand
 *    (re-attached whenever focus moves inside a modal, because the canvas
 *    iframe can be remounted).
 * A moment after either signal, focus returns to the element that last had
 * it inside the modal when the document's active element is the canvas
 * iframe. A modal that closed in the meantime is left alone.
 *
 * Idempotent per document: a second call returns the existing uninstaller.
 *
 * @param {Document} [doc]     Document to guard (defaults to window.document).
 * @param {Object}   [options] frameSelector, canvasSelector, delays (ms), isCanvasFocused.
 * @return {Function|null} Uninstall function, or null without a DOM.
 */
export function installModalFocusGuard(doc, options = {}) {
	const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
	if (!targetDoc || typeof targetDoc.addEventListener !== 'function') {
		return null;
	}
	if (targetDoc.__typostModalFocusGuard) {
		return targetDoc.__typostModalFocusGuard;
	}
	const frameSelector = options.frameSelector || MODAL_FOCUS_GUARD_FRAME_SELECTOR;
	const canvasSelector = options.canvasSelector || 'iframe[name="editor-canvas"]';
	const delays = options.delays || [0, 80];
	const isCanvasFocused = options.isCanvasFocused || (() => {
		const active = targetDoc.activeElement;
		return !!(active && typeof active.matches === 'function' && active.matches(canvasSelector));
	});

	let lastModalFocus = null;
	let lastModalFrame = null;
	// The guard's own focus() calls fire focusin/focusout too; they must not
	// schedule further restores or the guard would chase its own tail.
	let restoring = false;

	const restore = (frame, target) => {
		restoring = true;
		try {
			return restoreModalFocus(targetDoc, frame, target, isCanvasFocused);
		} finally {
			restoring = false;
		}
	};

	const schedule = (frame, target) => {
		delays.forEach((ms) => {
			setTimeout(() => restore(frame, target), ms);
		});
	};

	const onFocusOut = (event) => {
		if (restoring) {
			return;
		}
		const target = event.target;
		const frame = target && typeof target.closest === 'function' ? target.closest(frameSelector) : null;
		if (!frame) {
			return;
		}
		schedule(frame, target);
	};

	// Focus moved into the canvas document while one of our modals is open.
	const onCanvasFocusIn = () => {
		const frame = (lastModalFrame && lastModalFrame.isConnected) ? lastModalFrame : targetDoc.querySelector(frameSelector);
		if (!frame) {
			return;
		}
		schedule(frame, lastModalFocus);
	};

	const attachedCanvasDocs = [];
	const attachToCanvas = () => {
		const iframe = typeof targetDoc.querySelector === 'function' ? targetDoc.querySelector(canvasSelector) : null;
		let inner = null;
		try {
			inner = iframe && iframe.contentDocument;
		} catch (e) {
			inner = null; // cross-origin canvas: nothing to attach to
		}
		if (!inner || attachedCanvasDocs.indexOf(inner) !== -1) {
			return;
		}
		inner.addEventListener('focusin', onCanvasFocusIn, true);
		attachedCanvasDocs.push(inner);
	};

	// Firefox can also move the active element along with a selection change
	// without firing a focus event in either document. While one of our
	// modals is open, a slow poll is the only signal left. It starts when
	// focus enters a modal and stops as soon as no modal is connected.
	const pollMs = options.pollMs || 100;
	let pollTimer = null;
	const stopPolling = () => {
		if (pollTimer !== null) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	};
	const poll = () => {
		const frame = (lastModalFrame && lastModalFrame.isConnected) ? lastModalFrame : targetDoc.querySelector(frameSelector);
		if (!frame) {
			stopPolling();
			return;
		}
		restore(frame, lastModalFocus);
	};
	const startPolling = () => {
		if (pollTimer === null) {
			pollTimer = setInterval(poll, pollMs);
		}
	};

	const onFocusIn = (event) => {
		if (restoring) {
			return;
		}
		const target = event.target;
		const frame = target && typeof target.closest === 'function' ? target.closest(frameSelector) : null;
		if (!frame) {
			return;
		}
		lastModalFocus = target;
		lastModalFrame = frame;
		attachToCanvas();
		startPolling();
	};

	targetDoc.addEventListener('focusin', onFocusIn, true);
	targetDoc.addEventListener('focusout', onFocusOut, true);
	const uninstall = () => {
		stopPolling();
		targetDoc.removeEventListener('focusin', onFocusIn, true);
		targetDoc.removeEventListener('focusout', onFocusOut, true);
		attachedCanvasDocs.forEach((inner) => {
			try {
				inner.removeEventListener('focusin', onCanvasFocusIn, true);
			} catch (e) { /* detached document */ }
		});
		attachedCanvasDocs.length = 0;
		delete targetDoc.__typostModalFocusGuard;
	};
	targetDoc.__typostModalFocusGuard = uninstall;
	return uninstall;
}

// Expose utility functions for cross-module use (block-editor.js uses CommonJS/Browserify)
if (typeof window !== 'undefined') {
	window.typostSharedUtils = {
		installModalFocusGuard,
		restoreModalFocus,
		adjustInsertionRangeForSwap,
		buildTextOffsetMap,
		parseInlineStylesAtCursor,
		parseInlineFeaturesAtCursor,
		parseInlineFontFamilyAtCursor,
		filterFeaturesByVisibility,
		mergeInsertionFormatAttributes,
		computeTypostFormatRuns,
		countInlineParagraphStyleConflicts,
		findCoveringParagraphStyleId,
		isMixedFormatSelection,
		patchTypostFormatAttributes,
		pruneRawFeatureSettings,
		parseStyleString,
		buildStyleString,
		applyStylingSafeStringMethod,
		removePropertyFromSelection
	};
}
