import { ICON_PATHS, SPARKLE_SVG, svgIcon, type IconName } from './theme';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function testIcons(): void {
  const svg = svgIcon('check', 30);
  assert(svg.startsWith('<svg') && svg.includes('width="30"') && svg.includes('height="30"'), 'svgIcon sizes the icon');
  assert(svg.includes('aria-hidden="true"'), 'svgIcon icons are decorative');
  assert(svg.includes('stroke="currentColor"'), 'svgIcon icons inherit the text colour');
  assert(svgIcon('not-an-icon' as unknown as IconName) === '', 'unknown icon names render nothing');
  assert(Object.keys(ICON_PATHS).length > 0 && 'check' in ICON_PATHS, 'ICON_PATHS carries the shared icon set');
  assert(SPARKLE_SVG.includes('viewBox="0 0 12 12"'), 'sparkle glyph is the 12-grid star');
  console.log('svgIcon / ICON_PATHS / SPARKLE_SVG render the shared icon set');
}

try {
  testIcons();
  console.log('theme.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
