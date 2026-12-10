import type { NextConfig } from 'next';

// The browser calls same-origin /api/* and /uploads/*; Next.js forwards
// server-side to the NestJS backend. No CORS, no mixed content, works
// through any tunnel from any device.
const backend = process.env.BACKEND_INTERNAL_URL || 'http://localhost:3000';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['*.ngrok-free.dev', '*.ngrok-free.app'],
  // M12-v8: kill the floating Next.js dev indicator badge (the "N" pill that sat
  // over the bottom of the sidebar and covered the Settings label).
  devIndicators: false,
  // Next.js rewrites() proxy limits. Two incidents:
  //
  // (1) 12/10 10:35 upload/stream failures (from postiz-app, vercel/next.js#36251):
  //   - The rewrite proxy has a HARDCODED 30s default timeout. The backend is
  //     still saving the file to disk + streaming it to S3 (Supabase) when the
  //     proxy hits 30s and resets the socket ("Failed to proxy /api/upload —
  //     socket hang up (ECONNRESET)").
  //   - The proxy also buffers the request body in memory and caps it at
  //     10MB by default (experimental.proxyClientMaxBodySize).
  //
  // (2) 12/10 10:35 X (Twitter) auto-capture cut off: the capture endpoint
  //   blocks for up to 5 MINUTES while the user logs in in the Chromium
  //   window. With proxyTimeout=90s the proxy reset the socket at 90s
  //   ("Failed to proxy .../twitter-cookie/capture — socket hang up"), the
  //   web UI reported the network error, and the X connection never showed
  //   Connected even though the backend capture kept running. 310s covers
  //   the 300s capture window + connect/save slack.
  // proxyClientMaxBodySize is raised above upload.controller MAX_FILE_SIZE
  // (50MB) so the buffer never truncates a max-size upload.
  experimental: {
    proxyTimeout: 310_000,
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