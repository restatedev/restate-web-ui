import {
  type RouteConfig,
  route,
  index,
  prefix,
} from '@react-router/dev/routes';

const PAGES = [
  ['overview', 'routes/overview.tsx'],
  ['introspection', 'routes/introspection.tsx'],
  ['virtual-objects', 'routes/virtual-objects.tsx'],
  ['virtual-objects/:service/:key', 'routes/virtual-object-instance.tsx'],
  ['workflows', 'routes/workflows.tsx'],
  ['workflows/:service/:workflowId', 'routes/workflow-run.tsx'],
  ['state', 'routes/state.tsx'],
  ['state/:virtualObject', 'routes/virtual-object.tsx'],
  ['invocations', 'routes/invocations.tsx'],
  ['invocations/:id', 'routes/invocation.tsx'],
  ['services', 'routes/services.tsx'],
  ['services/:service', 'routes/service.tsx'],
  ['deployments', 'routes/deployments.tsx'],
  ['deployments/:deployment', 'routes/deployment.tsx'],
  ['flow-control/counters', 'routes/limit-counters.tsx'],
  ['flow-control/vqueues', 'routes/vqueues.tsx'],
  ['flow-control/vqueues/:vqueueId', 'routes/vqueue.tsx'],
  ['flow-control/rules', 'routes/limits.tsx'],
] as const;

export default [
  index('routes/_index.tsx'),
  ...PAGES.map(([path, file]) => route(path, file)),
  ...prefix('scopes/:scope', [
    index('routes/_index.tsx', { id: 'scoped/index' }),
    ...PAGES.map(([path, file]) => route(path, file, { id: `scoped/${path}` })),
  ]),
  // Tenant view has its own list/journal path, outside the main admin routes.
  route('tenants/:scope', 'routes/tenant-index.tsx'),
  route('tenants/:scope/invocations/:id?', 'routes/tenant-view.tsx'),
  route('features', 'routes/features.tsx'),
  route('feature-flags/:flag', 'routes/feature-flags.tsx'),
  route('query-stats', 'routes/query-stats.tsx'),
  ...(import.meta.env.DEV
    ? [route('design-system', 'routes/design-system.tsx')]
    : []),
] satisfies RouteConfig;
