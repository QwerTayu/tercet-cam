import Dexie, { type Table } from 'dexie';

export interface Album {
  id: string;
  title: string;
  createdAt: number;
  lastUpdatedAt: number;
}

export interface Video {
  id: string;
  albumId: string;
  videoBlob: Blob;
  mimeType: string;
  thumbnailBlob: Blob;
  createdAt: number;
  order: number;
  duration: number; // 3000 固定
}

class TercetDB extends Dexie {
  albums!: Table<Album, string>;
  videos!: Table<Video, string>;

  constructor() {
    super('tercet');
    this.version(1).stores({
      albums: 'id, title, createdAt, lastUpdatedAt',
      videos: 'id, albumId, createdAt, order',
    });
  }
}

export const db = new TercetDB();

// ---- Albums ----

export async function createAlbum(title: string): Promise<Album> {
  const now = Date.now();
  const album: Album = {
    id: crypto.randomUUID(),
    title,
    createdAt: now,
    lastUpdatedAt: now,
  };
  await db.albums.add(album);
  return album;
}

export async function getAllAlbums(): Promise<Album[]> {
  return db.albums.orderBy('lastUpdatedAt').reverse().toArray();
}

export async function updateAlbumTitle(id: string, title: string): Promise<void> {
  await db.albums.update(id, { title });
}

export async function deleteAlbum(id: string): Promise<void> {
  await db.transaction('rw', db.albums, db.videos, async () => {
    await db.videos.where('albumId').equals(id).delete();
    await db.albums.delete(id);
  });
}

export async function touchAlbum(id: string): Promise<void> {
  await db.albums.update(id, { lastUpdatedAt: Date.now() });
}

// ---- Videos ----

export async function addVideo(video: Omit<Video, 'id' | 'order'>): Promise<Video> {
  const count = await db.videos.where('albumId').equals(video.albumId).count();
  const record: Video = {
    ...video,
    id: crypto.randomUUID(),
    order: count,
  };
  await db.videos.add(record);
  return record;
}

export async function getVideosByAlbum(albumId: string): Promise<Video[]> {
  return db.videos.where('albumId').equals(albumId).sortBy('order');
}

export async function countVideosByAlbum(albumId: string): Promise<number> {
  return db.videos.where('albumId').equals(albumId).count();
}

export async function deleteVideo(id: string): Promise<void> {
  await db.videos.delete(id);
}

// ---- Orphan Cleanup ----

export async function orphanCleanup(): Promise<void> {
  const albumIds = new Set((await db.albums.toArray()).map((a) => a.id));
  const orphanIds = (await db.videos.toArray())
    .filter((v) => !albumIds.has(v.albumId))
    .map((v) => v.id);
  if (orphanIds.length > 0) {
    await db.videos.bulkDelete(orphanIds);
  }
}

// ---- Auto-select or create today's album ----

export async function getOrCreateTodayAlbum(): Promise<Album> {
  const albums = await getAllAlbums();
  if (albums.length > 0) return albums[0]; // lastUpdatedAt が最新

  // 当日付で自動生成。同日に複数ある場合は枝番付与
  const today = new Date();
  const base = `アルバム(${today.getFullYear()}/${String(today.getMonth() + 1).padStart(2, '0')}/${String(today.getDate()).padStart(2, '0')})`;
  const existing = (await db.albums.toArray()).map((a) => a.title);
  let title = base;
  let n = 2;
  while (existing.includes(title)) {
    title = `${base}-${n++}`;
  }
  return createAlbum(title);
}
