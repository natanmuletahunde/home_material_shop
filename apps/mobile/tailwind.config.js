/** Colours and sizes come from docs/design/06-screens.md. */
module.exports = {
  content: ['./App.tsx', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: { brand: '#0F6B4F', warn: '#B45309', danger: '#B42318', ink: '#1C1917', panel: '#F5F5F4' },
      fontSize: {
        title: ['22px', '30px'],
        heading: ['18px', '26px'],
        body: ['16px', '24px'],
        small: ['14px', '20px'],
      },
      borderRadius: { card: '12px' },
    },
  },
};
