import { toolOriginsFrom } from '../../../shared/web/tool-nav';

/** Vite's build and dev server fill in `import.meta.env`; tsx, which runs the tests, has none. */
function auroraEnv(): Record<string, string | undefined> {
  return (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
}

const env = auroraEnv();

/** Where the sister tools live: in production, unless a `VITE_*_ORIGIN` variable points to a local server. */
export const AURORA_TOOL_ORIGINS = toolOriginsFrom({
  PUBLIC_NOVA_ORIGIN: env.VITE_NOVA_ORIGIN,
  PUBLIC_CRYSTAL_ORIGIN: env.VITE_CRYSTAL_ORIGIN,
});

/** Turnstile's site key, which is public. A local run can give a test key in `VITE_TURNSTILE_SITE_KEY`. */
export const TURNSTILE_SITE_KEY = env.VITE_TURNSTILE_SITE_KEY || '0x4AAAAAAClisXs99lkojH74';
