import Kbd from './Kbd';

// The other four keys, t, s, m and e, stand on the console's buttons.
const HINTS = [
  { keys: ['Space'], text: '播放／暫停' },
  { keys: ['←', '→'], text: '5 秒' },
  { keys: ['n'], text: '下一首' },
  { keys: ['p'], text: '上一首' },
  { keys: ['a'], text: '新增歌曲' },
  { keys: ['f'], text: '查歌曲時長' },
];

/** The keys of the workbench, always in view. Not on a phone, which has no keys to press. */
export default function ShortcutHints() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-fg-muted max-sm:hidden" data-testid="shortcut-hints">
      {HINTS.map(({ keys, text }) => (
        <span key={text}>
          {keys.map((key) => <span key={key}><Kbd>{key}</Kbd> </span>)}
          {text}
        </span>
      ))}
      {/* A press on the video leaves the keys with YouTube's player, and the page cannot hear them there. */}
      <span>打字時不會生效。點過影片後，要先點一下頁面空白處。</span>
    </div>
  );
}
