import { getAffinityFailure, getInvocationAffinity } from './affinity';

const FAILURE =
  "[500] this invocation must run on deployment dp_12oo0ATdMe4kpXlsKt2H5pT, but that deployment doesn't serve this handler or doesn't support a compatible service protocol version";

describe('getInvocationAffinity', () => {
  it('reads a required affinity set by the version header', () => {
    expect(
      getInvocationAffinity({
        affinity_policy: 'required',
        affinity_deployment_id: 'dp_1',
        invoked_by: 'ingress',
      }),
    ).toEqual({ policy: 'required', deploymentId: 'dp_1', source: 'header' });
  });

  it('reads a preferred affinity from the caller', () => {
    expect(
      getInvocationAffinity({
        affinity_policy: 'preferred',
        affinity_deployment_id: 'dp_1',
        invoked_by: 'service',
      }),
    ).toEqual({ policy: 'preferred', deploymentId: 'dp_1', source: 'caller' });
  });

  it('ignores no affinity and servers without the columns', () => {
    expect(
      getInvocationAffinity({
        affinity_policy: 'none',
        affinity_deployment_id: 'dp_1',
        invoked_by: 'service',
      }),
    ).toBeUndefined();
    expect(getInvocationAffinity({ invoked_by: 'ingress' })).toBeUndefined();
  });
});

describe('getAffinityFailure', () => {
  it('matches the failure of a required affinity on its deployment', () => {
    expect(
      getAffinityFailure({
        affinity_policy: 'required',
        affinity_deployment_id: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
        invoked_by: 'service',
        completion_failure: FAILURE,
      }),
    ).toEqual({
      policy: 'required',
      deploymentId: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
      source: 'caller',
    });
  });

  it('skips an invocation that ran on its deployment and got the error of its call', () => {
    expect(
      getAffinityFailure({
        affinity_policy: 'required',
        affinity_deployment_id: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
        invoked_by: 'ingress',
        pinned_deployment_id: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
        last_attempt_deployment_id: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
        completion_failure: FAILURE,
      }),
    ).toBeUndefined();
  });

  it('skips a caller that only got the error of its call', () => {
    expect(
      getAffinityFailure({
        invoked_by: 'ingress',
        completion_failure: FAILURE,
      }),
    ).toBeUndefined();
  });

  it('skips other errors and preferred affinity', () => {
    expect(
      getAffinityFailure({
        affinity_policy: 'required',
        affinity_deployment_id: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
        invoked_by: 'ingress',
        last_failure: 'boom',
      }),
    ).toBeUndefined();
    expect(
      getAffinityFailure({
        affinity_policy: 'preferred',
        affinity_deployment_id: 'dp_12oo0ATdMe4kpXlsKt2H5pT',
        invoked_by: 'service',
        completion_failure: FAILURE,
      }),
    ).toBeUndefined();
  });
});
