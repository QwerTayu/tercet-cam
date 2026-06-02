// gallery-screen.jsx — TERCET Gallery Screen
// Grid of 3-sec clips (full-colour thumbnails in a monotone shell).
// IntersectionObserver lazy-reveal, Blob URL cleanup on unmount (spec §3.3).

const { useState, useEffect, useRef, useCallback } = React;

// ── mock clip data (8 clips — demo for アルバム(2026/06/02)) ──────
// Thumbnails are CSS gradients standing in for the JPEG blobs in IndexedDB.
// Each gradient evokes a real photographic moment (full colour vs monotone UI).
const MOCK_CLIPS = [
  { id: 1, ts: '08:04', label: '01', grad: 'linear-gradient(155deg,#f4a261,#e76f51)' },
  { id: 2, ts: '10:31', label: '02', grad: 'linear-gradient(155deg,#457b9d,#1d3557)' },
  { id: 3, ts: '11:17', label: '03', grad: 'linear-gradient(155deg,#52b788,#1b4332)' },
  { id: 4, ts: '12:58', label: '04', grad: 'linear-gradient(155deg,#e9c46a,#f4a261)' },
  { id: 5, ts: '13:44', label: '05', grad: 'linear-gradient(155deg,#bc6c25,#dda15e)' },
  { id: 6, ts: '14:09', label: '06', grad: 'linear-gradient(155deg,#7b2d8b,#c77dff)' },
  { id: 7, ts: '15:22', label: '07', grad: 'linear-gradient(155deg,#6c9a8b,#354f52)' },
  { id: 8, ts: '16:55', label: '08', grad: 'linear-gradient(155deg,#adb5bd,#495057)' },
];

const ALBUM_TITLE = 'アルバム(2026/06/02)';
const MAX_CLIPS = 30;

// ── lazy-reveal cell ─────────────────────────────────────
function GalleryCell({ clip, index, onTap }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Synchronous fallback: already in viewport on mount
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight) { setVisible(true); return; }
    // IO for cells that scroll into view later
    const io = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } },
      { threshold: 0.1 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={'gallery-cell' + (visible ? ' is-visible' : '')}
      style={{ '--delay': `${(index % 3) * 0.06}s` }}
      onClick={() => onTap(clip)}
      role="button"
    >
      <div
        className="gallery-cell__thumb"
        style={{ background: clip.grad }}
      />
      <div className="gallery-cell__bar mono">
        <span>{clip.label}</span>
        <span className="gallery-cell__dur">3.0s</span>
      </div>
    </div>
  );
}

// ── lightbox ─────────────────────────────────────────────
function Lightbox({ clip, onClose }) {
  return (
    <div className="lightbox" onClick={onClose}>
      <button className="lightbox__close mono" onClick={onClose}>✕</button>
      <div
        className="lightbox__img"
        style={{ background: clip.grad }}
        onClick={(e) => e.stopPropagation()}
      />
      <div className="lightbox__info mono" onClick={(e) => e.stopPropagation()}>
        <span className="lightbox__seq">{clip.label} / {MOCK_CLIPS.length}</span>
        <span className="lightbox__ts">{clip.ts}</span>
        <span className="lightbox__dur">3.0s · 1080p · 4:3</span>
      </div>
    </div>
  );
}

// ── main ─────────────────────────────────────────────────
function GalleryScreen() {
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const fireToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1600);
  }, []);

  const handleZip = () => {
    fireToast('● ZIP を生成中\u2026');
  };

  const handleVlog = () => {
    window.location.href = 'TERCET Editor.html';
  };

  return (
    <div className="gallery">
      <div className="grain" aria-hidden="true" />

      {/* top bar */}
      <div className="gallery__top">
        <button
          className="gallery__back mono"
          onClick={() => { window.location.href = 'TERCET Home.html'; }}
          aria-label="back to home"
        >
          ←
        </button>
        <div className="gallery__title-block">
          <span className="gallery__album jp">{ALBUM_TITLE}</span>
          <span className="gallery__count mono">
            {MOCK_CLIPS.length} / {MAX_CLIPS} CLIPS
          </span>
        </div>
        <button
          className="gallery__zip mono"
          onClick={handleZip}
          aria-label="download zip"
          title="ZIP ダウンロード"
        >
          ↓ ZIP
        </button>
      </div>

      {/* grid */}
      <div className="gallery__scroll">
        <div className="gallery__grid">
          {MOCK_CLIPS.map((c, i) => (
            <GalleryCell
              key={c.id}
              clip={c}
              index={i}
              onTap={setSelected}
            />
          ))}
        </div>
      </div>

      {/* vlog button */}
      <div className="gallery__foot">
        <button className="btn-vlog mono" onClick={handleVlog}>
          [ このアルバムをVlogにする ]
        </button>
      </div>

      {/* lightbox */}
      {selected && (
        <Lightbox clip={selected} onClose={() => setSelected(null)} />
      )}

      {/* toast */}
      {toast && (
        <div className="toast mono">{toast}</div>
      )}
    </div>
  );
}

window.GalleryScreen = GalleryScreen;
