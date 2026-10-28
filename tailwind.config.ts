import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const v = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    container: { center: true, padding: '1rem' },
    extend: {
      colors: {
        bg: v('bg'), surface: v('surface'), sunken: v('sunken'), line: v('line'), 'line-strong': v('line-strong'),
        ink: v('ink'), muted: v('muted'), faint: v('faint'),
        primary: { DEFAULT: v('primary'), fg: v('primary-fg'), soft: v('primary-soft') },
        action: { DEFAULT: v('action'), fg: v('action-fg') },
        ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
        warn: { DEFAULT: v('warn'), soft: v('warn-soft') },
        danger: { DEFAULT: v('danger'), soft: v('danger-soft'), fg: v('danger-fg') },
        info: { DEFAULT: v('info'), soft: v('info-soft') },
        stream: {
          recyclable: v('s-recyclable'), organic: v('s-organic'), general: v('s-general'),
          hazardous: v('s-hazardous'), ewaste: v('s-ewaste'),
        },
        ring: v('ring'),
      },
      fontFamily: { sans: ['"Archivo Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      fontSize: {
        xs: ['0.75rem', { lineHeight: '1.1rem' }],
        sm: ['0.8125rem', { lineHeight: '1.25rem' }],
        base: ['0.9375rem', { lineHeight: '1.5rem' }],
        lg: ['1.0625rem', { lineHeight: '1.6rem' }],
        xl: ['1.25rem', { lineHeight: '1.7rem' }],
        '2xl': ['1.625rem', { lineHeight: '1.95rem', letterSpacing: '-0.01em' }],
        '3xl': ['2.125rem', { lineHeight: '2.4rem', letterSpacing: '-0.015em' }],
        '4xl': ['2.75rem', { lineHeight: '2.9rem', letterSpacing: '-0.02em' }],
      },
      borderRadius: { sm: '2px', DEFAULT: '3px', md: '4px', lg: '6px', xl: '8px' },
      boxShadow: {
        pop: '0 1px 2px hsl(var(--shadow) / 0.08), 0 8px 24px -4px hsl(var(--shadow) / 0.18)',
        lift: '0 1px 0 hsl(var(--shadow) / 0.06)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': { from: { opacity: '0', transform: 'translateY(4px) scale(0.98)' }, to: { opacity: '1', transform: 'none' } },
        'slide-in-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'none' } },
        pulse: { '0%,100%': { opacity: '1' }, '50%': { opacity: '.45' } },
      },
      animation: {
        'fade-in': 'fade-in .15s ease-out',
        'pop-in': 'pop-in .16s ease-out',
        'slide-in-right': 'slide-in-right .22s cubic-bezier(.2,.8,.2,1)',
      },
    },
  },
  plugins: [animate],
};
export default config;
