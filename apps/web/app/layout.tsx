import type { Metadata } from 'next';
import '@fontsource/hanken-grotesk/latin-400.css';
import '@fontsource/hanken-grotesk/latin-500.css';
import '@fontsource/hanken-grotesk/latin-700.css';
import './theme.css';
import './workspace.css';
import './landing.css';

export const metadata: Metadata = {
  title: 'dawnproof — Autonomous engineering. Verified by morning.',
  description:
    'Inspect recorded Omega workflows, CI evidence and quality gates in one morning handover.',
  icons: { icon: ['/brand/favicon.ico', '/brand/favicon.svg'], apple: '/brand/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
  ...(process.env.VERCEL_PROJECT_PRODUCTION_URL && {
    metadataBase: new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`),
    openGraph: { images: [{ url: '/brand/og-image.png', width: 1200, height: 630 }] },
  }),
};

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
