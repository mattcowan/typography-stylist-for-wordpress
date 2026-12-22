/**
 * window.typostHooks: one registry module for both editor builds (#394).
 *
 * assets/js/hook-registry.js builds the registry. The inline editor
 * (assets/js/block-editor.js, browserify) and the Typography Stylist block
 * (blocks/typography-stylist/edit.js, wp-scripts) each call
 * installHookRegistry(window) when their script loads, so the script that
 * loads first installs it and the other keeps it, with the callbacks that
 * extensions added in between. Before #394 each build had its own copy
 * (docs/twins.md, "Twins removed").
 *
 * The file tests:
 * - the call order, which stays as before #394 (the script of calls that
 *   the twin-parity test ran on both copies, with its whole log);
 * - a change to a hook during its own call (#394): a callback removed
 *   during the call does not run in it, a callback added during the call
 *   runs from the next call, and no other callback runs two times or is
 *   skipped (before #394 a removed callback still ran, and one added with a
 *   lower priority made another run two times and skipped a third);
 * - installHookRegistry() in both load orders, with the real inline editor
 *   script;
 * - a scan of the shipped source: both entry files install the shared
 *   registry when they load, and no other file builds or assigns one.
 */

const fs = require('fs');
const path = require('path');
const React = require('react');
const { parseSync, traverse } = require('@babel/core');
const { createHookRegistry, installHookRegistry } = require('../hook-registry.js');

const ROOT = path.resolve(__dirname, '../../..');
const SHARED_MODULE = 'assets/js/hook-registry.js';

describe('createHookRegistry(): call order (as before #394)', () => {
	// The script of calls that twin-parity.test.js ran on the two copies
	// before #394, with the log that both copies gave at 64d5f5a
	const drive = (registry) => {
		const log = [];
		const a = (tag) => (...args) => log.push(tag + ':' + JSON.stringify(args));
		const late = a('late');
		const early = a('early');
		const same1 = a('same1');
		const same2 = a('same2');
		registry.addAction('act', late, 20);
		registry.addAction('act', early, 5);
		registry.addAction('act', same1);
		registry.addAction('act', same2, 10);
		registry.doAction('act', 1, 'two', { three: 3 });
		registry.removeAction('act', same1);
		registry.doAction('act');
		registry.doAction('no-such-action', 1);
		registry.removeAction('no-such-action', late);

		const append = (s) => (v, extra) => v + s + (extra === undefined ? '' : extra);
		const b = append('B');
		registry.addFilter('f', append('C'), 30);
		registry.addFilter('f', append('A'), 1);
		registry.addFilter('f', b);
		registry.addFilter('f', append('B2'), 10);
		log.push('filter:' + registry.applyFilters('f', 'x', '!'));
		registry.removeFilter('f', b);
		log.push('filter:' + registry.applyFilters('f', 'x'));
		log.push('unknown:' + registry.applyFilters('nothing', 'kept', 1));
		registry.removeFilter('nothing', b);
		// Priority 0 is falsy, so it counts as the default 10: it runs after
		// priority 5 and in added order with another 10
		registry.addFilter('z', append('0'), 0);
		registry.addFilter('z', append('5'), 5);
		registry.addFilter('z', append('10'));
		log.push('priority 0:' + registry.applyFilters('z', 'x'));
		return log;
	};

	test('a script of calls gives the same log as both copies gave before #394', () => {
		const args = '[1,"two",{"three":3}]';
		expect(drive(createHookRegistry())).toEqual([
			'early:' + args,
			'same1:' + args,
			'same2:' + args,
			'late:' + args,
			'early:[]',
			'same2:[]',
			'late:[]',
			'filter:xA!B!B2!C!',
			'filter:xAB2C',
			'unknown:kept',
			'priority 0:x5010',
		]);
	});

	test('callbacks of the same priority run in the order they were added, between lower and higher priorities', () => {
		const hooks = createHookRegistry();
		const log = [];
		const expected = [];
		for (let i = 0; i < 12; i++) {
			hooks.addAction('many', () => log.push('ten ' + i));
			expected.push('ten ' + i);
			if (i === 4) {
				hooks.addAction('many', () => log.push('five'), 5);
				hooks.addAction('many', () => log.push('twenty'), 20);
			}
		}
		hooks.doAction('many');
		expect(log).toEqual(['five'].concat(expected, ['twenty']));
	});

	test('a filter gets the value and the extra arguments, and an action gets its arguments', () => {
		const hooks = createHookRegistry();
		const seen = [];
		hooks.addAction('act', (...args) => seen.push(args));
		hooks.doAction('act', 'one', 2);
		hooks.addFilter('f', (value, editor, extra) => value + ':' + editor + ':' + extra);
		expect(hooks.applyFilters('f', 'v', 'qft', 3)).toBe('v:qft:3');
		expect(seen).toEqual([['one', 2]]);
	});
});

describe('a change to a hook during its own call (#394)', () => {
	test('a callback removed during doAction() does not run in that call (before #394: ["a", "b"])', () => {
		const hooks = createHookRegistry();
		const log = [];
		const b = () => log.push('b');
		hooks.addAction('r', () => { log.push('a'); hooks.removeAction('r', b); });
		hooks.addAction('r', b);
		hooks.doAction('r');
		expect(log).toEqual(['a']);
		hooks.doAction('r');
		expect(log).toEqual(['a', 'a']);
	});

	test('a callback removed during applyFilters() does not run in that call (before #394: "ab")', () => {
		const hooks = createHookRegistry();
		const b = (v) => v + 'b';
		hooks.addFilter('rf', (v) => { hooks.removeFilter('rf', b); return v + 'a'; });
		hooks.addFilter('rf', b);
		hooks.addFilter('rf', (v) => v + 'c', 20);
		expect(hooks.applyFilters('rf', '')).toBe('ac');
		expect(hooks.applyFilters('rf', '')).toBe('ac');
	});

	test('a callback added with priority 5 during doAction() runs from the next call; no other runs two times or is skipped (before #394: ["first", "first"])', () => {
		const hooks = createHookRegistry();
		const log = [];
		let added = false;
		hooks.addAction('add', () => {
			log.push('first');
			if (!added) {
				added = true;
				hooks.addAction('add', () => log.push('early'), 5);
			}
		});
		hooks.addAction('add', () => log.push('second'));
		hooks.doAction('add');
		expect(log).toEqual(['first', 'second']);
		log.length = 0;
		hooks.doAction('add');
		expect(log).toEqual(['early', 'first', 'second']);
	});

	test('a filter added during applyFilters() runs from the next call, at its priority', () => {
		const hooks = createHookRegistry();
		let added = false;
		hooks.addFilter('af', (v) => {
			if (!added) {
				added = true;
				hooks.addFilter('af', (w) => w + '[1]', 1);
				hooks.addFilter('af', (w) => w + '[20]', 20);
			}
			return v + 'a';
		});
		hooks.addFilter('af', (v) => v + 'b');
		expect(hooks.applyFilters('af', '')).toBe('ab');
		expect(hooks.applyFilters('af', '')).toBe('[1]ab[20]');
	});

	test('a callback removed and added again during the call runs from the next call', () => {
		const hooks = createHookRegistry();
		const log = [];
		const b = () => log.push('b');
		let readded = false;
		hooks.addAction('re', () => {
			log.push('a');
			if (!readded) {
				readded = true;
				hooks.removeAction('re', b);
				hooks.addAction('re', b, 30);
			}
		});
		hooks.addAction('re', b);
		hooks.addAction('re', () => log.push('c'), 20);
		hooks.doAction('re');
		expect(log).toEqual(['a', 'c']);
		log.length = 0;
		hooks.doAction('re');
		expect(log).toEqual(['a', 'c', 'b']);
	});

	test('a callback that removes itself, or one that already ran, changes nothing else in that call', () => {
		const hooks = createHookRegistry();
		const log = [];
		const a = () => log.push('a');
		const self = () => { log.push('self'); hooks.removeAction('s', self); };
		hooks.addAction('s', a);
		hooks.addAction('s', self);
		hooks.addAction('s', () => { log.push('c'); hooks.removeAction('s', a); });
		hooks.addAction('s', () => log.push('d'));
		hooks.doAction('s');
		expect(log).toEqual(['a', 'self', 'c', 'd']);
		log.length = 0;
		hooks.doAction('s');
		expect(log).toEqual(['c', 'd']);
	});

	test('a callback that fires the same hook again: the inner call runs the list as it is then', () => {
		const hooks = createHookRegistry();
		const log = [];
		const b = () => log.push('b');
		let depth = 0;
		hooks.addAction('n', () => {
			log.push('a' + depth);
			if (depth === 0) {
				depth++;
				hooks.removeAction('n', b);
				hooks.doAction('n');
			}
		});
		hooks.addAction('n', b);
		hooks.doAction('n');
		expect(log).toEqual(['a0', 'a1']);
	});
});

describe('installHookRegistry() (#394)', () => {
	afterEach(() => {
		delete window.typostHooks;
	});

	test('installs a registry when the page has none, and returns it', () => {
		const win = {};
		const hooks = installHookRegistry(win);
		expect(win.typostHooks).toBe(hooks);
		expect(typeof hooks.applyFilters).toBe('function');
	});

	test('keeps the registry that is there, with its callbacks', () => {
		const win = {};
		const first = installHookRegistry(win);
		const callback = jest.fn();
		first.addAction('typost_x', callback);
		expect(installHookRegistry(win)).toBe(first);
		expect(win.typostHooks).toBe(first);
		win.typostHooks.doAction('typost_x', 1);
		expect(callback).toHaveBeenCalledTimes(1);
		expect(callback).toHaveBeenCalledWith(1);
	});

	// Each bundle carries its own copy of the module code, so two module
	// instances stand for the two scripts
	const twoBundles = () => {
		let inline;
		let block;
		jest.isolateModules(() => { inline = require('../hook-registry.js'); });
		jest.isolateModules(() => { block = require('../hook-registry.js'); });
		expect(inline).not.toBe(block);
		return { inline, block };
	};

	test.each([
		['the inline editor first, then the block', ['inline', 'block']],
		['the block first, then the inline editor', ['block', 'inline']],
	])('%s: one registry, and a callback added before the second script loads still runs once', (label, order) => {
		const bundles = twoBundles();
		const win = {};
		const installed = bundles[order[0]].installHookRegistry(win);
		const callback = jest.fn((value) => value + 1);
		win.typostHooks.addFilter('typost_x', callback);
		expect(bundles[order[1]].installHookRegistry(win)).toBe(installed);
		expect(win.typostHooks).toBe(installed);
		expect(win.typostHooks.applyFilters('typost_x', 1)).toBe(2);
		expect(callback).toHaveBeenCalledTimes(1);
	});

	// The real inline editor script, with the stand-in for wp that
	// inline-editor-listeners.test.js uses
	const loadInlineEditorScript = () => {
		const debounce = (fn) => {
			const debounced = (...args) => fn(...args);
			debounced.cancel = () => {};
			return debounced;
		};
		global.typostData = { features: [], presets: [], customFonts: [], paragraphStyles: [] };
		global.wp = {
			richText: {
				registerFormatType: () => {},
				applyFormat: (value) => value,
				removeFormat: (value) => value,
				getActiveFormat: () => undefined,
				slice: (value) => value,
				getTextContent: (value) => (value && value.text) || '',
			},
			blockEditor: {},
			element: { Component: React.Component, Fragment: React.Fragment, createElement: React.createElement },
			components: { Modal: () => null },
			i18n: { __: (text) => text, sprintf: (text) => text, isRTL: () => false },
			compose: { compose: () => (component) => component, debounce },
			data: { withSelect: () => (component) => component, select: () => ({}), dispatch: () => ({}) },
			blocks: { createBlock: () => ({}) },
		};
		jest.isolateModules(() => {
			require('../block-editor.js');
		});
	};

	test('the inline editor script installs the registry when it loads first; the block\'s copy of the module keeps it', () => {
		delete window.typostHooks;
		loadInlineEditorScript();
		const installed = window.typostHooks;
		expect(typeof installed.applyFilters).toBe('function');
		const callback = jest.fn();
		installed.addAction('typost_x', callback);
		expect(twoBundles().block.installHookRegistry(window)).toBe(installed);
		window.typostHooks.doAction('typost_x');
		expect(callback).toHaveBeenCalledTimes(1);
	});

	test('the inline editor script keeps the registry of a script that loaded before it, with its callbacks', () => {
		const installed = twoBundles().block.installHookRegistry(window);
		const callback = jest.fn();
		installed.addAction('typost_x', callback);
		loadInlineEditorScript();
		expect(window.typostHooks).toBe(installed);
		window.typostHooks.doAction('typost_x');
		expect(callback).toHaveBeenCalledTimes(1);
	});
});

describe('the shipped source installs the shared registry and has no other copy (#394)', () => {
	const ENTRY_FILES = ['assets/js/block-editor.js', 'blocks/typography-stylist/edit.js'];
	const SCAN_DIRS = ['assets/js', 'blocks/typography-stylist', 'glyphs-panel', 'paragraph-styles', 'variable-fonts'];
	const SKIP_DIRS = ['__tests__', '__mocks__', 'build', 'vendor', 'node_modules'];

	const shippedJsFiles = () => {
		const files = [];
		const walk = (rel) => {
			fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }).forEach((entry) => {
				const child = rel + '/' + entry.name;
				if (entry.isDirectory()) {
					if (SKIP_DIRS.indexOf(entry.name) === -1) {
						walk(child);
					}
				} else if (/\.js$/.test(entry.name) && !/\.min\.js$/.test(entry.name)) {
					files.push(child);
				}
			});
		};
		SCAN_DIRS.forEach(walk);
		return files;
	};

	const parse = (rel, source) => parseSync(source, {
		filename: rel,
		babelrc: false,
		configFile: false,
		sourceType: 'unambiguous',
		parserOpts: { plugins: ['jsx'] },
	});

	const keyName = (prop) => prop.key && (prop.key.name || prop.key.value);

	// What a file does with a hook registry: object literals that hold both
	// addAction and applyFilters (a copy of the registry), and assignments
	// to a typostHooks property
	const registryUses = (rel, source) => {
		const found = [];
		traverse(parse(rel, source), {
			ObjectExpression(p) {
				const keys = p.node.properties.map(keyName);
				if (keys.indexOf('addAction') !== -1 && keys.indexOf('applyFilters') !== -1) {
					found.push(rel + ':' + p.node.loc.start.line + ' builds a registry');
				}
			},
			AssignmentExpression(p) {
				const left = p.node.left;
				if (left.type === 'MemberExpression' && !left.computed && left.property.name === 'typostHooks') {
					found.push(rel + ':' + p.node.loc.start.line + ' assigns typostHooks');
				}
			},
		});
		return found;
	};

	// How an entry file installs the registry: the binding it imports from
	// the shared module, and its top-level installHookRegistry(window) calls
	const entryInstall = (rel, source) => {
		const ast = parse(rel, source);
		const fromShared = (spec) => spec.charAt(0) === '.'
			&& path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)) === SHARED_MODULE;
		let imported = false;
		let calls = 0;
		traverse(ast, {
			ImportDeclaration(p) {
				if (fromShared(p.node.source.value) && p.node.specifiers.some((s) => s.imported && s.imported.name === 'installHookRegistry')) {
					imported = true;
				}
			},
			VariableDeclarator(p) {
				const init = p.node.init;
				if (init && init.type === 'CallExpression' && init.callee.name === 'require'
					&& init.arguments[0] && fromShared(init.arguments[0].value)
					&& p.node.id.type === 'ObjectPattern'
					&& p.node.id.properties.some((prop) => keyName(prop) === 'installHookRegistry')) {
					imported = true;
				}
			},
		});
		ast.program.body.forEach((statement) => {
			const call = statement.type === 'ExpressionStatement' && statement.expression;
			if (call && call.type === 'CallExpression' && call.callee.type === 'Identifier'
				&& call.callee.name === 'installHookRegistry'
				&& call.arguments.length === 1 && call.arguments[0].type === 'Identifier' && call.arguments[0].name === 'window') {
				calls++;
			}
		});
		return { imported, calls };
	};

	const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

	test('the scan reads the entry files and the module scripts (control)', () => {
		const files = shippedJsFiles();
		expect(files).toEqual(expect.arrayContaining(ENTRY_FILES.concat([SHARED_MODULE, 'glyphs-panel/assets/js/editor.js', 'paragraph-styles/assets/js/editor.js'])));
		expect(files.filter((rel) => /(^|\/)(__tests__|build|vendor)\/|\.min\.js$/.test(rel))).toEqual([]);
	});

	test('each entry file imports installHookRegistry from the shared module and calls it one time, at load', () => {
		ENTRY_FILES.forEach((rel) => {
			expect([rel, entryInstall(rel, read(rel))]).toEqual([rel, { imported: true, calls: 1 }]);
		});
	});

	test('only the shared module builds a registry or assigns window.typostHooks', () => {
		const found = [];
		shippedJsFiles().forEach((rel) => {
			found.push(...registryUses(rel, read(rel)));
		});
		expect(found.map((line) => line.replace(/:\d+ /, ' '))).toEqual([
			SHARED_MODULE + ' builds a registry',
			SHARED_MODULE + ' assigns typostHooks',
		]);
	});

	test('control: the copy that edit.js had before #394, and an entry file without the call, are reported', () => {
		const oldCopy = [
			'window.typostHooks = window.typostHooks || {',
			'\t_actions: {},',
			'\t_filters: {},',
			'\taddAction: function(name, callback, priority) {},',
			'\tdoAction: function(name) {},',
			'\taddFilter: function(name, callback, priority) {},',
			'\tapplyFilters: function(name, value) {},',
			'};',
		].join('\n');
		expect(registryUses('blocks/typography-stylist/edit.js', oldCopy).sort()).toEqual([
			'blocks/typography-stylist/edit.js:1 assigns typostHooks',
			'blocks/typography-stylist/edit.js:1 builds a registry',
		]);
		// The same copy added to the real file is found there too
		expect(registryUses('blocks/typography-stylist/edit.js', read('blocks/typography-stylist/edit.js') + '\n' + oldCopy)).toHaveLength(2);
		const withoutCall = read('blocks/typography-stylist/edit.js').replace(/^installHookRegistry\(window\);$/m, '');
		expect(entryInstall('blocks/typography-stylist/edit.js', withoutCall)).toEqual({ imported: true, calls: 0 });
		const otherModule = read('assets/js/block-editor.js').replace("require('./hook-registry.js')", "require('./inline-editor/hook-registry.js')");
		expect(entryInstall('assets/js/block-editor.js', otherModule)).toEqual({ imported: false, calls: 1 });
		const nested = 'import { installHookRegistry } from "../../assets/js/hook-registry.js";\nfunction later() { installHookRegistry(window); }';
		expect(entryInstall('blocks/typography-stylist/edit.js', nested)).toEqual({ imported: true, calls: 0 });
	});
});
