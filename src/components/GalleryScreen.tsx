'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getVideosByAlbum, getAllAlbums, type Video } from '@/lib/db';
import { downloadAlbumZip } from '@/lib/utils';

const MAX_CLIPS = 30;

// ── Lazy reveal cell ───────────────────────────────
function GalleryCell({
  video, index, onTap,
}: {
  video: Video;
  index: number;
  onTap: (v: Video) => void;
}) {
  const ref       = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight) { setVisible(true); return; }
    const io = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } },
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const url = URL.createObjectURL(video.thumbnailBlob);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [visible, video.thumbnailBlob]);

  const ts = new Date(video.createdAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

  return (
    <div
      ref={ref}
      role="button"
      className="relative overflow-hidden cursor-pointer"
      style={{
        aspectRatio: '3 / 4',
        border: '1px solid var(--hair)',
        opacity: visible ? 1 : 0,
        transition: `opacity 0.3s ease ${(index % 3) * 0.06}s`,
      }}
      onClick={() => onTap(video)}
    >
      {thumbUrl
        ? <img src={thumbUrl} alt={`clip ${index + 1}`} className="absolute inset-0 w-full h-full object-cover" />
        : <div className="absolute inset-0 opacity-5"
            style={{ background: 'repeating-linear-gradient(45deg, #fff 0, #fff 1px, transparent 0, transparent 50%)', backgroundSize: '8px 8px' }} />
      }
      <div className="absolute bottom-0 left-0 right-0 flex justify-between items-center px-2 py-1"
        style={{ background: 'rgba(0,0,0,0.55)' }}>
        <span className="mono text-[9px] text-white">{String(index + 1).padStart(2, '0')}</span>
        <span className="mono text-[9px]" style={{ color: 'var(--dim)' }}>3.0s</span>
      </div>
    </div>
  );
}

// ── Lightbox ───────────────────────────────────────
function Lightbox({ video, total, index, onClose }: { video: Video; total: number; index: number; onClose: () => void }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(video.thumbnailBlob);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [video.thumbnailBlob]);

  const ts = new Date(video.createdAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.88)' }}
      onClick={onClose}
    >
      <button
        className="absolute top-4 right-4 flex items-center justify-center mono text-sm"
        style={{ width: 34, height: 34, border: '1px solid var(--hair-strong)' }}
        onClick={onClose}
        aria-label="close"
      >✕</button>
      <div
        className="overflow-hidden"
        style={{ width: 260, aspectRatio: '3/4', maxHeight: '60vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {thumbUrl
          ? <img src={thumbUrl} alt="" className="w-full h-full object-cover" />
          : <div className="w-full h-full" style={{ background: '#333' }} />
        }
      </div>
      <div className="flex flex-col items-center gap-1 mt-4 mono" onClick={(e) => e.stopPropagation()}>
        <span className="text-[13px]">{String(index + 1).padStart(2, '0')} / {total}</span>
        <span className="text-[10px]" style={{ color: 'var(--dim)' }}>{ts}</span>
        <span className="text-[9.5px]" style={{ color: 'var(--faint)' }}>3.0s · 1080p · 4:3</span>
      </div>
    </div>
  );
}

// ── Main ───────────────────────────────────────────
export default function GalleryScreen() {
  const setScreen      = useAppStore((s) => s.setScreen);
  const activeAlbumId  = useAppStore((s) => s.activeAlbumId);

  const [videos,    setVideos]    = useState<Video[]>([]);
  const [albumTitle, setAlbumTitle] = useState('');
  const [selected,  setSelected]  = useState<Video | null>(null);
  const [toast,     setToast]     = useState<string | null>(null);
  const [zipping,   setZipping]   = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fireToast = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current ?? undefined);
    toastTimer.current = setTimeout(() => setToast(null), 1600);
  }, []);

  useEffect(() => {
    if (!activeAlbumId) return;
    getVideosByAlbum(activeAlbumId).then(setVideos);
    getAllAlbums().then((list) => {
      const album = list.find((a) => a.id === activeAlbumId);
      if (album) setAlbumTitle(album.title);
    });
  }, [activeAlbumId]);

  // アンマウント時に全 Blob URL を解放（メモリリーク防止）
  // 各 GalleryCell が自前で cleanup しているのでここでは不要

  const handleZip = async () => {
    if (videos.length === 0 || zipping) return;
    setZipping(true);
    fireToast('● ZIP を生成中…');
    try {
      await downloadAlbumZip(videos, albumTitle);
    } catch {
      fireToast('● ZIP 生成に失敗しました');
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="relative flex flex-col w-full h-full" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>
      <div className="grain" aria-hidden="true" />

      {/* Top bar */}
      <div className="relative z-10 flex items-center px-4 h-12 flex-shrink-0 gap-3"
        style={{ borderBottom: '1px solid var(--hair)' }}>
        <button
          className="mono text-lg"
          onClick={() => setScreen('home')}
          aria-label="back"
        >←</button>
        <div className="flex flex-col flex-1 min-w-0">
          <span className="jp truncate" style={{ fontSize: 14.5 }}>{albumTitle}</span>
          <span className="mono text-[10px]" style={{ color: 'var(--dim)' }}>
            {videos.length} / {MAX_CLIPS} CLIPS
          </span>
        </div>
        <button
          className="mono text-[11px] tracking-widest px-3 py-1 flex-shrink-0"
          style={{ border: '1px solid var(--hair-strong)', opacity: zipping ? 0.5 : 1 }}
          onClick={handleZip}
          disabled={zipping}
          aria-label="download zip"
        >
          ↓ ZIP
        </button>
      </div>

      {/* Grid */}
      <div className="relative z-10 flex-1 overflow-y-auto px-3 py-3">
        {videos.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-2">
            <span className="mono text-xs" style={{ color: 'var(--dim)' }}>● NO CLIPS</span>
            <span className="jp text-sm" style={{ color: 'var(--faint)', fontWeight: 300 }}>
              撮影してクリップを追加してください
            </span>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {videos.map((v, i) => (
              <GalleryCell key={v.id} video={v} index={i} onTap={setSelected} />
            ))}
          </div>
        )}
      </div>

      {/* Footer CTA */}
      <div className="relative z-10 flex-shrink-0 px-4 py-4" style={{ borderTop: '1px solid var(--hair)' }}>
        <button
          className="w-full mono text-sm tracking-widest h-12 flex items-center justify-center"
          style={{ border: '1px solid var(--fg)', color: 'var(--fg)' }}
          onClick={() => setScreen('editor')}
          disabled={videos.length === 0}
        >
          [ このアルバムをVlogにする ]
        </button>
      </div>

      {/* Lightbox */}
      {selected && (
        <Lightbox
          video={selected}
          total={videos.length}
          index={videos.findIndex((v) => v.id === selected.id)}
          onClose={() => setSelected(null)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="absolute bottom-20 left-0 right-0 flex justify-center pointer-events-none z-50">
          <div className="mono text-xs px-4 py-2"
            style={{ background: 'var(--fg)', color: 'var(--bg)' }}>
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
