import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: "/c/alibaba-qwen",
        destination: "/c/qwen",
        statusCode: 308,
      },
    ];
  },
};

export default nextConfig;
