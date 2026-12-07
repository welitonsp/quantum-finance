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
  plugins: [],
}
