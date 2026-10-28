'use client';
import * as React from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Runs before paint so there is no flash of the wrong theme. */
export const themeScript = `(function(){try{var t=localStorage.getItem('et_theme');var d=t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch(e){}})()`;

export function ThemeToggle() {
  const [dark, setDark] = React.useState(false);
  React.useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  return (
    <Button variant="ghost" size="icon" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => {
        const next = !dark; setDark(next);
        document.documentElement.classList.toggle('dark', next);
        try { localStorage.setItem('et_theme', next ? 'dark' : 'light'); } catch {}
      }}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
