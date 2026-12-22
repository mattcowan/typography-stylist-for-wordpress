/**
 * Typography Stylist Hook System (window.typostHooks)
 *
 * Lightweight action/filter system for extension plugins.
 * Mirrors WordPress PHP hooks. Extensions register callbacks
 * that fire at specific points in the editor lifecycle (HOOKS.md).
 *
 * Shared by the inline editor (assets/js/block-editor.js, bundled with
 * browserify) and the Typography Stylist block
 * (blocks/typography-stylist/edit.js, bundled with wp-scripts) (#394).
 * Before 2.5.0 each build had its own copy of the registry, and the copy of
 * the script that loaded first was the one that the page used.
 *
 * Each build calls installHookRegistry(window) when its script loads. The
 * first call installs a new registry; a later call keeps the registry that
 * is there, with the callbacks that extensions added to it. So a page has
 * one registry, whichever script loads first.
 *
 * Callback order: lower priority first (default 10; 0 counts as 10, because
 * it is falsy); for the same priority, the order in which they were added.
 *
 * A change to a hook during its own call (#394): doAction() and
 * applyFilters() run on a copy of the hook's list made when the call starts.
 * - A callback that an earlier callback removes during the call does not
 *   run in that call.
 * - A callback that is added during the call runs from the next call.
 * Every other callback runs one time. Before 2.5.0 a removed callback still
 * ran in that call, and a callback added with a lower priority than the one
 * running made the loop call one callback two times and skip another
 * (the in-place sort moved the entries under the running loop).
 *
 * @since 2.0.0
 */

/**
 * Run each callback that a hook has when the call starts, in order, and
 * skip a callback that left the hook's list during the call.
 *
 * removeAction() and removeFilter() put a new array in the registry, and
 * addAction() and addFilter() push to the array and sort it, so the live
 * list is read again for each callback, and the loop runs on its own copy.
 *
 * @param {Object}   registry The registry.
 * @param {string}   key      '_actions' or '_filters'.
 * @param {string}   name     The hook name.
 * @param {Function} run      Called with each entry that is still registered.
 */
function eachRegisteredEntry(registry, key, name, run) {
    var snapshot = (registry[key][name] || []).slice();
    for (var i = 0; i < snapshot.length; i++) {
        var live = registry[key][name] || [];
        if (live.indexOf(snapshot[i]) !== -1) {
            run(snapshot[i]);
        }
    }
}

/**
 * Build a new, empty hook registry.
 *
 * @return {Object} The registry: addAction, doAction, addFilter, applyFilters, removeAction, removeFilter
 */
function createHookRegistry() {
    return {
        _actions: {},
        _filters: {},
        addAction: function(name, callback, priority) {
            priority = priority || 10;
            this._actions[name] = this._actions[name] || [];
            this._actions[name].push({ callback: callback, priority: priority });
            this._actions[name].sort(function(a, b) { return a.priority - b.priority; });
        },
        doAction: function(name) {
            var args = Array.prototype.slice.call(arguments, 1);
            eachRegisteredEntry(this, '_actions', name, function(h) {
                h.callback.apply(null, args);
            });
        },
        addFilter: function(name, callback, priority) {
            priority = priority || 10;
            this._filters[name] = this._filters[name] || [];
            this._filters[name].push({ callback: callback, priority: priority });
            this._filters[name].sort(function(a, b) { return a.priority - b.priority; });
        },
        applyFilters: function(name, value) {
            var args = Array.prototype.slice.call(arguments, 1);
            eachRegisteredEntry(this, '_filters', name, function(h) {
                args[0] = h.callback.apply(null, args);
            });
            return args[0];
        },
        removeAction: function(name, callback) {
            if (!this._actions[name]) return;
            this._actions[name] = this._actions[name].filter(function(h) {
                return h.callback !== callback;
            });
        },
        removeFilter: function(name, callback) {
            if (!this._filters[name]) return;
            this._filters[name] = this._filters[name].filter(function(h) {
                return h.callback !== callback;
            });
        }
    };
}

/**
 * Install the page's hook registry as `win.typostHooks`, unless a script
 * that loaded before installed one. Both editor builds call it when their
 * script loads.
 *
 * @param {Object} win The window.
 * @return {Object} The registry that the page uses.
 */
function installHookRegistry(win) {
    if (!win.typostHooks) {
        win.typostHooks = createHookRegistry();
    }
    return win.typostHooks;
}

module.exports = {
    createHookRegistry: createHookRegistry,
    installHookRegistry: installHookRegistry
};
