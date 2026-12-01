import type { components } from '@restate/data-access-admin-api-spec';

export interface CellProps {
  invocation: components['schemas']['InvocationV2'];
  isVisible?: boolean;
}
