import type { Metadata, Viewport } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Providers } from '@/components/Providers';
import { TopBar } from '@/components/TopBar';
import './globals.css';

export const metadata: Metadata = {
  title: 'ใบตรวจเครื่องมือแพทย์',
  description: 'บันทึกการตรวจความพร้อมใช้เครื่องมือแพทย์',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#f8c4db' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>
        <Providers>
          <Suspense>
            <TopBar />
          </Suspense>
          <main className="mx-auto w-full max-w-[1520px] app-main px-4 pt-6 pb-12 sm:px-8 sm:pt-8">
            <Suspense>{children}</Suspense>
          </main>
        </Providers>
      </body>
    </html>
  );
}
