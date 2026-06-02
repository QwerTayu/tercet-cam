// editor-screen.jsx — TERCET Editor / Export Screen
// Timeline preview + simulated ffmpeg.wasm concat + Download / Share.
// Spec §3.4: concat-only (no re-encode), Web Worker ffmpeg, navigator.share.

const { useState, useEffect, useRef, useCallback } = React;

// ── same mock clips as Gallery ────────────────────────────
const CLIPS = [
  { id:1, ts:'08:04', label:'01', grad:'linear-gradient(155deg,#f4a261,#e76f51)' },
  { id:2, ts:'10:31', label:'02', grad:'linear-gradient(155deg,#457b9d,#1d3557)' },
  { id:3, ts:'11:17', label:'03', grad:'linear-gradient(155deg,#52b788,#1b4332)' },
  { id:4, ts:'12:58', label:'04', grad:'linear-gradient(155deg,#e9c46a,#f4a261)' },
  { id:5, ts:'13:44', label:'05', grad:'linear-gradient(155deg,#bc6c25,#dda15e)' },
  { id:6, ts:'14:09', label:'06', grad:'linear-gradient(155deg,#7b2d8b,#c77dff)' },
  { id:7, ts:'15:22', label:'07', grad:'linear-gradient(155deg,#6c9a8b,#354f52)' },
  { id:8, ts:'16:55', label:'08', grad:'linear-gradient(155deg,#adb5bd,#495057)' },
];
const TOTAL_SEC = CLIPS.length * 3; // 24s

// ── processing steps (simulated ffmpeg.wasm concat) ───────
const STEPS = [
  { pct:  5, msg:'● LOADING WORKER\u2026' },
  { pct: 12, msg:'● READING CLIP 01 / 08' },
  { pct: 22, msg:'● READING CLIP 02 / 08' },
  { pct: 32, msg:'● READING CLIP 03 / 08' },
  { pct: 42, msg:'● READING CLIP 04 / 08' },
  { pct: 52, msg:'● READING CLIP 05 / 08' },
  { pct: 62, msg:'● READING CLIP 06 / 08' },
  { pct: 72, msg:'● READING CLIP 07 / 08' },
  { pct: 80, msg:'● READING CLIP 08 / 08' },
  { pct: 88, msg:'● CONCAT \u2192 MP4\u2026' },
  { pct: 95, msg:'● FINALIZING\u2026' },
  { pct:100, msg:'\u2713 COMPLETE' },
];

// ── timeline thumbnail ────────────────────────────────────
function ThumbCell({ clip, active, onClick }) {
  return (
    <button
      className={'thumb-cell' + (active ? ' thumb-cell--active' : '')}
      onClick={onClick}
      style={{ '--grad': clip.grad }}
      aria-label={`clip ${clip.label}`}
    >
      <div className="thumb-cell__bg" style={{ background: clip.grad }} />
      <span className="thumb-cell__lbl mono">{clip.label}</span>
    </button>
  );
}

// ── main ─────────────────────────────────────────────────
function EditorScreen() {
  // preview
  const [current, setCurrent] = useState(0);   // clip index
  const [playing, setPlaying] = useState(false);
  const [clipProg, setClipProg] = useState(0);  // 0..1 within current clip

  // export flow
  const [phase, setPhase] = useState('idle'); // 'idle' | 'processing' | 'ready'
  const [pct, setPct]   = useState(0);
  const [msg, setMsg]   = useState('');

  // toast
  const [toast, setToast]   = useState(null);
  const toastTimer = useRef(null);

  const playTimer = useRef(null);
  const progTimer = useRef(null);
  const genTimers = useRef([]);

  const fireToast = (t) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1800);
  };

  // cleanup on unmount
  useEffect(() => () => {
    clearInterval(playTimer.current);
    clearInterval(progTimer.current);
    genTimers.current.forEach(clearTimeout);
  }, []);

  // ── playback ──
  useEffect(() => {
    if (!playing) { clearInterval(playTimer.current); setClipProg(0); return; }
    const CLIP_MS = 3000;
    const start = Date.now();
    playTimer.current = setInterval(() => {
      const elapsed = Date.now() - start;
      const progInClip = (elapsed % CLIP_MS) / CLIP_MS;
      setClipProg(progInClip);
      if (elapsed >= CLIP_MS) {
        // advance. Implemented by resetting start reference via closure trick:
        // actually we restart the interval manually each clip.
      }
    }, 50);
    const advance = () => {
      setCurrent(c => {
        const next = c + 1;
        if (next >= CLIPS.length) { setPlaying(false); setClipProg(0); return 0; }
        return next;
      });
      setClipProg(0);
    };
    const clipAdv = setInterval(advance, CLIP_MS);
    return () => { clearInterval(playTimer.current); clearInterval(clipAdv); };
  }, [playing]);

  const togglePlay = () => setPlaying(p => !p);
  const seek = (i) => { setPlaying(false); setCurrent(i); setClipProg(0); };

  const prevClip = () => seek(Math.max(0, current - 1));
  const nextClip = () => seek(Math.min(CLIPS.length - 1, current + 1));

  // ── generate vlog ──
  const handleGenerate = () => {
    setPhase('processing'); setPct(0);
    genTimers.current.forEach(clearTimeout);
    genTimers.current = [];
    let delay = 0;
    STEPS.forEach((step, i) => {
      delay += 260 + Math.random() * 180;
      genTimers.current.push(setTimeout(() => {
        setPct(step.pct);
        setMsg(step.msg);
        if (i === STEPS.length - 1) {
          setTimeout(() => setPhase('ready'), 320);
        }
      }, delay));
    });
  };

  const handleCancel = () => {
    genTimers.current.forEach(clearTimeout);
    setPhase('idle'); setPct(0); setMsg('');
  };

  // ── export ──
  const handleDownload = () => {
    // Create a tiny placeholder blob (real app: concat'd MP4 Blob)
    const placeholder = new Blob(
      ['TERCET VLOG PLACEHOLDER — real app exports MP4 via ffmpeg.wasm concat'],
      { type: 'video/mp4' }
    );
    const url = URL.createObjectURL(placeholder);
    const a = document.createElement('a');
    a.href = url; a.download = 'TERCET_vlog_2026-06-02.mp4';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    fireToast('● MP4 をダウンロード中\u2026');
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'TERCET Vlog', text: 'アルバム(2026/06/02) · 8クリップ · 24.0s' });
      } catch { /* user cancelled */ }
    } else {
      fireToast('● iOS/Androidで共有できます');
    }
  };

  const totalTime = `${TOTAL_SEC}.0s`;
  const clip = CLIPS[current];

  return (
    <div className="editor">
      <div className="grain" aria-hidden="true" />

      {/* ── top bar ── */}
      <div className="editor__top">
        <button className="editor__back mono"
          onClick={() => { window.location.href = 'TERCET Gallery.html'; }}>←</button>
        <div className="editor__title-block">
          <span className="editor__label mono">EDITOR</span>
          <span className="editor__album jp">アルバム(2026/06/02)</span>
        </div>
        <span className="editor__meta mono">{CLIPS.length} CLIPS · {totalTime}</span>
      </div>

      {/* ── preview ── */}
      <div className="editor__preview">
        <div className="preview-frame">
          <div className="preview-frame__thumb" style={{ background: clip.grad }} />
          {/* vignette */}
          <div className="preview-frame__vignette" />
          {/* clip counter */}
          <div className="preview-frame__hud mono">
            <span>{clip.label} / {CLIPS.length}</span>
            <span>{clip.ts}</span>
          </div>
          {/* clip progress bar */}
          {playing && (
            <div className="preview-frame__prog">
              <div className="preview-frame__prog-fill"
                style={{ width: `${clipProg * 100}%` }} />
            </div>
          )}
          {!playing && (
            <div className="preview-frame__pause-hint mono">▶</div>
          )}
        </div>

        {/* transport controls */}
        <div className="transport mono">
          <button className="transport__btn" onClick={prevClip} aria-label="prev">◁</button>
          <button className="transport__play" onClick={togglePlay} aria-label="play/pause">
            {playing ? '■' : '▶'}
          </button>
          <button className="transport__btn" onClick={nextClip} aria-label="next">▷</button>
          <span className="transport__time">
            {String(current * 3).padStart(2,'0')}s / {totalTime}
          </span>
        </div>
      </div>

      {/* ── timeline strip ── */}
      <div className="timeline-wrap">
        <div className="timeline">
          {CLIPS.map((c, i) => (
            <ThumbCell key={c.id} clip={c} active={i === current} onClick={() => seek(i)} />
          ))}
        </div>
      </div>

      <div className="editor__spacer" />

      {/* ── generate / ready ── */}
      {phase === 'idle' && (
        <div className="editor__foot">
          <p className="editor__note mono">concat only · no re-encode · ffmpeg.wasm</p>
          <button className="btn-generate mono" onClick={handleGenerate}>
            [ GENERATE VLOG ]
          </button>
        </div>
      )}

      {phase === 'ready' && (
        <div className="editor__foot editor__foot--ready">
          <div className="ready-badge mono">
            <span className="ready-badge__check">✓</span>
            <span>VLOG READY</span>
            <span className="ready-badge__meta">{totalTime} · 1080p · 4:3</span>
          </div>
          <div className="export-row">
            <button className="btn-export btn-export--dl mono" onClick={handleDownload}>
              ↓ DOWNLOAD
            </button>
            <button className="btn-export btn-export--share mono" onClick={handleShare}>
              ↑ SHARE
            </button>
          </div>
          <button className="btn-again mono" onClick={() => setPhase('idle')}>
            [ 再生成 ]
          </button>
        </div>
      )}

      {/* ── processing overlay ── */}
      {phase === 'processing' && (
        <div className="processing">
          <div className="processing__label mono">{msg || '● PREPARING\u2026'}</div>
          <div className="processing__bar">
            <div className="processing__fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="processing__pct mono">{pct} %</div>
          <button className="cam-cancel mono" onClick={handleCancel}>[ CANCEL ]</button>
        </div>
      )}

      {toast && <div className="toast mono">{toast}</div>}
    </div>
  );
}

window.EditorScreen = EditorScreen;
