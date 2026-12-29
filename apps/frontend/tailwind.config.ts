import type { Config } from "tailwindcss";
import tailwindAnimate from "tailwindcss-animate";

// TrueStub palette. The app has thousands of hard-coded `gray-*`, `slate-*`
// and `blue-*` utilities, so the stock Tailwind scales are remapped onto the
// brand scales here instead of being rewritten call site by call site.
// `indigo`/`violet`/`purple` fold into stub blue so no purple survives.
const ink = {
  50: "#F4F5F7",
  100: "#E9EBF0",
  200: "#D5D9E2",
  300: "#B4BBCA",
  400: "#8892A6",
  500: "#646E84",
  600: "#4C556A",
  700: "#394156",
  800: "#252D41",
  900: "#182035",
  950: "#0E1424",
};

const stub = {
  50: "#EEF2FD",
  100: "#DCE4FB",
  200: "#B9C9F6",
  300: "#8EA6EF",
  400: "#5F7DE3",
  500: "#3A5BD6",
  600: "#2347C6",
  700: "#1C39A3",
  800: "#1A3183",
  900: "#182B68",
  950: "#101B42",
};

export default {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-archivo)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-archivo)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        ink,
        stub,
        gray: ink,
        slate: ink,
        zinc: ink,
        neutral: ink,
        blue: stub,
        indigo: stub,
        violet: stub,
        purple: stub,
        // Escrow lifecycle states. Always paired with a text label.
        held: { DEFAULT: "hsl(var(--held))", foreground: "hsl(var(--held-foreground))" },
        released: {
          DEFAULT: "hsl(var(--released))",
          foreground: "hsl(var(--released-foreground))",
        },
        disputed: {
          DEFAULT: "hsl(var(--disputed))",
          foreground: "hsl(var(--disputed-foreground))",
        },
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "stub-tear": {
          "0%": { transform: "translateY(0) rotate(0deg)" },
          "100%": { transform: "translateY(10px) rotate(4deg)" },
        },
      },
      animation: {
        "stub-tear": "stub-tear 700ms cubic-bezier(0.2, 0.8, 0.2, 1) 900ms forwards",
      },
    },
  },
  plugins: [tailwindAnimate],
} satisfies Config;
