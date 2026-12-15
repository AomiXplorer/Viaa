import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Viaa — Viral Video Template Studio',
  description:
    'Viaa — Viral video template studio powered by TemplateViral API resolution, photo slot editor, and in-browser MP4 rendering.',
  openGraph: {
    title: 'Viaa — Viral Video Template Studio',
    description:
      'Viaa — Viral video template studio powered by TemplateViral API resolution, photo slot editor, and in-browser MP4 rendering.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Viaa — Viral Video Template Studio',
    description:
      'Viaa — Viral video template studio powered by TemplateViral API resolution, photo slot editor, and in-browser MP4 rendering.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${jakarta.variable} ${mono.variable}`}>
      <body className="font-sans antialiased bg-[#09090a] text-[#f4f4f5] min-h-screen flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
