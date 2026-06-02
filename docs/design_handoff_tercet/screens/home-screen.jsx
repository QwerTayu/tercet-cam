// home-screen.jsx — TERCET Home Screen
// Monotone "instant-collection device" UI. Pure black ground, pure white chrome.
// Color lives only inside the 4:3 video; the shell stays strictly B/W.

const { useState, useRef, useEffect, useCallback } = React;

// ── helpers ──────────────────────────────────────────────
function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
}

// auto name with -2 / -3 conflict suffixes (spec 3.2 / 4.3)
function genAlbumName(albums) {
  const base = `アルバム(${todayStr()})`;
  const titles = new Set(albums.map((a) => a.title));
  if (!titles.has(base)) return base;
  let n = 2;
  while (titles.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

const MAX_ALBUMS = 3;
const MAX_CLIPS = 30;

// ── seed data ────────────────────────────────────────────
let _uid = 100;
const uid = () => `a${_uid++}`;

const SEED = [
  { id: uid(), title: `アルバム(${todayStr()})`, count: 8 },
  { id: uid(), title: '鎌倉 5月', count: 30 },
];

// ── small atoms ──────────────────────────────────────────
function Dot({ on }) {
  return (
    <span
      className={'rec-dot' + (on ? ' rec-dot--on' : '')}
      aria-hidden="true"
    />
  );
}

// ── album row ────────────────────────────────────────────
function AlbumRow({ album, active, onSelect, onEdit }) {
  const full = album.count >= MAX_CLIPS;
  return (
    <div
      className={'album-row' + (active ? ' album-row--active' : '')}
      onClick={() => onSelect(album.id)}
      role="button"
    >
      <Dot on={active} />
      <div className="album-row__title jp">{album.title}</div>
      {full && <span className="album-row__full mono">FULL</span>}
      <span className="album-row__count mono">
        {String(album.count).padStart(2, '0')} / {MAX_CLIPS}
      </span>
      <button
        className="album-row__edit"
        aria-label="rename album"
        onClick={(e) => {
          e.stopPropagation();
          onEdit(album);
        }}
      >
        ✎
      </button>
    </div>
  );
}

// ── modal (new / edit) ───────────────────────────────────
function AlbumModal({ mode, initial, onSave, onCancel }) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }, 60);
    return () => clearTimeout(t);
  }, []);

  const valid = value.trim().length > 0;

  return (
    <div className="modal-scrim" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__label mono">
          {mode === 'create' ? '＋ NEW ALBUM' : '✎ RENAME ALBUM'}
        </div>
        <div className="modal__field">
          <input
            ref={inputRef}
            className="modal__input jp"
            value={value}
            maxLength={40}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && valid) onSave(value.trim());
              if (e.key === 'Escape') onCancel();
            }}
            spellCheck={false}
          />
          <span className="modal__caret" />
        </div>
        <div className="modal__actions">
          <button className="btn-ghost mono" onClick={onCancel}>
            [ CANCEL ]
          </button>
          <button
            className="btn-solid mono"
            disabled={!valid}
            onClick={() => valid && onSave(value.trim())}
          >
            [ SAVE ]
          </button>
        </div>
      </div>
    </div>
  );
}

// ── PWA install banner (iOS, non-standalone first launch) ─
function InstallBanner({ onDismiss }) {
  return (
    <div className="install-banner">
      <span className="install-banner__glyph mono">⊕</span>
      <span className="install-banner__text jp">ホーム画面に追加して開始</span>
      <span className="install-banner__share" aria-hidden="true">
        <svg width="13" height="16" viewBox="0 0 13 16" fill="none">
          <path d="M6.5 1.2v9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M3.4 4.1 6.5 1l3.1 3.1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M2.2 7.2H1v7.6h11V7.2h-1.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <button className="install-banner__close mono" onClick={onDismiss} aria-label="dismiss">
        ✕
      </button>
    </div>
  );
}

// ── toast (transient nav intent) ─────────────────────────
function Toast({ text }) {
  return (
    <div className="toast mono" key={text}>
      {text}
    </div>
  );
}

// ── list / gallery view toggle ───────────────────────────
function ViewToggle({ view, onChange }) {
  return (
    <div className="vtoggle">
      <button
        className={'vtoggle__btn' + (view === 'list' ? ' is-on' : '')}
        onClick={() => onChange('list')}
        aria-label="list view"
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="1" width="12" height="1.8" fill="currentColor" />
          <rect x="0.5" y="5.6" width="12" height="1.8" fill="currentColor" />
          <rect x="0.5" y="10.2" width="12" height="1.8" fill="currentColor" />
        </svg>
      </button>
      <button
        className={'vtoggle__btn' + (view === 'gallery' ? ' is-on' : '')}
        onClick={() => onChange('gallery')}
        aria-label="gallery view"
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="5" height="5" fill="currentColor" />
          <rect x="7.5" y="0.5" width="5" height="5" fill="currentColor" />
          <rect x="0.5" y="7.5" width="5" height="5" fill="currentColor" />
          <rect x="7.5" y="7.5" width="5" height="5" fill="currentColor" />
        </svg>
      </button>
    </div>
  );
}

// ── album tile (gallery view) ────────────────────────────
function AlbumTile({ album, active, onSelect, onEdit }) {
  const full = album.count >= MAX_CLIPS;
  return (
    <div
      className={'album-tile' + (active ? ' album-tile--active' : '')}
      onClick={() => onSelect(album.id)}
      role="button"
    >
      <div className="album-tile__preview">
        <div className="album-tile__stripes" aria-hidden="true" />
        {active && (
          <span className="album-tile__rec mono">
            <Dot on /> REC
          </span>
        )}
        {full && <span className="album-tile__full mono">FULL</span>}
        <div className="album-tile__big mono">
          {String(album.count).padStart(2, '0')}
        </div>
        <div className="album-tile__cap mono">/ {MAX_CLIPS} CLIPS</div>
      </div>
      <div className="album-tile__meta">
        <span className="album-tile__title jp">{album.title}</span>
        <button
          className="album-tile__edit"
          aria-label="rename album"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(album);
          }}
        >
          ✎
        </button>
      </div>
    </div>
  );
}

// ── main screen ──────────────────────────────────────────
function HomeScreen() {
  const [albums, setAlbums] = useState(SEED);
  const [activeId, setActiveId] = useState(SEED[0].id);
  const [modal, setModal] = useState(null); // {mode, id?, initial}
  const [banner, setBanner] = useState(true);
  const [view, setView] = useState('list'); // 'list' | 'gallery'
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const atCap = albums.length >= MAX_ALBUMS;

  const fireToast = useCallback((text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1400);
  }, []);

  const openCreate = () => {
    if (atCap) {
      fireToast('● アルバム上限 3 本に到達');
      return;
    }
    setModal({ mode: 'create', initial: genAlbumName(albums) });
  };

  const openEdit = (album) =>
    setModal({ mode: 'edit', id: album.id, initial: album.title });

  const handleSave = (title) => {
    if (modal.mode === 'create') {
      const id = uid();
      setAlbums((xs) => [...xs, { id, title, count: 0 }]);
      setActiveId(id);
    } else {
      setAlbums((xs) =>
        xs.map((a) => (a.id === modal.id ? { ...a, title } : a))
      );
    }
    setModal(null);
  };

  return (
    <div className="home">
      <div className="grain" aria-hidden="true" />

      {/* ── meta row ── */}
      <div className="meta-row mono">
        <span className="meta-row__edition">FREE · PWA</span>
        <span className="meta-row__store">
          <span className="meta-row__bar"><i style={{ width: '34%' }} /></span>
          IDB
        </span>
      </div>

      {/* ── wordmark ── */}
      <header className="wordmark">
        <h1 className="wordmark__name">TERCET</h1>
        <div className="wordmark__rule" />
        <p className="wordmark__tag mono">3&#8201;SEC&#8201;VLOG · 映像短歌</p>
      </header>

      {/* ── albums ── */}
      <section className="albums">
        <div className="albums__head mono">
          <div className="albums__head-left">
            <span>ALBUMS</span>
            <span className={'albums__count' + (atCap ? ' is-cap' : '')}>
              {albums.length} / {MAX_ALBUMS}
            </span>
          </div>
          <ViewToggle view={view} onChange={setView} />
        </div>

        {view === 'list' ? (
          <div className="albums__list">
            <button
              className={'album-row album-row--new' + (atCap ? ' is-off' : '')}
              onClick={openCreate}
            >
              <span className="album-mark mono">{atCap ? '✕' : '＋'}</span>
              <span className="album-row__title jp">
                {atCap ? 'アルバム上限（3本）に達しました' : '新規アルバム作成'}
              </span>
            </button>

            {albums.map((a) => (
              <AlbumRow
                key={a.id}
                album={a}
                active={a.id === activeId}
                onSelect={setActiveId}
                onEdit={openEdit}
              />
            ))}
          </div>
        ) : (
          <div className="album-grid">
            <button
              className={'album-tile album-tile--new' + (atCap ? ' is-off' : '')}
              onClick={openCreate}
            >
              <div className="album-tile__preview">
                <div className="album-tile__stripes" aria-hidden="true" />
                <span className="album-tile__plus mono">{atCap ? '✕' : '＋'}</span>
              </div>
              <div className="album-tile__meta">
                <span className="album-tile__title jp">
                  {atCap ? '上限に達しました' : '新規アルバム作成'}
                </span>
              </div>
            </button>

            {albums.map((a) => (
              <AlbumTile
                key={a.id}
                album={a}
                active={a.id === activeId}
                onSelect={setActiveId}
                onEdit={openEdit}
              />
            ))}
          </div>
        )}
      </section>

      <div className="home__spacer" />

      {/* ── center navigation ── */}
      <nav className="nav">
        <button
          className="cta cta--shoot mono"
          onClick={() => { window.location.href = 'TERCET Camera.html'; }}
        >
          <span className="cta__rec" />
          <span className="cta__label">SHOOT</span>
        </button>
        <button
          className="cta cta--albums mono"
          onClick={() => { window.location.href = 'TERCET Gallery.html'; }}
        >
          <span className="cta__label">ALBUMS</span>
        </button>
      </nav>

      {/* ── footer ── */}
      <footer className="home__foot mono">
        IndexedDB · MVP&#8201;0.1 · concat-only
      </footer>

      {toast && <Toast text={toast} />}
      {banner && <InstallBanner onDismiss={() => setBanner(false)} />}

      {modal && (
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

window.HomeScreen = HomeScreen;
