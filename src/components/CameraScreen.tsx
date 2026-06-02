'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { addVideo, countVideosByAlbum } from '@/lib/db';
import { generateThumbnail, scheduleIdle } from '@/lib/utils';

const MAX_CLIPS = 30;
const REC_MS    = 3000;
const GRACE_MS  = 1000;
const WARM_MS   = 950;

type FacingMode = 'user' | 'environment';
type Zoom       = 0.5 | 1 | 2;
type TimerSec   = 0 | 3 | 5;

interface Props { isActive: boolean }

// ── Icons ────────────────────────────────────────
const MenuIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
    <rect x="2" y="4.4"  width="16" height="1.6" fill="currentColor" />
    <rect x="2" y="9.2"  width="16" height="1.6" fill="currentColor" />
    <rect x="2" y="14"   width="16" height="1.6" fill="currentColor" />
  </svg>
);
const FlipIcon = () => (
  <svg width="22" height="20" viewBox="0 0 22 20" fill="none">
    <path d="M3 7a8 8 0 0 1 14-3"  stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    <path d="M19 13a8 8 0 0 1-14 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    <path d="M17 1.5V4.2h-2.7M5 18.5V15.8h2.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

// ── Segmented control ────────────────────────────
function Seg<T extends string | number>({
  label, options, value, onChange,
}: {
  label: string;
  options: { v: T; t: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-2 w-full">
      <span className="mono text-xs tracking-widest text-right" style={{ color: 'var(--dim)', width: 52, flexShrink: 0 }}>{label}</span>
      <div className="flex flex-1" style={{ border: '1px solid var(--hair-strong)' }}>
        {options.map((o) => (
          <button
            key={String(o.v)}
            onClick={(e) => { e.stopPropagation(); onChange(o.v); }}
            className="mono text-sm tracking-wide transition-colors flex-1"
            style={{
              minHeight: 44,
              background: value === o.v ? 'var(--fg)' : 'transparent',
              color:      value === o.v ? 'var(--bg)' : 'var(--fg)',
            }}
          >
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Main ─────────────────────────────────────────
export default function CameraScreen({ isActive }: Props) {
  const recordingState  = useAppStore((s) => s.recordingState);
  const activeAlbumId   = useAppStore((s) => s.activeAlbumId);
  const setRecordingState = useAppStore((s) => s.setRecordingState);
  const setStream         = useAppStore((s) => s.setStream);
  const setSystemError    = useAppStore((s) => s.setSystemError);
  const enterGracePeriod  = useAppStore((s) => s.enterGracePeriod);
  const cancelRecording   = useAppStore((s) => s.cancelRecording);
  const setScreen         = useAppStore((s) => s.setScreen);

  const videoRef    = useRef<HTMLVideoElement>(null);
  const streamRef   = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef   = useRef<Blob[]>([]);
  const timerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const committedRef = useRef(false);

  const [facing,    setFacing]    = useState<FacingMode>('user');
  const [zoom,      setZoom]      = useState<Zoom>(1);
  const [timerSec,  setTimerSec]  = useState<TimerSec>(0);
  const [mic,       setMic]       = useState<'on' | 'silent'>('on');
  const [hasFeed,   setHasFeed]   = useState(false);
  const [count,     setCount]     = useState(0);
  const [secText,   setSecText]   = useState(0);
  const [countNum,  setCountNum]  = useState(0);
  const [recKey,    setRecKey]    = useState(0);
  // countdown は UI専用状態（録音は開始していないので store の state machine 外で管理）
  const [countdown, setCountdown] = useState(false);

  const atLimit  = count >= MAX_CLIPS;
  const canShoot = recordingState === 'idle' && !atLimit;
  const cancellable = ['recording', 'saving', 'gracePeriod', 'countdown'].includes(
    countdown ? 'countdown' : recordingState,
  );

  const [permHint,    setPermHint]    = useState(false);
  const [tapToEnable, setTapToEnable] = useState(false); // iOS フォールバック
  const initRunningRef = useRef(false); // 同時2回起動を防ぐフラグ

  // ── カメラ取得のコア（ユーザー操作からも呼べる共通関数） ──
  const acquireCamera = useCallback(async (facingMode: FacingMode) => {
    if (typeof navigator.mediaDevices === 'undefined') {
      console.warn('[TERCET] mediaDevices undefined (non-secure context?)');
      setTapToEnable(true);
      setRecordingState('idle');
      return;
    }

    const vc: MediaTrackConstraints = {
      width: { ideal: 1080 }, height: { ideal: 1440 },
      frameRate: { ideal: 30, max: 30 }, facingMode: facingMode,
    };

    const attach = (stream: MediaStream) => {
      streamRef.current = stream;
      setStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setHasFeed(true);
    };

    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: vc, audio: true });
      setMic('on');
      attach(s);
    } catch (e1) {
      console.warn('[TERCET] getUserMedia(audio:true) failed:', (e1 as Error).name, (e1 as Error).message);
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: vc, audio: false });
        setMic('silent');
        attach(s);
      } catch (e2) {
        console.warn('[TERCET] getUserMedia(audio:false) failed:', (e2 as Error).name, (e2 as Error).message);
        setHasFeed(false);
      }
    }
  }, [setRecordingState, setStream]);

  // ── カメラ初期化 useEffect ────────────────────
  useEffect(() => {
    // Strict Mode の二重実行ガード（next.config で reactStrictMode:false だが保険として残す）
    if (initRunningRef.current) return;
    initRunningRef.current = true;

    setRecordingState('warmingUp');
    setHasFeed(false);
    setPermHint(false);
    setTapToEnable(false);

    // 既存ストリームを停止
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;

    // 3秒後に権限ダイアログ誘導ヒント、7秒後に「タップで起動」ボタンを表示
    const hintTimer = setTimeout(() => setPermHint(true), 3000);
    const tapTimer  = setTimeout(() => {
      setTapToEnable(true);
      setPermHint(false);
      setRecordingState('idle'); // タップ待ち状態に遷移
    }, 7000);

    const warm = new Promise<void>((r) => setTimeout(r, WARM_MS));

    Promise.all([warm, acquireCamera(facing)])
      .then(() => {
        clearTimeout(tapTimer);
        setPermHint(false);
        setTapToEnable(false);
        setRecordingState('idle');
      })
      .catch((err) => {
        console.error('[TERCET] camera init error:', err);
        clearTimeout(tapTimer);
        setPermHint(false);
        setRecordingState('idle');
      });

    return () => {
      initRunningRef.current = false;
      clearTimeout(hintTimer);
      clearTimeout(tapTimer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing]);

  // ── iOS 向け「タップして起動」ハンドラ（ユーザー操作でリトライ） ──
  const handleTapToEnable = useCallback(async () => {
    setTapToEnable(false);
    setRecordingState('warmingUp');
    await acquireCamera(facing);
    setRecordingState('idle');
  }, [acquireCamera, facing, setRecordingState]);

  // ── バックグラウンド移行 ──────────────────────
  useEffect(() => {
    const onHide = () => {
      if (!document.hidden) return;
      if (recorderRef.current?.state === 'recording') {
        committedRef.current = false;
        if (timerRef.current) clearTimeout(timerRef.current);
        if (tickRef.current) clearInterval(tickRef.current);
        recorderRef.current.stop();
      }
      if (countdown) { setCountdown(false); setCountNum(0); }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  });

  // ── 動画本数 ──────────────────────────────────
  const refreshCount = useCallback(async () => {
    if (!activeAlbumId) { setCount(0); return; }
    setCount(await countVideosByAlbum(activeAlbumId).catch(() => 0));
  }, [activeAlbumId]);

  useEffect(() => { refreshCount(); }, [refreshCount, recordingState]);

  // ── 保存 ──────────────────────────────────────
  const saveVideo = useCallback((blob: Blob, mimeType: string) => {
    if (!activeAlbumId) { setRecordingState('idle'); return; }
    scheduleIdle(async () => {
      try {
        const thumbnailBlob = await generateThumbnail(blob, mimeType);
        const video = await addVideo({
          albumId: activeAlbumId, videoBlob: blob, mimeType,
          thumbnailBlob, createdAt: Date.now(), duration: 3000,
        });
        await refreshCount();
        enterGracePeriod(video.id);
      } catch (err) {
        if ((err as DOMException)?.name === 'QuotaExceededError') {
          setSystemError('端末のストレージ容量が足りません。不要な動画やアプリを削除してください。');
        } else {
          setRecordingState('idle');
        }
      }
    });
  }, [activeAlbumId, enterGracePeriod, refreshCount, setRecordingState, setSystemError]);

  // ── 録画開始 ──────────────────────────────────
  const startRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    if (!setRecordingState('recording')) return;

    // 録画中の orientation ロック（PWAスタンドアロン環境）
    try {
      (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
        .lock?.('portrait').catch(() => {});
    } catch { /* noop */ }

    chunksRef.current  = [];
    committedRef.current = true;
    setRecKey((k) => k + 1);
    setSecText(0);

    const candidates = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    recorderRef.current = recorder;

    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
    recorder.onstop = () => {
      const actual = recorder.mimeType || mimeType || 'video/webm';
      if (committedRef.current) {
        const blob = new Blob(chunksRef.current, { type: actual });
        chunksRef.current = [];
        setRecordingState('saving');
        saveVideo(blob, actual);
      } else {
        chunksRef.current = [];
        setRecordingState('idle');
      }
    };
    recorder.start();

    const t0 = Date.now();
    tickRef.current = setInterval(() => {
      setSecText(Math.min(3, Math.floor((Date.now() - t0) / 1000)));
    }, 100);
    timerRef.current = setTimeout(() => {
      if (tickRef.current) clearInterval(tickRef.current);
      committedRef.current = true;
      recorderRef.current?.stop();
    }, REC_MS);
  }, [saveVideo, setRecordingState]);

  // ── トリガー ──────────────────────────────────
  const handleTrigger = useCallback(() => {
    if (!canShoot || countdown) return;
    if (timerSec === 0) { startRecording(); return; }
    setCountdown(true);
    let n = timerSec;
    setCountNum(n);
    const step = () => {
      n -= 1;
      if (n <= 0) { setCountdown(false); setCountNum(0); startRecording(); return; }
      setCountNum(n);
      timerRef.current = setTimeout(step, 1000);
    };
    timerRef.current = setTimeout(step, 1000);
  }, [canShoot, countdown, timerSec, startRecording]);

  // ── キャンセル ────────────────────────────────
  const handleCancel = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (countdown) {
      if (timerRef.current) clearTimeout(timerRef.current);
      setCountdown(false); setCountNum(0);
      return;
    }
    if (recordingState === 'recording') {
      committedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (tickRef.current) clearInterval(tickRef.current);
      recorderRef.current?.stop();
    } else if (recordingState === 'saving' || recordingState === 'gracePeriod') {
      cancelRecording();
      refreshCount();
    }
  }, [countdown, recordingState, cancelRecording, refreshCount]);

  // ── ズーム（レンズ）切替 ──────────────────────
  const [lensLoading, setLensLoading] = useState(false);

  const applyZoom = useCallback(async (z: Zoom) => {
    if (recordingState !== 'idle' || lensLoading) return;
    setZoom(z);

    // ① applyConstraints zoom が z の値に対応する範囲内の場合のみ使う
    // （範囲外の値をクランプして "成功" させない → 0.5 が 1.0 扱いになるのを防ぐ）
    const track = streamRef.current?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as
      (MediaTrackCapabilities & { zoom?: { min: number; max: number } }) | undefined;
    if (track && caps?.zoom && z >= caps.zoom.min && z <= caps.zoom.max) {
      const applied = await track.applyConstraints({
        advanced: [{ zoom: z } as MediaTrackConstraintSet],
      }).then(() => true).catch(() => false);
      if (applied) return;
    }

    // ② デバイス列挙でレンズを特定して再初期化
    // 重要: iOS はアクティブストリームが存在するときのみラベルを返すので
    //        ストリームを停止する「前に」 enumerateDevices を呼ぶ
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      setLensLoading(true);

      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoCams = devices.filter((d) => d.kind === 'videoinput' && d.label);
      const lbl = (d: MediaDeviceInfo) => d.label.toLowerCase();

      let target: MediaDeviceInfo | undefined;
      if (z === 0.5) {
        target = videoCams.find((d) => lbl(d).includes('ultra') || lbl(d).includes('wide'));
      } else if (z === 2) {
        target = videoCams.find((d) => lbl(d).includes('telephoto') || lbl(d).includes('tele') || lbl(d).includes('2x'));
      } else {
        // 1x: ultra・telephoto・front を含まないバックカメラ
        target = videoCams.find(
          (d) => !lbl(d).includes('ultra') && !lbl(d).includes('telephoto') && !lbl(d).includes('front'),
        );
      }

      if (!target) {
        console.warn('[TERCET] lens not found for', z, '| available:', videoCams.map((d) => d.label));
        return;
      }

      // ラベル確認後にストリームを停止してから新しいカメラを取得
      const hadAudio = (streamRef.current?.getAudioTracks().length ?? 0) > 0;
      streamRef.current?.getTracks().forEach((t) => t.stop());

      const s = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: { exact: target.deviceId },
          width:     { ideal: 1080 },
          height:    { ideal: 1440 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: hadAudio,
      });
      streamRef.current = s;
      setStream(s);
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      console.warn('[TERCET] lens switch failed:', err);
    } finally {
      setLensLoading(false);
    }
  }, [recordingState, lensLoading, setStream]);

  // ── HUD テキスト ──────────────────────────────
  const hudMap: Partial<Record<typeof recordingState, string>> = {
    recording:   `● REC 00:0${secText}`,
    saving:      '● SAVING…',
    gracePeriod: '● 取り消し可 1s',
    confirmed:   '✓ SAVED',
  };
  const hudLeft = hudMap[recordingState];

  const isRecording = recordingState === 'recording';
  // scale(zoom) は削除 — CSS拡縮ではなく物理レンズ切替を使う
  const feedTransform = facing === 'user' ? 'scaleX(-1)' : undefined;

  return (
    <div
      className="flex flex-col items-center w-full h-full overflow-hidden select-none"
      style={{
        background: 'var(--bg)',
        opacity: isActive ? 1 : 0,
        pointerEvents: isActive ? 'auto' : 'none',
        position: isActive ? 'relative' : 'absolute',
        inset: isActive ? undefined : 0,
      }}
      aria-hidden={!isActive}
    >
      <div className="grain" aria-hidden="true" />

      {/* ── Top bar ── */}
      <div className="relative z-10 flex items-center justify-between w-full px-4 h-10 flex-shrink-0">
        <button
          onClick={(e) => { e.stopPropagation(); if (recordingState === 'idle') setScreen('home'); }}
          className="flex items-center justify-center w-9 h-9"
          aria-label="menu"
        >
          <MenuIcon />
        </button>
        <span
          className="mono text-[11px] tracking-widest"
          style={{ color: mic === 'silent' ? 'var(--dim)' : 'var(--fg)' }}
        >
          {mic === 'silent' ? '✕ SILENT' : '● MIC'}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (recordingState !== 'idle') return;
            setFacing((f) => {
              const next = f === 'user' ? 'environment' : 'user';
              // インカメに切替時は 0.5x が使えないので 1x にリセット
              if (next === 'user' && zoom === 0.5) setZoom(1);
              return next;
            });
          }}
          className="flex items-center justify-center w-9 h-9"
          aria-label="flip camera"
        >
          <FlipIcon />
        </button>
      </div>

      {/* ── 4:3 Frame wrapper: 残りの縦スペースを消費し、フレームを中央寄せ ── */}
      <div className="relative z-10 flex flex-1 min-h-0 items-center justify-center w-full">
      {/* ── 4:3 Frame ── */}
      <div
        className="relative overflow-hidden"
        style={{
          aspectRatio: '3 / 4',
          /* 横幅いっぱい OR 縦に収まる幅、のどちらか小さい方 */
          width: 'min(100vw, 100%)',
          maxWidth: '100vw',
          maxHeight: '100%',
          border: '1px solid var(--hair-strong)',
        }}
        onClick={canShoot && !countdown ? handleTrigger : undefined}
      >
        {/* Live feed */}
        <video
          ref={videoRef}
          muted playsInline autoPlay
          className="absolute inset-0 w-full h-full object-cover"
          style={{ transform: feedTransform }}
        />

        {/* Placeholder (no feed) */}
        {!hasFeed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center"
            style={{ background: '#111' }}>
            <div className="mono text-sm tracking-widest" style={{ color: 'var(--dim)' }}>
              4:3 LIVE
            </div>
            <div className="mono text-[10px] mt-1" style={{ color: 'var(--faint)' }}>
              CAMERA PREVIEW
            </div>
          </div>
        )}

        {/* Corner ticks */}
        {(['tl','tr','bl','br'] as const).map((pos) => (
          <span key={pos} className="absolute w-3.5 h-3.5 pointer-events-none" style={{
            top:    pos.startsWith('t') ? 6  : undefined,
            bottom: pos.startsWith('b') ? 6  : undefined,
            left:   pos.endsWith('l')   ? 6  : undefined,
            right:  pos.endsWith('r')   ? 6  : undefined,
            borderTop:    pos.startsWith('t') ? '1.5px solid var(--fg)' : undefined,
            borderBottom: pos.startsWith('b') ? '1.5px solid var(--fg)' : undefined,
            borderLeft:   pos.endsWith('l')   ? '1.5px solid var(--fg)' : undefined,
            borderRight:  pos.endsWith('r')   ? '1.5px solid var(--fg)' : undefined,
          }} />
        ))}

        {/* HUD */}
        <div className="absolute top-0 left-0 right-0 flex justify-between items-center px-3 py-2 pointer-events-none">
          {hudLeft && (
            <span className="mono text-[10px] tracking-wider text-white">{hudLeft}</span>
          )}
          <span className="mono text-[10px] tracking-wider text-white ml-auto">
            ● {count} / {MAX_CLIPS}
          </span>
        </div>

        {/* Warming up overlay */}
        {recordingState === 'warmingUp' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/60 px-6 text-center">
            <span className="mono text-sm tracking-widest text-white"
              style={{ animation: 'blink 1.2s steps(1) infinite' }}>
              ● WARMING UP…
            </span>
            {permHint && (
              <span className="jp text-xs leading-relaxed"
                style={{ color: 'var(--dim)', fontWeight: 300 }}>
                カメラへのアクセスを許可してください。<br />
                ブラウザの権限ダイアログをご確認ください。
              </span>
            )}
          </div>
        )}

        {/* Countdown overlay */}
        {countdown && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40">
            <span className="mono font-bold text-white" style={{ fontSize: 96 }}>{countNum}</span>
          </div>
        )}

        {/* Limit overlay */}
        {atLimit && recordingState === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 p-8 text-center">
            <span className="mono text-4xl text-white mb-4">30 / 30</span>
            <p className="jp text-sm text-white leading-relaxed" style={{ fontWeight: 300 }}>
              アルバムの制限（30本）に達しました。<br />
              Vlogに書き出すか、新しいアルバムを作成してください。
            </p>
          </div>
        )}

        {/* TAP TO SHOOT hint */}
        {recordingState === 'idle' && !atLimit && !countdown && !tapToEnable && (
          <div className="absolute bottom-4 left-0 right-0 flex justify-center pointer-events-none">
            <span className="mono text-[11px] tracking-widest"
              style={{ color: 'var(--dim)', animation: 'blink 2s ease-in-out infinite' }}>
              TAP TO SHOOT
            </span>
          </div>
        )}

        {/* iOS フォールバック: タップしてカメラを起動 */}
        {tapToEnable && (
          <button
            onClick={handleTapToEnable}
            className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/75"
          >
            <span className="mono text-sm tracking-widest text-white"
              style={{ animation: 'blink 1.5s steps(1) infinite' }}>
              ● TAP TO ENABLE CAMERA
            </span>
            <span className="jp text-xs leading-relaxed text-center px-8"
              style={{ color: 'var(--dim)', fontWeight: 300 }}>
              カメラを起動するにはここをタップしてください。<br />
              権限ダイアログが表示されたら「許可」を選択してください。
            </span>
          </button>
        )}

        {/* Tap-to-shoot invisible layer */}
        <button
          className="absolute inset-0 w-full h-full"
          style={{ pointerEvents: canShoot && !countdown ? 'auto' : 'none' }}
          onClick={handleTrigger}
          aria-label="shoot"
          tabIndex={-1}
        />
      </div>{/* /4:3 Frame */}
      </div>{/* /Frame wrapper */}

      {/* ── Segmented controls: CSS Grid で列幅を共有 ── */}
      {/* gridTemplateColumns: max-content(ラベル) 1fr(ボタン群) */}
      {/* 同一グリッドに入れることで ZOOM/TIMER のボタン列幅が自動で揃う */}
      <div
        className="relative z-10 w-full px-4 mt-2 flex-shrink-0"
        style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 8, rowGap: 6 }}
      >
        {/* ZOOM ラベル */}
        <span className="mono text-xs tracking-widest self-center" style={{ color: 'var(--dim)' }}>ZOOM</span>
        {/* ZOOM ボタン群 */}
        <div className="flex flex-col gap-1">
          <div className="flex" style={{ border: '1px solid var(--hair-strong)' }}>
            {(facing === 'user'
              ? [{ v: 1 as Zoom, t: '1×' }, { v: 2 as Zoom, t: '2×' }]
              : [{ v: 0.5 as Zoom, t: '0.5×' }, { v: 1 as Zoom, t: '1×' }, { v: 2 as Zoom, t: '2×' }]
            ).map((o) => (
              <button
                key={String(o.v)}
                onClick={(e) => { e.stopPropagation(); applyZoom(o.v); }}
                className="mono text-sm tracking-wide transition-colors flex-1"
                style={{
                  minHeight: 44,
                  background: zoom === o.v ? 'var(--fg)' : 'transparent',
                  color:      zoom === o.v ? 'var(--bg)' : 'var(--fg)',
                }}
              >
                {o.t}
              </button>
            ))}
          </div>
          {lensLoading && (
            <span className="mono text-[9px] tracking-widest text-center" style={{ color: 'var(--dim)', animation: 'blink 0.8s steps(1) infinite' }}>
              SWITCHING…
            </span>
          )}
        </div>

        {/* TIMER ラベル */}
        <span className="mono text-xs tracking-widest self-center" style={{ color: 'var(--dim)' }}>TIMER</span>
        {/* TIMER ボタン群 */}
        <div className="flex" style={{ border: '1px solid var(--hair-strong)' }}>
          {([{ v: 0, t: 'OFF' }, { v: 3, t: '3s' }, { v: 5, t: '5s' }] as { v: TimerSec; t: string }[]).map((o) => (
            <button
              key={String(o.v)}
              onClick={(e) => { e.stopPropagation(); if (recordingState === 'idle') setTimerSec(o.v); }}
              className="mono text-sm tracking-wide transition-colors flex-1"
              style={{
                minHeight: 44,
                background: timerSec === o.v ? 'var(--fg)' : 'transparent',
                color:      timerSec === o.v ? 'var(--bg)' : 'var(--fg)',
              }}
            >
              {o.t}
            </button>
          ))}
        </div>
      </div>

      {/* ── Shutter + Cancel ── */}
      <div className="relative z-10 flex flex-col items-center mt-2 flex-shrink-0">
        {/* Cancel slot */}
        <div className="h-10 flex items-center justify-center">
          {cancellable && (
            <button
              onClick={handleCancel}
              className="mono text-sm tracking-widest text-white px-6 py-1"
              style={{ border: '1px solid var(--hair-strong)' }}
            >
              [ CANCEL ]
            </button>
          )}
        </div>

        {/* Shutter button */}
        <button
          onClick={handleTrigger}
          disabled={!canShoot && !isRecording}
          className="relative flex items-center justify-center mt-2"
          style={{ pointerEvents: (canShoot || isRecording) ? 'auto' : 'none', width: 72, height: 72 }}
          aria-label="shutter"
        >
          {/* SVG gauge ring */}
          <svg viewBox="0 0 72 72" className="absolute inset-0 w-full h-full" aria-hidden>
            <circle cx="36" cy="36" r="34" fill="none"
              stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
            {isRecording && (
              <circle
                key={recKey}
                cx="36" cy="36" r="34"
                fill="none" stroke="#ffffff" strokeWidth="2"
                strokeDasharray="213.6" strokeDashoffset="213.6"
                strokeLinecap="round"
                transform="rotate(-90 36 36)"
                style={{ animation: `recGauge ${REC_MS}ms linear forwards` }}
              />
            )}
          </svg>
          {/* Inner shape: circle → square morph when recording */}
          <span
            className="block transition-all duration-200"
            style={{
              background: atLimit ? 'var(--dim)' : 'var(--fg)',
              width:  isRecording ? 26 : 56,
              height: isRecording ? 26 : 56,
              borderRadius: isRecording ? 5 : '50%',
              animation: isRecording ? 'recPulse 1s ease-in-out infinite' : undefined,
            }}
          />
        </button>

        {/* Caption */}
        <span className="mono text-[10px] mt-2 tracking-widest" style={{ color: 'var(--dim)' }}>
          {atLimit ? 'LOCKED' : '3.0s HOLD'}
        </span>
      </div>
    </div>
  );
}
