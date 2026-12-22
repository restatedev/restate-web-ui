import { INVOCATION_STATUSES } from '@restate/data-access-admin-api-spec';
import { readStatus } from '@restate/features-state-object-route';
import { WORKFLOW_STATUSES } from './workflows.search';

const statusOf = (id: string) =>
  readStatus(new URLSearchParams({ filter_status: id }), WORKFLOW_STATUSES);

describe('workflow statuses', () => {
  it('puts every status under exactly one group', () => {
    expect(
      ['not-completed', 'completed']
        .flatMap((id) => statusOf(id)?.statuses ?? [])
        .sort(),
    ).toEqual([...INVOCATION_STATUSES].sort());
  });

  it('names a status as Invocations does', () => {
    expect(statusOf('new')).toMatchObject({ label: 'New', statuses: ['new'] });
    expect(statusOf('backing-off')).toMatchObject({
      label: 'Backing off',
      statuses: ['backing-off'],
    });
  });

  it('shows every run for an unknown status', () => {
    expect(statusOf('nope')).toBeUndefined();
  });
});
