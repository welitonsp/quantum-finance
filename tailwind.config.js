import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

/**
 * Tons 300 a 500 foram escolhidos para fundo escuro. Como TEXTO sobre o tema
 * claro, ficavam entre 1,7:1 e 2,8:1 (o mínimo legível é 4,5:1). Aqui, só para
 * `text-*`, o tema claro usa um tom escuro da mesma cor; o tema escuro mantém o
 * original. Fundos, bordas e gráficos não mudam.
 */
const LIGHT_TEXT_SHADE = {
  red: 700, rose: 700, pink: 700, purple: 700, violet: 700, indigo: 700, blue: 700,
  sky: 800, cyan: 800, teal: 800, emerald: 800, green: 800, lime: 800,
  yellow: 800, amber: 800, orange: 800,
};
const DARK_FIRST_SHADES = [300, 400, 500];
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ');
const textVar = (hue, shade) => `--q-text-${hue}-${shade}`;
const eachTextTone = pick => Object.fromEntries(Object.keys(LIGHT_TEXT_SHADE).flatMap(hue =>
  DARK_FIRST_SHADES.map(shade => [textVar(hue, shade), channels(colors[hue][pick(hue, shade)])])));
const readableText = Object.fromEntries(Object.keys(LIGHT_TEXT_SHADE).map(hue => [hue, Object.fromEntries(
  DARK_FIRST_SHADES.map(shade => [shade, `rgb(var(${textVar(hue, shade)}) / <alpha-value>)`]))]));

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        // Valores usam Inter com algarismos tabulares (ver .font-mono em index.css).
        mono: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        quantum: {
          bg:          'rgb(var(--q-bg-rgb) / <alpha-value>)',
          bgSecondary: 'rgb(var(--q-bg-sec-rgb) / <alpha-value>)',
          card:        'rgb(var(--q-card-rgb) / <alpha-value>)',
          cardHover:   'rgb(var(--q-card-hover-rgb) / <alpha-value>)',
          border:      'rgb(var(--q-border-rgb) / <alpha-value>)',
          fg:          'rgb(var(--q-fg-rgb) / <alpha-value>)',
          fgMuted:     'rgb(var(--q-fg-muted-rgb) / <alpha-value>)',
          // Acento e semânticos variam com o tema (ver --q-*-rgb em index.css):
          // verde de marca escuro no claro e verde suave no escuro.
          accent:      'rgb(var(--q-accent-rgb) / <alpha-value>)',
          accentDim:   'rgb(var(--q-accent-dim-rgb) / <alpha-value>)',
          accentGlow:  'rgb(var(--q-accent-glow-rgb) / <alpha-value>)',
          gold:        'rgb(var(--q-warning-rgb) / <alpha-value>)',
          goldDim:     'rgb(var(--q-warning-dim-rgb) / <alpha-value>)',
          red:         'rgb(var(--q-danger-rgb) / <alpha-value>)',
          redDim:      'rgb(var(--q-danger-dim-rgb) / <alpha-value>)',
          purple:      '#A855F7',
          purpleDim:   'rgba(138, 43, 226, 0.15)',
        }
      },
      textColor: readableText,
      animation: {
        // Loops decorativos desligados (redesign Unslop): nada pulsa ou flutua
        // sem estar vivo. As classes ficam para não quebrar quem ainda as usa.
        'float':         'none',
        'shimmer':       'none',
        'quantumPulse':  'none',
        'tickerScroll':  'tickerScroll 30s linear infinite',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%':      { transform: 'translateY(-6px)' },
        },
        shimmer: {
          '0%':   { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        quantumPulse: {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(0, 230, 138, 0.3)' },
          '50%':      { boxShadow: '0 0 0 8px transparent' },
        },
        tickerScroll: {
          '0%':   { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        }
      },
    },
  },
  plugins: [
    // Tela muito baixa (zoom de 400% num computador vira 320×256): as barras
    // deixam de ser fixas, para sobrar espaço de leitura.
    plugin(({ addVariant }) => addVariant('short', '@media (max-height: 330px)')),
    plugin(({ addBase }) => addBase({
      ':root': eachTextTone(hue => LIGHT_TEXT_SHADE[hue]),
      '.dark': eachTextTone((_hue, shade) => shade),
    })),
  ],
}
