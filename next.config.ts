import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the dev server to be viewed through an ngrok tunnel (dev only).
  allowedDevOrigins: ['*.ngrok-free.dev', '*.ngrok-free.app'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
    ],
  },
  redirects() {
    return [
      // The RinggitPlus landing page's old address; links already shared keep working, with their
      // campaign tags (Next.js passes the query string on)
      {
        source: '/ringgitplus',
        destination: '/apply-personal-loan',
        permanent: true,
      },
    ];
  },
};

export default withPayload(nextConfig);

