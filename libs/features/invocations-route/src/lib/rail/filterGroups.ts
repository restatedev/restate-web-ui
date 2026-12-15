const FILTER_GROUPS = [
  {
    title: 'Target',
    ids: [
      'target_service_name',
      'target_handler_name',
      'target_service_key',
      'deployment',
      'deployment_tag',
      'target_service_ty',
    ],
  },
  {
    title: 'Invocation',
    ids: ['status', 'num_errors', 'id', 'idempotency_key'],
  },
  { title: 'Time', ids: ['created_at', 'completed_at', 'modified_at'] },
  { title: 'Flow control', ids: ['scope', 'limit_key', 'vqueue_id'] },
  {
    title: 'Caller',
    ids: [
      'invoked_by',
      'invoked_by_id',
      'invoked_by_service_name',
      'invoked_by_subscription_id',
    ],
  },
];

export function groupFilterFields<T extends { id: string }>(
  schema: T[],
): (T & { group?: string })[] {
  const grouped = FILTER_GROUPS.flatMap(({ title, ids }) =>
    ids.flatMap((id) => {
      const field = schema.find((entry) => entry.id === id);
      return field ? [{ ...field, group: title }] : [];
    }),
  );
  const rest = schema.filter(
    (field) => !grouped.some((entry) => entry.id === field.id),
  );
  return [...grouped, ...rest];
}
