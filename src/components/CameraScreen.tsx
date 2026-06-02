'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { addVideo, countVideosByAlbum } from '@/lib/db';
import { generateThumbnail, scheduleIdle } from '@/lib/utils';

const MAX_VIDEOS = 30;
const RECORD_MS = 3000;
const DURATION = 3000;

type FacingMode = 'user' | 'environment';
type Zoom = 0.5 | 1 | 2;
type TimerSec = 0 | 3 | 5;

interface Props {
  isActive: boolean;
}

/**
 * 撮影画面。インビジブル常駐型（unmount / display:none / hidden は禁止）。
 * 非表示時は親から isActive=false を受け、opacity:0 / pointer-events:none で隠す。
 */
export default function CameraScreen({ isActive }: Props) {
  const recordingState = useAppStore((s) => s.recordingState);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const setRecordingState = useAppStore((s) => s.setRecordingState);
  const setStream = useAppStore((s) => s.setStream);
  const setSystemError = useAppStore((s) => s.setSystemError);
  const enterGracePeriod = useAppStore((s) => s.enterGracePeriod);
  const cancelRecording = useAppStore((s) => s.cancelRecording);
  const setScreen = useAppStore((s) => s.setScreen);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committedRef = useRef(false);

  const [facingMode, setFacingMode] = useState<FacingMode>('user');
  const [zoom, setZoom] = useState<Zoom>(1);
  const [timerSec, setTimerSec] = useState<TimerSec>(0);
  const [videoCount, setVideoCount] = useState(0);
  const [silentMode, setSilentMode] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0); // 録画経過秒（表示用）

  const isLimitReached = videoCount >= MAX_VIDEOS;

  // ---- カメラ初期化（warmingUp）。マイク拒否時は Silent Mode へ自動フォールバック ----
  const initCamera = useCallback(
    async (mode: FacingMode) => {
      setRecordingState('warmingUp');

      // 既存ストリームを停止
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      const videoConstraints: MediaTrackConstraints = {
        width: { ideal: 1080 },
        height: { ideal: 1440 },
        frameRate: { ideal: 30, max: 30 },
        facingMode: mode,
      };

      // 1回目: audio あり。マイク拒否なら audio:false で最大2回再試行（Silent Mode）
      const attempts: MediaStreamConstraints[] = [
        { video: videoConstraints, audio: true },
        { video: videoConstraints, audio: false },
        { video: videoConstraints, audio: false },
      ];

      let lastError: unknown = null;
      for (let i = 0; i < attempts.length; i++) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(attempts[i]);
          streamRef.current = stream;
          setStream(stream);
          setSilentMode(!attempts[i].audio);
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play().catch(() => {});
          }
          setRecordingState('idle');
          return;
        } catch (err) {
          lastError = err;
          const name = (err as DOMException)?.name;
          // カメラ自体が拒否/不在なら即フォールバック画面へ
          if (name === 'NotAllowedError' && i === 0) {
            // マイク拒否の可能性 → audio:false で再試行を続ける
            continue;
          }
          if (name === 'NotFoundError' || name === 'NotReadableError') {
            break;
          }
        }
      }

      console.error('[TERCET] camera init failed', lastError);
      setSystemError('カメラを初期化できませんでした。権限を確認してください。');
    },
    [setRecordingState, setStream, setSystemError],
  );

  // 初回マウント時にカメラ起動（常駐コンポーネントなので1度だけ）
  useEffect(() => {
    initCamera(facingMode);
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
    // facingMode 変更時の再初期化は switchCamera 側で明示的に行う
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 動画本数のリフレッシュ ----
  const refreshCount = useCallback(async () => {
    if (!activeAlbumId) {
      setVideoCount(0);
      return;
    }
    try {
      setVideoCount(await countVideosByAlbum(activeAlbumId));
    } catch {
      /* noop */
    }
  }, [activeAlbumId]);

  useEffect(() => {
    refreshCount();
  }, [refreshCount, recordingState]);

  // ---- バックグラウンド移行: 録画中なら即停止して破棄 ----
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && recorderRef.current?.state === 'recording') {
        committedRef.current = false; // 破棄
        if (recordTimeoutRef.current) clearTimeout(recordTimeoutRef.current);
        recorderRef.current.stop();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // ---- 保存処理（saving）。requestIdleCallback でメインスレッドを空ける ----
  const saveVideo = useCallback(
    (blob: Blob, mimeType: string) => {
      if (!activeAlbumId) {
        setRecordingState('idle');
        return;
      }
      scheduleIdle(async () => {
        try {
          const thumbnailBlob = await generateThumbnail(blob, mimeType);
          const video = await addVideo({
            albumId: activeAlbumId,
            videoBlob: blob,
            mimeType,
            thumbnailBlob,
            createdAt: Date.now(),
            duration: DURATION,
          });
          await refreshCount();
          // 保存確定 → 1秒猶予期間へ
          enterGracePeriod(video.id);
        } catch (err) {
          const name = (err as DOMException)?.name;
          if (name === 'QuotaExceededError') {
            setSystemError('端末のストレージ容量が足りません。不要な動画やアプリを削除してください。');
          } else {
            console.error('[TERCET] save failed', err);
            setRecordingState('idle');
          }
        }
      });
    },
    [activeAlbumId, enterGracePeriod, refreshCount, setRecordingState, setSystemError],
  );

  // ---- 録画開始 ----
  const beginRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    if (useAppStore.getState().recordingState !== 'idle') return;
    if (isLimitReached) return;

    if (!setRecordingState('recording')) return;

    // 録画中の向き固定（スタンドアロン環境のみ有効。タブ環境はCSSで担保）
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
      };
      orientation.lock?.('portrait').catch(() => {});
    } catch {
      /* noop */
    }

    chunksRef.current = [];
    committedRef.current = true;

    // ブラウザが対応する mimeType を選択
    const candidates = [
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';

    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    recorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorder.onstop = () => {
      const actualType = recorder.mimeType || mimeType || 'video/webm';
      if (committedRef.current) {
        const blob = new Blob(chunksRef.current, { type: actualType });
        chunksRef.current = [];
        setRecordingState('saving');
        saveVideo(blob, actualType);
      } else {
        // 破棄（キャンセル / バックグラウンド）
        chunksRef.current = [];
        setRecordingState('idle');
      }
    };

    recorder.start();

    // 経過秒の表示
    setElapsed(0);
    const startedAt = Date.now();
    const tick = setInterval(() => {
      const e = Date.now() - startedAt;
      setElapsed(Math.min(RECORD_MS, e));
      if (e >= RECORD_MS) clearInterval(tick);
    }, 100);

    recordTimeoutRef.current = setTimeout(() => {
      clearInterval(tick);
      if (recorderRef.current?.state === 'recording') {
        committedRef.current = true;
        recorderRef.current.stop();
      }
    }, RECORD_MS);
  }, [isLimitReached, saveVideo, setRecordingState]);

  // ---- トリガー（タイマーありなら先にカウントダウン） ----
  const handleTrigger = useCallback(() => {
    if (recordingState !== 'idle' || isLimitReached) return;
    if (timerSec === 0) {
      beginRecording();
      return;
    }
    let remaining = timerSec;
    setCountdown(remaining);
    const id = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(id);
        setCountdown(null);
        beginRecording();
      } else {
        setCountdown(remaining);
      }
    }, 1000);
  }, [recordingState, isLimitReached, timerSec, beginRecording]);

  // ---- キャンセル（録画中 or 猶予期間） ----
  const handleCancel = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (recordingState === 'recording') {
        committedRef.current = false;
        if (recordTimeoutRef.current) clearTimeout(recordTimeoutRef.current);
        recorderRef.current?.stop();
      } else if (recordingState === 'gracePeriod') {
        cancelRecording();
        refreshCount();
      }
    },
    [recordingState, cancelRecording, refreshCount],
  );

  // ---- カメラ設定操作（必ず stopPropagation） ----
  const switchCamera = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (recordingState !== 'idle') return;
    const next: FacingMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    initCamera(next);
  };

  const cycleZoom = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: Zoom = zoom === 1 ? 2 : zoom === 2 ? 0.5 : 1;
    setZoom(next);
    const track = streamRef.current?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: { min: number; max: number } }) | undefined;
    if (track && caps?.zoom) {
      const clamped = Math.min(caps.zoom.max, Math.max(caps.zoom.min, next));
      track.applyConstraints({ advanced: [{ zoom: clamped } as MediaTrackConstraintSet] }).catch(() => {});
    }
  };

  const cycleTimer = (e: React.MouseEvent) => {
    e.stopPropagation();
    setTimerSec((prev) => (prev === 0 ? 3 : prev === 3 ? 5 : 0));
  };

  const goHome = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (recordingState !== 'idle') return;
    setScreen('home');
  };

  const showCancel = recordingState === 'recording' || recordingState === 'gracePeriod';
  const triggerLocked = recordingState !== 'idle' || isLimitReached;
  const gaugeRatio = recordingState === 'recording' ? elapsed / RECORD_MS : 0;
  const recSeconds = Math.min(3, Math.ceil(elapsed / 1000) || (recordingState === 'recording' ? 1 : 0));

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center bg-black select-none"
      style={{
        opacity: isActive ? 1 : 0,
        pointerEvents: isActive ? 'auto' : 'none',
      }}
      aria-hidden={!isActive}
    >
      {/* 4:3 縦長プレビューフレーム（タップでトリガー） */}
      <div
        onClick={triggerLocked ? undefined : handleTrigger}
        className="relative"
        style={{
          aspectRatio: '3 / 4',
          width: 'min(100vw, 75vh)',
          pointerEvents: triggerLocked ? 'none' : 'auto',
        }}
      >
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className="h-full w-full object-cover"
          style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : undefined }}
        />

        {/* REC ゲージ（白枠が時計回りに伸びる） */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 133.33" preserveAspectRatio="none">
          <rect
            x="1"
            y="1"
            width="98"
            height="131.33"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={1 - gaugeRatio}
            opacity={recordingState === 'recording' ? 1 : 0.25}
          />
        </svg>

        {/* 上部インジケーター */}
        <div className="pointer-events-none absolute left-0 right-0 top-0 flex items-center justify-between px-3 py-2 font-mono text-xs text-white">
          <span>
            {recordingState === 'recording'
              ? `● REC 00:0${recSeconds}`
              : recordingState === 'warmingUp'
                ? '● WARMING UP...'
                : silentMode
                  ? '○ SILENT'
                  : ''}
          </span>
          <span>● {videoCount} / {MAX_VIDEOS}</span>
        </div>

        {/* カウントダウン */}
        {countdown !== null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-7xl text-white">
            {countdown}
          </div>
        )}

        {/* 上限到達メッセージ */}
        {isLimitReached && recordingState === 'idle' && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-6 text-center font-mono text-sm text-white">
            アルバムの制限（{MAX_VIDEOS}本）に達しました。Vlogに書き出すか、新しいアルバムを作成してください
          </div>
        )}
      </div>

      {/* カメラ設定UI（各ボタンは stopPropagation 必須） */}
      <div className="mt-4 flex items-center gap-4 font-mono text-xs text-white">
        <button onClick={switchCamera} className="border border-white px-3 py-2">[ FLIP ]</button>
        <button onClick={cycleZoom} className="border border-white px-3 py-2">[ {zoom}x ]</button>
        <button onClick={cycleTimer} className="border border-white px-3 py-2">
          [ {timerSec === 0 ? 'OFF' : `${timerSec}s`} ]
        </button>
        <button onClick={goHome} className="border border-white px-3 py-2">[ MENU ]</button>
      </div>

      {/* 撮影ボタン / キャンセル */}
      <div className="mt-6 flex h-16 items-center justify-center">
        {showCancel ? (
          <button
            onClick={handleCancel}
            className="border border-white px-8 py-3 font-mono text-sm text-white"
          >
            [ CANCEL ]
          </button>
        ) : (
          <button
            onClick={handleTrigger}
            disabled={triggerLocked}
            style={{ pointerEvents: triggerLocked ? 'none' : 'auto' }}
            className="border border-white px-8 py-3 font-mono text-sm text-white disabled:opacity-40"
          >
            [ SHOOT ]
          </button>
        )}
      </div>
    </div>
  );
}
