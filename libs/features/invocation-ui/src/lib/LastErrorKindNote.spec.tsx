import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LastErrorKindNote } from './LastErrorKindNote';

describe('LastErrorKindNote', () => {
  it('links a journal mismatch to the section on fixing it', () => {
    render(
      <MemoryRouter>
        <LastErrorKindNote kind="journal-mismatch" />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('link', { name: 'How to fix it' }).getAttribute('href'),
    ).toBe(
      'https://docs.restate.dev/services/versioning#journal-mismatch-errors',
    );
  });

  it('links a handler error to resuming on a fix and to terminal errors', () => {
    render(
      <MemoryRouter>
        <LastErrorKindNote kind="handler" />
      </MemoryRouter>,
    );

    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toEqual([
      'https://docs.restate.dev/services/versioning#pause-invocations-and-resume-on-a-new-deployment',
      'https://docs.restate.dev/guides/error-handling#application-errors-terminal',
    ]);
  });
});
