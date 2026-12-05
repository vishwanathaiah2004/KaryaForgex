import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ variable: '--font-inter', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'KaryaAI',
  description: 'Voice shift updates and late-order forecasts for Sharada Precision Works',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#15202B' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${inter.variable} antialiased`}>
      <head>
        {/* Material Symbols must render as icons, not ligature text: display=block. */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font, @next/next/google-font-display */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
        />
      </head>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
