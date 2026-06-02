import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Strict Mode の二重 useEffect 実行を無効化（getUserMedia の二重呼び出しを防ぐ）
  reactStrictMode: false,
  // ngrok / localtunnel 経由のアクセスを許可（実機テスト用）
  allowedDevOrigins: ['*.ngrok-free.app', '*.ngrok.io', '*.loca.lt'],
  async headers() {
    return [
      {
        // ffmpeg.wasm が SharedArrayBuffer を使うために必要
        source: "/(.*)",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
    ];
  },
};

export default nextConfig;
