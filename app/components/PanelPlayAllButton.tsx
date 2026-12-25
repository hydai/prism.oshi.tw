'use client';

import { Play } from 'lucide-react';

export default function PanelPlayAllButton({ onClick, testId }: { onClick: () => void; testId: string }) {
  return (
    <button
      onClick={onClick}
      className="w-full py-3 bg-linear-to-r/srgb from-accent-pink to-accent-blue hover:from-accent-pink-dark hover:to-accent-blue text-white rounded-lg font-medium flex items-center justify-center gap-2"
      data-testid={testId}
    >
      <Play className="w-5 h-5 fill-current" />
      播放全部
    </button>
  );
}
