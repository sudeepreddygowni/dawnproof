export default {
  serverExternalPackages: ['postgres'],
  devIndicators: false,
  images: { unoptimized: true },
  turbopack: { root: import.meta.dirname },
};
