import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

/**
 * ffmpeg.wasm 薄いラッパー（シングルトン）。
 *
 * @ffmpeg/ffmpeg v0.12 の FFmpeg クラスは内部で type:module の Web Worker を生成し、
 * ffmpeg-core をその Worker 上で実行する。したがってメインスレッドはブロックされない。
 * コア/wasm は public/ffmpeg/ に配置し、Service Worker が Cache First で配信する。
 */

const BASE = '/ffmpeg';

let ffmpeg: FFmpeg | null = null;
let loadPromise: Promise<void> | null = null;

function getInstance(): FFmpeg {
  if (!ffmpeg) ffmpeg = new FFmpeg();
  return ffmpeg;
}

/**
 * 起動直後の idle タイミングで呼び、ffmpeg.load() を先行実行しておく。
 * 多重呼び出しは同一 Promise を返すので安全。
 */
export function preloadFFmpeg(): Promise<void> {
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const ff = getInstance();
    if (ff.loaded) return;

    // 同一オリジンの ESM コアを Blob URL 化して module worker から確実に import させる
    const [coreURL, wasmURL] = await Promise.all([
      toBlobURL(`${BASE}/ffmpeg-core.js`, 'text/javascript'),
      toBlobURL(`${BASE}/ffmpeg-core.wasm`, 'application/wasm'),
    ]);

    await ff.load({ coreURL, wasmURL });
  })();

  // 失敗時は次回再試行できるよう Promise を破棄
  loadPromise.catch(() => {
    loadPromise = null;
  });

  return loadPromise;
}

export function isFFmpegLoaded(): boolean {
  return !!ffmpeg?.loaded;
}

interface ConcatInput {
  videoBlob: Blob;
  mimeType: string;
}

/**
 * mimeType から出力コンテナ拡張子を決める。
 * 再エンコードは行わない（concat copy のみ）ため、出力は入力と同一コンテナに揃える。
 */
function containerExt(mimeType: string): 'mp4' | 'webm' {
  return mimeType.includes('mp4') ? 'mp4' : 'webm';
}

export interface ConcatResult {
  blob: Blob;
  mimeType: string;
}

/**
 * 全クリップを時系列順に単純結合（concat demuxer + copy、再エンコードなし）。
 * 撮影時にコーデック・画角・fps が統一されている前提。
 */
export async function concatVideos(
  inputs: ConcatInput[],
  onProgress?: (ratio: number) => void,
): Promise<ConcatResult> {
  if (inputs.length === 0) throw new Error('結合対象の動画がありません');

  await preloadFFmpeg();
  const ff = getInstance();

  const ext = containerExt(inputs[0].mimeType);
  const outName = `output.${ext}`;
  const inputNames: string[] = [];

  const progressHandler = ({ progress }: { progress: number }) => {
    onProgress?.(Math.min(Math.max(progress, 0), 1));
  };
  if (onProgress) ff.on('progress', progressHandler);

  try {
    // 入力ファイルを仮想FSに書き込み
    for (let i = 0; i < inputs.length; i++) {
      const name = `input${i}.${ext}`;
      await ff.writeFile(name, await fetchFile(inputs[i].videoBlob));
      inputNames.push(name);
    }

    // concat demuxer 用のリストファイル
    const list = inputNames.map((n) => `file '${n}'`).join('\n');
    await ff.writeFile('list.txt', new TextEncoder().encode(list));

    // 単純結合（ストリームコピー、再エンコードなし）
    const code = await ff.exec([
      '-f', 'concat',
      '-safe', '0',
      '-i', 'list.txt',
      '-c', 'copy',
      outName,
    ]);
    if (code !== 0) throw new Error(`ffmpeg concat failed (code ${code})`);

    const data = await ff.readFile(outName);
    const mimeType = ext === 'mp4' ? 'video/mp4' : 'video/webm';
    // FileData は Uint8Array（binary 既定）。COEP有効下では buffer が
    // SharedArrayBuffer になり得るため、ArrayBuffer 裏付けにコピーして Blob 化する。
    const src = data as Uint8Array;
    const bytes = new Uint8Array(src.length);
    bytes.set(src);
    const blob = new Blob([bytes], { type: mimeType });

    return { blob, mimeType };
  } finally {
    if (onProgress) ff.off('progress', progressHandler);
    // 仮想FSのクリーンアップ（メモリ解放）
    for (const name of inputNames) {
      await ff.deleteFile(name).catch(() => {});
    }
    await ff.deleteFile('list.txt').catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}
