import { FOOTER_TAGLINE, PRISM_URL, navLinks, type ToolPage } from '../../../shared/web/tool-nav';
import { AURORA_TOOL_ORIGINS } from '../lib/origins';

const NAV_LINKS = navLinks('aurora', AURORA_TOOL_ORIGINS);
const hrefOf = (page: ToolPage) => NAV_LINKS.find((link) => link.page === page)?.href;

export default function AuroraFooter() {
  return (
    <footer className="footer">
      <p>{FOOTER_TAGLINE}</p>
      <div>
        <a href={PRISM_URL} target="_blank" rel="noopener">
          前往 Prism
        </a>
        <a href={hrefOf('crystal-report')}>回報問題</a>
        <a href={hrefOf('crystal-qa')}>Q&A</a>
      </div>
    </footer>
  );
}
