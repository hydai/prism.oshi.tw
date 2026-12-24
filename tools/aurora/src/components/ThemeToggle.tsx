import { useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { thenGiveFocusBack } from '../lib/workbench';

type ThemeChoice = 'light' | 'dark' | 'system';

/** The control's buttons, in order. */
const CHOICES = [
  { choice: 'light', label: '淺色', Icon: Sun },
  { choice: 'dark', label: '深色', Icon: Moon },
  { choice: 'system', label: '系統', Icon: Monitor },
] as const;

// The choice belongs to the page, not to one copy of the control, since the top bar and the 選單 sheet each show one.
// It behaves as THEME_JS does on Nova and Crystal (tools/shared/web/client/theme.ts): localStorage `theme` is read
// once, where a missing or other value means `system`, and then held here, so that the control also works when
// storage throws.
let pageChoice: ThemeChoice | null = null;
const copies = new Set<() => void>();
let media: MediaQueryList | null = null;

function currentChoice(): ThemeChoice {
  if (pageChoice === null) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem('theme');
    } catch {
      // No storage: the page starts as `system`.
    }
    pageChoice = stored === 'light' || stored === 'dark' ? stored : 'system';
  }
  return pageChoice;
}

/** A window whose `matchMedia` is missing or throws reads as a light OS. */
function osDarkQuery(): MediaQueryList | null {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)');
  } catch {
    return null;
  }
}

// Also the listener for the OS: it asks again, so the class moves only while the choice is `system`.
function applyChoice(): void {
  const choice = currentChoice();
  const dark = choice === 'dark' || (choice === 'system' && !!osDarkQuery()?.matches);
  document.documentElement.classList.toggle('dark', dark);
}

function choose(choice: ThemeChoice): void {
  pageChoice = choice;
  applyChoice();
  for (const copy of copies) copy();
  try {
    localStorage.setItem('theme', choice);
  } catch {
    // The choice holds until the page is left.
  }
}

// The first copy to mount applies the choice (the detector in index.html has set the same class before the first
// paint, unless storage threw) and starts to follow the OS; the last one to go stops.
function subscribe(copy: () => void): () => void {
  if (copies.size === 0) {
    applyChoice();
    media = osDarkQuery();
    media?.addEventListener('change', applyChoice);
  }
  copies.add(copy);
  return () => {
    copies.delete(copy);
    if (copies.size === 0) media?.removeEventListener('change', applyChoice);
  };
}

export default function ThemeToggle() {
  const pressed = useSyncExternalStore(subscribe, currentChoice, () => 'system');

  return (
    <div className="seg theme-seg" role="group" aria-label="主題">
      {CHOICES.map(({ choice, label, Icon }) => (
        <button
          key={choice}
          type="button"
          data-theme-choice={choice}
          aria-label={label}
          aria-pressed={pressed === choice}
          onClick={thenGiveFocusBack(() => choose(choice))}
        >
          <Icon size={17} />
        </button>
      ))}
    </div>
  );
}
