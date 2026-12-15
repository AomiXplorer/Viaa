import type { Metadata } from 'next';
import Script from 'next/script';
import {
  Bricolage_Grotesque,
  Nunito_Sans,
  JetBrains_Mono,
  Playfair_Display,
} from 'next/font/google';
import './globals.css';

const title = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-title',
  display: 'swap',
});

const body = Nunito_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-body-face',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono-face',
  display: 'swap',
});

const garden = Playfair_Display({
  subsets: ['latin'],
  weight: ['700'],
  variable: '--font-garden-face',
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${title.variable} ${body.variable} ${mono.variable} ${garden.variable}`}
    >
      <body
        className="min-h-screen flex flex-col bg-[var(--anime-night)] text-[var(--anime-ink)] antialiased"
        suppressHydrationWarning
      >
        <Script id="aomi-theme-init" strategy="beforeInteractive">
          {`try{document.documentElement.dataset.theme=localStorage.getItem('aomi-theme')==='dark'?'dark':'light'}catch{document.documentElement.dataset.theme='light'}`}
        </Script>
        {children}
      </body>
    </html>
  );
}
