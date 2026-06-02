# Handoff: TERCET — 3秒動画Vlog PWA（全4画面）

## Overview

**TERCET**（ターセット）は「起動して3秒を残す」コンセプトのPWA Vlogアプリ。  
3秒動画を「映像短歌」として積層する瞬間採集デバイス。

- **プラットフォーム:** iOS / Android 対応 Cross-browser PWA
- **技術スタック（実装先）:** Next.js App Router + Zustand + Dexie.js (IndexedDB) + ffmpeg.wasm
- **リポジトリ:** https://github.com/QwerTayu/tercet-cam

---

## About the Design Files

`screens/` および `*.html` ファイルは **高品質デザインリファレンス（HiFi プロトタイプ）** です。  
HTML + React (Babel in-browser) で書かれており、そのままプロダクションには使えません。

**開発者タスク:** これらのデザインを、既存の Next.js + Tailwind（または確立済みのスタイリング手法）+ Zustand 環境で **ピクセル精度で再現** してください。HTML をそのままコピーするのではなく、デザインの意図を実装環境のパターンに沿って移植してください。

---

## Fidelity

**High-fidelity（ピクセル精度）**  
色・タイポグラフィ・スペーシング・インタラクション・状態マシンがすべて確定済みです。  
デザインファイルをそのまま視覚的な仕様書として使用してください。

---

## Design Identity

### 世界観
- **配色:** 完全モノトーン（漆黒のUI × 純白のクロム）+ **4:3フルカラー動画のみが唯一の色**
- **コントラスト:** 黒地に白テキスト/枠線。アクティブ要素は白黒反転
- **フォント:**
  - ワードマーク/セリフアクセント: `Tinos` (Times New Roman 互換 / Google Fonts)
  - UIクロム・ラベル・モノスペース: `Share Tech Mono` (Google Fonts)
  - 日本語テキスト: `Noto Sans JP` weight 300/400 (Google Fonts)
- **テクスチャ:** SVG feTurbulence fractalNoise を opacity 0.05 で黒地に重ねた film grain

### デザイントークン

```css
:root {
  --bg:          #000000;                   /* 漆黒 — アプリ全背景 */
  --fg:          #ffffff;                   /* 純白 — テキスト・枠線・アイコン */
  --hair:        rgba(255,255,255,0.16);    /* 薄いセパレーター */
  --hair-strong: rgba(255,255,255,0.34);    /* 通常のボーダー */
  --dim:         rgba(255,255,255,0.50);    /* セカンダリテキスト */
  --faint:       rgba(255,255,255,0.32);    /* 三次テキスト・フッター */
}
```

### タイポグラフィスケール

| 用途 | フォント | サイズ | Weight | Letter-spacing |
|------|----------|--------|--------|----------------|
| ワードマーク "TERCET" | Tinos | 54px | 700 | 0.26em |
| タグライン | Share Tech Mono | 10px | 400 | 0.32em |
| セクションヘッダー | Share Tech Mono | 10.5px | 400 | 0.24em |
| アルバム名（日本語） | Noto Sans JP | 14.5px | 400 | — |
| ボタンラベル | Share Tech Mono | 13–17px | 400 | 0.22–0.34em |
| HUD / REC タイマー | Share Tech Mono | 10–12px | 400 | 0.14em |
| フッターメタ | Share Tech Mono | 9px | 400 | 0.22em |

---

## Navigation Flow

```
Home ──[ SHOOT ]──────────────▶ Camera ──[ ≡ MENU ]──▶ Home
Home ──[ ALBUMS ]─────────────▶ Gallery ──[ ← ]────────▶ Home
Gallery ──[ このアルバムをVlogにする ]─▶ Editor ──[ ← ]──▶ Gallery
```

Zustand `currentScreen: 'camera' | 'home' | 'gallery' | 'editor'` で管理（設計仕様書 §1.2）。  
CameraScreen は **アンマウント禁止 / display:none 禁止** — `opacity:0; pointer-events:none; position:absolute` で非表示（iOS Chrome の stream フリーズ回避）。

---

## Screen 1 — Home (`HomeScreen.tsx`)

### レイアウト（portrait, 全高）

```
┌─────────────────────────────┐
│ [FREE · PWA]   ▓▓░░░ IDB   │  ← meta row (mono, 10px, dim)
│                             │
│         T E R C E T         │  ← wordmark (Tinos 54px 700, tracking 0.26em)
│        ─────────────        │  ← hairline rule (46px wide, --hair-strong)
│    3 SEC VLOG · 映像短歌    │  ← tagline (mono 10px, tracking 0.32em, dim)
│                             │
│ ALBUMS  2/3   [≡] [▦]      │  ← section header + view toggle
│ ┌─────────────────────────┐ │
│ │ ＋  新規アルバム作成    │ │  ← first row = new-album action
│ │ ●  アルバム(2026/06/02) │ │  ← active album (inverted: white bg, black text)
│ │ ○  鎌倉 5月  FULL 30/30│ │  ← full album
│ └─────────────────────────┘ │
│                             │
│  ┌─────────────────────┐   │
│  │ ● SHOOT             │   │  ← primary CTA (inverted: white fill, black text)
│  └─────────────────────┘   │
│  ┌─────────────────────┐   │
│  │   ALBUMS            │   │  ← secondary CTA (outline: black bg, white border)
│  └─────────────────────┘   │
│  IndexedDB · MVP 0.1 · ...  │  ← footer (9px, --faint)
└─────────────────────────────┘
```

### アルバムリスト行（height: 50px）

| 状態 | 背景 | テキスト | ボーダー |
|------|------|----------|----------|
| 通常 | transparent | --fg | border-bottom: 1px --hair |
| アクティブ | #ffffff | #000000 | border-bottom: 1px --hair |
| 新規作成行 | transparent | --dim | border-bottom: 1px --hair |

行の構成（左→右）:
- `● / ○` ドット（7px circle, filled=active）
- アルバム名（Noto Sans JP 14.5px, flex:1, overflow:ellipsis）
- `XX / 30` カウント（Share Tech Mono 12px, --dim）
- `FULL` バッジ（9px, border 1px, opacity 0.7）— 30/30 時のみ
- `✎` 編集ボタン（14px, opacity 0.5 → 1 on hover）

### ギャラリービュー（トグル切替）

2列グリッド（`grid-template-columns: 1fr 1fr; gap: 10px`）。  
各タイル: `aspect-ratio: 3/4; border: 1px solid --hair`。アクティブ: `border-color: --fg`。  
タイル内: 対角ストライプ背景 + 中央にクリップ数（32–36px mono） + `/ 30 CLIPS`（8.5px）  
メタ下段: アルバム名（Noto Sans JP 11.5px）+ `✎`。

### 表示切替トグル

```
[≡ LIST] [▦ GALLERY]   ← 28×21px ボタン × 2、border 1px --hair-strong
```
アクティブ: `background: --fg; color: --bg`

### モーダル（新規作成 / リネーム）

- `position: absolute; inset: 0; background: rgba(0,0,0,0.72); backdrop-filter: blur(2px)`
- モーダル本体: `background: --bg; border: 1px solid --fg; padding: 22px 20px`
- ラベル: `10px mono, letter-spacing: 0.24em, --dim`
- 入力: `background: none; border-bottom: 1px solid --hair-strong; color: --fg; 16px`
- カーソル: `8×18px white rect, animation: blink 1.05s steps(1) infinite`
- ボタン2つ（`height: 46px`）: `[ CANCEL ]` ghost / `[ SAVE ]` inverted

### 自動命名ロジック

```typescript
// base = `アルバム(yyyy/mm/dd)`
// 同日重複時 → `アルバム(yyyy/mm/dd)-2`, `-3` ...
function genAlbumName(albums: Album[]): string {
  const base = `アルバム(${todayStr()})`;
  const titles = new Set(albums.map(a => a.title));
  if (!titles.has(base)) return base;
  let n = 2;
  while (titles.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
```

### PWAインストールバナー（iOS非スタンドアロン初回のみ）

```
[⊕] ホーム画面に追加して開始  [↑] [✕]
```
`position: absolute; bottom: 24px; left: 16px; right: 16px; border: 1px solid --hair-strong`  
`animation: bannerIn 0.4s ease 0.3s both` (opacity 0 → 1, translateY 10 → 0)

---

## Screen 2 — Camera (`CameraScreen.tsx`)

### 重要: インビジブル常駐設計

```tsx
// アンマウント / display:none / hidden 属性 → すべて禁止（iOS Chrome でstream凍結）
<div style={{
  opacity: isActive ? 1 : 0,
  pointerEvents: isActive ? 'auto' : 'none',
  position: isActive ? 'relative' : 'absolute',
}} />
```

### レイアウト

```
┌─────────────────────────────┐
│ [≡]    ● MIC         [↺]   │  ← top bar (40px)
│                             │
│ ┌─────────────────────────┐ │
│ │ ● REC 00:01  ● 29/30   │ │  ← HUD (in-frame, top)
│ │                         │ │
│ │    4:3 LIVE PREVIEW     │ │  ← 4:3 video feed / placeholder
│ │       (full colour)     │ │
│ │                         │ │
│ │        TAP TO SHOOT     │ │  ← idle hint (bottom, pulsing)
│ └─────────────────────────┘ │
│                             │
│  ZOOM       │  TIMER        │
│ [0.5×][1×][2×] │ [OFF][3s][5s] │  ← segmented controls
│                             │
│      [ CANCEL ]             │  ← 録画中・猶予期間のみ表示
│         ◯                   │  ← shutter (72px circle)
│                             │      リング = RECゲージ
│       3.0s HOLD             │
└─────────────────────────────┘
```

### 4:3 フレーム

- `aspect-ratio: 3/4; border: 1px solid --hair-strong; overflow: hidden`
- 内部: `<video muted playsInline autoPlay>` + placeholder（diagonal stripe + "4:3 LIVE"）
- フロントカメラ: `transform: scaleX(-1)` でミラー
- コーナーティック: 4隅に `14×14px` の白L字（`border-top/left: 1.5px solid --fg`）

### 状態マシン

```typescript
type RecordingState =
  | 'warmingUp'    // カメラ初期化中 → "● WARMING UP..." overlay
  | 'idle'         // 撮影待機 → "TAP TO SHOOT" hint
  | 'recording'    // 3秒録画中 → RECゲージ、タイマー、[CANCEL]
  | 'saving'       // IndexedDB書き込み中（requestIdleCallback）→ [CANCEL]
  | 'gracePeriod'  // 1秒猶予 → [CANCEL] 維持
  | 'confirmed'    // 保存確定 → "✓ SAVED" flash
  | 'countdown'    // セルフタイマー → 大型数字オーバーレイ
  | 'error';       // エラー

// タイマー定数
const REC_MS    = 3000;  // 録画時間
const SAVE_MS   = 420;   // save処理バッファ
const GRACE_MS  = 1000;  // キャンセル猶予
const CONFIRM_MS = 320;  // "✓ SAVED" 表示時間
```

### RECゲージ（シャッターリング上）

```tsx
// シャッターボタン内に SVG を absolute inset-0 で配置
<svg viewBox="0 0 72 72" style={{position:'absolute',inset:0,width:'100%',height:'100%'}}>
  {/* トラック（常時表示） */}
  <circle cx="36" cy="36" r="34" fill="none"
    stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
  {/* ゲージ（録画中のみ）12時方向スタート → 時計回り */}
  {isRecording && (
    <circle cx="36" cy="36" r="34" fill="none"
      stroke="#ffffff" strokeWidth="2"
      strokeDasharray="213.6" strokeDashoffset="213.6"
      strokeLinecap="round"
      transform="rotate(-90 36 36)"
      style={{ animation: 'recGauge 3s linear forwards' }}
    />
  )}
</svg>
// @keyframes recGauge { to { stroke-dashoffset: 0; } }
```

### シャッターボタン

```
通常: 72px circle, border: none, SVGトラック白リング、内円 56px 白
録画中: 内円 → 26×26px rounded-square (transition 0.18s), recPulse animation
ロック: opacity 0.32, 内円 --dim
```

### getUserMedia / Silent Mode フォールバック

```typescript
// 試行順: audio:true → audio:false (× 2) → カメラのみ (Silent Mode)
const attempts = [
  { video: videoConstraints, audio: true },
  { video: videoConstraints, audio: false },
  { video: videoConstraints, audio: false },
];
// 全失敗 → setSystemError(...)
// audio:false 成功 → setSilentMode(true), "○ SILENT" 表示
```

### コントロールボタン

| ボタン | 動作 | 注意 |
|--------|------|------|
| `[≡]` | home画面へ | `e.stopPropagation()` 必須（録画誤発火防止） |
| `[↺]` | 前後カメラ切替 | idle時のみ有効、再初期化発火 |
| ZOOM seg | 0.5× / 1× / 2× | `track.applyConstraints({advanced:[{zoom}]})` |
| TIMER seg | OFF / 3s / 5s | idle時のみ有効 |

---

## Screen 3 — Gallery (`GalleryScreen.tsx`)

### レイアウト

```
┌─────────────────────────────┐
│ [←]  アルバム(2026/06/02)  ↓ZIP │
│       8 / 30 CLIPS          │
├─────────────────────────────┤
│ [01][02][03] ← 3列グリッド  │
│ [04][05][06]   各 3:4 ratio │
│ [07][08]                    │
├─────────────────────────────┤
│ [ このアルバムをVlogにする ] │
└─────────────────────────────┘
```

### グリッドセル

```
display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px
```

各セル: `aspect-ratio: 3/4; border: 1px solid --hair; overflow: hidden`  
- サムネイル: `thumbnailBlob` → `URL.createObjectURL()` → `<img>`
- 下部オーバーレイ: `01` ラベル (9px mono) + `3.0s` (9px, --dim)
- **アンマウント時に `URL.revokeObjectURL()` を全解放** （メモリリーク防止）

### IntersectionObserver 遅延描画

```typescript
useEffect(() => {
  const el = ref.current;
  if (!el) return;
  // 同期フォールバック: すでにビューポート内ならすぐ表示
  const rect = el.getBoundingClientRect();
  if (rect.top < window.innerHeight) { setVisible(true); return; }
  // IO: スクロールで入ってきたら表示
  const io = new IntersectionObserver(
    ([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } },
    { threshold: 0.1 }
  );
  io.observe(el);
  return () => io.disconnect();
}, []);
```

### ライトボックス（タップで拡大）

`position: absolute; inset: 0; z-index: 20; background: rgba(0,0,0,0.88)`  
- サムネイル最大幅 260px、3:4 ratio、中央配置
- メタ: `01 / 8`（13px）、撮影時刻（10px, --dim）、`3.0s · 1080p · 4:3`（9.5px, --faint）
- `[✕]` ボタン: top-right, `34×34px, border: 1px --hair-strong`

### ZIP ダウンロード（クライアントサイド）

```typescript
// jszip ライブラリを使用して Blob 配列を ZIP に
import JSZip from 'jszip';
const zip = new JSZip();
videos.forEach((v, i) => {
  const ext = v.mimeType.includes('mp4') ? 'mp4' : 'webm';
  zip.file(`clip_${String(i+1).padStart(2,'0')}.${ext}`, v.videoBlob);
});
const content = await zip.generateAsync({ type: 'blob' });
// → download trigger
```

---

## Screen 4 — Editor (`EditorScreen.tsx`)

### レイアウト

```
┌─────────────────────────────┐
│ [←]  EDITOR                 │
│      アルバム(2026/06/02)  8 CLIPS · 24.0s │
├─────────────────────────────┤
│ ┌─────────────────────────┐ │
│ │  01/8  08:04            │ │  ← preview frame (3:4, max-height 340px)
│ │  フルカラーサムネイル    │ │
│ │        ▶               │ │
│ │ ━━━━━━━━━━━━━━━━━━━━━  │ │  ← clip progress bar
│ └─────────────────────────┘ │
│ ◁  ◉  ▷              00s/24.0s │  ← transport controls
│ [01][02][03][04][05][06]...  │  ← timeline strip (horizontal scroll)
├─────────────────────────────┤
│ concat only · no re-encode  │
│ [ GENERATE VLOG ]           │
└─────────────────────────────┘
```

### プレビュープレイヤー

- クリップをタイムライン順に再生（3秒/clip）
- `setInterval` で 50ms ごとにクリップ内進捗 `clipProg` を更新
- クリップ末尾で自動前進、最終クリップ後に停止

### タイムラインストリップ

`display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none`  
各サムネイル: `width: 46px; height: 61px; border: 1px solid --hair`  
アクティブ: `border-color: --fg`

### エクスポート状態マシン

```
idle ──[ GENERATE VLOG ]──▶ processing ──▶ ready
                              │
                        [ CANCEL ]
                              │
                           ▼ idle
```

### ffmpeg.wasm Concat 処理（Web Worker 分離）

```typescript
// src/workers/ffmpeg.worker.ts
// アプリ起動時の idle タイミングで ffmpeg.load() をプリロード
// メインスレッドから postMessage で操作

// コーデック統一確認後 concat のみ（-c copy）
// input.txt を使った ffmpeg concat demuxer 方式
const concatList = clips.map(c => `file '${c.name}'`).join('\n');
await ffmpeg.writeFile('list.txt', concatList);
await ffmpeg.exec(['-f','concat','-safe','0','-i','list.txt','-c','copy','output.mp4']);
const data = await ffmpeg.readFile('output.mp4');
```

### エクスポート UI

```
ready 状態:
┌────────────────────────────┐
│ ✓                          │
│ VLOG READY                 │
│ 24.0s · 1080p · 4:3        │
├────────────────────────────┤
│ [↓ DOWNLOAD] [↑ SHARE]     │
│           [ 再生成 ]       │
└────────────────────────────┘
```

- `↓ DOWNLOAD`: `URL.createObjectURL(mp4Blob)` → `<a download>` 発火
- `↑ SHARE`: `navigator.share({ files: [mp4File], title: 'TERCET Vlog' })` (iOS優先)

---

## State Management（Zustand）

設計仕様書 §1.2 参照。

```typescript
interface AppState {
  currentScreen: 'camera' | 'home' | 'gallery' | 'editor';
  recordingState: RecordingState;
  activeAlbumId: string | null;
  systemError: string | null;
  pendingConfirmTimeoutId: ReturnType<typeof setTimeout> | null;

  setScreen: (s: ScreenType) => void;
  setRecordingState: (s: RecordingState) => boolean; // false = 遷移拒否
  setStream: (s: MediaStream) => void;
  enterGracePeriod: (videoId: string) => void;
  cancelRecording: () => void;
  clearPendingTimeout: () => void;
}
```

---

## Data Layer（IndexedDB via Dexie.js）

```typescript
// lib/db.ts
db.version(1).stores({
  albums: 'id, title, createdAt, lastUpdatedAt',
  videos: 'id, albumId, createdAt, order',
});

interface Video {
  id: string;
  albumId: string;
  videoBlob: Blob;
  mimeType: string;       // 'video/mp4' | 'video/webm;codecs=vp8' など
  thumbnailBlob: Blob;    // 240×320 JPEG, quality 0.6
  createdAt: number;
  duration: number;       // 3000 固定
  order: number;
}
```

### サムネイル生成（iOS Chrome のシーク直後の空白バグ回避）

```typescript
export async function generateThumbnail(blob: Blob, mimeType: string): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.src = url;
  await new Promise<void>(res => video.addEventListener('loadeddata', () => res(), {once:true}));
  video.currentTime = 0.1;
  await new Promise<void>(res => video.addEventListener('seeked', () => res(), {once:true}));
  const canvas = document.createElement('canvas');
  canvas.width = 240; canvas.height = 320;
  canvas.getContext('2d')!.drawImage(video, 0, 0, 240, 320);
  return new Promise(res => canvas.toBlob(b => res(b!), 'image/jpeg', 0.6));
}
```

---

## Edition Boundaries（無料 PWA vs 有料ネイティブ）

| 機能 | 無料PWA（このスコープ） | 有料ネイティブ |
|------|-------------------------|----------------|
| 撮影秒数 | **3秒固定** | 3 / 5 / 9秒（可変） |
| ストレージ | **IndexedDB** | スマホ本体 |
| 上限 | **アルバム3本 / 30clip** | 無制限 |
| 編集 | **concat only** | crop / filter / BGM |

---

## Error Handling

| エラー | 対応 |
|--------|------|
| `QuotaExceededError` | "端末のストレージ容量が足りません" モノトーン表示 |
| camera permission denied | FallbackScreen + 再試行誘導 |
| mic denied only | Silent Mode（`audio:false` で自動再試行） |
| background during recording | `visibilitychange` → 録画即停止・Blob 破棄 |

---

## Orphan Cleanup（起動時）

```typescript
// アプリ起動時の idle タイミングで実行
async function cleanOrphans() {
  const albumIds = new Set((await db.albums.toArray()).map(a => a.id));
  const orphanVideos = await db.videos
    .filter(v => !albumIds.has(v.albumId) || !v.videoBlob || v.duration < 500)
    .toArray();
  await db.transaction('rw', db.videos, () =>
    Promise.all(orphanVideos.map(v => db.videos.delete(v.id)))
  );
}
```

---

## Files in This Package

```
design_handoff_tercet/
├── README.md                   ← このファイル（実装仕様書）
├── TERCET Home.html            ← ホーム画面プロトタイプ（開く→ブラウザで確認可）
├── TERCET Camera.html          ← 撮影画面プロトタイプ
├── TERCET Gallery.html         ← 動画一覧画面プロトタイプ
├── TERCET Editor.html          ← 編集・書き出し画面プロトタイプ
├── screens/
│   ├── home-screen.jsx         ← ホーム画面 Reactコンポーネント
│   ├── camera-screen.jsx       ← 撮影画面 Reactコンポーネント（状態マシン含む）
│   ├── gallery-screen.jsx      ← 一覧画面 Reactコンポーネント
│   └── editor-screen.jsx       ← エディター Reactコンポーネント（concat進行シミュレーション）
├── frames/
│   └── ios-frame.jsx           ← iPhoneフレーム（デザイン参照用のみ）
└── docs/
    ├── 要件定義書.md            ← PM確定仕様（原本）
    └── 設計仕様書.md            ← 技術設計仕様（原本）
```

> **Note:** `*.html` ファイルはブラウザで直接開いて動作確認できます（インターネット接続必要、カメラ許可推奨）。
