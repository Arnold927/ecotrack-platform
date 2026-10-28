'use client';
import * as React from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Qr } from '@/components/qr';
import { cn, fmtDateTime, STREAM_BG, STREAM_LABEL, type StreamKey } from '@/lib/utils';
import { tagUrl } from '@/lib/tag';

export function TagCard({ token, stream, kg, source, at }: { token: string; stream: StreamKey; kg: number; source: string; at: string }) {
  const [origin, setOrigin] = React.useState('');
  React.useEffect(() => setOrigin(window.location.origin), []);
  return (
    <div>
      <div className="tag-print ticket [--notch-y:3.2rem]">
        <div className="px-4 pb-3 pt-3.5"><p className="flex items-center gap-2 text-sm"><span className={cn('size-2.5 rounded-[2px]', STREAM_BG[stream])} />{STREAM_LABEL[stream]} · <span className="num">{kg} kg</span></p><p className="display truncate text-lg font-bold">{source}</p></div>
        <div className="perforation mx-3" />
        <div className="flex flex-col items-center gap-2 px-4 py-4">
          {origin && <Qr value={tagUrl(origin, token)} size={150} />}
          <p className="num font-bold tracking-widest">{token}</p>
          <p className="text-xs text-muted">{fmtDateTime(at)}</p>
        </div>
      </div>
      <Button variant="secondary" className="no-print mt-3 w-full" onClick={() => { document.body.classList.add('printing-tag'); window.print(); document.body.classList.remove('printing-tag'); }}><Printer /> Print tag</Button>
    </div>
  );
}
