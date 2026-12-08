
/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    const api = process.env.API_INTERNAL_URL || 'http://api:3001';

    return [
      {
        source: '/api/:path*',
        destination: `${api}/:path*`
      }
    ];
  }
};

export default nextConfig;
