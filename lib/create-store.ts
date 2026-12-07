// A tiny store for values kept in the browser (uploaded data, settings,
// draft and confirmed orders). Saved data is loaded the first time it is
// needed: when a page starts showing it, or before any change is made.
// Loading before a change matters: otherwise a change made before anything
// was shown would start from empty and overwrite what was saved.

export function createStore<T>(initial: T, init?: () => void) {
  let value = initial;
  let started = false;
  const listeners = new Set<() => void>();
  const store = {
    get: () => value,
    set(next: T) {
      value = next;
      listeners.forEach((l) => l());
    },
    /** Loads the saved value once. Call before changing the value. */
    load() {
      if (!started && init) {
        started = true;
        init();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      store.load();
      return () => listeners.delete(listener);
    },
  };
  return store;
}
