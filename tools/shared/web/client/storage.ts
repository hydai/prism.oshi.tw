/**
 * Client module: `localStorage` that never throws.
 *
 * A client module is a string of browser JS, not code the worker runs: the shell joins the modules
 * into the page's one nonce'd classic script. So each has no `import`/`export`, only `var` and
 * `function` declarations at the top level, and top-level function names that are unique across all
 * modules (private helpers carry a module prefix, e.g. `themeApplyChoice`). It is written in ES5
 * style because it runs unbundled, and uses no `eval` or `new Function`, which the CSP forbids.
 *
 * `openStorage(win)` returns `{ get(key), set(key, value), remove(key) }`, or `null` when
 * `win.localStorage` is unusable: reading it throws (storage blocked), or the probe does
 * (`setItem('prism:probe', '1')` then `removeItem`, which is what some private modes refuse).
 * Callers treat `null` as "nothing persists" and carry on.
 *
 * Once opened, the three never throw. `set` returns `false` when the write fails later (quota, or a
 * browser that revokes storage mid-session), `get` returns `null` and `remove` does nothing, so
 * typing and submitting keep working however the browser treats storage. Keys are stored as given,
 * unprefixed: the head script reads `theme` straight from `localStorage`.
 */
export const STORAGE_JS = `
function openStorage(win) {
  var store;
  try {
    store = win.localStorage;
    store.setItem('prism:probe', '1');
    store.removeItem('prism:probe');
  } catch (e) {
    return null;
  }
  return {
    get: function (key) {
      try {
        var value = store.getItem(key);
        return typeof value === 'string' ? value : null;
      } catch (e) {
        return null;
      }
    },
    set: function (key, value) {
      try {
        store.setItem(key, value);
        return true;
      } catch (e) {
        return false;
      }
    },
    remove: function (key) {
      try {
        store.removeItem(key);
      } catch (e) {}
    }
  };
}
`;
