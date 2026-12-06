// ProVendor design tokens — corporate palette (deep navy + blue, cyan only as a small highlight).
export const C = {
  background:    '#F6F8FB',
  surface:       '#FFFFFF',
  surface2:      '#EEF2F8',
  line:          '#E3E8F0',
  primary:       '#1F5FBF',
  accent:        '#1F5FBF',
  accent2:       '#0B3A75',
  accentSoft:    '#E8F0FB',
  highlight:     '#00B4D8',
  navy:          '#0B1F3A',
  success:       '#12B76A',
  danger:        '#E5484D',
  warning:       '#F59E0B',
  textPrimary:   '#0F1B2D',
  textSecondary: '#51607A',
  textMuted:     '#8A97AB',
} as const;

export const S = {
  xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48,
} as const;

export const R = {
  sm: 8, md: 12, lg: 16, xl: 24, full: 9999,
} as const;

// Type scale — use these instead of ad-hoc sizes.
export const T = {
  display: { fontSize: 28, lineHeight: 34, fontFamily: 'Jakarta_700Bold' },
  title:   { fontSize: 20, lineHeight: 26, fontFamily: 'Jakarta_700Bold' },
  heading: { fontSize: 16, lineHeight: 22, fontFamily: 'Jakarta_600SemiBold' },
  body:    { fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular' },
  label:   { fontSize: 12, lineHeight: 16, fontFamily: 'Inter_500Medium' },
  caption: { fontSize: 11, lineHeight: 14, fontFamily: 'Inter_400Regular' },
} as const;

// One soft, neutral shadow for every card.
export const cardShadow = {
  shadowColor: '#0B1F3A',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.06,
  shadowRadius: 10,
  elevation: 3,
} as const;
