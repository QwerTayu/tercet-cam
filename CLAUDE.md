@AGENTS.md

# TERCET — Claude Code コンテキストファイル

## ドキュメント参照先
詳細仕様は必ず以下のドキュメントを参照すること。
- 要件定義書: `./docs/要件定義書.md`
- 設計仕様書: `./docs/設計仕様書.md`

---

## プロジェクト概要
- **アプリ名:** TERCET（ターセット）
- **コンセプト:** 起動してタップするだけ。日常を3秒の「作品」として切り取るVlogアプリ
- **提供形態:** PWA（Progressive Web Apps）
- **対象環境:** iOS / Android の主要モバイルブラウザ（Cross-browser）
- **現在のスコープ:** Phase 1 MVP（無料ブラウザ版）

---

## 技術スタック
- **フレームワーク:** Next.js (App Router) / TypeScript
- **スタイル:** Tailwind CSS
- **状態管理:** Zustand（厳格な状態マシンで管理）
- **DB:** IndexedDB（Dexie.js ラッパー）
- **動画結合:** ffmpeg.wasm（Web Worker上で実行 / `public/ffmpeg/` に配置）
- **テスト:** Unit テスト + Manual E2E（実機検証）優先

---

## アーキテクチャの原則

### SPA構成（画面切り替えはアンマウントしない）
iOS PWAのチラつきとカメラ再初期化遅延を防ぐため、Next.js App Router の単一ページ構成を採用する。
`CameraScreen` は**常にDOMに存在させ**、非表示時は以下のスタイルで隠す（`hidden` 属性や `display:none` は絶対に使わない）。
```css
opacity: 0; pointer-events: none; position: absolute;
```

### 状態マシン（RecordingState）
録画フローは必ずこの順序で遷移し、逆行や飛び越しをしない。
```
warmingUp → idle → recording → saving → gracePeriod → confirmed
                                                ↓（キャンセル時）
                                              idle
```
- `recordingState !== 'idle'` の間はCSSレベル（`pointer-events: none`）でトリガーを完全遮断する
- `pendingConfirmTimeoutId` はZustandストアで保持し、キャンセル時は `clearTimeout` を先に実行してから削除処理を行う

---

## ディレクトリ構造
```
src/
├── app/
│   ├── layout.tsx
│   └── page.tsx              # SPAエントリー（画面切り替えをここで制御）
├── components/
│   ├── CameraScreen.tsx      # 撮影画面（常駐・非表示切り替え型）
│   ├── HomeScreen.tsx        # ホーム（アルバム選択・作成）
│   ├── GalleryScreen.tsx     # 動画一覧（IntersectionObserver + revokeObjectURL必須）
│   ├── EditorScreen.tsx      # 編集・書き出し（ffmpeg concat のみ）
│   └── FallbackScreen.tsx    # 権限拒否・カメラクラッシュ時の復旧画面
├── store/
│   └── useAppStore.ts        # Zustand（状態マシン・タイマーID・ストリーム保持）
├── lib/
│   ├── db.ts                 # Dexie.js スキーマ定義・トランザクション処理
│   └── utils.ts              # サムネイル生成・ZIP圧縮・共通関数
└── workers/
    └── ffmpeg.worker.ts      # ffmpeg.wasm をメインスレッドから分離
```

---

## データベース設計（IndexedDB）
```typescript
// Dexie.js スキーマ（バージョン管理を必ず明示すること）
db.version(1).stores({
  albums: 'id, title, createdAt, lastUpdatedAt',
  videos: 'id, albumId, createdAt, order'
});
```

### albums ストア
| フィールド | 型 | 説明 |
|---|---|---|
| id | string | PK |
| title | string | アルバム名（初期値: `アルバム(yyyy/mm/dd)`） |
| createdAt | number | 作成日時（unix ms） |
| lastUpdatedAt | number | 最終更新日時（確定時に更新） |

### videos ストア
| フィールド | 型 | 説明 |
|---|---|---|
| id | string | PK |
| albumId | string | 外部キー（albums.id） |
| videoBlob | Blob | 動画本体 |
| mimeType | string | **必須。** ブラウザが選択した実際のコーデック文字列（例: `video/mp4`, `video/webm;codecs=vp8`） |
| thumbnailBlob | Blob | JPEG固定 / 240x320 / quality 0.6 |
| createdAt | number | 撮影日時 |
| order | number | アルバム内順序 |
| duration | number | 3000固定（ms） |

---

## 重要な実装ルール

### カメラ制約
```typescript
// 縦持ち基準で要求する
{ video: { width: { ideal: 1080 }, height: { ideal: 1440 }, frameRate: { ideal: 30, max: 30 } } }
```

### サムネイル生成（iOS Chromeバグ回避）
動画シーク直後は描画データが空になるiOS Chromeのバグがあるため、`loadeddata` と `seeked` イベントの両方の完了を明示的に待ってから `<canvas>` に描画する。
```typescript
// サイズ: 240x320 / フォーマット: image/jpeg / quality: 0.6
canvas.toBlob(resolve, 'image/jpeg', 0.6);
```

### 保存処理の低優先度化
IndexedDB書き込みとサムネイル生成は `requestIdleCallback`（非対応時は `setTimeout`）でラップしてメインスレッドをブロックしない。

### GalleryScreenのメモリ管理
- `IntersectionObserver` で画面外のサムネイルは描画しない
- コンポーネントのアンマウント時（`useEffect` クリーンアップ）で `URL.revokeObjectURL()` を必ず全件実行する

### マイク拒否時のフォールバック
`getUserMedia` でマイクのみ拒否された場合、`audio: false` に緩めて自動で最大2回再初期化し「Silent Mode」で継続する。アプリをクラッシュさせない。

### バックグラウンド移行
`visibilitychange` イベントで録画中を検知したら、即座に `MediaRecorder.stop()` してBlobを破棄し `idle` に戻す。

### 画面向きの常時ロック（縦固定）
アプリ全体を常にポートレート（縦）表示に固定する。環境ごとに以下の3層で対応する。

**① manifest.json（宣言・補助的）**
```json
{ "orientation": "portrait" }
```

**② screen.orientation.lock（PWAスタンドアロン環境で有効）**
```typescript
// アプリ起動時に一度だけ呼ぶ
await screen.orientation.lock('portrait').catch(() => {
  // ブラウザタブ環境では無視されるので握り潰してOK
});
```

**③ CSSフォールバック（ブラウザタブ環境の保険）**
```css
@media screen and (orientation: landscape) {
  body {
    transform: rotate(-90deg);
    transform-origin: left top;
    width: 100vh;
    height: 100vw;
    overflow: hidden;
  }
}
```
①〜③を必ず全部実装する。②だけでは**ブラウザタブ環境で効かない**。

### イベント伝播の制御
カメラ設定ボタン（インカメ切替・ズーム・タイマー等）は `e.stopPropagation()` を必ずつける（4:3プレビューエリアへの誤発火防止）。

---

## デザインルール
- **背景:** 漆黒（`#000000`）
- **文字・アイコン・枠線:** 純白（`#FFFFFF`）
- **動画フレーム:** 4:3縦長（フレーム外は黒マスク）、フルカラー
- **フォント:** アプリ名ロゴはセリフ体（Times New Roman系）、UIテキストはピクセルフォントまたは無機質なサンセリフ体
- **UIテキスト例:** `● REC 00:03` / `● WARMING UP...` / `[ CANCEL ]` / `[ SHOOT ]` / `[ ALBUMS ]`

---

## 制限・上限値
| 項目 | 値 |
|---|---|
| 最大アルバム数 | 3本 |
| 1アルバムの最大動画数 | 30本 |
| 録画秒数 | 3秒固定 |
| ffmpeg.wasm 配置場所 | `public/ffmpeg/`（Service Worker で Cache First） |

---

## 起動時に必ず実行する処理（useEffect / idle時）
1. `navigator.storage.persist()` — OSによる自動削除からIndexedDBを保護
2. Orphan Cleanup — 孤立動画・破損レコード・一時キャッシュを自動削除
3. アクティブアルバムの自動選定（`lastUpdatedAt` が最新のもの、なければ当日付で自動生成）
4. ffmpeg.worker の起動と `ffmpeg.load()` のプリロード開始

---

## モデル選択ガイド（Pro プラン向け）

ユーザーは Claude Code Pro プランを利用中。以下のタスクに着手する前は、**必ずユーザーに Opus 4.8 への切り替えを促すメッセージを出力すること**。

> 💡 **モデル切り替えを推奨します**
> このタスクは複雑度が高いため、`/model opus` で Opus 4.8 に切り替えてから進めることを推奨します。
> 作業完了後は `/model sonnet` で Sonnet 4.6 に戻してください。

### Opus 4.8 を使うべきタスク
- `useAppStore.ts` の状態マシン（RecordingState）の設計・実装
- `ffmpeg.worker.ts` の実装（ffmpeg.wasm との連携・concat処理）
- iOS Safari / Chrome 固有バグへの対処（サムネイル生成・カメラ初期化）
- `gracePeriod` キャンセル処理のレースコンディション対策
- Service Worker の実装（ffmpeg.wasm の Cache First 戦略）

### Sonnet 4.6（デフォルト）で十分なタスク
- UI コンポーネントのスタイリング（Tailwind CSS）
- `db.ts` のスキーマ定義・CRUD処理
- `HomeScreen` / `GalleryScreen` / `FallbackScreen` の実装
- `utils.ts` のユーティリティ関数
- バグ修正・リファクタリング全般

---

## やってはいけないこと
- `CameraScreen` を `unmount` / `display:none` / `hidden` で隠す → カメラがフリーズする
- 録画中に `orientation` をロックせず放置する → 動画メタデータが破損する
- `screen.orientation.lock` だけで縦固定を完結させる → ブラウザタブ環境で横回転が通ってしまう（CSSフォールバック必須）
- `URL.createObjectURL()` 後に `revokeObjectURL()` を忘れる → メモリリーク
- IndexedDBの書き込みをメインスレッドで同期的に実行する → UIがコマ落ちする
- `mimeType` をDBに保存しない → ffmpeg結合時にコーデック不一致でクラッシュする
- カメラ設定ボタンに `e.stopPropagation()` をつけ忘れる → 撮影が誤発火する
