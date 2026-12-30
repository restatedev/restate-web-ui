import { workflowRunHref } from './identity';

describe('workflowRunHref', () => {
  it.each([
    [undefined, '/ui/workflows/acme.Signup/run.1'],
    ['acme.us', '/ui/workflows/acme.Signup/run.1?scope=acme.us'],
    ['acme.eu', '/ui/scopes/acme.eu/workflows/acme.Signup/run.1?scope=acme.eu'],
  ])('opens a run of scope %s outside any other scope', (scope, href) => {
    expect(
      workflowRunHref('/ui/scopes/acme.eu', {
        service: 'acme.Signup',
        id: 'run.1',
        scope,
      }),
    ).toBe(href);
  });
});
