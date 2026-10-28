'use client';
import * as React from 'react';
import QRCode from 'qrcode';
import { cn } from '@/lib/utils';

/** QR generated in the browser, so tags can be made with no signal. */
export function Qr({ value, size = 160, className }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = React.useState<string>('');
  React.useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M', color: { dark: '#14212B', light: '#FFFFFF' } }).then((u) => live && setSrc(u));
    return () => { live = false; };
  }, [value, size]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} width={size} height={size} alt={`QR code for ${value}`} className={cn('rounded-sm bg-white', className)} /> : <div style={{ width: size, height: size }} className={cn('animate-pulse rounded-sm bg-sunken', className)} />;
}
