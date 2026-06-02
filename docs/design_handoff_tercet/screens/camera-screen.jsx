// camera-screen.jsx — TERCET Camera Screen
// Strict state machine per spec §4: warmingUp → idle → recording → saving →
// gracePeriod → confirmed. Trigger fully shuttered out except in 'idle'.
// Attempts a real getUserMedia feed (the one full-colour element); on denial
// retries audio:false (Silent Mode); on full failure falls back to placeholder.

const { useState, useRef, useEffect, useCallback } = React;

const MAX_CLIPS = 30;
const REC_MS = 3000;     // 3-second hold
const SAVE_MS = 420;     // requestIdleCallback save + thumbnail (simulated)
const GRACE_MS = 1000;   // 1-second cancel window
const CONFIRM_MS = 320;  // "saved" flash
const WARM_MS = 950;     // warm-up floor

const CANCELLABLE = ['recording', 'saving', 'gracePeriod', 'countdown'];

const pad2 = (n) => String(n).padStart(2, '0');

// ── reusable segmented control ───────────────────────────
function Seg({ label, options, value, onChange }) {
  return (
    <div className="seg-wrap">
      {label && <span className="seg-label mono">{label}</span>}
      <div className="seg">
        {options.map((o) => (
          <button
            key={o.v}
            className={'seg__btn mono' + (value === o.v ? ' is-on' : '')}
            onClick={(e) => {
              e.stopPropagation();
              onChange(o.v);
            }}
          >
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── icon buttons ─────────────────────────────────────────
function IconBtn({ label, onClick, children }) {
  return (
    <button
      className="icon-btn"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {children}
    </button>
  );
}

const MenuIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
    <rect x="2" y="4.4" width="16" height="1.6" fill="currentColor" />
    <rect x="2" y="9.2" width="16" height="1.6" fill="currentColor" />
    <rect x="2" y="14" width="16" height="1.6" fill="currentColor" />
  </svg>
);

const FlipIcon = () => (
  <svg width="22" height="20" viewBox="0 0 22 20" fill="none">
    <path d="M3 7a8 8 0 0 1 14-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M19 13a8 8 0 0 1-14 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M17 1.5V4.2h-2.7M5 18.5V15.8h2.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ── main ─────────────────────────────────────────────────
function CameraScreen() {
  const [state, setState] = useState('warmingUp');
  const [count, setCount] = useState(28); // demo seed: near the 30-clip cap
  const [facing, setFacing] = useState('user');
  const [zoom, setZoom] = useState(1);
  const [selfTimer, setSelfTimer] = useState(0);
  const [mic, setMic] = useState('on'); // 'on' | 'silent'
  const [hasFeed, setHasFeed] = useState(false);
  const [secText, setSecText] = useState(0);
  const [countNum, setCountNum] = useState(0);
  const [recKey, setRecKey] = useState(0);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timers = useRef({});
  const tickRef = useRef(null);

  const atLimit = count >= MAX_CLIPS;
  const canShoot = state === 'idle' && !atLimit;
  const cancellable = CANCELLABLE.includes(state);

  const clearTimers = () => {
    Object.values(timers.current).forEach(clearTimeout);
    timers.current = {};
    clearInterval(tickRef.current);
  };

  // ── acquire camera (warmingUp → idle), Silent-Mode fallback ──
  useEffect(() => {
    let cancelled = false;
    setState('warmingUp');
    setHasFeed(false);

    const attach = (stream) => {
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setHasFeed(true);
    };

    const warm = new Promise((r) => setTimeout(r, WARM_MS));

    const acquire = async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing }, audio: true,
        });
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        setMic('on'); attach(s);
      } catch (e1) {
        try {
          const s = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: facing }, audio: false,
          });
          if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
          setMic('silent'); attach(s);
        } catch (e2) {
          // no camera in this environment → placeholder, UI still operable
          setHasFeed(false);
        }
      }
    };

    Promise.all([warm, acquire()]).then(() => {
      if (!cancelled) setState('idle');
    });

    return () => {
      cancelled = true;
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  // ── lifecycle: background during capture → discard (spec §4.5) ──
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && CANCELLABLE.includes(state)) discard(true);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  });

  useEffect(() => () => clearTimers(), []);

  // ── recording flow ──
  const startRecording = useCallback(() => {
    setRecKey((k) => k + 1);
    setSecText(0);
    setState('recording');
    const t0 = Date.now();
    tickRef.current = setInterval(() => {
      setSecText(Math.min(3, Math.floor((Date.now() - t0) / 1000)));
    }, 100);
    timers.current.finish = setTimeout(finishRecording, REC_MS);
  }, []);

  const finishRecording = () => {
    clearInterval(tickRef.current);
    setState('saving');
    setCount((c) => c + 1); // provisional save (record written, pending confirm)
    timers.current.save = setTimeout(() => {
      setState('gracePeriod');
      timers.current.grace = setTimeout(confirmSave, GRACE_MS);
    }, SAVE_MS);
  };

  const confirmSave = () => {
    setState('confirmed');
    timers.current.confirm = setTimeout(() => setState('idle'), CONFIRM_MS);
  };

  // discard: cancel in-flight capture; rollback provisional save if any
  const discard = (silent) => {
    setState((prev) => {
      if (prev === 'saving' || prev === 'gracePeriod') {
        setCount((c) => Math.max(0, c - 1)); // delete() the provisional record
      }
      return 'idle';
    });
    clearTimers();
    setSecText(0);
    setCountNum(0);
  };

  // ── self-timer countdown ──
  const startCountdown = (n) => {
    setState('countdown');
    setCountNum(n);
    const step = () => {
      setCountNum((v) => {
        if (v <= 1) { clearTimers(); startRecording(); return 0; }
        timers.current.cd = setTimeout(step, 1000);
        return v - 1;
      });
    };
    timers.current.cd = setTimeout(step, 1000);
  };

  const triggerShoot = () => {
    if (!canShoot) return;
    if (selfTimer > 0) startCountdown(selfTimer);
    else startRecording();
  };

  // ── HUD strings ──
  const hudLeft = {
    recording: `\u25CF REC 00:${pad2(secText)}`,
    saving: '\u25CF SAVING\u2026',
    gracePeriod: '\u25CF \u53D6\u308A\u6D88\u3057\u53EF 1s',
    confirmed: '\u2713 SAVED',
    countdown: `\u25CB ${countNum}`,
  }[state];

  const stateClass = `cam cam--${state}`;
  const feedTransform =
    `scale(${zoom})` + (facing === 'user' ? ' scaleX(-1)' : '');

  return (
    <div className={stateClass}>
      <div className="grain" aria-hidden="true" />

      {/* ── top bar ── */}
      <div className="cam__top">
        <IconBtn label="menu" onClick={() => { window.location.href = 'TERCET Home.html'; }}>
          <MenuIcon />
        </IconBtn>
        <div className="cam__top-mid mono">
          <span className={'mic-tag' + (mic === 'silent' ? ' mic-tag--off' : '')}>
            {mic === 'silent' ? '\u2715 SILENT' : '\u25CF MIC'}
          </span>
        </div>
        <IconBtn label="flip camera" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}>
          <FlipIcon />
        </IconBtn>
      </div>

      {/* ── 4:3 stage ── */}
      <div className="cam__stage">
        <div className="frame">
          {/* full-colour live feed (the only colour in the UI) */}
          <video
            ref={videoRef}
            className="frame__feed"
            style={{ transform: feedTransform }}
            muted
            playsInline
            autoPlay
          />
          {!hasFeed && (
            <div className="frame__placeholder">
              <div className="frame__stripes" />
              <div className="frame__ph-label mono">
                <span>4:3 LIVE</span>
                <span className="frame__ph-sub">CAMERA PREVIEW</span>
              </div>
            </div>
          )}


          {/* HUD */}
          <div className="frame__hud">
            <span className="hud__left mono">{hudLeft}</span>
            <span className="hud__count mono">{`\u25CF ${count} / ${MAX_CLIPS}`}</span>
          </div>

          {/* corner ticks */}
          <span className="tick tick--tl" /><span className="tick tick--tr" />
          <span className="tick tick--bl" /><span className="tick tick--br" />

          {/* center states */}
          {state === 'warmingUp' && (
            <div className="frame__overlay">
              <span className="overlay__txt mono blink">{'\u25CF WARMING UP\u2026'}</span>
            </div>
          )}
          {state === 'countdown' && (
            <div className="frame__overlay frame__overlay--cd">
              <span className="cd-num mono">{countNum}</span>
            </div>
          )}
          {state === 'idle' && atLimit && (
            <div className="frame__overlay frame__overlay--limit">
              <span className="limit__big mono">30 / 30</span>
              <p className="limit__msg jp">
                アルバムの制限（30本）に達しました。<br />
                Vlogに書き出すか、新しいアルバムを作成してください。
              </p>
            </div>
          )}
          {state === 'idle' && !atLimit && (
            <div className="frame__hint mono">TAP TO SHOOT</div>
          )}

          {/* tap-to-shoot layer (shuttered out unless idle) */}
          <button
            className="frame__tap"
            onClick={triggerShoot}
            disabled={!canShoot}
            aria-label="shoot"
          />
        </div>
      </div>

      {/* ── controls ── */}
      <div className="cam__controls">
        <Seg
          label="ZOOM"
          value={zoom}
          onChange={setZoom}
          options={[{ v: 0.5, t: '0.5\u00D7' }, { v: 1, t: '1\u00D7' }, { v: 2, t: '2\u00D7' }]}
        />
        <Seg
          label="TIMER"
          value={selfTimer}
          onChange={setSelfTimer}
          options={[{ v: 0, t: 'OFF' }, { v: 3, t: '3s' }, { v: 5, t: '5s' }]}
        />
      </div>

      {/* ── shutter + cancel ── */}
      <div className="cam__shoot">
        <div className="cam__cancel-slot">
          {cancellable && (
            <button className="cam-cancel mono" onClick={() => discard(false)}>
              [ CANCEL ]
            </button>
          )}
        </div>
        <button
          className={
            'shutter' +
            (state === 'recording' || state === 'saving' ? ' shutter--rec' : '') +
            (!canShoot && state !== 'recording' && state !== 'saving' ? ' shutter--locked' : '')
          }
          onClick={triggerShoot}
          disabled={!canShoot}
          aria-label="shutter"
        >
          {/* gauge arc around the shutter ring */}
          <svg className="shutter__gauge" viewBox="0 0 72 72" aria-hidden="true">
            {/* track */}
            <circle cx="36" cy="36" r="34" fill="none"
              stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
            {/* growing arc (recording only) */}
            {state === 'recording' && (
              <circle
                key={recKey}
                cx="36" cy="36" r="34"
                fill="none" stroke="#ffffff" strokeWidth="2"
                strokeDasharray="213.6"
                strokeDashoffset="213.6"
                strokeLinecap="round"
                transform="rotate(-90 36 36)"
                className="gauge-arc"
              />
            )}
          </svg>
          <span className="shutter__inner" />
        </button>
        <div className="cam__shoot-cap mono">
          {atLimit ? 'LOCKED' : '3.0s HOLD'}
        </div>
      </div>
    </div>
  );
}

window.CameraScreen = CameraScreen;
