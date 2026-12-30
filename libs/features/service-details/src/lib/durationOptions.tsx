import type { ComboBoxOptionSection } from '@restate/ui-form-field';

function durationOptions(examples: readonly string[]): ComboBoxOptionSection[] {
  return [
    {
      id: 'examples',
      title: 'Examples',
      description:
        'Pick an example, or enter your own, such as 45m or 2days 6h.',
      items: examples.map((id) => ({ id })),
    },
  ];
}

export const timeoutOptions = durationOptions([
  '1m',
  '5m',
  '30m',
  '1h 30m',
  '1day',
]);
export const retentionOptions = durationOptions([
  '1h 30m',
  '12h',
  '1day',
  '7days',
]);
