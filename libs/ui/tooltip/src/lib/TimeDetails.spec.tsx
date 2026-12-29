import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TimeDetails } from './TimeDetails';

const start = new Date('2020-11-16T13:54:03.240Z');

function getRows(container: HTMLElement) {
  return [...container.querySelectorAll('dl > div')].map((row) =>
    [...row.children]
      .map((cell) => cell.textContent?.replace(/\u202f/g, ' '))
      .filter(Boolean),
  );
}

describe('TimeDetails', () => {
  it('names the start, the end and the duration of a finished step', () => {
    const { container } = render(
      <TimeDetails
        title="Run"
        start={start}
        end={new Date('2020-11-16T13:54:03.259Z')}
      />,
    );
    expect(getRows(container)).toEqual([
      ['Started', 'Nov 16, 2020, 1:54:03.240 PM'],
      ['Ended', 'Nov 16, 2020, 1:54:03.259 PM'],
      ['Duration', '19ms'],
    ]);
  });

  it('leaves out the end while the step is still going', () => {
    const { container } = render(
      <TimeDetails start={start} now={new Date('2020-11-16T15:54:03.240Z')} />,
    );
    expect(getRows(container)).toEqual([
      ['Started', 'Nov 16, 2020, 1:54:03 PM'],
      ['Duration', '2h so far'],
    ]);
  });

  it('never shows a negative duration', () => {
    const { container } = render(
      <TimeDetails start={start} now={new Date(start.getTime() - 100)} />,
    );
    expect(getRows(container)[1]).toEqual(['Duration', '0ms so far']);
  });

  it('says why there is no end', () => {
    const { container } = render(
      <TimeDetails start={start} now={start} endNote="Not detected" />,
    );
    expect(getRows(container).slice(1)).toEqual([['Ended', 'Not detected']]);
  });

  it('shows one time once when the local time is UTC', () => {
    const { container } = render(<TimeDetails start={start} hasUtc />);
    expect(getRows(container)).toEqual([['UTC', 'Nov 16, 2020, 1:54:03 PM']]);
  });
});
