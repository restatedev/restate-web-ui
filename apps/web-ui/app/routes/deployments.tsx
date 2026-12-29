import { Navigate } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';

export default function Component() {
  const { baseUrl } = useRestateContext();
  return <Navigate to={`${baseUrl}/overview?view=deployments`} replace />;
}
