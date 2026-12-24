/// <reference types="vite/client" />

import type { YouTubeNamespace } from "../../../lib/youtube-iframe";

declare global {
  interface ImportMetaEnv {
    // For local runs: where Nova and Crystal are served, and Turnstile's test key. See lib/origins.ts.
    readonly VITE_NOVA_ORIGIN?: string;
    readonly VITE_CRYSTAL_ORIGIN?: string;
    readonly VITE_TURNSTILE_SITE_KEY?: string;
  }

  interface Window {
    YT?: YouTubeNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export {};
