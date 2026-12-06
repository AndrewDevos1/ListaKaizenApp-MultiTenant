import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['shared'],
  compress: true,
  productionBrowserSourceMaps: false,
  // Estabilidade em dev: evitar chunks inconsistentes com optimizePackageImports.
  experimental: {},
  async rewrites() {
    if (process.env.NEXT_PUBLIC_API_URL !== '/api') return [];
    return [{ source: '/api/:path*', destination: `${process.env.INTERNAL_API_URL || 'http://127.0.0.1:3011'}/api/:path*` }];
  },
};

export default nextConfig;
