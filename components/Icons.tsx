import React, { ComponentProps } from 'react';
import { Feather as BaseFeather, Ionicons as BaseIonicons } from '@expo/vector-icons';

// Icons are drawn as special text characters, which screen readers can read out as noise.
// These versions are hidden from screen readers, so describe the icon's meaning with an
// accessibilityLabel on the button or view around it.
const hidden = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

export const Ionicons = (props: ComponentProps<typeof BaseIonicons>) => (
  <BaseIonicons {...props} {...hidden} />
);

export const Feather = (props: ComponentProps<typeof BaseFeather>) => (
  <BaseFeather {...props} {...hidden} />
);
