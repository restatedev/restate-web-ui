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

  it('counts the names over the limit, but never just one', () => {
    expect(formatList(['A', 'B', 'C'], 2)).toBe('A, B and C');
    expect(formatList(['A', 'B', 'C', 'D'], 2)).toBe('A, B and 2 more');
  });
});
