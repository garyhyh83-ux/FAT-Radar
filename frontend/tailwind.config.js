/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0B0E14',
        panel: '#11151F',
        red: '#FF3B5C',
        amber: '#FFB800',
        green: '#00D084',
        gray: '#6B7280',
      },
      keyframes: {
        'flash-amber': { '0%': { backgroundColor: 'rgba(255,184,0,0.35)' }, '100%': { backgroundColor: 'transparent' } },
        'pulse-red': { '0%,100%': { boxShadow: '0 0 0 0 rgba(255,59,92,0.6)' }, '50%': { boxShadow: '0 0 12px 2px rgba(255,59,92,0.8)' } },
        'flash-orange': { '0%,100%': { color: '#FF8C00' }, '50%': { color: '#FFB800' } },
        'breath': { '0%,100%': { opacity: '0.4' }, '50%': { opacity: '1' } },
      },
      animation: {
        'flash-amber': 'flash-amber 2s ease-out forwards',
        'pulse-red': 'pulse-red 1.2s ease-in-out infinite',
        'flash-orange': 'flash-orange 1s ease-in-out infinite',
        'breath': 'breath 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
