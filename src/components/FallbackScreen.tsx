'use client';

import { useAppStore } from '@/store/useAppStore';

export default function FallbackScreen() {
  const systemError       = useAppStore((s) => s.systemError);
  const setSystemError    = useAppStore((s) => s.setSystemError);
  const setRecordingState = useAppStore((s) => s.setRecordingState);

  const handleRetry = () => {
    setSystemError(null);
    setRecordingState('warmingUp');
  };

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center"
      style={{ background: 'var(--bg)', zIndex: 50 }}
    >
      <div className="grain" aria-hidden="true" />
      <div className="relative z-10 flex flex-col items-center gap-6">
        <span className="mono text-xs tracking-widest" style={{ color: 'var(--dim)' }}>
          ● CAMERA ERROR
        </span>
        <p className="jp text-sm leading-relaxed" style={{ color: 'var(--fg)', fontWeight: 300, maxWidth: 280 }}>
          {systemError ?? 'カメラを初期化できませんでした。'}
        </p>
        <p className="mono text-[10px] leading-relaxed" style={{ color: 'var(--faint)' }}>
          設定 › サイト設定 › カメラ<br />
          でカメラへのアクセスを許可してください。
        </p>
        <button
          onClick={handleRetry}
          className="mono text-sm tracking-widest px-8 py-3"
          style={{ border: '1px solid var(--fg)', color: 'var(--fg)' }}
        >
          [ RETRY ]
        </button>
      </div>
    </div>
  );
}
