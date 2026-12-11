import { fireEvent, render, screen } from '@testing-library/react';
import { DeploymentTagField, InputField } from './fields';
import type { OperationRun } from './useHandlerRun';
import { withDeploymentTag } from './useRunner';

vi.mock('./BodyEditor', () => ({
  BodyEditor: ({ ariaLabel, value }: { ariaLabel: string; value: string }) => (
    <textarea aria-label={ariaLabel} value={value} readOnly />
  ),
}));

function run({
  required = false,
  schema,
  hasInput = true,
}: {
  required?: boolean;
  schema?: unknown;
  hasInput?: boolean;
}) {
  return {
    service: 'Greeter',
    draftName: 'greet',
    schemas: [],
    hasInput,
    isInputOptional: hasInput && schema === undefined && !required,
    operation: {
      body: hasInput
        ? { contentType: 'application/json', required, schema }
        : undefined,
    },
    runner: {
      draft: { rawBody: '', bodyMode: 'text' },
      exampleBody: '',
      setDraft: vi.fn(),
      issueFor: () => undefined,
    },
  } as unknown as OperationRun;
}

describe('InputField', () => {
  it('shows an empty editor and a note for an optional input without a schema', () => {
    render(<InputField run={run({})} />);

    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Input',
    });
    expect(editor.value).toBe('');
    expect(screen.queryByRole('button', { name: /Add input/ })).toBeNull();

    const note = screen.getByRole('button', { name: 'About Input' });
    fireEvent.click(note);
    expect(note.getAttribute('aria-expanded')).toBe('true');
  });

  it('names the editor after its label', () => {
    render(<InputField run={run({ required: true })} label="Target" />);

    expect(screen.getByRole('textbox', { name: 'Target' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'About Target' })).toBeNull();
  });

  it('renders nothing for a handler without input', () => {
    const { container } = render(<InputField run={run({ hasInput: false })} />);

    expect(container.innerHTML).toBe('');
  });
});

describe('deployment tag', () => {
  it('adds the x-restate-deployment-tag header once, to the request and its samples', () => {
    const request = {
      method: 'POST',
      url: 'http://localhost:8080/Greeter/greet',
      headers: [
        ['Accept', 'application/json'],
        ['X-Restate-Deployment-Tag', 'old'],
      ] as [string, string][],
    };

    expect(withDeploymentTag(request, 'canary').headers).toEqual([
      ['Accept', 'application/json'],
      ['x-restate-deployment-tag', 'canary'],
    ]);
    expect(withDeploymentTag(request, undefined)).toBe(request);
  });

  it('edits the tag and explains an invalid one', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <DeploymentTagField
        run={
          {
            deploymentTag: { value: 'canary', options: ['canary'], onChange },
          } as unknown as OperationRun
        }
      />,
    );

    const input = screen.getByRole<HTMLInputElement>('combobox', {
      name: 'Deployment tag',
    });
    expect(input.value).toBe('canary');
    fireEvent.change(input, { target: { value: 'beta' } });
    expect(onChange).toHaveBeenCalledWith('beta');

    rerender(
      <DeploymentTagField
        run={
          {
            deploymentTag: {
              value: 'bad tag',
              options: [],
              onChange,
              error: 'Use 1 to 63 letters',
            },
          } as unknown as OperationRun
        }
      />,
    );
    expect(
      screen
        .getByRole('textbox', { name: 'Deployment tag' })
        .getAttribute('aria-invalid'),
    ).toBe('true');
    expect(screen.getByText('Use 1 to 63 letters')).toBeTruthy();
  });

  it('hides the field when the tag is fixed', () => {
    const { container } = render(
      <DeploymentTagField
        run={
          {
            deploymentTag: { value: 'canary', options: [] },
          } as unknown as OperationRun
        }
      />,
    );

    expect(container.innerHTML).toBe('');
  });
});
