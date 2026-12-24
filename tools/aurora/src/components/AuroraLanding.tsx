import { useEffect, useRef, useState, type ReactNode } from 'react';

interface LandingVideo {
  url: string;
  error: string;
  onUrlChange: (url: string) => void;
  /** Loads the address; false when it was refused. */
  onLoad: () => boolean;
}

/** The first screen: the address of the video, and under its card what is passed as children. */
export default function AuroraLanding({ video, children }: { video: LandingVideo; children?: ReactNode }) {
  const fieldRef = useRef<HTMLInputElement>(null);
  // How often an address was refused, as the message's key: a screen reader says the same words again only when they are
  // inserted anew.
  const [refusals, setRefusals] = useState(0);

  // An address that is there as the landing appears is the one of the video that was just left: it waits, selected, for
  // the next one to be typed or pasted over it. On a first visit the field is empty and gets no focus, which would open
  // a phone's keyboard.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field?.value) return;
    field.focus();
    field.select();
  }, []);

  // A refused address puts the focus in the field, each time, to be put right there.
  const load = () => {
    if (video.onLoad()) return;
    setRefusals((count) => count + 1);
    fieldRef.current?.focus();
  };

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Aurora</p>
          <h1>時間戳編輯器</h1>
          <p className="page-desc">社群時間戳工具 — 為歌枠直播建立結構化的時間戳列表</p>
        </div>
      </header>
      <div className="card max-w-2xl">
        <div className="field">
          <label htmlFor="aurora-vod-url">貼上 YouTube 歌枠網址</label>
          <div className="flex gap-2">
            <input
              ref={fieldRef}
              id="aurora-vod-url"
              className="input min-w-0 flex-1"
              placeholder="貼上 YouTube 歌枠網址..."
              value={video.url}
              onChange={(event) => video.onUrlChange(event.target.value)}
              onKeyDown={(event) => {
                // Not a held Enter, nor the one that ends an IME composition: Safari sends that one after the
                // composition, with isComposing false and keyCode 229.
                if (event.key !== 'Enter' || event.repeat) return;
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                load();
              }}
              aria-invalid={video.error ? true : undefined}
              aria-describedby={video.error ? 'aurora-vod-url-error' : undefined}
              data-testid="vod-url-input"
            />
            <button type="button" className="btn btn-primary shrink-0" onClick={load} data-testid="load-video-button">
              載入
            </button>
          </div>
          {video.error && (
            <p key={refusals} id="aurora-vod-url-error" className="field-error" role="alert" data-testid="url-error">
              {video.error}
            </p>
          )}
        </div>
      </div>
      {children}
    </>
  );
}
