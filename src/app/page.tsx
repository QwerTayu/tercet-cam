'use client';

import { useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getOrCreateTodayAlbum, orphanCleanup } from '@/lib/db';
import { preloadFFmpeg } from '@/lib/ffmpeg';
import CameraScreen  from '@/components/CameraScreen';
import HomeScreen    from '@/components/HomeScreen';
import GalleryScreen from '@/components/GalleryScreen';
import EditorScreen  from '@/components/EditorScreen';
import FallbackScreen from '@/components/FallbackScreen';

export default function Page() {
  const currentScreen  = useAppStore((s) => s.currentScreen);
  const systemError    = useAppStore((s) => s.systemError);
  const setActiveAlbum = useAppStore((s) => s.setActiveAlbum);

  // ── 起動時処理（idle タイミングで低優先度実行） ──
  useEffect(() => {
    // 1. ストレージ永続化（OS による自動削除を防ぐ）
    navigator.storage?.persist().catch(() => {});

    // 2. Orphan Cleanup（孤立動画・破損レコードを削除）
    orphanCleanup().catch((e) => console.warn('[TERCET] orphanCleanup error', e));

    // 3. アクティブアルバムの自動選定（最終更新 or 当日生成）
    getOrCreateTodayAlbum()
      .then((album) => setActiveAlbum(album.id))
      .catch((e) => console.warn('[TERCET] album init error', e));

    // 4. ffmpeg プリロード（バックグラウンドで開始、失敗しても問題なし）
    preloadFFmpeg().catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isCamera = currentScreen === 'camera';

  return (
    <div className="relative w-full h-full overflow-hidden" style={{ background: '#000' }}>
      {/*
        CameraScreen は常に DOM に存在させる（アンマウント禁止）。
        非表示時は isActive=false → opacity:0 / pointer-events:none で隠す。
        hidden / display:none は iOS Chrome でストリームがフリーズするため絶対に使わない。
      */}
      <CameraScreen isActive={isCamera} />

      {/* 他の画面は通常マウント／アンマウント */}
      {currentScreen === 'home'    && <HomeScreen />}
      {currentScreen === 'gallery' && <GalleryScreen />}
      {currentScreen === 'editor'  && <EditorScreen />}

      {/* エラー時は最前面に表示 */}
      {systemError && <FallbackScreen />}
    </div>
  );
}
