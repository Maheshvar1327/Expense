/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        navy: {
          50: '#eef2ff',
          100: '#e0e7ff',
          700: '#1e293b',
          800: '#131d36',
          900: '#0b1224',
          950: '#060a17',
        },
      },
      boxShadow: {
        card: '0 1px 3px rgba(11, 18, 36, 0.05), 0 4px 14px -2px rgba(79, 70, 229, 0.06)',
        elevated: '0 18px 36px -10px rgba(11, 18, 36, 0.14), 0 6px 16px -4px rgba(124, 58, 237, 0.12)',
        glow: '0 0 24px -4px rgba(124, 58, 237, 0.45)',
      },
    },
  },
  plugins: [],
}
