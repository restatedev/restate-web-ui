import { formatList } from './formatList';

describe('formatList', () => {
  it('joins names with commas and a final and', () => {
    expect(formatList([])).toBe('');
    expect(formatList(['Greeter'])).toBe('Greeter');
    expect(formatList(['Greeter', 'Agent'])).toBe('Greeter and Agent');
    expect(formatList(['Greeter', 'Agent', 'Batch'])).toBe(
      'Greeter, Agent and Batch',
    );
  });
});
