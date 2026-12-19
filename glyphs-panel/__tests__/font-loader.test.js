/**
 * Tests for the pure font-loader helpers: CSS @font-face parsing,
 * URL/face selection, and binary format sniffing.
 */

const {
	parseSrcUrls,
	formatFromUrl,
	normalizeFetchUrl,
	pickBestUrl,
	pickFaceForWeight,
	sniffFormat
} = require('../assets/js/lib/font-loader.js');

describe('normalizeFetchUrl', () => {
	const httpsPage = { protocol: 'https:', host: 'www.example.com' };
	const httpPage = { protocol: 'http:', host: 'www.example.com' };

	test('upgrades a same-host http:// font URL to https on an HTTPS page', () => {
		expect(normalizeFetchUrl(
			'http://www.example.com/blog/wp-content/uploads/typography-stylist/fonts/kit-1/font.woff2',
			httpsPage
		)).toBe('https://www.example.com/blog/wp-content/uploads/typography-stylist/fonts/kit-1/font.woff2');
	});

	test('leaves a cross-origin http:// URL untouched (other origin may not serve HTTPS)', () => {
		const url = 'http://cdn.example.com/font.woff2';
		expect(normalizeFetchUrl(url, httpsPage)).toBe(url);
	});

	test('does not change URLs when the page is not HTTPS', () => {
		const url = 'http://www.example.com/font.woff2';
		expect(normalizeFetchUrl(url, httpPage)).toBe(url);
	});

	test('leaves already-secure, protocol-relative, and root-relative URLs as-is', () => {
		expect(normalizeFetchUrl('https://www.example.com/font.woff2', httpsPage)).toBe('https://www.example.com/font.woff2');
		expect(normalizeFetchUrl('//www.example.com/font.woff2', httpsPage)).toBe('//www.example.com/font.woff2');
		expect(normalizeFetchUrl('/wp-content/uploads/font.woff2', httpsPage)).toBe('/wp-content/uploads/font.woff2');
	});

	test('returns non-string and malformed input unchanged', () => {
		expect(normalizeFetchUrl(null, httpsPage)).toBe(null);
		expect(normalizeFetchUrl('http://', httpsPage)).toBe('http://');
	});
});

describe('parseSrcUrls', () => {
	test('parses a typical webfont kit @font-face block', () => {
		const css = `
			@font-face {
				font-family: 'Esmeralda Pro';
				src: url('/wp-content/uploads/typography-stylist/fonts/kit-1/fonts/Esmeralda.woff2') format('woff2'),
				     url('/wp-content/uploads/typography-stylist/fonts/kit-1/fonts/Esmeralda.woff') format('woff');
				font-weight: 400;
				font-style: normal;
			}
		`;
		const faces = parseSrcUrls(css);
		expect(faces).toHaveLength(1);
		expect(faces[0].family).toBe('Esmeralda Pro');
		expect(faces[0].weight).toBe('400');
		expect(faces[0].style).toBe('normal');
		expect(faces[0].urls).toEqual([
			{ url: '/wp-content/uploads/typography-stylist/fonts/kit-1/fonts/Esmeralda.woff2', format: 'woff2' },
			{ url: '/wp-content/uploads/typography-stylist/fonts/kit-1/fonts/Esmeralda.woff', format: 'woff' }
		]);
	});

	test('multiple faces (weights) in one kit', () => {
		const css = `
			@font-face { font-family: X; src: url(a-regular.woff2) format('woff2'); font-weight: 400; }
			@font-face { font-family: X; src: url(a-bold.woff2) format('woff2'); font-weight: 700; }
		`;
		const faces = parseSrcUrls(css);
		expect(faces).toHaveLength(2);
		expect(faces[1].weight).toBe('700');
	});

	test('infers format from extension when format() hint missing', () => {
		const faces = parseSrcUrls('@font-face { font-family: Y; src: url(font.woff2); }');
		expect(faces[0].urls[0].format).toBe('woff2');
	});

	test('skips data: URIs', () => {
		const faces = parseSrcUrls('@font-face { font-family: Z; src: url(data:font/woff2;base64,AAAA) format("woff2"), url(z.woff) format("woff"); }');
		expect(faces[0].urls).toHaveLength(1);
		expect(faces[0].urls[0].url).toBe('z.woff');
	});

	test('faces without urls are dropped; empty/invalid input', () => {
		expect(parseSrcUrls('@font-face { font-family: NoSrc; }')).toEqual([]);
		expect(parseSrcUrls('')).toEqual([]);
		expect(parseSrcUrls(null)).toEqual([]);
	});

	// Variable fonts: the plugin's generated @font-face CSS (font-only ZIP
	// uploads) emits format('truetype-variations') / format('woff2-variations')
	// and a font-weight range. These must normalize to the base format so
	// pickBestUrl() doesn't discard the only available file (the "No readable
	// font file" bug for variable fonts).
	test('normalizes -variations format hints to the base format', () => {
		const css = `
			@font-face {
				font-family: 'Fraunces';
				src: url('fonts/fraunces.ttf') format('truetype-variations');
				font-weight: 100 900;
				font-style: normal;
			}
		`;
		const faces = parseSrcUrls(css);
		expect(faces).toHaveLength(1);
		expect(faces[0].weight).toBe('100 900');
		expect(faces[0].urls).toEqual([
			{ url: 'fonts/fraunces.ttf', format: 'truetype' }
		]);
	});

	test('normalizes woff2-variations and CSS4 space syntax', () => {
		const faces = parseSrcUrls(
			"@font-face { font-family: A; src: url(a.woff2) format('woff2-variations'); }" +
			"@font-face { font-family: B; src: url(b.woff2) format('woff2 variations'); }"
		);
		expect(faces[0].urls[0].format).toBe('woff2');
		expect(faces[1].urls[0].format).toBe('woff2');
	});

	test('variable font face survives pickBestUrl (regression: no-file error)', () => {
		const faces = parseSrcUrls(
			"@font-face { font-family: 'EB Garamond'; src: url('fonts/eb-garamond.ttf') format('truetype-variations'); font-weight: 400 800; }"
		);
		const best = pickBestUrl(faces[0].urls);
		expect(best).not.toBeNull();
		expect(best.url).toBe('fonts/eb-garamond.ttf');
	});
});

describe('formatFromUrl', () => {
	test('maps extensions, ignoring query strings', () => {
		expect(formatFromUrl('a/b.woff2?v=3')).toBe('woff2');
		expect(formatFromUrl('a/b.woff')).toBe('woff');
		expect(formatFromUrl('a/b.ttf#x')).toBe('truetype');
		expect(formatFromUrl('a/b.otf')).toBe('opentype');
		expect(formatFromUrl('a/b.eot')).toBe('embedded-opentype');
		expect(formatFromUrl('a/b.svg')).toBe('');
	});
});

describe('pickBestUrl', () => {
	test('prefers woff2 over woff over ttf', () => {
		const urls = [
			{ url: 'f.ttf', format: 'truetype' },
			{ url: 'f.woff', format: 'woff' },
			{ url: 'f.woff2', format: 'woff2' }
		];
		expect(pickBestUrl(urls).url).toBe('f.woff2');
	});

	test('excludes EOT/unknown formats', () => {
		expect(pickBestUrl([{ url: 'f.eot', format: 'embedded-opentype' }])).toBeNull();
		expect(pickBestUrl([])).toBeNull();
	});
});

describe('pickFaceForWeight', () => {
	const faces = [
		{ family: 'X', weight: '400', style: 'normal', urls: [] },
		{ family: 'X', weight: '700', style: 'italic', urls: [] },
		{ family: 'X', weight: '700', style: 'normal', urls: [] }
	];

	test('exact weight + normal style preferred', () => {
		expect(pickFaceForWeight(faces, '700').style).toBe('normal');
	});

	test('normal/bold keywords normalize to 400/700', () => {
		expect(pickFaceForWeight(faces, 'bold').weight).toBe('700');
		expect(pickFaceForWeight(faces, 'normal').weight).toBe('400');
	});

	test('falls back to first face for unmatched weight', () => {
		expect(pickFaceForWeight(faces, '300')).toBe(faces[0]);
	});

	test('empty faces → null', () => {
		expect(pickFaceForWeight([], '400')).toBeNull();
	});

	describe('style dimension (context-driven face — italic selection loads the italic face)', () => {
		const ebGaramond = [
			{ family: 'EB Garamond', weight: '400', style: 'normal', urls: [] },
			{ family: 'EB Garamond', weight: '400', style: 'italic', urls: [] },
			{ family: 'EB Garamond', weight: '700', style: 'italic', urls: [] }
		];

		test('italic context picks the italic face at the requested weight', () => {
			const face = pickFaceForWeight(ebGaramond, '400', 'italic');
			expect(face.style).toBe('italic');
			expect(face.weight).toBe('400');
		});

		test('italic context with unmatched weight still prefers an italic face', () => {
			const face = pickFaceForWeight(ebGaramond, '900', 'italic');
			expect(face.style).toBe('italic');
		});

		test('normal context never picks an italic face when a roman face exists', () => {
			// Roman request at 700: the only 700 face is italic — the 400 roman
			// face wins (right style beats right weight)
			const face = pickFaceForWeight(ebGaramond, '700', 'normal');
			expect(face.style).toBe('normal');
		});

		test('italic-only family serves the italic face to a roman request', () => {
			const italicOnly = [{ family: 'Y', weight: '400', style: 'italic', urls: [] }];
			expect(pickFaceForWeight(italicOnly, '400', '')).toBe(italicOnly[0]);
		});

		test('oblique counts as italic', () => {
			const withOblique = [
				{ family: 'Z', weight: '400', style: 'normal', urls: [] },
				{ family: 'Z', weight: '400', style: 'oblique 10deg', urls: [] }
			];
			expect(pickFaceForWeight(withOblique, '400', 'italic').style).toBe('oblique 10deg');
		});

		test('omitted style behaves as normal (back-compat)', () => {
			expect(pickFaceForWeight(ebGaramond, '400').style).toBe('normal');
		});
	});
});

describe('sniffFormat', () => {
	function bufferWithTag(bytes) {
		const buffer = new ArrayBuffer(8);
		const view = new DataView(buffer);
		bytes.forEach((b, i) => view.setUint8(i, b));
		return buffer;
	}

	test('detects WOFF2 (wOF2)', () => {
		expect(sniffFormat(bufferWithTag([0x77, 0x4F, 0x46, 0x32]))).toBe('woff2');
	});

	test('detects WOFF (wOFF)', () => {
		expect(sniffFormat(bufferWithTag([0x77, 0x4F, 0x46, 0x46]))).toBe('woff');
	});

	test('detects SFNT variants (TTF, OTTO, true)', () => {
		expect(sniffFormat(bufferWithTag([0x00, 0x01, 0x00, 0x00]))).toBe('sfnt');
		expect(sniffFormat(bufferWithTag([0x4F, 0x54, 0x54, 0x4F]))).toBe('sfnt');
		expect(sniffFormat(bufferWithTag([0x74, 0x72, 0x75, 0x65]))).toBe('sfnt');
	});

	test('unknown/too-short buffers', () => {
		expect(sniffFormat(bufferWithTag([0x4D, 0x5A, 0x00, 0x00]))).toBe('unknown');
		expect(sniffFormat(new ArrayBuffer(2))).toBe('unknown');
		expect(sniffFormat(null)).toBe('unknown');
	});
});

describe('failure classification (tagError / errorReason / errorDetail)', () => {
	const { tagError, errorReason, errorDetail } = require('../assets/js/lib/font-loader.js');

	test('tagError attaches a reason and returns the same error', () => {
		const err = new Error('Failed to load http://x/vendor/opentype.min.js');
		expect(tagError(err, 'vendor-load-failed')).toBe(err);
		expect(err.typostReason).toBe('vendor-load-failed');
	});

	test('tagError does not overwrite an existing reason (innermost tag wins)', () => {
		const err = tagError(new Error('boom'), 'decompress-failed');
		tagError(err, 'vendor-load-failed');
		expect(err.typostReason).toBe('decompress-failed');
	});

	test('tagError tolerates null/undefined errors', () => {
		expect(tagError(null, 'vendor-load-failed')).toBe(null);
		expect(tagError(undefined, 'vendor-load-failed')).toBe(undefined);
	});

	test('errorReason reads the tag and defaults untagged errors to parse-failed', () => {
		expect(errorReason(tagError(new Error('x'), 'vendor-load-failed'))).toBe('vendor-load-failed');
		expect(errorReason(tagError(new Error('x'), 'decompress-failed'))).toBe('decompress-failed');
		expect(errorReason(new Error('opentype threw'))).toBe('parse-failed');
		expect(errorReason(null)).toBe('parse-failed');
	});

	test('errorDetail returns the message or an empty string', () => {
		expect(errorDetail(new Error('Failed to load x'))).toBe('Failed to load x');
		expect(errorDetail(null)).toBe('');
		expect(errorDetail({})).toBe('');
	});
});

describe('shouldFallBackToMainThread', () => {
	const { shouldFallBackToMainThread } = require('../assets/js/lib/font-loader.js');

	test('falls back when the worker was unavailable or errored (null result)', () => {
		expect(shouldFallBackToMainThread(null)).toBe(true);
		expect(shouldFallBackToMainThread(undefined)).toBe(true);
	});

	test('falls back on worker-internal vendor load failures (may be worker-specific, e.g. CSP)', () => {
		expect(shouldFallBackToMainThread({ ok: false, reason: 'vendor-load-failed' })).toBe(true);
	});

	test('treats genuine parse and decompress failures as definitive (main thread would just repeat them)', () => {
		expect(shouldFallBackToMainThread({ ok: false, reason: 'parse-failed' })).toBe(false);
		expect(shouldFallBackToMainThread({ ok: false, reason: 'decompress-failed' })).toBe(false);
	});

	test('treats a parse that ran out of time as definitive (the main thread would freeze the editor)', () => {
		expect(shouldFallBackToMainThread({ ok: false, reason: 'parse-timeout' })).toBe(false);
	});

	test('does not fall back on success', () => {
		expect(shouldFallBackToMainThread({ ok: true, meta: {} })).toBe(false);
	});
});

describe('resetLoaderState', () => {
	const { resetLoaderState } = require('../assets/js/lib/font-loader.js');

	test('is exported and safe to call outside a browser (no worker state)', () => {
		expect(typeof resetLoaderState).toBe('function');
		expect(() => resetLoaderState()).not.toThrow();
	});
});

describe('resolveFontFile (adobe): family matching', () => {
	const { resolveFontFile } = require('../assets/js/lib/font-loader.js');

	const kitCss = [
		'@font-face { font-family: "alpha-vf"; font-weight: 400; src: url(https://use.typekit.net/af/alpha.woff2) format("woff2"); }',
		'@font-face { font-family: "beta-vf"; font-weight: 400; src: url(https://use.typekit.net/af/beta.woff2) format("woff2"); }'
	].join('\n');

	beforeEach(() => {
		global.fetch = jest.fn().mockResolvedValue({
			ok: true,
			text: () => Promise.resolve(kitCss)
		});
	});

	afterEach(() => {
		delete global.fetch;
	});

	test('matches the entry font_family (singular, per-family entries)', async () => {
		const result = await resolveFontFile({
			source: 'adobe',
			entry: { css_url: 'https://use.typekit.net/kit.css', font_family: 'beta-vf' }
		});
		expect(result.ok).toBe(true);
		expect(result.url).toBe('https://use.typekit.net/af/beta.woff2');
	});

	test('still honors legacy font_families arrays', async () => {
		const result = await resolveFontFile({
			source: 'adobe',
			entry: { css_url: 'https://use.typekit.net/kit.css', font_families: ['beta-vf'] }
		});
		expect(result.ok).toBe(true);
		expect(result.url).toBe('https://use.typekit.net/af/beta.woff2');
	});

	test('falls back to the first face when the entry names no family', async () => {
		const result = await resolveFontFile({
			source: 'adobe',
			entry: { css_url: 'https://use.typekit.net/kit.css' }
		});
		expect(result.ok).toBe(true);
		expect(result.url).toBe('https://use.typekit.net/af/alpha.woff2');
	});
});

describe('worker parse time limit (#599)', () => {
	// A stand-in for Web Worker that never answers unless a test calls
	// reply(). Each instance is kept, so a test can see which worker got a
	// message and which one was stopped.
	class FakeWorker {
		constructor(url) {
			this.url = url;
			this.posted = [];
			this.terminated = 0;
			FakeWorker.instances.push(this);
		}

		postMessage(msg) {
			this.posted.push(msg);
		}

		terminate() {
			this.terminated++;
		}

		reply(msg) {
			this.onmessage({ data: msg });
		}
	}

	let loader;

	// font-loader.js keeps the worker in module state, so each test loads
	// its own copy.
	beforeEach(() => {
		jest.useFakeTimers();
		FakeWorker.instances = [];
		global.Worker = FakeWorker;
		window.typostData = { glyphsPanel: { workerUrl: 'https://example.test/parse-worker.js', vendorUrls: {} } };
		jest.isolateModules(() => {
			loader = require('../assets/js/lib/font-loader.js');
		});
	});

	afterEach(() => {
		jest.useRealTimers();
		delete global.Worker;
		delete window.typostData;
		delete global.fetch;
	});

	const settled = (promise) => {
		const box = { done: false };
		promise.then((value) => {
			box.done = true;
			box.value = value;
		});
		return box;
	};

	test('a parse that runs too long gives parse-timeout, which does not fall back to the main thread', async () => {
		const result = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS);
		const value = await result;
		expect(value).toEqual({ ok: false, reason: 'parse-timeout' });
		expect(loader.shouldFallBackToMainThread(value)).toBe(false);
	});

	test('does not give up before the time limit', async () => {
		const box = settled(loader.parseMetadataInWorker(new ArrayBuffer(8), {}));
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS - 1);
		await Promise.resolve();
		expect(box.done).toBe(false);
		expect(FakeWorker.instances[0].terminated).toBe(0);
	});

	test('stops the worker once, and the next parse makes a new worker', async () => {
		const first = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS);
		await first;
		expect(FakeWorker.instances).toHaveLength(1);
		expect(FakeWorker.instances[0].terminated).toBe(1);

		const second = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		expect(FakeWorker.instances).toHaveLength(2);
		const newWorker = FakeWorker.instances[1];
		newWorker.reply({ id: newWorker.posted[0].id, ok: true, meta: { name: 'B' } });
		await expect(second).resolves.toEqual({ id: newWorker.posted[0].id, ok: true, meta: { name: 'B' } });
		expect(FakeWorker.instances[0].terminated).toBe(1);
	});

	test('the worker gets one parse at a time; the next one waits in the page', () => {
		loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		expect(FakeWorker.instances).toHaveLength(1);
		expect(FakeWorker.instances[0].posted).toHaveLength(1);
	});

	test('a parse that waited behind a long one gets its full time limit (review of #607)', async () => {
		const first = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		const second = settled(loader.parseMetadataInWorker(new ArrayBuffer(8), {}));
		const worker = FakeWorker.instances[0];

		// The first font takes 29 seconds and ends normally.
		jest.advanceTimersByTime(29000);
		worker.reply({ id: worker.posted[0].id, ok: true, meta: { name: 'A' } });
		await expect(first).resolves.toMatchObject({ ok: true });
		expect(worker.posted).toHaveLength(2);

		// 30.5 seconds after the second font was requested, it has run for
		// 1.5 seconds only: no time out.
		jest.advanceTimersByTime(1500);
		await Promise.resolve();
		expect(second.done).toBe(false);
		expect(worker.terminated).toBe(0);

		// Its own 30 seconds end at 29 + 30 seconds.
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS - 1500 - 1);
		await Promise.resolve();
		expect(second.done).toBe(false);
		jest.advanceTimersByTime(1);
		await Promise.resolve();
		expect(second.value).toEqual({ ok: false, reason: 'parse-timeout' });
		expect(worker.terminated).toBe(1);
	});

	test('a parse that waited behind a stopped one goes to a new worker with its full time limit', async () => {
		const first = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		jest.advanceTimersByTime(1000);
		const queued = settled(loader.parseMetadataInWorker(new ArrayBuffer(8), {}));
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS - 1000);

		await expect(first).resolves.toEqual({ ok: false, reason: 'parse-timeout' });
		expect(FakeWorker.instances[0].terminated).toBe(1);
		expect(FakeWorker.instances).toHaveLength(2);
		const newWorker = FakeWorker.instances[1];
		expect(newWorker.posted).toHaveLength(1);

		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS - 1);
		await Promise.resolve();
		expect(queued.done).toBe(false);
		expect(newWorker.terminated).toBe(0);

		newWorker.reply({ id: newWorker.posted[0].id, ok: true, meta: { name: 'B' } });
		await Promise.resolve();
		expect(queued.value).toMatchObject({ ok: true, meta: { name: 'B' } });
	});

	test('a worker error releases the active and the waiting parses to the main thread, and stops the worker', async () => {
		const first = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		const second = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		FakeWorker.instances[0].onerror();
		await expect(first).resolves.toBeNull();
		await expect(second).resolves.toBeNull();
		expect(FakeWorker.instances[0].terminated).toBe(1);
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS);
		expect(FakeWorker.instances[0].terminated).toBe(1);
	});

	test('after a worker error the next parse goes to a new worker, not to the dead one (review of #607)', async () => {
		const first = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		FakeWorker.instances[0].onerror();
		await expect(first).resolves.toBeNull();

		// If the errored worker were kept, this parse would wait out the
		// time limit there and fail with no main-thread fallback.
		const next = settled(loader.parseMetadataInWorker(new ArrayBuffer(8), {}));
		expect(FakeWorker.instances).toHaveLength(2);
		expect(FakeWorker.instances[0].posted).toHaveLength(1);

		// The new worker fails as well: the font falls back at once.
		FakeWorker.instances[1].onerror();
		await Promise.resolve();
		expect(next.value).toBeNull();
	});

	test('an answer in time resolves the parse and leaves the worker running', async () => {
		const result = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		const worker = FakeWorker.instances[0];
		worker.reply({ id: worker.posted[0].id, ok: true, meta: { name: 'A' } });
		await expect(result).resolves.toMatchObject({ ok: true, meta: { name: 'A' } });
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS);
		expect(worker.terminated).toBe(0);
	});

	test('events from a stopped worker do not settle the parses of the new worker', async () => {
		const first = loader.parseMetadataInWorker(new ArrayBuffer(8), {});
		jest.advanceTimersByTime(loader.WORKER_TIMEOUT_MS);
		await first;
		const oldWorker = FakeWorker.instances[0];

		const box = settled(loader.parseMetadataInWorker(new ArrayBuffer(8), {}));
		const newWorker = FakeWorker.instances[1];
		oldWorker.onerror();
		oldWorker.reply({ id: newWorker.posted[0].id, ok: true, meta: { name: 'stale' } });
		await Promise.resolve();
		expect(box.done).toBe(false);

		newWorker.reply({ id: newWorker.posted[0].id, ok: true, meta: { name: 'B' } });
		await Promise.resolve();
		expect(box.value).toMatchObject({ meta: { name: 'B' } });
	});

	test('loadAndBuildMetadata stops a slow font, and sends the font that waited behind it to a new worker, not the main thread', async () => {
		// An OpenType file header: sniffFormat() reads it as 'sfnt'.
		const bytes = () => new Uint8Array([0x4F, 0x54, 0x54, 0x4F, 0, 0, 0, 0]).buffer;
		global.fetch = jest.fn().mockImplementation(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(bytes()) }));
		const fontRef = (name) => ({
			source: 'uploaded',
			entry: { css_content: `@font-face { font-family: "${name}"; src: url(https://example.test/${name}.otf) format("opentype"); }` },
			weight: '400'
		});
		const flush = async (until) => {
			for (let i = 0; i < 20 && !until(); i++) {
				await Promise.resolve();
			}
		};

		// Font A never answers. Font B arrives and waits behind it.
		const slow = loader.loadAndBuildMetadata(fontRef('a'), {});
		const waiting = loader.loadAndBuildMetadata(fontRef('b'), {});
		await flush(() => false);
		expect(global.fetch).toHaveBeenCalledTimes(2);
		expect(FakeWorker.instances[0].posted).toHaveLength(1);

		jest.advanceTimersByTime(30000);
		await expect(slow).resolves.toEqual({ ok: false, reason: 'parse-timeout' });
		await flush(() => FakeWorker.instances.length === 2 && FakeWorker.instances[1].posted.length === 1);

		// The old worker is stopped, and B went to a new worker.
		expect(FakeWorker.instances[0].terminated).toBe(1);
		expect(FakeWorker.instances).toHaveLength(2);
		const newWorker = FakeWorker.instances[1];
		expect(newWorker.posted).toHaveLength(1);
		expect(newWorker.posted[0].buffer.byteLength).toBe(8);
		newWorker.reply({ id: newWorker.posted[0].id, ok: true, meta: { name: 'B' } });
		await expect(waiting).resolves.toEqual({ ok: true, meta: { name: 'B' } });
	});
});
