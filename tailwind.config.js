/** @type {import('tailwindcss').Config} */
// Phase 66 design system — "the open ledger" (docs/implementation/phase-66/UX_AUDIT_AND_WAVE_PLAN.md).
// One action colour (Bankscart blue). Indigo / violet / purple are mapped onto the brand scale so every
// portal shares one identity without rewriting hundreds of class names.
const brand = {
  50: '#f0f7ff',
  100: '#e0effe',
  200: '#bae0fd',
  300: '#7cc5fb',
  400: '#38a5f8',
  500: '#0b86e8',
  600: '#026bc5', // Bankscart blue — the action colour
  700: '#03549f',
  800: '#074783',
  900: '#0c3d6d',
  950: '#082647',
};

module.exports = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        brand,
        indigo: brand,
        violet: brand,
        purple: brand,
        ink: { DEFAULT: '#0e2a47', soft: '#3a5170', muted: '#5f7189' },
        paper: '#f6f8fb',
        rule: '#d8e0ea',
        credit: { DEFAULT: '#1d7a4e', soft: '#e7f4ed' },
        caution: { DEFAULT: '#a65f00', soft: '#fdf3e3' },
        debit: { DEFAULT: '#b42318', soft: '#fdecea' },
        navy: {
          800: '#1e293b',
          900: '#0f172a',
          950: '#020617',
        },
        gold: {
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
        },
      },
      fontFamily: {
        sans: ['"Anek Latin Variable"', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      fontSize: {
        // Type scale 13 / 15 / 18 / 24 / 32 (nothing under 12 px).
        xs: ['0.8125rem', { lineHeight: '1.15rem' }],
        sm: ['0.9375rem', { lineHeight: '1.4rem' }],
        base: ['0.9375rem', { lineHeight: '1.5rem' }],
        lg: ['1.125rem', { lineHeight: '1.6rem' }],
        xl: ['1.25rem', { lineHeight: '1.75rem' }],
        '2xl': ['1.5rem', { lineHeight: '2rem' }],
        '3xl': ['2rem', { lineHeight: '2.4rem' }],
      },
    },
  },
  plugins: [],
};
