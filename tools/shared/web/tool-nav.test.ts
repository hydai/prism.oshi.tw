import { DEFAULT_TOOL_ORIGINS, navLinks, toolOriginsFrom } from './tool-nav';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function sameJson(actual: unknown, expected: unknown): boolean {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

function testDefaults(): void {
  assert(
    sameJson(DEFAULT_TOOL_ORIGINS, {
      nova: 'https://nova.oshi.tw',
      crystal: 'https://crystal.oshi.tw',
      aurora: 'https://aurora.oshi.tw',
    }),
    'the default origins are the three production hosts',
  );
  assert(sameJson(toolOriginsFrom({}), DEFAULT_TOOL_ORIGINS), 'no override gives the defaults');
  console.log('toolOriginsFrom({}) is DEFAULT_TOOL_ORIGINS');
}

function testOverrides(): void {
  const local = toolOriginsFrom({ PUBLIC_NOVA_ORIGIN: 'http://localhost:18787/' });
  assert(local.nova === 'http://localhost:18787', 'an http origin is kept, without its trailing slash');
  assert(local.crystal === DEFAULT_TOOL_ORIGINS.crystal, 'a tool with no override keeps its default');
  assert(local.aurora === DEFAULT_TOOL_ORIGINS.aurora, 'a tool with no override keeps its default');

  assert(
    toolOriginsFrom({ PUBLIC_CRYSTAL_ORIGIN: 'https://x.test/a?b' }).crystal === 'https://x.test',
    'only the origin of an https URL is used',
  );
  for (const value of ['javascript:alert(1)', 'not a url', 'ftp://x.test', '']) {
    assert(
      toolOriginsFrom({ PUBLIC_AURORA_ORIGIN: value }).aurora === DEFAULT_TOOL_ORIGINS.aurora,
      `${JSON.stringify(value)} is refused for the default`,
    );
  }
  console.log('toolOriginsFrom keeps the origin of an http(s) override and refuses anything else');
}

function testNavFromCrystalQa(): void {
  const links = navLinks('crystal-qa', DEFAULT_TOOL_ORIGINS);
  assert(
    sameJson(
      links.map((link) => link.label),
      ['推薦 VTuber', '提交歌回', '提交狀態', '回報問題', 'Q&A', 'Aurora 編輯器'],
    ),
    'the six links in order',
  );
  assert(
    sameJson(
      links.map((link) => link.href),
      [
        'https://nova.oshi.tw/',
        'https://nova.oshi.tw/vod',
        'https://nova.oshi.tw/status',
        '/',
        '/qa',
        'https://aurora.oshi.tw/',
      ],
    ),
    "the current tool's links are bare paths, the others carry their origin",
  );
  assert(
    sameJson(
      links.filter((link) => link.current).map((link) => link.page),
      ['crystal-qa'],
    ),
    'only Q&A is current',
  );
  console.log('navLinks from Crystal Q&A: six links, Crystal paths bare, Q&A current');
}

function testNavFromAurora(): void {
  const links = navLinks('aurora', DEFAULT_TOOL_ORIGINS);
  const href = (label: string): string | undefined => links.find((link) => link.label === label)?.href;
  assert(href('Aurora 編輯器') === '/', "Aurora's own link is the bare path");
  assert(href('回報問題') === 'https://crystal.oshi.tw/', "Crystal's report form carries Crystal's origin");
  assert(href('推薦 VTuber') === 'https://nova.oshi.tw/', "Nova's form carries Nova's origin");
  assert(
    sameJson(
      links.filter((link) => link.current).map((link) => link.label),
      ['Aurora 編輯器'],
    ),
    'only Aurora is current',
  );
  console.log('navLinks from Aurora: Aurora bare, the other tools by origin');
}

try {
  testDefaults();
  testOverrides();
  testNavFromCrystalQa();
  testNavFromAurora();
  console.log('tool-nav.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
