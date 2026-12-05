/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{
      source: "/contact/form",
      headers: [
        {
          key: "Content-Security-Policy",
          value: "frame-ancestors 'self' https://right-city-poster-demo.ito-n0210unaf.chatgpt.site",
        },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    }];
  },
};

module.exports = nextConfig;
