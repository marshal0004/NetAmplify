import type { NextConfig } from 'next';

// The browser calls same-origin /api/* and /uploads/*; Next.js forwards
// server-side to the NestJS backend. No CORS, no mixed content, works
// through any tunnel from any device.
const backend = process.env.BACKEND_INTERNAL_URL || 'http://localhost:3000';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['*.ngrok-free.dev', '*.ngrok-free.app'],
  // M12: kill the floating Next.js dev indicator badge (the "N" pill that sat
  // over the bottom of the sidebar and covered the Settings label).
  devIndicators: false,
  // Next.js rewrites() proxy limits — without these, multipart video uploads
  // fail at 3.5MB+ with "Failed to proxy /api/upload — socket hang up
  // (ECONNRESET)" on the frontend and "Request aborted" in multer on the
  // backend (multer's req 'aborted' listener fires when the proxy gives up).
  //
  // Root cause (verified against vercel/next.js#36251 + the Next.js docs):
  //   1. The rewrite proxy has a HARDCODED 30s timeout. The backend is still
  //      saving the file to disk + streaming it to S3 (Supabase) when the
  //      proxy hits 30s and resets the socket. Images finish well under 30s,
  //      videos don't — which is exactly the "image works, video fails"
  //      symptom.
  //   2. The proxy also buffers the request body in memory and caps it at
  //      10MB by default (experimental.proxyClientMaxBodySize); a video
  //      larger than that gets truncated.
  //
  // Fix borrowed verbatim from postiz-app (apps/frontend/next.config.js),
  // which is the same Next.js + NestJS social-posting stack and supports
  // video uploads to YouTube/TikTok/etc.:
  //   experimental: { proxyTimeout: 90_000 }
  // proxyClientMaxBodySize is raised above upload.controller MAX_FILE_SIZE
  // (50MB) so the buffer never truncates a max-size upload. 90s covers a
  // 50MB upload + S3 sync on any reasonable connection.
  experimental: {
    proxyTimeout: 90_000,
    proxyClientMaxBodySize: '60mb',
  },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${backend}/api/:path*` },
      { source: '/uploads/:path*', destination: `${backend}/uploads/:path*` },
    ];
  },
};

export default nextConfig;