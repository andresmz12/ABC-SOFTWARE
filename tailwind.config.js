/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        background: "#F6F8FB",
        surface:    "#FFFFFF",
        surface2:   "#EEF2F8",
        line:       "#E3E8F0",
        primary:    "#1F5FBF",
        accent:     "#1F5FBF",
        accent2:    "#0B3A75",
        secondary:  "#1F5FBF",
        success:    "#12B76A",
        danger:     "#E5484D",
        warning:    "#F59E0B",
        "text-primary":   "#0F1B2D",
        "text-secondary": "#51607A",
        "text-muted":     "#8A97AB",
        // legacy aliases kept so old code doesn't break
        "text-main": "#0F1B2D",
      },
      fontFamily: {
        heading:       ["Jakarta_700Bold"],
        subheading:    ["Jakarta_600SemiBold"],
        body:          ["Inter_400Regular"],
        "body-medium": ["Inter_500Medium"],
        "body-bold":   ["Inter_600SemiBold"],
        mono:          ["Inter_400Regular"],
      },
    },
  },
  plugins: [],
};
