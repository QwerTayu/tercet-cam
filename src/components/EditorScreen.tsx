'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getVideosByAlbum, getAllAlbums, type Video } from '@/lib/db';
import { concatVideos } from '@/lib/ffmpeg';

const CLIP_MS = 3000;

type Phase = 'idle' | 'processing' | 'ready';

// ── Timeline thumbnail ─────────────────────────────
function ThumbCell({
  video, index, active, onClick,
}: {
  video: Video; index: number; active: boolean; onClick: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(video.thumbnailBlob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [video.thumbnailBlob]);

  return (
    <button
      onClick={onClick}
      className="relative flex-shrink-0 overflow-hidden"
      style={{
        width: 46, height: 61,
        border: `1px solid ${active ? 'var(--fg)' : 'var(--hair)'}`,
      }}
      aria-label={`clip ${index + 1}`}
    >
      {url && <img src={url} alt="" className="absolute inset-0 w-full h-full object-cover" />}
      <span className="absolute bottom-1 left-0 right-0 text-center mono text-[8px]"
        style={{ color: 'var(--fg)', textShadow: '0 0 4px #000' }}>
        {String(index + 1).padStart(2, '0')}
      </span>
    </button>
  );
}

// ── Main ───────────────────────────────────────────
export default function EditorScreen() {
  const setScreen     = useAppStore((s) => s.setScreen);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);

  const [videos,     setVideos]     = useState<Video[]>([]);
  const [albumTitle, setAlbumTitle] = useState('');
  const [current,   setCurrent]    = useState(0);
  const [playing,   setPlaying]    = useState(false);
  const [clipProg,  setClipProg]   = useState(0);
  const [phase,     setPhase]      = useState<Phase>('idle');
  const [pct,       setPct]        = useState(0);
  const [procMsg,   setProcMsg]    = useState('');
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [toast,     setToast]      = useState<string | null>(null);

  const playTimer  = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef   = useRef(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const fireToast = useCallback((t: string) => {
    setToast(t);
    clearTimeout(toastTimer.current ?? undefined);
    toastTimer.current = setTimeout(() => setToast(null), 1800);
  }, []);

  useEffect(() => {
    if (!activeAlbumId) return;
    getVideosByAlbum(activeAlbumId).then(setVideos);
    getAllAlbums().then((list) => {
      const a = list.find((x) => x.id === activeAlbumId);
      if (a) setAlbumTitle(a.title);
    });
  }, [activeAlbumId]);

  // サムネイルプレビュー（現在のクリップ）
  useEffect(() => {
    const v = videos[current];
    if (!v) return;
    const url = URL.createObjectURL(v.thumbnailBlob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [videos, current]);

  // プレイバック
  useEffect(() => {
    if (!playing) {
      if (playTimer.current) clearInterval(playTimer.current);
      setClipProg(0);
      return;
    }
    const start = Date.now();
    let localCurrent = current;
    playTimer.current = setInterval(() => {
      const elapsed = Date.now() - start;
      setClipProg((elapsed % CLIP_MS) / CLIP_MS);
    }, 50);
    const clipAdv = setInterval(() => {
      localCurrent += 1;
      if (localCurrent >= videos.length) {
        setPlaying(false); setClipProg(0); setCurrent(0);
      } else {
        setCurrent(localCurrent);
        setClipProg(0);
      }
    }, CLIP_MS);
    return () => {
      if (playTimer.current) clearInterval(playTimer.current);
      clearInterval(clipAdv);
    };
  }, [playing, videos.length]);

  const seek = (i: number) => { setPlaying(false); setCurrent(i); setClipProg(0); };

  // 書き出し
  const handleGenerate = async () => {
    if (videos.length === 0) return;
    setPhase('processing');
    setPct(0);
    setProcMsg('● LOADING WORKER…');
    abortRef.current = false;

    try {
      const result = await concatVideos(videos, (ratio) => {
        if (abortRef.current) return;
        const p = Math.round(ratio * 100);
        setPct(p);
        if (p < 80) {
          const clipIdx = Math.ceil((p / 80) * videos.length);
          setProcMsg(`● READING CLIP ${String(Math.min(clipIdx, videos.length)).padStart(2, '0')} / ${String(videos.length).padStart(2, '0')}`);
        } else if (p < 95) {
          setProcMsg('● CONCAT → MP4…');
        } else {
          setProcMsg('● FINALIZING…');
        }
      });
      if (!abortRef.current) {
        setOutputBlob(result.blob);
        setPhase('ready');
      }
    } catch (err) {
      if (!abortRef.current) {
        setProcMsg('● ERROR');
        fireToast('書き出しに失敗しました');
        setPhase('idle');
      }
    }
  };

  const handleCancel = () => {
    abortRef.current = true;
    setPhase('idle');
    setPct(0);
    setProcMsg('');
  };

  const handleDownload = () => {
    if (!outputBlob) return;
    const url = URL.createObjectURL(outputBlob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `TERCET_vlog_${dateStr}.mp4`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    fireToast('● MP4 をダウンロード中…');
  };

  const handleShare = async () => {
    if (!outputBlob) return;
    if (navigator.share && navigator.canShare) {
      const file = new File([outputBlob], `TERCET_vlog.mp4`, { type: outputBlob.type });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'TERCET Vlog', text: `${albumTitle} · ${videos.length}クリップ` });
          return;
        } catch { /* user cancelled */ }
      }
    }
    fireToast('● iOS/Android で共有できます');
  };

  const clip        = videos[current];
  const totalSec    = videos.length * 3;
  const totalTimeStr = `${totalSec}.0s`;

  return (
    <div className="relative flex flex-col w-full h-full" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>
      <div className="grain" aria-hidden="true" />

      {/* Top bar */}
      <div className="relative z-10 flex items-center px-4 h-12 gap-3 flex-shrink-0"
        style={{ borderBottom: '1px solid var(--hair)' }}>
        <button className="mono text-lg" onClick={() => setScreen('gallery')} aria-label="back">←</button>
        <div className="flex flex-col flex-1 min-w-0">
          <span className="mono text-[10px] tracking-widest" style={{ color: 'var(--dim)' }}>EDITOR</span>
          <span className="jp truncate" style={{ fontSize: 13 }}>{albumTitle}</span>
        </div>
        <span className="mono text-[10px]" style={{ color: 'var(--dim)' }}>
          {videos.length} CLIPS · {totalTimeStr}
        </span>
      </div>

      {/* Preview */}
      <div className="relative z-10 flex flex-col items-center px-4 pt-4 flex-shrink-0">
        <div className="relative overflow-hidden w-full" style={{ maxWidth: 240, aspectRatio: '3/4', maxHeight: 340 }}>
          {previewUrl
            ? <img src={previewUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
            : <div className="absolute inset-0" style={{ background: '#111' }} />
          }
          {/* Vignette */}
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.4) 0%, transparent 40%, transparent 60%, rgba(0,0,0,0.6) 100%)' }} />
          {/* HUD */}
          {clip && (
            <div className="absolute top-2 left-2 right-2 flex justify-between mono text-[10px] text-white">
              <span>{String(current + 1).padStart(2, '0')} / {videos.length}</span>
              <span>{new Date(clip.createdAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
          )}
          {/* Clip progress bar */}
          {playing && (
            <div className="absolute bottom-0 left-0 right-0 h-px" style={{ background: 'var(--hair)' }}>
              <div className="h-full" style={{ width: `${clipProg * 100}%`, background: 'var(--fg)', transition: 'width 0.05s linear' }} />
            </div>
          )}
          {!playing && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="mono text-2xl" style={{ color: 'rgba(255,255,255,0.7)' }}>▶</span>
            </div>
          )}
        </div>

        {/* Transport */}
        <div className="flex items-center gap-4 mt-3 mono text-sm">
          <button onClick={() => seek(Math.max(0, current - 1))} aria-label="prev">◁</button>
          <button
            onClick={() => setPlaying((p) => !p)}
            className="w-8 h-8 flex items-center justify-center"
            style={{ border: '1px solid var(--hair-strong)' }}
            aria-label="play/pause"
          >
            {playing ? '■' : '▶'}
          </button>
          <button onClick={() => seek(Math.min(videos.length - 1, current + 1))} aria-label="next">▷</button>
          <span className="text-[10px] ml-2" style={{ color: 'var(--dim)' }}>
            {String(current * 3).padStart(2, '0')}s / {totalTimeStr}
          </span>
        </div>
      </div>

      {/* Timeline strip */}
      <div className="relative z-10 px-4 pt-3 flex-shrink-0">
        <div className="flex gap-1.5 overflow-x-auto pb-2" style={{ scrollbarWidth: 'none' }}>
          {videos.map((v, i) => (
            <ThumbCell key={v.id} video={v} index={i} active={i === current} onClick={() => seek(i)} />
          ))}
        </div>
      </div>

      <div className="flex-1" />

      {/* Footer: idle */}
      {phase === 'idle' && (
        <div className="relative z-10 px-4 pb-6 flex flex-col gap-3">
          <p className="mono text-[10px] tracking-widest text-center" style={{ color: 'var(--faint)' }}>
            concat only · no re-encode · ffmpeg.wasm
          </p>
          <button
            className="w-full mono text-sm tracking-widest h-12"
            style={{ border: '1px solid var(--fg)', color: 'var(--fg)' }}
            onClick={handleGenerate}
            disabled={videos.length === 0}
          >
            [ GENERATE VLOG ]
          </button>
        </div>
      )}

      {/* Footer: ready */}
      {phase === 'ready' && (
        <div className="relative z-10 px-4 pb-6 flex flex-col gap-3"
          style={{ animation: 'flashIn 0.3s ease' }}>
          <div className="flex flex-col items-center gap-1 py-3"
            style={{ border: '1px solid var(--hair)' }}>
            <span className="mono text-xl">✓</span>
            <span className="mono text-sm tracking-widest">VLOG READY</span>
            <span className="mono text-[9.5px]" style={{ color: 'var(--faint)' }}>
              {totalTimeStr} · 1080p · 4:3
            </span>
          </div>
          <div className="flex gap-3">
            <button
              className="flex-1 mono text-sm tracking-widest h-12"
              style={{ background: 'var(--fg)', color: 'var(--bg)' }}
              onClick={handleDownload}
            >
              ↓ DOWNLOAD
            </button>
            <button
              className="flex-1 mono text-sm tracking-widest h-12"
              style={{ border: '1px solid var(--hair-strong)', color: 'var(--fg)' }}
              onClick={handleShare}
            >
              ↑ SHARE
            </button>
          </div>
          <button
            className="mono text-xs tracking-widest h-10"
            style={{ color: 'var(--dim)' }}
            onClick={() => setPhase('idle')}
          >
            [ 再生成 ]
          </button>
        </div>
      )}

      {/* Processing overlay */}
      {phase === 'processing' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 px-8"
          style={{ background: 'rgba(0,0,0,0.85)' }}>
          <p className="mono text-sm tracking-widest text-center" style={{ color: 'var(--fg)' }}>
            {procMsg || '● PREPARING…'}
          </p>
          <div className="w-full h-px" style={{ background: 'var(--hair)' }}>
            <div className="h-full transition-all duration-300"
              style={{ width: `${pct}%`, background: 'var(--fg)' }} />
          </div>
          <span className="mono text-xs" style={{ color: 'var(--dim)' }}>{pct} %</span>
          <button
            className="mono text-sm tracking-widest px-6 py-2 mt-2"
            style={{ border: '1px solid var(--hair-strong)', color: 'var(--fg)' }}
            onClick={handleCancel}
          >
            [ CANCEL ]
          </button>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="absolute bottom-20 left-0 right-0 flex justify-center pointer-events-none z-50">
          <div className="mono text-xs px-4 py-2"
            style={{ background: 'var(--fg)', color: 'var(--bg)' }}>{toast}</div>
        </div>
      )}
    </div>
  );
}
