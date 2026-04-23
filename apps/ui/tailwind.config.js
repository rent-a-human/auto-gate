/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: '#1a1a1a',
        accent: '#00ff88',
        danger: '#ff3333'
      }
    },
  },
  plugins: [],
}
