import { Feather } from '@expo/vector-icons';
import { C } from '@/constants/theme';

type FeatherName = keyof typeof Feather.glyphMap;

import { createContext, useContext } from 'react';

/** Set by the dark sidebar so tab icons render light-on-navy. */
export const OnDarkContext = createContext(false);

export default function TabIcon({
  name,
  focused,
  activeColor = C.accent,
}: {
  name: FeatherName;
  focused: boolean;
  activeColor?: string;
}) {
  const onDark = useContext(OnDarkContext);
  const color = onDark ? (focused ? '#FFFFFF' : '#9FB0C8') : (focused ? activeColor : C.textMuted);
  return <Feather name={name} size={onDark ? 20 : 22} color={color} />;
}
