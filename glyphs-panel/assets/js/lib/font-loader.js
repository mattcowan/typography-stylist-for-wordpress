/**
 * Glyphs Panel — Font Loading Pipeline
 *
 * Resolves a font file URL per font source, fetches the binary, decompresses
 * WOFF2 when needed (wawoff2), and parses it with opentype.js. Vendor
 * libraries are lazy-loaded only when the panel first needs them.
 *
 * The parsed binary is used for METADATA extraction only (see metadata.js)
 * and discarded immediately — no outline data is retained.
 *
 * Every failure is returned as a value ({ok: false, reason, detail}) so the
 * UI can show a notice instead of breaking:
 *   'no-file'            — no fetchable file URL for this font source
 *   'cors'               — cross-origin fetch blocked
 *   'fetch-failed'       — network/HTTP error
 *   'unsupported-format' — not WOFF2/WOFF/TTF/OTF (e.g. EOT-only kit)
 *   'vendor-load-failed' — a bundled vendor library (opentype.js/wawoff2)
 *                          failed to load — an environment problem (missing
 *                          files, CSP), never the font's fault
 *   'decompress-failed'  — wawoff2 could not decompress the WOFF2 data
 *   'parse-failed'       — binary could not be parsed
 * `detail` (when present) carries the underlying error message for display
 * in the UI — debugging aid only, not translated.
 *
 * Pure helpers (parseSrcUrls, pickBestUrl, pickFaceForWeight, sniffFormat)
 * are unit-tested; the fetch/vendor orchestration is browser-only.
 *
 * Dual export: window.typostGlyphs.* for the browser, module.exports for Jest.
 */
(function() {
	'use strict';

	var FORMAT_PREFERENCE = { woff2: 0, woff: 1, truetype: 2, ttf: 2, opentype: 3, otf: 3 };

	/**
	 * Parse @font-face blocks out of CSS text.
	 *
	 * @param {string} cssContent CSS containing @font-face rules
	 * @return {Array<{family: string, weight: string, style: string,
	 *                 urls: Array<{url: string, format: string}>}>}
	 */
	function parseSrcUrls(cssContent) {
		if (!cssContent || typeof cssContent !== 'string') {
			return [];
		}
		var faces = [];
		var faceRegex = /@font-face\s*\{((?:[^{}]+|\{[^{}]*\})*)\}/gi;
		var faceMatch;

		while ((faceMatch = faceRegex.exec(cssContent)) !== null) {
			var body = faceMatch[1];

			var familyMatch = body.match(/font-family\s*:\s*['"]?([^'";]+)['"]?\s*;?/i);
			var weightMatch = body.match(/font-weight\s*:\s*([^;]+);?/i);
			var styleMatch = body.match(/font-style\s*:\s*([^;]+);?/i);

			var urls = [];
			var srcRegex = /url\(\s*['"]?([^'")]+)['"]?\s*\)(?:\s*format\(\s*['"]?([^'")]+)['"]?\s*\))?/gi;
			var srcMatch;
			while ((srcMatch = srcRegex.exec(body)) !== null) {
				var url = srcMatch[1].trim();
				// Skip data URIs and IE-only ?#iefix variants
				if (url.indexOf('data:') === 0) {
					continue;
				}
				// Variable-font format hints ("truetype-variations",
				// "woff2-variations", CSS4 "woff2 variations") normalize to
				// their base format — the container is identical, and leaving
				// the suffix would make pickBestUrl() discard the file.
				urls.push({
					url: url,
					format: (srcMatch[2] || formatFromUrl(url)).toLowerCase().replace(/[\s-]+variations$/, '')
				});
			}

			if (urls.length > 0) {
				faces.push({
					family: familyMatch ? familyMatch[1].trim() : '',
					weight: weightMatch ? weightMatch[1].trim() : 'normal',
					style: styleMatch ? styleMatch[1].trim() : 'normal',
					urls: urls
				});
			}
		}
		return faces;
	}

	/**
	 * Guess the font format from a URL's extension.
	 *
	 * @param {string} url Font file URL
	 * @return {string} Format keyword ('woff2', 'woff', 'truetype', ...)
	 */
	function formatFromUrl(url) {
		var clean = (url || '').split(/[?#]/)[0].toLowerCase();
		if (/\.woff2$/.test(clean)) return 'woff2';
		if (/\.woff$/.test(clean)) return 'woff';
		if (/\.ttf$/.test(clean)) return 'truetype';
		if (/\.otf$/.test(clean)) return 'opentype';
		if (/\.eot$/.test(clean)) return 'embedded-opentype';
		return '';
	}

	/**
	 * Upgrade an insecure same-host font URL to HTTPS so it isn't blocked as
	 * mixed content on an HTTPS page.
	 *
	 * Uploaded webfont-kit CSS can contain absolute http:// file URLs. The
	 * rendered @font-face CSS is relativized at output time, but the Glyphs
	 * Panel parses the raw stored CSS and fetches the file directly, so it must
	 * upgrade the protocol itself. Only same-host URLs are upgraded — a
	 * cross-origin http:// URL is left untouched because we can't assume the
	 * other origin serves HTTPS (the browser blocks it as mixed content either
	 * way, surfaced as a fetch/cors failure).
	 *
	 * @param {string} url      Font file URL
	 * @param {Object} [location] Page location ({protocol, host}); defaults to window.location
	 * @return {string} Possibly-upgraded URL
	 */
	function normalizeFetchUrl(url, location) {
		var loc = location || (typeof window !== 'undefined' ? window.location : null);
		if (typeof url !== 'string' || url.indexOf('http://') !== 0 || !loc || loc.protocol !== 'https:') {
			return url;
		}
		try {
			var parsed = new URL(url);
			if (parsed.host === loc.host) {
				parsed.protocol = 'https:';
				return parsed.href;
			}
		} catch (e) {
			// Malformed URL — fall through and return the original
		}
		return url;
	}

	/**
	 * Pick the best parseable URL from a face's src list.
	 * Preference: woff2 > woff > ttf > otf. EOT/unknown are excluded.
	 *
	 * @param {Array<{url: string, format: string}>} urls
	 * @return {{url: string, format: string}|null}
	 */
	function pickBestUrl(urls) {
		var candidates = (urls || []).filter(function(entry) {
			return FORMAT_PREFERENCE[entry.format] !== undefined;
		});
		candidates.sort(function(a, b) {
			return FORMAT_PREFERENCE[a.format] - FORMAT_PREFERENCE[b.format];
		});
		return candidates[0] || null;
	}

	/**
	 * Pick the face best matching a requested weight and style.
	 *
	 * The style dimension is context-driven: when the editor selection renders
	 * italic (an <em> or a font-style span), the panel loads the italic face —
	 * its glyph and feature set differ from the roman face (e.g. EB Garamond's
	 * swash italic capitals exist only in the italic file).
	 *
	 * Priority: exact weight + requested style → requested style (any weight)
	 * → exact weight (any style) → first face. A face of the wrong style is
	 * never preferred over one of the right style.
	 *
	 * @param {Array} faces  Parsed faces from parseSrcUrls()
	 * @param {string|number} weight Requested weight ('400', 700, 'normal')
	 * @param {string} style Requested style ('italic', 'normal', '' = normal)
	 * @return {Object|null}
	 */
	function pickFaceForWeight(faces, weight, style) {
		if (!faces || faces.length === 0) {
			return null;
		}
		var want = normalizeWeight(weight);
		var wantItalic = /italic|oblique/i.test(String(style || ''));
		var exactBoth = null;
		var styleOnly = null;
		var weightOnly = null;
		for (var i = 0; i < faces.length; i++) {
			var w = normalizeWeight(faces[i].weight);
			var isItalic = /italic|oblique/i.test(faces[i].style || 'normal');
			var styleMatch = isItalic === wantItalic;
			if (w === want && styleMatch && !exactBoth) {
				exactBoth = faces[i];
			}
			if (styleMatch && !styleOnly) {
				styleOnly = faces[i];
			}
			if (w === want && !weightOnly) {
				weightOnly = faces[i];
			}
		}
		return exactBoth || styleOnly || weightOnly || faces[0];
	}

	function normalizeWeight(weight) {
		var w = String(weight || '').trim().toLowerCase();
		if (w === 'normal' || w === '') return '400';
		if (w === 'bold') return '700';
		// Variable font ranges like '100 900' → match anything (use first token)
		return w.split(/\s+/)[0];
	}

	/**
	 * Sniff a font binary's container format from its first 4 bytes.
	 *
	 * @param {ArrayBuffer} buffer Font file bytes
	 * @return {'woff2'|'woff'|'sfnt'|'unknown'}
	 */
	function sniffFormat(buffer) {
		if (!buffer || buffer.byteLength < 4) {
			return 'unknown';
		}
		var view = new DataView(buffer);
		var tag = view.getUint32(0);
		if (tag === 0x774F4632) return 'woff2';  // 'wOF2'
		if (tag === 0x774F4646) return 'woff';   // 'wOFF'
		if (tag === 0x00010000 || tag === 0x4F54544F || tag === 0x74727565) return 'sfnt'; // TTF / 'OTTO' / 'true'
		return 'unknown';
	}

	// -------------------------------------------------------------------------
	// Failure classification (pure)
	// -------------------------------------------------------------------------

	/**
	 * Tag an error with a pipeline failure reason so catch handlers can
	 * classify it without string matching. (Mirrored in parse-worker.js,
	 * which cannot import this file.)
	 *
	 * @param {Error} err     Error to tag
	 * @param {string} reason Failure reason code
	 * @return {Error} The same error
	 */
	function tagError(err, reason) {
		if (err && !err.typostReason) {
			err.typostReason = reason;
		}
		return err;
	}

	/**
	 * Failure reason for a caught pipeline error.
	 *
	 * @param {Error} err Caught error (possibly tagged via tagError)
	 * @return {string} Tagged reason, or 'parse-failed' for untagged errors
	 */
	function errorReason(err) {
		return (err && err.typostReason) || 'parse-failed';
	}

	/**
	 * Human-readable detail for a caught error (shown in the UI as a
	 * debugging aid).
	 *
	 * @param {Error} err Caught error
	 * @return {string} Error message, or '' when unavailable
	 */
	function errorDetail(err) {
		return err && err.message ? String(err.message) : '';
	}

	/**
	 * Whether a worker parse result warrants retrying on the main thread.
	 * No result means the worker was unavailable or errored. A
	 * worker-internal vendor load failure may be worker-specific (e.g. CSP
	 * blocking importScripts) while the page context can still load vendor
	 * scripts — so it is not treated as definitive. Genuine parse failures
	 * ARE definitive: the main thread runs the identical libraries and
	 * would only repeat the same failure. So is a parse that ran out of
	 * time ('parse-timeout'): on the main thread it would freeze the editor
	 * for at least as long.
	 *
	 * @param {Object|null} workerResult Result posted by parse-worker.js, or null
	 * @return {boolean} True when the main-thread fallback should run
	 */
	function shouldFallBackToMainThread(workerResult) {
		if (!workerResult) {
			return true;
		}
		return workerResult.ok === false && workerResult.reason === 'vendor-load-failed';
	}

	// -------------------------------------------------------------------------
	// Browser-only: lazy vendor loading
	// -------------------------------------------------------------------------

	var opentypePromise = null;
	var wawoff2Promise = null;

	function vendorUrls() {
		var data = (typeof window !== 'undefined' && window.typostData && window.typostData.glyphsPanel) || {};
		return data.vendorUrls || {};
	}

	function loadScript(url) {
		return new Promise(function(resolve, reject) {
			var script = document.createElement('script');
			script.src = url;
			script.onload = resolve;
			script.onerror = function() {
				reject(tagError(new Error('Failed to load ' + url), 'vendor-load-failed'));
			};
			document.head.appendChild(script);
		});
	}

	function ensureOpentypeLoaded() {
		if (typeof window.opentype !== 'undefined') {
			return Promise.resolve(window.opentype);
		}
		if (!opentypePromise) {
			opentypePromise = loadScript(vendorUrls().opentype).then(function() {
				if (typeof window.opentype === 'undefined') {
					throw tagError(new Error('opentype.js did not initialize'), 'vendor-load-failed');
				}
				return window.opentype;
			});
			// Failed loads are not memoized — a user-initiated retry must be
			// able to re-attempt the script load
			opentypePromise.catch(function() {
				opentypePromise = null;
			});
		}
		return opentypePromise;
	}

	/**
	 * Load the wawoff2 Emscripten module (embedded WASM, single file).
	 * Defines a global `Module`; loaded on demand only when a WOFF2 file
	 * actually needs decompressing.
	 */
	function ensureWawoff2Loaded() {
		if (!wawoff2Promise) {
			wawoff2Promise = new Promise(function(resolve, reject) {
				var mod = {
					onRuntimeInitialized: function() {
						resolve(mod);
					}
				};
				// Emscripten classic script picks up the pre-defined global Module
				window.Module = mod;
				loadScript(vendorUrls().wawoff2).catch(reject);
			});
			// Failed loads are not memoized — see ensureOpentypeLoaded()
			wawoff2Promise.catch(function() {
				wawoff2Promise = null;
			});
		}
		return wawoff2Promise;
	}

	function decompressWoff2(buffer) {
		return ensureWawoff2Loaded().then(function(mod) {
			var result;
			try {
				result = mod.decompress(new Uint8Array(buffer));
			} catch (e) {
				throw tagError(e, 'decompress-failed');
			}
			if (!result) {
				throw tagError(new Error('WOFF2 decompression returned no data'), 'decompress-failed');
			}
			// Copy into a standalone ArrayBuffer for opentype.parse
			return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength);
		});
	}

	/**
	 * Forget failed worker state so a user-initiated retry can re-attempt
	 * worker creation. Vendor script loads self-heal on failure (see
	 * ensureOpentypeLoaded / ensureWawoff2Loaded), and the worker re-attempts
	 * its own importScripts on the next parse, so those need no reset here.
	 */
	function resetLoaderState() {
		if (workerInstance === null) {
			workerInstance = undefined;
		}
	}

	// -------------------------------------------------------------------------
	// Browser-only: per-source file resolution
	// -------------------------------------------------------------------------

	/**
	 * Resolve the best font file URL for a font reference.
	 *
	 * @param {Object} fontRef {source: 'uploaded'|'adobe'|'manual', entry, fontId, weight}
	 * @return {Promise<{ok: true, url: string, partialCoverage: boolean}|{ok: false, reason: string}>}
	 */
	function resolveFontFile(fontRef) {
		var source = fontRef.source;
		var entry = fontRef.entry || {};

		if (source === 'uploaded') {
			var faces = parseSrcUrls(entry.css_content || '');
			var face = pickFaceForWeight(faces, fontRef.weight, fontRef.style);
			var best = face && pickBestUrl(face.urls);
			if (!best) {
				return Promise.resolve({ ok: false, reason: 'no-file' });
			}
			return Promise.resolve({ ok: true, url: best.url, partialCoverage: false });
		}

		if (source === 'adobe') {
			if (!entry.css_url) {
				return Promise.resolve({ ok: false, reason: 'no-file' });
			}
			return fetch(entry.css_url, { mode: 'cors' }).then(function(response) {
				// A response that came back but isn't 2xx is an ordinary HTTP
				// failure, not a CORS restriction — classify it as such so the
				// notice isn't misleading.
				if (!response.ok) {
					return { ok: false, reason: 'fetch-failed' };
				}
				return response.text().then(function(cssText) {
					var faces = parseSrcUrls(cssText);
					// Match one of the kit's family names when possible.
					// Modern per-family entries carry font_family (singular);
					// legacy whole-kit entries carry a font_families array.
					var familyList = entry.font_families ||
						(entry.font_family ? [ entry.font_family ] : []);
					var families = familyList.map(function(f) {
						return String(f).toLowerCase();
					});
					var familyFaces = faces.filter(function(f) {
						return families.length === 0 || families.indexOf(f.family.toLowerCase()) !== -1;
					});
					var face = pickFaceForWeight(familyFaces, fontRef.weight, fontRef.style) ||
						pickFaceForWeight(faces, fontRef.weight, fontRef.style);
					var best = face && pickBestUrl(face.urls);
					if (!best) {
						return { ok: false, reason: 'no-file' };
					}
					// Adobe serves dynamically subset files — glyph list may be incomplete
					return { ok: true, url: best.url, partialCoverage: true };
				});
			}).catch(function() {
				// fetch() only rejects on network failure or a blocked
				// cross-origin request — CORS is the dominant cause here.
				return { ok: false, reason: 'cors' };
			});
		}

		if (source === 'manual') {
			var url = findFontFaceUrlInDocument(entry.font_family || '', fontRef.weight, fontRef.style);
			if (!url) {
				return Promise.resolve({ ok: false, reason: 'no-file' });
			}
			return Promise.resolve({ ok: true, url: url, partialCoverage: false });
		}

		if (source === 'wpFontLibrary') {
			// File URLs resolved server-side from merged theme.json fontFace[].src
			// (typost_gp_get_wp_font_files) and shipped as glyphsPanel.wpFontFiles
			var data = (typeof window !== 'undefined' && window.typostData && window.typostData.glyphsPanel) || {};
			var fileFaces = (data.wpFontFiles || {})[entry.slug] || [];
			var faceObjs = fileFaces.map(function(face) {
				return {
					family: '',
					weight: face.weight || 'normal',
					style: face.style || 'normal',
					urls: [{ url: face.url, format: formatFromUrl(face.url) }]
				};
			});
			var wpFace = pickFaceForWeight(faceObjs, fontRef.weight, fontRef.style);
			var wpBest = wpFace && pickBestUrl(wpFace.urls);
			if (!wpBest) {
				return Promise.resolve({ ok: false, reason: 'no-file' });
			}
			return Promise.resolve({ ok: true, url: wpBest.url, partialCoverage: false });
		}

		return Promise.resolve({ ok: false, reason: 'no-file' });
	}

	/**
	 * Best-effort @font-face discovery for manual/CDN fonts: walk accessible
	 * stylesheets collecting rules matching the family name, then pick the
	 * face matching the requested weight/style.
	 *
	 * @param {string} fontFamily CSS font-family value (may include fallbacks)
	 * @param {string|number} weight Requested weight
	 * @param {string} style  Requested style ('italic' loads the italic face)
	 * @return {string|null} Font file URL
	 */
	function findFontFaceUrlInDocument(fontFamily, weight, style) {
		var primary = (fontFamily || '').split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
		if (!primary || typeof document === 'undefined') {
			return null;
		}
		var collected = [];
		var sheets = document.styleSheets;
		for (var i = 0; i < sheets.length; i++) {
			var rules;
			try {
				rules = sheets[i].cssRules; // throws SecurityError on cross-origin sheets
			} catch (e) {
				continue;
			}
			if (!rules) {
				continue;
			}
			for (var j = 0; j < rules.length; j++) {
				var rule = rules[j];
				if (rule.type !== CSSRule.FONT_FACE_RULE) {
					continue;
				}
				var family = (rule.style.getPropertyValue('font-family') || '').replace(/['"]/g, '').trim().toLowerCase();
				if (family !== primary) {
					continue;
				}
				parseSrcUrls('@font-face {' + rule.style.cssText + '}').forEach(function(face) {
					face._sheetHref = sheets[i].href || null;
					collected.push(face);
				});
			}
		}
		var picked = pickFaceForWeight(collected, weight, style);
		var best = picked && pickBestUrl(picked.urls);
		if (best) {
			// Resolve relative URLs against the stylesheet's href
			try {
				return new URL(best.url, picked._sheetHref || document.baseURI).href;
			} catch (e) {
				return best.url;
			}
		}
		return null;
	}

	// -------------------------------------------------------------------------
	// Browser-only: Web Worker parsing (with main-thread fallback)
	// -------------------------------------------------------------------------

	// How long one font parse may run in the worker before the worker is
	// stopped. Exported (as WORKER_TIMEOUT_MS) for the tests. The modal's
	// 'parse-timeout' message says "30 seconds": change both together.
	var WORKER_TIMEOUT_MS = 30000;

	var workerInstance;          // undefined = not tried, null = unavailable
	var workerSeq = 0;
	// The worker gets one parse at a time, so each parse's time limit starts
	// when the worker can start on it, not while it waits behind another.
	var workerQueue = [];        // { buffer, info, resolve }, not yet sent
	var workerActive = null;     // { id, resolve, timer }, sent to the worker

	/**
	 * Settle the parse that the worker has, and send it the next one.
	 *
	 * @param {Object|null} result Value the active parse resolves with
	 */
	function finishActiveParse(result) {
		var active = workerActive;
		if (!active) {
			return;
		}
		workerActive = null;
		clearTimeout(active.timer);
		active.resolve(result);
		sendNextParse();
	}

	/**
	 * Send the next queued parse to the worker, when the worker is free.
	 * The time limit starts here.
	 */
	function sendNextParse() {
		if (workerActive || !workerQueue.length) {
			return;
		}
		var worker = getWorker();
		if (!worker) {
			// No worker can be made: the queued parses fall back to the
			// main thread.
			var waiting = workerQueue;
			workerQueue = [];
			waiting.forEach(function(job) {
				job.resolve(null);
			});
			return;
		}
		var job = workerQueue.shift();
		var active = { id: ++workerSeq, resolve: job.resolve, timer: null };
		workerActive = active;
		active.timer = setTimeout(function() {
			if (workerActive !== active) {
				return;
			}
			// Stop the worker, so it does not keep a CPU core and its
			// memory. The next parse goes to a new worker.
			stopWorker();
			finishActiveParse({ ok: false, reason: 'parse-timeout' });
		}, WORKER_TIMEOUT_MS);
		var data = (window.typostData && window.typostData.glyphsPanel) || {};
		try {
			worker.postMessage({
				type: 'parse',
				id: active.id,
				buffer: job.buffer,
				vendorUrls: vendorUrls(),
				metadataUrl: data.metadataUrl,
				info: job.info
			}, [job.buffer]);
		} catch (e) {
			finishActiveParse(null);
		}
	}

	/**
	 * Stop the worker. The next parse makes a new one.
	 */
	function stopWorker() {
		var worker = workerInstance;
		workerInstance = undefined;
		if (worker && typeof worker.terminate === 'function') {
			try {
				worker.terminate();
			} catch (e) {
				// Already gone: nothing to stop.
			}
		}
	}

	function getWorker() {
		if (workerInstance !== undefined) {
			return workerInstance;
		}
		workerInstance = null;
		try {
			var data = (window.typostData && window.typostData.glyphsPanel) || {};
			if (!data.workerUrl || typeof Worker === 'undefined') {
				return null;
			}
			var worker = new Worker(data.workerUrl);
			worker.onmessage = function(e) {
				if (worker !== workerInstance) {
					return; // a stopped worker
				}
				var msg = e.data || {};
				if (workerActive && msg.id === workerActive.id) {
					finishActiveParse(msg);
				}
			};
			worker.onerror = function() {
				if (worker !== workerInstance) {
					return; // a stopped worker
				}
				// Resolve the active and the queued parses as unavailable →
				// main-thread fallback. Stop the worker too: if it is dead
				// (for example, its script was blocked), a later parse sent to
				// it would wait out the time limit and fail with no fallback.
				// The next parse makes a new worker; if that one fails as
				// well, its error comes at once and the font falls back.
				var waiting = workerQueue;
				workerQueue = [];
				stopWorker();
				finishActiveParse(null);
				waiting.forEach(function(job) {
					job.resolve(null);
				});
			};
			workerInstance = worker;
		} catch (e) {
			workerInstance = null;
		}
		return workerInstance;
	}

	/**
	 * Parse a font buffer to metadata in the worker.
	 *
	 * Resolves null when the worker is unavailable or errors (the caller
	 * falls back to main-thread parsing).
	 *
	 * The worker gets one parse at a time; the others wait in the page.
	 * A parse that runs longer than WORKER_TIMEOUT_MS, counted from when it
	 * is sent to the worker, resolves { ok: false, reason: 'parse-timeout' },
	 * a definitive failure: the main thread would freeze the editor for at
	 * least as long. The worker is stopped, so it does not keep a CPU core
	 * and its memory, and the next waiting parse goes to a new worker with
	 * its own full time limit.
	 *
	 * @param {ArrayBuffer} buffer Font bytes (a copy — it is transferred
	 *                             when the parse is sent)
	 * @param {Object} info        Metadata info (see buildFontMetadata)
	 * @return {Promise<Object|null>} {ok, meta|reason} or null
	 */
	function parseMetadataInWorker(buffer, info) {
		if (!getWorker()) {
			return Promise.resolve(null);
		}
		return new Promise(function(resolve) {
			workerQueue.push({ buffer: buffer, info: info, resolve: resolve });
			sendNextParse();
		});
	}

	/**
	 * Full pipeline to METADATA: resolve → fetch → parse in worker (fallback:
	 * main thread) → buildFontMetadata.
	 *
	 * @param {Object} fontRef {source, entry, fontId, weight}
	 * @param {Object} info    Base metadata info (fontId, source, family,
	 *                         featureLabels, pluginVersion, parsedAt)
	 * @return {Promise<{ok: true, meta: Object}|{ok: false, reason: string}>}
	 */
	function loadAndBuildMetadata(fontRef, info) {
		return resolveFontFile(fontRef).then(function(resolved) {
			if (!resolved.ok) {
				return resolved;
			}
			// Upgrade same-host http:// URLs to https on secure pages so the
			// file fetch isn't blocked as mixed content
			resolved.url = normalizeFetchUrl(resolved.url);
			return fetch(resolved.url, { mode: 'cors' }).then(function(response) {
				if (!response.ok) {
					return { ok: false, reason: 'fetch-failed' };
				}
				return response.arrayBuffer().then(function(buffer) {
					var format = sniffFormat(buffer);
					if (format === 'unknown') {
						return { ok: false, reason: 'unsupported-format' };
					}
					var fullInfo = Object.assign({}, info, {
						fileUrl: resolved.url,
						byteLength: buffer.byteLength,
						partialCoverage: !!resolved.partialCoverage
					});

					// Worker gets a copy (transfer detaches it); the original
					// buffer stays usable for the main-thread fallback
					return parseMetadataInWorker(buffer.slice(0), fullInfo).then(function(workerResult) {
						if (workerResult && workerResult.ok && workerResult.meta) {
							return { ok: true, meta: workerResult.meta };
						}
						if (workerResult && workerResult.ok === false && !shouldFallBackToMainThread(workerResult)) {
							return workerResult; // definitive parse failure
						}
						// Worker unavailable, or its vendor libraries failed to
						// load — parse on the main thread
						var workerDetail = (workerResult && workerResult.detail) || '';
						var bufferPromise = (format === 'woff2')
							? decompressWoff2(buffer)
							: Promise.resolve(buffer);
						return ensureOpentypeLoaded().then(function(opentype) {
							return bufferPromise.then(function(parseBuffer) {
								var font = opentype.parse(parseBuffer);
								var meta = window.typostGlyphs.buildFontMetadata(font, fullInfo);
								if (!meta) {
									return { ok: false, reason: 'parse-failed', detail: 'No character map (cmap) found in font' };
								}
								return { ok: true, meta: meta };
							});
						}).catch(function(err) {
							return { ok: false, reason: errorReason(err), detail: errorDetail(err) || workerDetail };
						});
					});
				});
			}).catch(function() {
				return { ok: false, reason: 'cors' };
			});
		});
	}

	/**
	 * Full pipeline: resolve → fetch → sniff → decompress → parse.
	 *
	 * @param {Object} fontRef {source, entry, fontId, weight}
	 * @return {Promise<{ok: true, font: Object, fileUrl: string, byteLength: number,
	 *                   partialCoverage: boolean}|{ok: false, reason: string}>}
	 */
	function loadAndParseFont(fontRef) {
		return resolveFontFile(fontRef).then(function(resolved) {
			if (!resolved.ok) {
				return resolved;
			}
			// Upgrade same-host http:// URLs to https on secure pages so the
			// file fetch isn't blocked as mixed content
			resolved.url = normalizeFetchUrl(resolved.url);
			return fetch(resolved.url, { mode: 'cors' }).then(function(response) {
				if (!response.ok) {
					return { ok: false, reason: 'fetch-failed' };
				}
				return response.arrayBuffer().then(function(buffer) {
					var format = sniffFormat(buffer);
					if (format === 'unknown') {
						return { ok: false, reason: 'unsupported-format' };
					}

					var bufferPromise = (format === 'woff2')
						? decompressWoff2(buffer)
						: Promise.resolve(buffer); // opentype.js parses WOFF + SFNT natively

					return ensureOpentypeLoaded().then(function(opentype) {
						return bufferPromise.then(function(parseBuffer) {
							var font = opentype.parse(parseBuffer);
							return {
								ok: true,
								font: font,
								fileUrl: resolved.url,
								byteLength: buffer.byteLength,
								partialCoverage: !!resolved.partialCoverage
							};
						});
					}).catch(function(err) {
						return { ok: false, reason: errorReason(err), detail: errorDetail(err) };
					});
				});
			}).catch(function() {
				return { ok: false, reason: 'cors' };
			});
		});
	}

	var api = {
		parseSrcUrls: parseSrcUrls,
		formatFromUrl: formatFromUrl,
		normalizeFetchUrl: normalizeFetchUrl,
		pickBestUrl: pickBestUrl,
		pickFaceForWeight: pickFaceForWeight,
		sniffFormat: sniffFormat,
		tagError: tagError,
		errorReason: errorReason,
		errorDetail: errorDetail,
		shouldFallBackToMainThread: shouldFallBackToMainThread,
		resetLoaderState: resetLoaderState,
		// @internal: exported for the tests.
		parseMetadataInWorker: parseMetadataInWorker,
		WORKER_TIMEOUT_MS: WORKER_TIMEOUT_MS,
		resolveFontFile: resolveFontFile,
		findFontFaceUrlInDocument: findFontFaceUrlInDocument,
		loadAndParseFont: loadAndParseFont,
		loadAndBuildMetadata: loadAndBuildMetadata
	};

	if (typeof window !== 'undefined') {
		window.typostGlyphs = window.typostGlyphs || {};
		Object.assign(window.typostGlyphs, api);
	}
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
})();
