import { render, screen } from '@testing-library/react';
import {
  DeploymentRoutesBadges,
  isValidDeploymentTag,
} from './DeploymentRoutesBadges';
import {
  DeploymentStatusBadge,
  getDeploymentLifecycleStatus,
} from './DeploymentStatusBadge';
import { summarizeDeploymentRoutes } from './deploymentRoutes';

describe('deployment routes', () => {
  it('accepts the tags the server accepts', () => {
    expect(isValidDeploymentTag('canary-1.2_x')).toBe(true);
    expect(isValidDeploymentTag('a'.repeat(63))).toBe(true);
    expect(isValidDeploymentTag('a'.repeat(64))).toBe(false);
    expect(isValidDeploymentTag('')).toBe(false);
    expect(isValidDeploymentTag('bad tag')).toBe(false);
    expect(isValidDeploymentTag('bad/tag')).toBe(false);
  });

  it('shows Default first, then the visible tags and how many more there are', () => {
    const { container } = render(
      <DeploymentRoutesBadges
        servesDefault
        tags={['alpha', 'beta', 'canary', 'delta']}
        maxVisible={2}
      />,
    );

    expect(container.textContent).toBe('Defaultalphabeta+2: canary, delta');
  });

  it('renders nothing for a deployment that no route leads to', () => {
    const { container } = render(<DeploymentRoutesBadges tags={[]} />);

    expect(container.innerHTML).toBe('');
  });

  it('tells active, draining and drained deployments apart', () => {
    const routes = summarizeDeploymentRoutes(
      new Map([
        ['Greeter', { servesDefault: false, tags: ['canary'] }],
        ['Cart', { servesDefault: true, tags: ['beta', 'canary'] }],
      ]),
    );
    expect(routes).toEqual({
      tags: ['beta', 'canary'],
      defaultServices: ['Cart'],
      servesDefault: true,
      isRouted: true,
    });
    expect(
      getDeploymentLifecycleStatus({ isRouted: true, isDrained: false }),
    ).toBe('active');
    expect(
      getDeploymentLifecycleStatus({ isRouted: false, isDrained: false }),
    ).toBe('draining');
    expect(
      getDeploymentLifecycleStatus({ isRouted: false, isDrained: true }),
    ).toBe('drained');

    render(<DeploymentStatusBadge status="draining" />);
    expect(screen.getByText('Draining')).toBeTruthy();
  });
});
