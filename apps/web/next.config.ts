import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The Next.js app talks to the existing NestJS backend at :3000.
  // During dev, API calls go directly to http://localhost:3000/api/*.
  transpilePackages: [],
};

export default nextConfig;
