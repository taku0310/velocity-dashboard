/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#1b2a3a',
        muted: '#56677a',
        desk: '#e6ecf1',
        rule: '#c9d4de',
        // 食い違いの印。校正の赤だけに使う
        mark: '#c2183a',
        // 3つの資料の色。根拠がどの資料のものかを、いつも同じ色で示す
        spec: '#1d5fa3',
        plan: '#7d5a00',
        impl: '#14694f',
      },
    },
  },
  plugins: [],
};
