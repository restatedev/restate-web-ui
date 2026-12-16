import type { Deployment } from '@restate/data-access-admin-api-spec';

export const MIN_SUPPORTED_SERVICE_PROTOCOL_VERSION = 5;
const NO_SERVICE_PROTOCOL_VERSION = 0;

type ServiceProtocolRange = Pick<
  Deployment,
  'min_protocol_version' | 'max_protocol_version'
>;

export function isDeprecatedDeployment(
  deployment?: Partial<ServiceProtocolRange>,
) {
  const version = deployment?.max_protocol_version;
  return (
    version !== undefined &&
    version !== NO_SERVICE_PROTOCOL_VERSION &&
    version < MIN_SUPPORTED_SERVICE_PROTOCOL_VERSION
  );
}

export function formatServiceProtocol({
  min_protocol_version: min,
  max_protocol_version: max,
}: ServiceProtocolRange) {
  if (max === NO_SERVICE_PROTOCOL_VERSION) return 'explicit recovery';
  return min === max ? `v${max}` : `v${min} – v${max}`;
}
