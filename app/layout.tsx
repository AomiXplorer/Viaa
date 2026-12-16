import type { Metadata, Viewport } from 'next';
import {
  Outfit,
  Plus_Jakarta_Sans,
  JetBrains_Mono,
} from 'next/font/google';
import './globals.css';

const title = Outfit({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-title',
  display: 'swap',
});

const body = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-body-face',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono-face',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Viaa — Video Template Studio',
  description:
    'Viaa — Template video studio untuk resolusi tautan TikTok, CapCut, dan Alight Motion dengan editor foto & ekspor MP4.',
  openGraph: {
    title: 'Viaa — Video Template Studio',
    description:
      'Viaa — Template video studio untuk resolusi tautan TikTok, CapCut, dan Alight Motion dengan editor foto & ekspor MP4.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Viaa — Video Template Studio',
    description:
      'Viaa — Template video studio untuk resolusi tautan TikTok, CapCut, dan Alight Motion dengan editor foto & ekspor MP4.',
  },
};

export const viewport: Viewport = {
  themeColor: '#0c0909',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="id"
      data-theme="dark"
      suppressHydrationWarning
      className={`${title.variable} ${body.variable} ${mono.variable}`}
    >
      <body
        className="min-h-screen flex flex-col bg-[var(--anime-night)] text-[var(--anime-ink)] antialiased"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
