import { getEndpoint } from '@restate/data-access-admin-api-spec';
import { SERVICE_TYPE_LABELS } from '@restate/features-explainers';
import {
  useListDeployments,
  useListSubscriptions,
  useListServices,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import { useFeatures } from '@restate/data-access-admin-api';
import { INVOCATION_DEPLOYMENT_TAG_COLUMN_FEATURE } from '@restate/data-access-query';
import { QueryClauseSchema, QueryClauseType } from '@restate/ui-query-builder';
import { useMemo } from 'react';

export function useSchema() {
  const { data: listDeploymentsData, isPending: deploymentsIsLoading } =
    useListDeployments();
  const { data: listSubscriptions, isPending: subscriptionsIsLoading } =
    useListSubscriptions();
  const { data: listServices } = useListServices();
  const { allTags } = useServiceRoutes();
  const hasDeploymentTags = useFeatures().has(
    INVOCATION_DEPLOYMENT_TAG_COLUMN_FEATURE,
  );

  const schema = useMemo(() => {
    const serviceNames = [
      ...(listDeploymentsData?.sortedServiceNames ?? []),
    ].sort();
    const dateOperations = [
      { value: 'BEFORE' as const, label: 'before' },
      { value: 'AFTER' as const, label: 'after' },
      { value: 'BETWEEN' as const, label: 'between' },
    ];
    const nullableStringOperations = [
      { value: 'IS NULL' as const, label: 'is null' },
      { value: 'IS NOT NULL' as const, label: 'is not null' },
      { value: 'EQUALS' as const, label: 'is' },
      { value: 'CONTAINS' as const, label: 'contains' },
      { value: 'NOT_CONTAINS' as const, label: 'not contains' },
    ];
    return [
      {
        id: 'id',
        label: 'Invocation Id',
        operations: [{ value: 'EQUALS', label: 'is' }],
        type: 'STRING',
      },
      {
        id: 'status',
        label: 'Status',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options: [
          { value: 'scheduled', label: 'Scheduled' },
          { value: 'new', label: 'New', description: 'Was Pending' },
          { value: 'running', label: 'Running' },
          { value: 'backing-off', label: 'Backing off' },
          { value: 'suspended', label: 'Suspended' },
          { value: 'paused', label: 'Paused' },
          { value: 'killed', label: 'Killed' },
          { value: 'cancelled', label: 'Cancelled' },
          { value: 'succeeded', label: 'Succeeded' },
          { value: 'failed', label: 'Failed' },
          { value: 'ready', label: 'Ready' },
          { value: 'yielded', label: 'Yielded' },
        ],
      },
      {
        id: 'target_service_name',
        label: 'Service',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options:
          serviceNames.map((name) => ({
            label: name,
            value: name,
          })) ?? [],
      },
      {
        id: 'target_service_key',
        label: 'Service key',
        operations: [{ value: 'EQUALS', label: 'is' }],
        type: 'STRING',
      },
      {
        id: 'target_handler_name',
        label: 'Handler',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options:
          Array.from(
            new Set(
              Array.from(listServices.values())
                .flatMap((service) => service?.handlers ?? [])
                .map((handler) => handler.name),
            ).values(),
          )
            .sort()
            .map((name) => ({
              label: name,
              value: name,
            })) ?? [],
      },
      {
        id: 'target_service_ty',
        label: 'Service type',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options: [
          { value: 'service', label: SERVICE_TYPE_LABELS.Service },
          {
            value: 'virtual_object',
            label: SERVICE_TYPE_LABELS.VirtualObject,
          },
          { value: 'workflow', label: SERVICE_TYPE_LABELS.Workflow },
        ],
      },
      {
        id: 'deployment',
        label: 'Deployment',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options: Array.from(
          listDeploymentsData?.deployments.values() ?? [],
        ).map((deployment) => ({
          label: String(getEndpoint(deployment)),
          value: deployment.id,
          description: deployment.id,
        })),
      },
      ...(hasDeploymentTags
        ? [
            {
              id: 'deployment_tag',
              label: 'Deployment tag',
              operations: [
                { value: 'IN' as const, label: 'is' },
                { value: 'NOT_IN' as const, label: 'is not' },
              ],
              type: 'STRING_LIST' as const,
              options: allTags.map((tag) => ({ label: tag, value: tag })),
            },
          ]
        : []),
      {
        id: 'invoked_by_subscription_id',
        label: 'Invoked by subscription',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options: Array.from(listSubscriptions?.subscriptions ?? []).map(
          (subscription) => ({
            label: subscription.source,
            value: subscription.id,
            description: subscription.id,
          }),
        ),
      },
      {
        id: 'invoked_by',
        label: 'Invoked by',
        operations: [{ value: 'EQUALS', label: 'is' }],
        type: 'STRING',
        options: [
          { value: 'service', label: 'Service' },
          { value: 'ingress', label: 'Ingress' },
          { value: 'restart_as_new', label: 'Restart as New' },
          { value: 'subscription', label: 'Subscription' },
        ],
      },
      {
        id: 'invoked_by_service_name',
        label: 'Invoked by service',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        type: 'STRING_LIST',
        options: serviceNames.map((name) => ({
          label: name,
          value: name,
        })),
      },
      {
        id: 'invoked_by_id',
        label: 'Invoked by id',
        operations: [{ value: 'EQUALS', label: 'is' }],
        type: 'STRING',
      },
      {
        id: 'idempotency_key',
        label: 'Idempotency key',
        operations: [
          { value: 'EQUALS', label: 'is' },
          { value: 'IS NOT NULL', label: 'is not null' },
        ],
        type: 'STRING',
      },
      {
        id: 'num_errors',
        label: 'Backoffs',
        operations: [
          { value: 'GREATER_THAN', label: 'more than' },
          { value: 'LESS_THAN', label: 'fewer than' },
          { value: 'EQUALS', label: 'is' },
        ],
        type: 'NUMBER',
      },
      {
        id: 'created_at',
        label: 'Created',
        operations: dateOperations,
        type: 'DATE',
      },
      {
        id: 'modified_at',
        label: 'Modified',
        operations: dateOperations,
        type: 'DATE',
      },
      {
        id: 'completed_at',
        label: 'Completed',
        operations: dateOperations,
        type: 'DATE',
      },
      {
        id: 'vqueue_id',
        label: 'VQueue',
        operations: [{ value: 'EQUALS', label: 'is' }],
        type: 'STRING',
      },
      {
        id: 'scope',
        label: 'Scope',
        operations: nullableStringOperations,
        type: 'STRING',
      },
      {
        id: 'limit_key',
        label: 'Limit key',
        operations: nullableStringOperations,
        type: 'STRING',
      },
    ] satisfies QueryClauseSchema<QueryClauseType>[];
  }, [
    listDeploymentsData?.sortedServiceNames,
    listDeploymentsData?.deployments,
    listServices,
    listSubscriptions?.subscriptions,
    allTags,
    hasDeploymentTags,
  ]);

  return {
    schema,
    subscriptions: listSubscriptions?.subscriptions,
    isLoading: deploymentsIsLoading || subscriptionsIsLoading,
  };
}
