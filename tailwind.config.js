/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#FAF6F0',
        cream: '#FFFCF8',
        ink: '#2B2118',
        muted: '#6B5B4C',
        line: '#E4D5C4',
        ember: '#C84B31',
        emberDark: '#A33B26',
        emberSoft: '#F8E8E1',
        sage: '#2C5A38',
        sageSoft: '#E5F0E6',
        gold: '#8A5A12',
        goldSoft: '#F8EFDC',
        clay: '#6B5344',
        claySoft: '#F3EBE3',
      },
      fontFamily: {
        sans: ['Outfit', 'Avenir Next', 'Segoe UI', 'sans-serif'],
        serif: ['Fraunces', 'Iowan Old Style', 'Palatino', 'Georgia', 'serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(43, 34, 24, 0.05), 0 12px 32px rgba(43, 34, 24, 0.06)',
      },
    },
  },
  plugins: [],
}
