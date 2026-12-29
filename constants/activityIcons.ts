// Icons for the categories saved in the activities table.
const ACTIVITY_ICONS = {
  running: 'fitness',
  hiking: 'walk',
  walking: 'walk',
  biking: 'bicycle',
  swimming: 'water',
  weightlifting: 'barbell',
} as const;

export const getActivityIcon = (category: string) =>
  ACTIVITY_ICONS[category.toLowerCase() as keyof typeof ACTIVITY_ICONS] ?? 'body';
