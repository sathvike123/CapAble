import { AccessibilityInfo } from 'react-native';

// Joins the parts of a card into one screen reader label, skipping empty ones
export const describe = (...parts: (string | number | false | null | undefined)[]) =>
  parts.filter(part => part || part === 0).join(', ');

export const describeCount = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

// Speaks a change that a screen reader user wouldn't otherwise notice
export const announce = (message: string) => AccessibilityInfo.announceForAccessibility(message);

export const describeEvent = (event: {
  title: string;
  date: string;
  location: string;
  accessibility_features: string[];
}) => describe(
  event.title,
  new Date(event.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
  event.location,
  event.accessibility_features.length > 0
    && `Accessibility features: ${event.accessibility_features.join(', ')}`,
);

export const describeLog = (log: {
  date: string;
  duration: number;
  distance: number | null;
  notes: string | null;
}) => describe(
  new Date(log.date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
  describeCount(log.duration, 'minute'),
  log.distance && describeCount(log.distance, 'mile'),
  log.notes && `Notes: ${log.notes}`,
);
