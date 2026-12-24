// A dialog, and a question in the page, take no press for their first half second (usePressGuard). A test that presses in
// one right after it opened moves a clock of its own instead of waiting. Once this is imported, `performance.now()` stands
// still until `later` moves it: the pretend page stamps its events with it, and what opens reads it as it does.

// Whole milliseconds, so that the half second is exactly that.
let now = Math.ceil(performance.now());
performance.now = () => now;

/** Moves the clock on: by default past the time for which a new dialog or question takes no press. */
export function later(ms = 500): void {
  now += ms;
}
