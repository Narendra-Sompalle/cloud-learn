/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // Existing lesson and admin styles keep their browser defaults.
  corePlugins: { preflight: false },
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: { cloud: '0 12px 40px -12px rgb(79 70 229 / .14)' },
    },
  },
  plugins: [],
}
