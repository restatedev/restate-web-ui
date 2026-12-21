import { useRestateContext } from '@restate/features-restate-context';

export function useSupportsDeploymentVersions() {
  const { adminApiVersion } = useRestateContext();
  return (adminApiVersion ?? 0) >= 6;
}
