/**
 * #467: the edit mode of the Paragraph Style panels. The state logic: the
 * snapshot and the restore, when the mode ends, the one mode of the editor
 * and its panels, and what the panel shows in and out of the mode.
 */
const {
	buildEditModeSnapshot,
	buildEditModeRestore,
	editModeEndRestores,
	resolveEditModeEnd,
	createStyleEditRegistry,
	resolveStylePanelView,
	buildEditModeEventDetail,
	runEditModeEnd,
} = require('../assets/js/lib/ps-utils');

// A RichTextData stand-in: an object that converts to its HTML
function richText(html) {
	return { toHTMLString: () => html, toString: () => html };
}

describe('buildEditModeSnapshot', () => {
	test('copies the attributes, so a later change does not reach it', () => {
		const attributes = { fontWeight: '300', features: ['liga'] };
		const snapshot = buildEditModeSnapshot(attributes);
		attributes.fontWeight = '700';
		expect(snapshot).toEqual({ fontWeight: '300', features: ['liga'] });
	});

	test('is null for no attributes', () => {
		expect(buildEditModeSnapshot(null)).toBeNull();
		expect(buildEditModeSnapshot(undefined)).toBeNull();
		expect(buildEditModeSnapshot('x')).toBeNull();
	});
});

describe('buildEditModeRestore', () => {
	const start = {
		content: 'Pull <span class="typost-styled" data-style-id="4">quote</span>',
		fontWeight: '300',
		letterSpacing: 20,
		features: ['liga'],
		overrideKeys: [],
		styleClass: 'typost-ps-4',
	};

	test('puts back each changed attribute, and nothing else', () => {
		const now = Object.assign({}, start, { fontWeight: '700', overrideKeys: ['fontWeight'] });
		expect(buildEditModeRestore(start, now)).toEqual({ fontWeight: '300', overrideKeys: [] });
	});

	test('removes an attribute that was added in the mode', () => {
		const now = Object.assign({}, start, { lineHeight: 1.4 });
		const patch = buildEditModeRestore(start, now);
		expect(Object.keys(patch)).toEqual(['lineHeight']);
		expect(patch.lineHeight).toBeUndefined();
	});

	test('compares arrays and objects by value', () => {
		const now = Object.assign({}, start, { features: ['liga'], overrideKeys: [] });
		expect(buildEditModeRestore(start, now)).toBeNull();
		const changed = Object.assign({}, start, { features: ['liga', 'dlig'] });
		expect(buildEditModeRestore(start, changed)).toEqual({ features: ['liga'] });
	});

	test('puts back the spans when the text is the same', () => {
		const now = Object.assign({}, start, {
			content: 'Pull <span class="typost-styled" data-style-id="4" style="font-weight:700" data-fontweight="700">quote</span>',
		});
		expect(buildEditModeRestore(start, now)).toEqual({ content: start.content });
	});

	test('keeps typed text, and the fit lines measured on it, and still puts the rest back', () => {
		const fitStart = Object.assign({}, start, { fitLineSizes: [40] });
		const now = Object.assign({}, fitStart, { content: 'Pull quote, longer now', fitLineSizes: [32], fontWeight: '700' });
		expect(buildEditModeRestore(fitStart, now)).toEqual({ fontWeight: '300' });
	});

	test('compares RichTextData by its HTML', () => {
		const snapshot = { content: richText('a <b>b</b>') };
		expect(buildEditModeRestore(snapshot, { content: richText('a <b>b</b>') })).toBeNull();
		const restored = buildEditModeRestore(snapshot, { content: richText('a <i>b</i>') });
		expect(restored.content).toBe(snapshot.content);
	});

	test('is null with nothing to compare', () => {
		expect(buildEditModeRestore(null, start)).toBeNull();
		expect(buildEditModeRestore(start, null)).toBeNull();
		expect(buildEditModeRestore(start, Object.assign({}, start))).toBeNull();
	});
});

describe('editModeEndRestores', () => {
	test.each(['cancel', 'escape', 'closed', 'deselected', 'browser', ''])('%s puts the block back', (reason) => {
		expect(editModeEndRestores(reason)).toBe(true);
	});

	test.each(['saved', 'style-changed', 'block-removed'])('%s keeps the block as it is', (reason) => {
		expect(editModeEndRestores(reason)).toBe(false);
	});
});

describe('resolveEditModeEnd', () => {
	const blockMode = { clientId: 'a', styleId: 4, blockScope: true };
	const textMode = { clientId: 'a', styleId: 4, blockScope: false };
	const attributes = { styleClass: 'typost-ps-4' };

	test('keeps the mode while its block is selected and carries the style', () => {
		expect(resolveEditModeEnd(blockMode, { selectedClientId: 'a', attributes })).toBe('');
	});

	test('ends when another block, or none, is selected', () => {
		expect(resolveEditModeEnd(blockMode, { selectedClientId: 'b', attributes })).toBe('deselected');
		expect(resolveEditModeEnd(blockMode, { selectedClientId: null, attributes })).toBe('deselected');
	});

	test('ends when the block is gone', () => {
		expect(resolveEditModeEnd(blockMode, { selectedClientId: 'a', attributes: null })).toBe('block-removed');
	});

	test('a whole-block mode ends when the block loses the style or takes another', () => {
		expect(resolveEditModeEnd(blockMode, { selectedClientId: 'a', attributes: { styleClass: '' } })).toBe('style-changed');
		expect(resolveEditModeEnd(blockMode, { selectedClientId: 'a', attributes: { styleClass: 'typost-ps-41' } })).toBe('style-changed');
		expect(resolveEditModeEnd(blockMode, { selectedClientId: 'a', attributes: {} })).toBe('style-changed');
	});

	test('a mode on selected text does not read the block style', () => {
		expect(resolveEditModeEnd(textMode, { selectedClientId: 'a', attributes: { className: 'is-style-x' } })).toBe('');
	});

	test('no mode, no end', () => {
		expect(resolveEditModeEnd(null, { selectedClientId: 'a', attributes })).toBe('');
	});
});

describe('createStyleEditRegistry', () => {
	const mode = { clientId: 'a', styleId: 4, source: 'qft' };

	test('holds one mode: a second start is refused', () => {
		const registry = createStyleEditRegistry();
		expect(registry.start(mode)).toBe(true);
		expect(registry.start({ clientId: 'b', styleId: 5, source: 'inspector' })).toBe(false);
		expect(registry.get()).toBe(mode);
	});

	test('refuses a mode with no block', () => {
		const registry = createStyleEditRegistry();
		expect(registry.start({ styleId: 4 })).toBe(false);
		expect(registry.start(null)).toBe(false);
		expect(registry.get()).toBeNull();
	});

	test('ends once: a second end does nothing and tells nobody', () => {
		const registry = createStyleEditRegistry();
		const events = [];
		registry.subscribe((event) => events.push(event.type + ':' + (event.reason || '')));
		registry.start(mode);
		expect(registry.end('cancel')).toBe(mode);
		expect(registry.end('closed')).toBeNull();
		expect(events).toEqual(['start:', 'end:cancel']);
		expect(registry.get()).toBeNull();
	});

	test('an unsubscribed listener hears nothing', () => {
		const registry = createStyleEditRegistry();
		const heard = [];
		const unsubscribe = registry.subscribe((event) => heard.push(event.type));
		unsubscribe();
		unsubscribe();
		registry.start(mode);
		expect(heard).toEqual([]);
	});

	test('knows whether a panel of the mode’s own editor is mounted', () => {
		const registry = createStyleEditRegistry();
		const sidebar = registry.mountPanel('a', 'inspector');
		registry.start(mode);
		// The sidebar shows the mode, but the mode began in the dialog
		expect(registry.hasSourcePanel()).toBe(false);
		const dialog = registry.mountPanel('a', 'qft');
		const other = registry.mountPanel('b', 'qft');
		expect(registry.hasSourcePanel()).toBe(true);
		registry.unmountPanel(dialog);
		expect(registry.hasSourcePanel()).toBe(false);
		// A remount (StrictMode, the sidebar's extra render) counts again
		registry.mountPanel('a', 'qft');
		expect(registry.hasSourcePanel()).toBe(true);
		registry.unmountPanel(sidebar);
		registry.unmountPanel(other);
		expect(registry.hasSourcePanel()).toBe(true);
	});

	test('no mode has no source panel', () => {
		const registry = createStyleEditRegistry();
		registry.mountPanel('a', 'qft');
		expect(registry.hasSourcePanel()).toBe(false);
	});

	test('a listener that throws does not stop the others; the error comes after', () => {
		const registry = createStyleEditRegistry();
		const heard = [];
		registry.subscribe(() => {
			throw new Error('panel');
		});
		registry.subscribe((event) => heard.push(event.type));
		expect(() => registry.start(mode)).toThrow('panel');
		expect(heard).toEqual(['start']);
		expect(registry.get()).toBe(mode);
		expect(() => registry.end('cancel')).toThrow('panel');
		expect(heard).toEqual(['start', 'end']);
		expect(registry.get()).toBeNull();
	});
});

describe('runEditModeEnd', () => {
	function effects() {
		const calls = [];
		return {
			calls,
			release: () => calls.push('release'),
			dispatch: (ended, restores, reason) => calls.push(`dispatch:${ended.clientId}:${restores}:${reason}`),
			restore: (ended) => calls.push(`restore:${ended.clientId}`),
		};
	}

	test('ends the mode: releases first, then the event, then the restore', () => {
		const registry = createStyleEditRegistry();
		const mode = { clientId: 'a', styleId: 4, source: 'inspector' };
		const order = [];
		registry.subscribe((event) => order.push('listener:' + event.type));
		registry.start(mode);
		const fx = effects();
		fx.release = () => order.push('release');
		fx.dispatch = () => order.push('dispatch');
		fx.restore = () => order.push('restore');
		expect(runEditModeEnd(registry, 'cancel', null, fx)).toBe(mode);
		expect(order).toEqual(['listener:start', 'release', 'listener:end', 'dispatch', 'restore']);
		expect(registry.get()).toBeNull();
	});

	test('a save keeps the block: no restore', () => {
		const registry = createStyleEditRegistry();
		const mode = { clientId: 'a', styleId: 4, source: 'qft' };
		registry.start(mode);
		const fx = effects();
		runEditModeEnd(registry, 'saved', mode, fx);
		expect(fx.calls).toEqual(['release', 'dispatch:a:false:saved']);
	});

	test('a late save does not end a newer mode', () => {
		// Save confirmed in mode A; A ends (Escape) while the request runs;
		// mode B starts on another block; then the request comes back
		const registry = createStyleEditRegistry();
		const modeA = { clientId: 'a', styleId: 4, source: 'inspector' };
		const modeB = { clientId: 'b', styleId: 4, source: 'inspector' };
		registry.start(modeA);
		const confirmed = registry.get();
		runEditModeEnd(registry, 'escape', null, effects());
		registry.start(modeB);
		const fx = effects();
		expect(runEditModeEnd(registry, 'saved', confirmed, fx)).toBeNull();
		expect(fx.calls).toEqual([]);
		expect(registry.get()).toBe(modeB);
	});

	test('a listener that throws still leaves the post unlocked, the event sent and the block restored', () => {
		const registry = createStyleEditRegistry();
		const mode = { clientId: 'a', styleId: 4, source: 'qft' };
		registry.start(mode);
		registry.subscribe(() => {
			throw new Error('panel');
		});
		const fx = effects();
		expect(() => runEditModeEnd(registry, 'closed', null, fx)).toThrow('panel');
		expect(fx.calls).toEqual(['release', 'dispatch:a:true:closed', 'restore:a']);
		expect(registry.get()).toBeNull();
	});

	test('a failing event still restores the block', () => {
		const registry = createStyleEditRegistry();
		registry.start({ clientId: 'a', styleId: 4, source: 'qft' });
		const fx = effects();
		fx.dispatch = () => {
			throw new Error('event');
		};
		expect(() => runEditModeEnd(registry, 'cancel', null, fx)).toThrow('event');
		expect(fx.calls).toEqual(['release', 'restore:a']);
	});

	test('a release that throws still ends the mode, sends the event and restores the block', () => {
		const registry = createStyleEditRegistry();
		registry.start({ clientId: 'a', styleId: 4, source: 'inspector' });
		const ended = [];
		registry.subscribe((event) => ended.push(event.type));
		const fx = effects();
		fx.release = () => {
			throw new Error('unlock');
		};
		expect(() => runEditModeEnd(registry, 'cancel', null, fx)).toThrow('unlock');
		// The registry is free for the next "Edit Style"
		expect(registry.get()).toBeNull();
		expect(ended).toEqual(['end']);
		expect(fx.calls).toEqual(['dispatch:a:true:cancel', 'restore:a']);
	});

	test('no mode, or no registry: nothing happens', () => {
		const fx = effects();
		expect(runEditModeEnd(createStyleEditRegistry(), 'cancel', null, fx)).toBeNull();
		expect(runEditModeEnd(null, 'cancel', null, fx)).toBeNull();
		expect(fx.calls).toEqual([]);
	});
});

describe('resolveStylePanelView', () => {
	test('out of the mode: Edit Style, Detach, and Save as New only when the text differs', () => {
		expect(resolveStylePanelView({ editorSource: 'inspector' })).toEqual({
			banner: false, confirm: false, edit: true, saveStyle: false, cancelEdit: false,
			browse: false, saveAsNew: false, detach: true, lockNote: false, hint: false,
		});
		const modified = resolveStylePanelView({ editorSource: 'qft', modified: true });
		expect(modified.saveAsNew).toBe(true);
		expect(modified.edit).toBe(true);
		expect(modified.hint).toBe(true);
	});

	test('the inline editor also has Browse styles…', () => {
		expect(resolveStylePanelView({ editorSource: 'inline' }).browse).toBe(true);
	});

	test('in the mode: banner, Save Style… and Cancel; Browse, Detach and Save as New are hidden', () => {
		const view = resolveStylePanelView({ editorSource: 'inline', editing: true, modified: true });
		expect(view).toEqual({
			banner: true, confirm: false, edit: false, saveStyle: true, cancelEdit: true,
			browse: false, saveAsNew: false, detach: false, lockNote: false, hint: false,
		});
	});

	test('the confirmation takes the place of Save Style… and Cancel', () => {
		const view = resolveStylePanelView({ editorSource: 'qft', editing: true, confirming: true });
		expect(view.confirm).toBe(true);
		expect(view.saveStyle).toBe(false);
		expect(view.cancelEdit).toBe(false);
		expect(view.banner).toBe(true);
	});

	test('the lock shows no button that changes a style, and no mode', () => {
		const view = resolveStylePanelView({ editorSource: 'qft', editing: true, locked: true, modified: true, confirming: true });
		expect(view.edit).toBe(false);
		expect(view.saveStyle).toBe(false);
		expect(view.confirm).toBe(false);
		expect(view.banner).toBe(false);
		expect(view.saveAsNew).toBe(false);
		expect(view.hint).toBe(false);
		expect(view.lockNote).toBe(true);
		expect(view.detach).toBe(true);
	});

	test('no arguments: the plain view', () => {
		expect(resolveStylePanelView().edit).toBe(true);
	});
});

describe('buildEditModeEventDetail', () => {
	const mode = { clientId: 'a', styleId: 4, source: 'qft' };

	test('a start is active and restores nothing', () => {
		expect(buildEditModeEventDetail(mode, true, true, 'x')).toEqual({ clientId: 'a', styleId: 4, source: 'qft', active: true, restored: false, reason: '' });
	});

	test('an end says whether the block is put back, and why', () => {
		expect(buildEditModeEventDetail(mode, false, true, 'cancel')).toEqual({ clientId: 'a', styleId: 4, source: 'qft', active: false, restored: true, reason: 'cancel' });
		expect(buildEditModeEventDetail(mode, false, false, 'saved').restored).toBe(false);
	});

	test('no mode gives empty fields', () => {
		expect(buildEditModeEventDetail(null, false, false)).toEqual({ clientId: '', styleId: 0, source: '', active: false, restored: false, reason: '' });
	});
});
