import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Menu, Sparkles } from 'lucide-react';
import { PRISM_URL, WORDMARK, navLinks } from '../../../shared/web/tool-nav';
import { AURORA_TOOL_ORIGINS } from '../lib/origins';
import { giveFocusBack } from '../lib/workbench';
import ThemeToggle from './ThemeToggle';

const NAV_LINKS = navLinks('aurora', AURORA_TOOL_ORIGINS);

/** The six tool links, as the bar and the 選單 sheet both list them. Each navigates in the same tab, across hosts too. */
function NavAnchors() {
  return NAV_LINKS.map((link) => (
    <a key={link.page} href={link.href} aria-current={link.current ? 'page' : undefined}>
      {link.label}
    </a>
  ));
}

function PrismButton() {
  return (
    <a className="btn btn-ghost" href={PRISM_URL} target="_blank" rel="noopener" onClick={giveFocusBack}>
      前往 Prism
      <ExternalLink size={13} />
    </a>
  );
}

// The bar and the 選單 sheet of Nova and Crystal (studio-shell.ts), in React. The sheet behaves as NAV_JS in
// tools/shared/web/client/nav.ts says, save for how it hears a press on the page: a press on the player never reaches
// the page's document, so a layer lies over the page while the sheet is open.
export default function AuroraTopBar() {
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    // 選單 sits in the sticky bar: a plain focus() would scroll to where the bar sits unstuck.
    if (returnFocus) menuRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const bar = barRef.current;
    const menu = menuRef.current;
    const sheet = sheetRef.current;
    if (!open || !bar || !menu || !sheet) return;
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && (sheet.contains(target) || menu.contains(target));
    sheet.querySelector('a')?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The sheet takes it, and says so: a question on the page hears it too, perhaps once the sheet has gone.
      event.preventDefault();
      close(true);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!isInside(event.target)) close(false);
    };
    // Focus that goes into a frame, such as the player's, sends the page no focusin, only the window's blur. Another
    // app or tab sends that too, but leaves the active element where it was. A browser may change it only once the event
    // is over, so it is looked at one task later.
    let look: ReturnType<typeof setTimeout> | undefined;
    const onBlur = () => {
      clearTimeout(look);
      look = setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') close(false);
      });
    };
    const onResize = () => {
      if (window.innerWidth >= 860) close(false);
    };
    // The bar lies above the layer: a press on it, away from 選單, only closes the sheet, as one on the page does.
    const onBarPress = (event: Event) => {
      if (isInside(event.target)) return;
      // On pointerdown the focus stays where it is; on click no link is followed.
      event.preventDefault();
      if (event.type === 'click') close(true);
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    bar.addEventListener('pointerdown', onBarPress);
    bar.addEventListener('click', onBarPress);
    return () => {
      clearTimeout(look);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      bar.removeEventListener('pointerdown', onBarPress);
      bar.removeEventListener('click', onBarPress);
    };
  }, [open, close]);

  return (
    <>
      <header className="topbar" ref={barRef}>
        <div className="topbar-inner">
          <a className="wordmark" href={NAV_LINKS[0].href}>
            <span>
              <Sparkles size={16} />
            </span>
            {WORDMARK}
          </a>
          <nav className="nav" aria-label="工具">
            <NavAnchors />
          </nav>
          <div>
            <ThemeToggle />
            <PrismButton />
          </div>
          <button
            ref={menuRef}
            type="button"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="nav-sheet"
            onClick={() => (open ? close(true) : setOpen(true))}
          >
            <Menu size={18} />
            選單
          </button>
        </div>
      </header>
      {/* Under the sheet (z-index 25) and the bar (30), over the page. A click ends the tap, so nothing below gets one. */}
      {open && (
        <div className="fixed inset-0 z-[24]" aria-hidden="true" data-testid="nav-sheet-layer" onClick={() => close(true)} />
      )}
      <div className="sheet" id="nav-sheet" ref={sheetRef} hidden={!open} data-covers-page>
        {/* The bar's nav and this one are never both there: below 860 px studio-ui.css hides the bar's, from 860 px the sheet. */}
        {/* react-doctor-disable-next-line react-doctor/no-multiple-unlabeled-navigation-landmarks */}
        <nav aria-label="工具">
          <NavAnchors />
        </nav>
        <ThemeToggle />
        <PrismButton />
      </div>
    </>
  );
}
