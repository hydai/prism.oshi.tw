/**
 * The app's pre-paint dark-mode detector.
 *
 * Runs synchronously in <head> before first paint: it reads the persisted
 * `theme` choice, falls back to the OS preference, and adds `html.dark` so the
 * page never flashes light before hydration. Consumed by the app's root layout.
 * The public tools (Nova, Crystal and Aurora) run a detector of their own, for
 * the three-state choice: PUBLIC_THEME_DETECT_SCRIPT in
 * tools/shared/web/client/theme.ts.
 */
export const DARK_MODE_DETECT_SCRIPT = `(function(){try{var t=localStorage.getItem('theme');var d=window.matchMedia('(prefers-color-scheme:dark)').matches;if(t==='dark'||(!t&&d))document.documentElement.classList.add('dark')}catch(e){}})()`;
