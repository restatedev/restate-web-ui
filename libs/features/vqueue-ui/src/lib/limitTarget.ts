export const limitTargetChips = {
  default: { variant: 'default', density: 'compact' },
  header: { variant: 'header', density: 'default' },
  table: { variant: 'default', density: 'tight' },
} as const;

export type LimitTargetVariant = keyof typeof limitTargetChips;
