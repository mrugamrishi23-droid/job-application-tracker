import type { Config } from 'tailwindcss';
const config: Config = {
  content: ['./app/**/*.{js,ts,jsx,tsx}', './components/**/*.{js,ts,jsx,tsx}'],
  theme: { extend: { colors: { ink: '#172033', brand: '#4f46e5' }, boxShadow: { soft: '0 10px 35px rgba(20,30,60,.08)' } } },
  plugins: []
};
export default config;
