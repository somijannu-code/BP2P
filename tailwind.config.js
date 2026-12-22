/** @type {import('tailwindcss').Config} */
// Original calm blue-teal identity ("Harbor Blue-Teal"). Indigo / violet / purple map onto brand
// so every portal shares one cohesive identity without rewriting hundreds of class names.
const brand = {
  50: '#eef8fb',
  100: '#d7eef3',
  200: '#b0dce6',
  300: '#7bc2d2',
  400: '#3ea0b6',
  500: '#0a7380',
  600: '#0b6380', // Bankscart blue-teal — primary action colour (6.75:1 white text, AA)
  700: '#084d64',
  800: '#083f52',
  900: '#0a3344',
  950: '#07222f',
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
        ink: { DEFAULT: '#0a2239', soft: '#31485e', muted: '#4f667a' },
        paper: '#f2f7fa',
        rule: '#dce6ee',
        credit: { DEFAULT: '#0d6b4a', soft: '#e6f5ef' },
        caution: { DEFAULT: '#8c4b00', soft: '#fff5e3' },
        debit: { DEFAULT: '#b42318', soft: '#fef0ee' },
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
        sans: ['var(--font-body)', '"Anek Latin Variable"', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['var(--font-heading)', 'var(--font-body)', '"Anek Latin Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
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
