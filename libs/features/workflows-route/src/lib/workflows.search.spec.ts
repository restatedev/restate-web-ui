import { INVOCATION_STATUSES } from '@restate/data-access-admin-api-spec';
import { readWorkflowStatus, WORKFLOW_STATUSES } from './workflows.search';

const statusesOf = (id: string) =>
  readWorkflowStatus(new URLSearchParams({ filter_status: id }))?.statuses;

describe('workflow statuses', () => {
  it('puts every status under exactly one filter', () => {
    const children = WORKFLOW_STATUSES.filter(({ level }) => level === 'child');

    expect(children.flatMap(({ statuses }) => statuses).sort()).toEqual(
      [...INVOCATION_STATUSES].sort(),
    );
  });

  it('gives a group the statuses of the filters below it', () => {
    const children = (ids: string[]) =>
      ids.flatMap((id) => statusesOf(id) ?? []).sort();

    expect([...(statusesOf('not-completed') ?? [])].sort()).toEqual(
      children(['running', 'backing-off', 'paused', 'suspended', 'queued']),
    );
    expect([...(statusesOf('completed') ?? [])].sort()).toEqual(
      children(['succeeded', 'failed', 'cancelled']),
    );
  });

  it('shows every run for an unknown status', () => {
    expect(statusesOf('nope')).toBeUndefined();
  });
});
