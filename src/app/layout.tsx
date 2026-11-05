import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Toaster } from '@/components/ui/misc';
import { TooltipProvider } from '@/components/ui/menu';
import { themeScript } from '@/components/shell/theme';
import { PwaRegister } from '@/components/pwa-register';
import { HydrationWatch } from '@/components/hydration-watch';
import { hydrationCatchScript } from '@/lib/hydration-script';

export const metadata: Metadata = {
  title: { default: 'EcoImpact', template: '%s · EcoImpact' },
  description: 'Verified waste records from pickup to processing, for cities, producers, collectors and funders in Kenya.',
  applicationName: 'EcoImpact',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }], shortcut: '/icons/icon-192.png', apple: '/icons/icon-192.png' },
  appleWebApp: { capable: true, title: 'EcoImpact', statusBarStyle: 'default' },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1,
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#0F4C5C' }, { media: '(prefers-color-scheme: dark)', color: '#0B1419' }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /><script dangerouslySetInnerHTML={{ __html: hydrationCatchScript }} /></head>
      <body>
        <a href="#main" className="fixed left-3 top-3 z-[100] -translate-y-20 rounded bg-primary px-4 py-2 text-sm font-medium text-primary-fg shadow-pop focus:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Skip to main content</a>
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster />
        <PwaRegister />
        <HydrationWatch />
      </body>
    </html>
  );
}
