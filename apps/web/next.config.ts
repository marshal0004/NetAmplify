import type { NextConfig } from 'next';

// The browser calls same-origin /api/* and /uploads/*; Next.js forwards
// server-side to the NestJS backend. No CORS, no mixed content, works
// through any tunnel from any device.
const backend = process.env.BACKEND_INTERNAL_URL || 'http://localhost:3000';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['*.ngrok-free.dev', '*.ngrok-free.app'],
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${backend}/api/:path*` },
      { source: '/uploads/:path*', destination: `${backend}/uploads/:path*` },
    ];
  },
};

export default nextConfig;