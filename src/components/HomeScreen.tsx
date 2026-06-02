'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import {
  getAllAlbums, createAlbum, updateAlbumTitle,
  deleteAlbum, countVideosByAlbum, type Album,
} from '@/lib/db';
import { buildAlbumTitle } from '@/lib/utils';

const MAX_ALBUMS = 3;
const MAX_CLIPS  = 30;

// ── Dot indicator ──────────────────────────────────
function Dot({ on }: { on: boolean }) {
  return (
    <span className="inline-block rounded-full flex-shrink-0"
      style={{
        width: 7, height: 7,
        background: on ? 'currentColor' : 'transparent',
        border: '1px solid currentColor',
      }}
    />
  );
}

// ── Album modal ────────────────────────────────────
function AlbumModal({
  mode, initial, onSave, onCancel,
}: {
  mode: 'create' | 'edit';
  initial: string;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 60);
    return () => clearTimeout(t);
  }, []);
  const valid = value.trim().length > 0;
  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(2px)' }}
      onClick={onCancel}
    >
      <div
        className="w-full mx-4 p-6 relative z-10"
        style={{ background: 'var(--bg)', border: '1px solid var(--fg)', maxWidth: 320 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mono text-[10px] tracking-widest mb-4" style={{ color: 'var(--dim)' }}>
          {mode === 'create' ? '＋ NEW ALBUM' : '✎ RENAME ALBUM'}
        </div>
        <div className="relative flex items-center mb-6" style={{ borderBottom: '1px solid var(--hair-strong)' }}>
          <input
            ref={inputRef}
            className="jp w-full bg-transparent text-base pb-1 pr-4"
            style={{ color: 'var(--fg)', fontSize: 16 }}
            value={value}
            maxLength={40}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && valid) onSave(value.trim());
              if (e.key === 'Escape') onCancel();
            }}
            spellCheck={false}
          />
          <span className="absolute right-0 top-0 bottom-0 w-2 my-1"
            style={{ background: 'var(--fg)', animation: 'caretBlink 1.05s steps(1) infinite' }} />
        </div>
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            className="mono text-sm tracking-widest flex-1 h-12"
            style={{ border: '1px solid var(--hair-strong)', color: 'var(--fg)' }}
          >
            [ CANCEL ]
          </button>
          <button
            onClick={() => valid && onSave(value.trim())}
            disabled={!valid}
            className="mono text-sm tracking-widest flex-1 h-12 disabled:opacity-40"
            style={{ background: valid ? 'var(--fg)' : undefined, color: valid ? 'var(--bg)' : 'var(--fg)', border: '1px solid var(--fg)' }}
          >
            [ SAVE ]
          </button>
        </div>
      </div>
    </div>
  );
}

// ── PWA install banner ─────────────────────────────
function InstallBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      className="absolute bottom-6 left-4 right-4 z-30 flex items-center gap-3 px-4 py-3"
      style={{ border: '1px solid var(--hair-strong)', animation: 'bannerIn 0.4s ease 0.3s both' }}
    >
      <span className="mono text-sm">⊕</span>
      <span className="jp text-sm flex-1" style={{ fontWeight: 300 }}>ホーム画面に追加して開始</span>
      <svg width="13" height="16" viewBox="0 0 13 16" fill="none" className="opacity-60">
        <path d="M6.5 1.2v9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
        <path d="M3.4 4.1 6.5 1l3.1 3.1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M2.2 7.2H1v7.6h11V7.2h-1.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      <button onClick={onDismiss} className="mono text-sm ml-1" style={{ color: 'var(--dim)' }}>✕</button>
    </div>
  );
}

// ── Toast ──────────────────────────────────────────
function Toast({ text }: { text: string }) {
  return (
    <div className="absolute bottom-24 left-0 right-0 flex justify-center pointer-events-none z-50">
      <div className="mono text-xs px-4 py-2 tracking-wider"
        style={{ background: 'var(--fg)', color: 'var(--bg)', animation: 'flashIn 0.2s ease' }}>
        {text}
      </div>
    </div>
  );
}

// ── View toggle ────────────────────────────────────
function ViewToggle({ view, onChange }: { view: 'list' | 'gallery'; onChange: (v: 'list' | 'gallery') => void }) {
  return (
    <div className="flex">
      {(['list', 'gallery'] as const).map((v) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className="flex items-center justify-center"
          style={{
            width: 28, height: 21,
            border: '1px solid var(--hair-strong)',
            background: view === v ? 'var(--fg)' : 'transparent',
            color:      view === v ? 'var(--bg)' : 'var(--fg)',
          }}
          aria-label={`${v} view`}
        >
          {v === 'list' ? (
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <rect x="0.5" y="1"   width="12" height="1.8" fill="currentColor"/>
              <rect x="0.5" y="5.6" width="12" height="1.8" fill="currentColor"/>
              <rect x="0.5" y="10.2" width="12" height="1.8" fill="currentColor"/>
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <rect x="0.5" y="0.5" width="5" height="5" fill="currentColor"/>
              <rect x="7.5" y="0.5" width="5" height="5" fill="currentColor"/>
              <rect x="0.5" y="7.5" width="5" height="5" fill="currentColor"/>
              <rect x="7.5" y="7.5" width="5" height="5" fill="currentColor"/>
            </svg>
          )}
        </button>
      ))}
    </div>
  );
}

// ── Main ───────────────────────────────────────────
export default function HomeScreen() {
  const setScreen       = useAppStore((s) => s.setScreen);
  const activeAlbumId   = useAppStore((s) => s.activeAlbumId);
  const setActiveAlbum  = useAppStore((s) => s.setActiveAlbum);

  const [albums,  setAlbums]  = useState<(Album & { count: number })[]>([]);
  const [modal,   setModal]   = useState<{ mode: 'create' | 'edit'; id?: string; initial: string } | null>(null);
  const [view,    setView]    = useState<'list' | 'gallery'>('list');
  const [toast,   setToast]   = useState<string | null>(null);
  const [banner,  setBanner]  = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const atCap = albums.length >= MAX_ALBUMS;

  const fireToast = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current ?? undefined);
    toastTimer.current = setTimeout(() => setToast(null), 1400);
  }, []);

  // IndexedDB からアルバム一覧を取得
  const loadAlbums = useCallback(async () => {
    const list = await getAllAlbums();
    const withCount = await Promise.all(
      list.map(async (a) => ({ ...a, count: await countVideosByAlbum(a.id) })),
    );
    setAlbums(withCount);
  }, []);

  useEffect(() => { loadAlbums(); }, [loadAlbums]);

  // PWA インストール誘導（iOS 非スタンドアロン初回のみ）
  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const dismissed = sessionStorage.getItem('pwa-banner-dismissed');
    if (!isStandalone && !dismissed) setBanner(true);
  }, []);

  const handleSave = async (title: string) => {
    if (!modal) return;
    if (modal.mode === 'create') {
      const album = await createAlbum(title);
      setActiveAlbum(album.id);
    } else if (modal.id) {
      await updateAlbumTitle(modal.id, title);
    }
    setModal(null);
    loadAlbums();
  };

  const handleDelete = async (id: string) => {
    await deleteAlbum(id);
    if (activeAlbumId === id) setActiveAlbum(null);
    loadAlbums();
  };

  const openCreate = () => {
    if (atCap) { fireToast('● アルバム上限 3 本に到達'); return; }
    setModal({ mode: 'create', initial: buildAlbumTitle(albums.map((a) => a.title)) });
  };

  // アルバム行
  const AlbumRow = ({ album }: { album: Album & { count: number } }) => {
    const isActive = album.id === activeAlbumId;
    const isFull   = album.count >= MAX_CLIPS;
    return (
      <div
        role="button"
        className="flex items-center gap-3 px-4 h-[50px] cursor-pointer transition-colors"
        style={{
          background: isActive ? 'var(--fg)' : 'transparent',
          color:      isActive ? 'var(--bg)' : 'var(--fg)',
          borderBottom: '1px solid var(--hair)',
        }}
        onClick={() => setActiveAlbum(album.id)}
      >
        <Dot on={isActive} />
        <span className="jp flex-1 truncate" style={{ fontSize: 14.5 }}>{album.title}</span>
        {isFull && (
          <span className="mono text-[9px] px-1 py-px opacity-70"
            style={{ border: '1px solid currentColor' }}>
            FULL
          </span>
        )}
        <span className="mono text-xs" style={{ color: isActive ? 'rgba(0,0,0,0.5)' : 'var(--dim)' }}>
          {String(album.count).padStart(2, '0')} / {MAX_CLIPS}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); setModal({ mode: 'edit', id: album.id, initial: album.title }); }}
          className="text-sm ml-1 opacity-50 hover:opacity-100"
          aria-label="rename"
        >✎</button>
      </div>
    );
  };

  // アルバムタイル（ギャラリービュー）
  const AlbumTile = ({ album }: { album: Album & { count: number } }) => {
    const isActive = album.id === activeAlbumId;
    const isFull   = album.count >= MAX_CLIPS;
    return (
      <div
        role="button"
        className="cursor-pointer"
        style={{ border: `1px solid ${isActive ? 'var(--fg)' : 'var(--hair)'}` }}
        onClick={() => setActiveAlbum(album.id)}
      >
        <div className="relative flex items-center justify-center" style={{ aspectRatio: '3/4' }}>
          {/* diagonal stripe bg */}
          <div className="absolute inset-0 opacity-10"
            style={{ background: 'repeating-linear-gradient(45deg, #fff 0, #fff 1px, transparent 0, transparent 50%)', backgroundSize: '8px 8px' }} />
          {isActive && (
            <span className="absolute top-2 left-2 mono text-[9px] flex items-center gap-1">
              <Dot on /> REC
            </span>
          )}
          {isFull && (
            <span className="absolute top-2 right-2 mono text-[9px]" style={{ color: 'var(--dim)' }}>FULL</span>
          )}
          <span className="mono font-bold" style={{ fontSize: 32, color: 'var(--fg)' }}>
            {String(album.count).padStart(2, '0')}
          </span>
          <span className="absolute bottom-2 mono text-[8.5px]" style={{ color: 'var(--dim)' }}>
            / {MAX_CLIPS} CLIPS
          </span>
        </div>
        <div className="flex items-center justify-between px-2 py-1">
          <span className="jp truncate" style={{ fontSize: 11.5, color: 'var(--fg)' }}>{album.title}</span>
          <button
            onClick={(e) => { e.stopPropagation(); setModal({ mode: 'edit', id: album.id, initial: album.title }); }}
            className="text-xs opacity-50 hover:opacity-100 ml-1"
          >✎</button>
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex flex-col w-full h-full overflow-hidden" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>
      <div className="grain" aria-hidden="true" />

      <div className="relative z-10 flex flex-col h-full overflow-y-auto px-4 pb-32">
        {/* Meta row */}
        <div className="flex items-center justify-between pt-4 pb-2">
          <span className="mono text-[10px] tracking-widest" style={{ color: 'var(--dim)' }}>FREE · PWA</span>
          <span className="mono text-[10px]" style={{ color: 'var(--dim)' }}>IDB</span>
        </div>

        {/* Wordmark */}
        <header className="flex flex-col items-center py-6">
          <h1 className="text-[54px] font-bold tracking-[0.26em]"
            style={{ fontFamily: 'Tinos, Times New Roman, serif' }}>
            TERCET
          </h1>
          <div className="my-2" style={{ width: 46, height: 1, background: 'var(--hair-strong)' }} />
          <p className="mono text-[10px] tracking-[0.32em]" style={{ color: 'var(--dim)' }}>
            3&#8201;SEC&#8201;VLOG · 映像短歌
          </p>
        </header>

        {/* Albums section */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="mono text-[10.5px] tracking-[0.24em]">ALBUMS</span>
              <span className="mono text-[10.5px]" style={{ color: atCap ? 'var(--fg)' : 'var(--dim)' }}>
                {albums.length} / {MAX_ALBUMS}
              </span>
            </div>
            <ViewToggle view={view} onChange={setView} />
          </div>

          {view === 'list' ? (
            <div style={{ border: '1px solid var(--hair)' }}>
              {/* New album row */}
              <button
                className="flex items-center gap-3 px-4 w-full h-[50px]"
                style={{ borderBottom: '1px solid var(--hair)', color: atCap ? 'var(--faint)' : 'var(--dim)' }}
                onClick={openCreate}
              >
                <span className="mono text-base">{atCap ? '✕' : '＋'}</span>
                <span className="jp text-sm">
                  {atCap ? 'アルバム上限（3本）に達しました' : '新規アルバム作成'}
                </span>
              </button>
              {albums.map((a) => <AlbumRow key={a.id} album={a} />)}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {/* New tile */}
              <button
                className="cursor-pointer"
                style={{ border: `1px solid var(--hair)`, opacity: atCap ? 0.4 : 1 }}
                onClick={openCreate}
              >
                <div className="relative flex items-center justify-center" style={{ aspectRatio: '3/4' }}>
                  <div className="absolute inset-0 opacity-10"
                    style={{ background: 'repeating-linear-gradient(45deg, #fff 0, #fff 1px, transparent 0, transparent 50%)', backgroundSize: '8px 8px' }} />
                  <span className="mono text-3xl" style={{ color: 'var(--dim)' }}>{atCap ? '✕' : '＋'}</span>
                </div>
                <div className="px-2 py-1">
                  <span className="jp" style={{ fontSize: 11.5, color: 'var(--dim)' }}>
                    {atCap ? '上限に達しました' : '新規アルバム作成'}
                  </span>
                </div>
              </button>
              {albums.map((a) => <AlbumTile key={a.id} album={a} />)}
            </div>
          )}
        </section>

        <div className="flex-1 min-h-6" />

        {/* CTA buttons */}
        <nav className="flex flex-col gap-3 pb-4">
          <button
            className="mono text-lg tracking-[0.22em] h-14 flex items-center justify-center gap-3"
            style={{ background: 'var(--fg)', color: 'var(--bg)' }}
            onClick={() => setScreen('camera')}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: 'var(--bg)' }} />
            SHOOT
          </button>
          <button
            className="mono text-lg tracking-[0.22em] h-14 flex items-center justify-center"
            style={{ border: '1px solid var(--hair-strong)', color: 'var(--fg)' }}
            onClick={() => { if (activeAlbumId) setScreen('gallery'); else fireToast('アルバムを選択してください'); }}
          >
            ALBUMS
          </button>
        </nav>

        {/* Footer */}
        <footer className="mono text-[9px] tracking-[0.22em] text-center pb-2" style={{ color: 'var(--faint)' }}>
          IndexedDB · MVP&#8201;0.1 · concat-only
        </footer>
      </div>

      {toast  && <Toast text={toast} />}
      {banner && <InstallBanner onDismiss={() => { setBanner(false); sessionStorage.setItem('pwa-banner-dismissed', '1'); }} />}
      {modal  && (
        <AlbumModal
          mode={modal.mode}
          initial={modal.initial}
          onSave={handleSave}
          onCancel={() => setModal(null)}
        />
      )}
    </div>
  );
}
