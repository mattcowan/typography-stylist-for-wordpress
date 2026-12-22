/**
 * Typography Stylist Block - fit-to-width measurement.
 *
 * Moved out of edit.js (#356). Since #388 it also builds the fit editing
 * value and its line sizes, which must stay apart (see the hook's docblock).
 */

import { isRTL } from '@wordpress/i18n';
import { store as blockEditorStore } from '@wordpress/block-editor';
import { useRef, useEffect, useMemo } from '@wordpress/element';
import { dispatch } from '@wordpress/data';
import { debounce, splitContentIntoLines, resolveBlockFontFamilyStyle, resolveFitLineHang, initialHangApplies, computeHungFitRatio, computeFitWordRatio, buildFitProbeClassName, caseDeclarations, wrapFitLinesBySizeProperty, buildFitLineSizeProperties } from '../utils';

/**
 * Measure a fit-to-width block's lines and store their ratios in
 * fitLineSizes (and fitWordSizes for a rem block), again whenever anything
 * that changes a line's width changes, and when fonts finish loading.
 *
 * Does nothing unless fontSize is 'fit'. The measurement is debounced and
 * reads the latest values through a ref, so it never runs on stale ones.
 *
 * Also returns the RichText value for a fit block and the line sizes that
 * go on an ancestor of it (#388). The value holds no ratio, so a new
 * measurement changes only the style: when the ratios were in the value,
 * core's RichText saw its value change with the same text and marked the
 * measurement's not-persistent write as persistent, and a post that the
 * author only opened was dirty on some opens.
 *
 * @param {Object} block Block attributes the measurement reads, plus
 *                       setAttributes, clientId, blockFontSizeUnit and
 *                       styleOverrides (the attributes that differ from the
 *                       active paragraph style, or null without one; only
 *                       those render on the heading, #458).
 * @return {{fitEditingValue: string, fitLineSizeStyle: (Object|undefined)}}
 *         The RichText value ('' unless fontSize is 'fit' and there is
 *         content), and the custom properties with the line sizes
 *         (undefined when there are none).
 */
export default function useFitMeasurement({
	fontSize,
	content,
	fontId,
	fontFamily,
	fontWeight,
	fontStyle,
	letterSpacing,
	features,
	fontVariationSettings,
	fitLineSizes,
	fitWordSizes,
	fitMaxSize,
	setAttributes,
	initialHang,
	fitLineHangs,
	textAlign,
	blockFontSizeUnit,
	clientId,
	textCase,
	fakeSmallCaps,
	styleOverrides = null
}) {
	// ===== Fit-to-width measurement (fontSize: "fit") =====
	// Measures each visual line's natural width at a 100px reference inside
	// the editor canvas document — appending to the iframe body makes
	// var(--font-N) and @font-face resolve — and stores per-line ratios in
	// fitLineSizes (R = 100 / width, so font-size: calc(R * 100cqi) fills
	// the container). Rem blocks also store fitWordSizes, the same ratio for
	// the line's widest word (its min-content width), which caps the zoom
	// floor so a wrapped line never breaks a word (#235, buildFitFontSize).
	// Px blocks never use it, so it is not written there: opening an older
	// post must not change its attributes. Reads through a ref so the
	// debounced closure never goes stale.
	const measureFitPropsRef = useRef({});
	measureFitPropsRef.current = {
		content, fontId, fontFamily, fontWeight, fontStyle, letterSpacing,
		features, fontVariationSettings, fitLineSizes, fitWordSizes, setAttributes,
		initialHang, fitLineHangs, textAlign, unit: blockFontSizeUnit, clientId, textCase, fakeSmallCaps, styleOverrides
	};

	const measureFitLines = () => {
		const p = measureFitPropsRef.current;
		if (!p.content) return;

		const canvasIframe = document.querySelector('iframe[name="editor-canvas"]');
		const targetDoc = (canvasIframe && canvasIframe.contentDocument) || document;
		if (!targetDoc.body) return;

		// The probe must inherit what the rendered line inherits. One on the
		// canvas body took the body font, so in a theme whose headings use
		// another font, a fit block with no font of its own was measured in
		// the wrong font and overflowed (review of #250: 4.1%, 31px). So copy
		// the visual heading's tag, classes and inline style, and append the
		// probe to the block wrapper — never into the editable heading,
		// where RichText would see it. Body probe only as a fallback.
		const blockEl = targetDoc.querySelector(`[data-block="${p.clientId}"]`);
		const heading = blockEl && blockEl.querySelector('.typost-block-content');
		const host = heading ? blockEl : targetDoc.body;
		const node = targetDoc.createElement(heading ? heading.tagName : 'div');
		if (heading) {
			node.className = buildFitProbeClassName(heading.getAttribute('class'));
			const inlineStyle = heading.getAttribute('style');
			if (inlineStyle) {
				node.setAttribute('style', inlineStyle);
			}
		}
		// Absolutely-positioned + nowrap = shrink-to-fit natural line width.
		// The resets undo heading layout that is not part of the line width.
		// Each reset is !important (#389): a style sheet rule marked
		// !important wins over a plain inline declaration, so a theme's
		// h2 { text-indent: 2em !important } stayed on the probe, which was
		// then measured too wide, and the line filled less than its width.
		// An !important inline declaration wins over every rule of the
		// page's style sheets, !important or not (a reader's own user style
		// sheet can still win, by design).
		// The properties copied from the heading and the block below stay
		// plain: they must follow the heading, as the rendered line does.
		const reset = (property, value) => node.style.setProperty(property, value, 'important');
		reset('margin', '0');
		reset('padding', '0');
		reset('border', '0');
		reset('width', 'auto');
		reset('min-width', '0');
		reset('max-width', 'none');
		reset('text-indent', '0');
		// As on the fit lines (style.css): a style's hyphenation must not give
		// the min-content word measurement below extra break points (#208).
		reset('-webkit-hyphens', 'manual');
		reset('hyphens', 'manual');
		// Same reason (#555): a theme's word-break: break-all or
		// overflow-wrap: anywhere on headings lets min-content break inside a
		// word, so the widest word measured as one letter and the word sizes
		// were far too large. The fit line resets both where it wraps
		// (style.css, the zoom floor rule).
		reset('word-break', 'normal');
		reset('overflow-wrap', 'normal');
		reset('position', 'absolute');
		reset('left', '-9999px');
		reset('top', '0');
		reset('visibility', 'hidden');
		reset('white-space', 'nowrap');
		// The reference size every ratio is computed from
		reset('font-size', '100px');
		// Match the .typost-line rendering rule: automatic optical sizing
		// varies glyph width with font size, which breaks the linear
		// width-per-font-size assumption the stored ratio depends on.
		reset('font-optical-sizing', 'none');
		// The block's attributes, only where they render on the heading:
		// the same test as buildEditorStyle() (editor-style.js). Under a
		// paragraph style the attributes are a copy of the style's values,
		// and only an override renders; the class renders the rest, and the
		// probe has the class. A style with no weight left fontWeight '400'
		// in the copy before #614 (a block saved then holds it until the
		// derived re-sync) while the heading shows the theme's weight, so
		// setting it here measured bold headings at 400 and their lines ran
		// 5% to 8% past the box (#458).
		const renders = (key) => !p.styleOverrides || !!p.styleOverrides[key];
		// fontId alone must resolve (save.js parity) — gating on the fontFamily
		// string would measure the theme's inherited font instead.
		const measureFontFamily = resolveBlockFontFamilyStyle(p.fontId, p.fontFamily);
		if (measureFontFamily && renders('fontId')) {
			node.style.fontFamily = measureFontFamily;
		}
		if (p.fontWeight && renders('fontWeight')) node.style.fontWeight = p.fontWeight;
		if (p.fontStyle && renders('fontStyle')) node.style.fontStyle = p.fontStyle;
		if (p.letterSpacing !== 0 && renders('letterSpacing')) node.style.letterSpacing = `${p.letterSpacing / 1000}em`;
		if (p.features.length > 0 && renders('features')) {
			node.style.fontFeatureSettings = p.features.map(f => `"${f}" 1`).join(', ');
		}
		if (p.fontVariationSettings && renders('fontVariationSettings')) node.style.fontVariationSettings = p.fontVariationSettings;
		// Case changes glyph widths (capitals, small caps), so it is measured too (#214)
		if (renders('textCase')) {
			caseDeclarations(p.textCase, p.fakeSmallCaps).forEach(([property, value]) => node.style.setProperty(property, value));
		}

		host.appendChild(node);

		try {
			const lines = splitContentIntoLines(p.content);
			const measureWords = p.unit === 'rem';
			const wordRatios = [];
			const ratios = lines.map((lineHtml, i) => {
				// Lines 2 and later start after a line break, as they do in
				// the heading (#555). The probe is the heading's tag, so a
				// theme's h2::first-letter styled the first letter of every
				// line it measured, while the heading shows it on line 1
				// only: lines 2+ were measured too wide and filled less than
				// their width. An inline style cannot reach ::first-letter,
				// but the pseudo-element takes the first letter of the first
				// line only, and after the <br> the line is the second one.
				// The empty first line has no width, so the probe is as wide
				// as the line, and min-content is the widest word.
				node.innerHTML = i === 0 ? lineHtml : `<br>${lineHtml}`;
				// Inline font sizes are ignored in fit mode — mirror the
				// fit line rule (style.css, font-size: inherit !important) so
				// measured widths match: removing the inline size let a
				// style sheet rule size the span, which the line rule
				// overrides (#389). Inline spans otherwise ride along: their
				// own fonts, weights, features and variation settings all
				// affect the width.
				node.querySelectorAll('[data-fontsize]').forEach((s) => {
					s.style.setProperty('font-size', 'inherit', 'important');
				});
				// As on the frontend: a span's own style does not hyphenate here (#208)
				node.querySelectorAll('*').forEach((s) => {
					s.style.setProperty('-webkit-hyphens', 'manual', 'important');
					s.style.setProperty('hyphens', 'manual', 'important');
				});
				const width = node.getBoundingClientRect().width;
				// A hung line starts left of the edge, so it must fill the
				// width plus its hang (#242). Same alignment test as the CSS.
				const hang = resolveFitLineHang(i, p.initialHang, p.fitLineHangs, initialHangApplies(p.textAlign, isRTL()));
				if (measureWords) {
					// min-content = the widest run the browser cannot break.
					// Back to the resets after it: an empty width let a style
					// sheet width reach the probe from line 2 on (#389).
					reset('white-space', 'normal');
					reset('width', 'min-content');
					wordRatios.push(computeFitWordRatio(100, node.getBoundingClientRect().width, hang));
					reset('white-space', 'nowrap');
					reset('width', 'auto');
				}
				return computeHungFitRatio(100, width, hang);
			});

			// Skip-when-equal: prevents effect loops and undo churn
			const differs = (next, current) => next.length !== current.length ||
				next.some((r, i) => r !== current[i]);
			const changed = differs(ratios, measureFitPropsRef.current.fitLineSizes || []) ||
				(measureWords && differs(wordRatios, measureFitPropsRef.current.fitWordSizes || []));
			if (changed) {
				// Derived state, not a user edit: without this, the ratio
				// write forms its own undo step and the first Ctrl+Z after
				// typing snaps line sizes back instead of undoing the text.
				// Undone content re-triggers this effect, so ratios always
				// recompute to match whatever content undo lands on.
				// history 'ignore' (WordPress 7.1+; older versions take no
				// argument and merge the write into the next undo step)
				// keeps the write out of the undo history: the write on open
				// otherwise became a second undo step after the author's
				// first edit, which brought back only the stored ratios and
				// left them on the canvas, as nothing measured again (#388).
				// The write still reaches the post with the next real edit.
				if (typeof dispatch(blockEditorStore).__unstableMarkNextChangeAsNotPersistent === 'function') {
					dispatch(blockEditorStore).__unstableMarkNextChangeAsNotPersistent({ history: 'ignore' });
				}
				measureFitPropsRef.current.setAttributes(measureWords
					? { fitLineSizes: ratios, fitWordSizes: wordRatios }
					: { fitLineSizes: ratios });
			}
		} finally {
			host.removeChild(node);
		}
	};

	const measureFitRef = useRef(null);
	measureFitRef.current = measureFitLines;

	const debouncedMeasureFit = useRef(
		debounce(() => {
			if (measureFitRef.current) {
				measureFitRef.current();
			}
		}, 300)
	).current;

	// Re-measure (debounced) whenever anything width-affecting changes.
	// fitMaxSize is intentionally absent — the cap doesn't change ratios.
	useEffect(() => {
		if (fontSize !== 'fit') return;
		debouncedMeasureFit();
	}, [fontSize, content, fontId, fontFamily, fontWeight, fontStyle, letterSpacing, features, fontVariationSettings, initialHang, fitLineHangs, textAlign, blockFontSizeUnit, textCase, fakeSmallCaps, styleOverrides]); // eslint-disable-line react-hooks/exhaustive-deps -- debouncedMeasureFit is a stable ref

	// Measure after fonts are ready, and re-measure on late font loads
	useEffect(() => {
		if (fontSize !== 'fit') return;
		const canvasIframe = document.querySelector('iframe[name="editor-canvas"]');
		const targetDoc = (canvasIframe && canvasIframe.contentDocument) || document;
		const fontSet = targetDoc.fonts;
		if (!fontSet) return;
		let cancelled = false;
		if (fontSet.ready && typeof fontSet.ready.then === 'function') {
			fontSet.ready.then(() => {
				if (!cancelled) debouncedMeasureFit();
			}).catch(() => {});
		}
		const onLoadingDone = () => debouncedMeasureFit();
		fontSet.addEventListener('loadingdone', onLoadingDone);
		return () => {
			cancelled = true;
			fontSet.removeEventListener('loadingdone', onLoadingDone);
		};
	}, [fontSize]); // eslint-disable-line react-hooks/exhaustive-deps -- debouncedMeasureFit is a stable ref

	// Cleanup fit measurement debounce on unmount
	useEffect(() => {
		return () => {
			if (debouncedMeasureFit && typeof debouncedMeasureFit.cancel === 'function') {
				debouncedMeasureFit.cancel();
			}
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps

	// Fit-to-width editing value: the flat content attribute wrapped into
	// per-line typost-line spans (with <br> separators kept) for the
	// RichText. unwrapFitLines in onChange is the inverse; nothing outside
	// the render branch ever sees the wrapped form. No ratio is in it: each
	// line reads its size from a custom property (fitLineSizeStyle), so a
	// measurement does not change the value (#388).
	const fitEditingValue = useMemo(
		() => (fontSize === 'fit' && content ? wrapFitLinesBySizeProperty(content, fitLineHangs) : ''),
		[fontSize, content, fitLineHangs]
	);
	const fitLineSizeStyle = useMemo(() => {
		if (fontSize !== 'fit' || !content) {
			return undefined;
		}
		const properties = buildFitLineSizeProperties(content, fitLineSizes, fitMaxSize, blockFontSizeUnit, fitWordSizes);
		return Object.keys(properties).length ? properties : undefined;
	}, [fontSize, content, fitLineSizes, fitMaxSize, blockFontSizeUnit, fitWordSizes]);

	return { fitEditingValue, fitLineSizeStyle };
}
