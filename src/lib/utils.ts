import JSZip from 'jszip';

// ---- Thumbnail ----

/**
 * 動画 Blob からサムネイル JPEG を生成する。
 * iOS Chrome の seeked 直後に描画データが空になるバグを回避するため
 * loadeddata と seeked の両方を待ってから canvas に描画する。
 */
export async function generateThumbnail(videoBlob: Blob, mimeType: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(videoBlob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = url;

    let loadeddata = false;
    let seeked = false;

    const tryDraw = () => {
      if (!loadeddata || !seeked) return;
      URL.revokeObjectURL(url);

      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 320;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('canvas context unavailable'));
        return;
      }
      ctx.drawImage(video, 0, 0, 240, 320);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('thumbnail blob is null'));
        },
        'image/jpeg',
        0.6,
      );
    };

    video.addEventListener('loadeddata', () => {
      loadeddata = true;
      tryDraw();
    });
    video.addEventListener('seeked', () => {
      seeked = true;
      tryDraw();
    });
    video.addEventListener('error', () => {
      URL.revokeObjectURL(url);
      reject(new Error('video load error'));
    });

    video.load();
    video.currentTime = 0.1;
  });
}

// ---- requestIdleCallback wrapper ----

export function scheduleIdle(fn: () => void): void {
  if (typeof requestIdleCallback !== 'undefined') {
    requestIdleCallback(fn, { timeout: 3000 });
  } else {
    setTimeout(fn, 0);
  }
}

// ---- ZIP download ----

export async function downloadAlbumZip(
  videos: { videoBlob: Blob; mimeType: string; createdAt: number }[],
  albumTitle: string,
): Promise<void> {
  const zip = new JSZip();
  videos.forEach((v, i) => {
    const ext = v.mimeType.includes('mp4') ? 'mp4' : 'webm';
    const name = `${String(i + 1).padStart(3, '0')}_${v.createdAt}.${ext}`;
    zip.file(name, v.videoBlob);
  });
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${albumTitle}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---- Unique album title ----

export function buildAlbumTitle(existingTitles: string[]): string {
  const today = new Date();
  const base = `アルバム(${today.getFullYear()}/${String(today.getMonth() + 1).padStart(2, '0')}/${String(today.getDate()).padStart(2, '0')})`;
  let title = base;
  let n = 2;
  while (existingTitles.includes(title)) {
    title = `${base}-${n++}`;
  }
  return title;
}
