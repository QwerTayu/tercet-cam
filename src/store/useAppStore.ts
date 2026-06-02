import { create } from 'zustand';
import { db, touchAlbum } from '@/lib/db';

export type ScreenType = 'camera' | 'home' | 'gallery' | 'editor';

// 録画制御の状態マシン（競合・誤爆防止用）
export type RecordingState =
  | 'warmingUp' // カメラ初期化・権限チェック中
  | 'idle' // 撮影待機状態
  | 'recording' // 3秒録画中
  | 'saving' // requestIdleCallback による IndexedDB/サムネイル生成処理中
  | 'gracePeriod' // 1秒間の保存取り消し猶予期間
  | 'confirmed' // 保存完全確定状態
  | 'error'; // エラー発生

const GRACE_PERIOD_MS = 1000;

/**
 * 許可された状態遷移マップ。
 * 逆行や飛び越しを防ぎ、レースコンディションを構造的に排除する。
 */
const VALID_TRANSITIONS: Record<RecordingState, RecordingState[]> = {
  warmingUp: ['idle', 'error'],
  idle: ['recording', 'warmingUp', 'error'],
  recording: ['saving', 'idle', 'error'], // idle: キャンセル/バックグラウンド破棄
  saving: ['gracePeriod', 'idle', 'error'],
  gracePeriod: ['confirmed', 'idle', 'error'], // idle: キャンセル
  confirmed: ['idle'],
  error: ['warmingUp', 'idle'],
};

interface AppState {
  // ---- 画面・録画状態 ----
  currentScreen: ScreenType;
  recordingState: RecordingState;
  activeAlbumId: string | null;
  systemError: string | null;

  // ---- 内部保持（非リアクティブに近い参照保持） ----
  pendingConfirmTimeoutId: ReturnType<typeof setTimeout> | null;
  pendingVideoId: string | null; // 確定/キャンセル対象の動画ID
  mediaStream: MediaStream | null;

  // ---- 画面遷移 ----
  setScreen: (screen: ScreenType) => void;

  // ---- 状態遷移（ガード付き） ----
  setRecordingState: (state: RecordingState) => boolean;

  // ---- アクティブアルバム ----
  setActiveAlbum: (id: string | null) => void;

  // ---- エラー ----
  setSystemError: (message: string | null) => void;

  // ---- ストリーム保持 ----
  setStream: (stream: MediaStream | null) => void;

  // ---- 猶予期間ライフサイクル ----
  enterGracePeriod: (videoId: string) => void;
  confirmRecording: () => void;
  cancelRecording: () => void;
  clearPendingTimeout: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  currentScreen: 'camera',
  recordingState: 'warmingUp',
  activeAlbumId: null,
  systemError: null,

  pendingConfirmTimeoutId: null,
  pendingVideoId: null,
  mediaStream: null,

  setScreen: (screen) => set({ currentScreen: screen }),

  setRecordingState: (next) => {
    const current = get().recordingState;
    if (current === next) return true;
    if (!VALID_TRANSITIONS[current].includes(next)) {
      // 不正な遷移は実行せず警告のみ（状態マシンの一貫性を守る）
      console.warn(`[TERCET] Invalid recording transition: ${current} → ${next}`);
      return false;
    }
    set({ recordingState: next });
    return true;
  },

  setActiveAlbum: (id) => set({ activeAlbumId: id }),

  setSystemError: (message) =>
    set({ systemError: message, recordingState: message ? 'error' : get().recordingState }),

  setStream: (stream) => set({ mediaStream: stream }),

  /**
   * saving 完了後に呼ぶ。1秒の猶予タイマーを張り、満了で自動確定する。
   * タイマーIDは必ずストアに保持し、キャンセル時に clearTimeout できるようにする。
   */
  enterGracePeriod: (videoId) => {
    // 既存タイマーが残っていれば先に破棄（多重防止）
    const existing = get().pendingConfirmTimeoutId;
    if (existing) clearTimeout(existing);

    if (!get().setRecordingState('gracePeriod')) return;

    const timeoutId = setTimeout(() => {
      get().confirmRecording();
    }, GRACE_PERIOD_MS);

    set({ pendingConfirmTimeoutId: timeoutId, pendingVideoId: videoId });
  },

  /**
   * 猶予満了による確定。アルバムの lastUpdatedAt を更新し idle に戻す。
   */
  confirmRecording: () => {
    const { pendingConfirmTimeoutId, pendingVideoId, activeAlbumId } = get();
    if (pendingConfirmTimeoutId) clearTimeout(pendingConfirmTimeoutId);

    get().setRecordingState('confirmed');

    if (activeAlbumId) {
      // 非同期確定（失敗してもUIは進める）
      touchAlbum(activeAlbumId).catch((e) =>
        console.warn('[TERCET] touchAlbum failed', e),
      );
    }

    set({ pendingConfirmTimeoutId: null, pendingVideoId: null });
    get().setRecordingState('idle');
  },

  /**
   * 猶予期間中のキャンセル。
   * レースコンディション破壊の順序を厳守する：
   *   1. 確定タイマーを完全に止める
   *   2. ストア内IDをクリアして確定処理が走らない状態にする
   *   3. その後で IndexedDB から物理削除する
   */
  cancelRecording: () => {
    const { pendingConfirmTimeoutId, pendingVideoId } = get();

    // 1 & 2. 確定処理を完全に遮断
    if (pendingConfirmTimeoutId) clearTimeout(pendingConfirmTimeoutId);
    set({ pendingConfirmTimeoutId: null, pendingVideoId: null });

    // 3. 確定が絶対に走らない状態にしてから削除
    if (pendingVideoId) {
      db.transaction('rw', db.videos, async () => {
        await db.videos.delete(pendingVideoId);
      }).catch((e) => console.warn('[TERCET] cancel delete failed', e));
    }

    get().setRecordingState('idle');
  },

  clearPendingTimeout: () => {
    const id = get().pendingConfirmTimeoutId;
    if (id) clearTimeout(id);
    set({ pendingConfirmTimeoutId: null });
  },
}));
