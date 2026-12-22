import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

describe('POST /query/v2/invocations/summary', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  describe('VQueue exact', () => {
    it('returns stage totals without scanning inbox or finished entries', async () => {
      setResponder(() => [
        {
          service_name: 'Greeter',
          inbox: 5,
          running: 2,
          suspended: 1,
          paused: 3,
          finished: 8,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        mode: { type: 'exact' },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                vm.service_name,
                SUM(vm.num_inbox) AS inbox,
                SUM(vm.num_running) AS running,
                SUM(vm.num_suspended) AS suspended,
                SUM(vm.num_paused) AS paused,
                SUM(vm.num_finished) AS finished
              FROM sys_vqueue_meta vm
              WHERE vm.num_inbox > 0
                OR vm.num_running > 0
                OR vm.num_suspended > 0
                OR vm.num_paused > 0
                OR vm.num_finished > 0
              GROUP BY vm.service_name",
        ]
      `);
      expect(body.stageBuckets).toEqual([
        expect.objectContaining({
          key: 'inbox',
          count: 5,
          breakdownCoverage: 'missing',
          breakdownCanRefine: true,
        }),
        expect.objectContaining({
          key: 'running',
          count: 2,
          breakdownCoverage: 'full',
          breakdownCanRefine: false,
        }),
        expect.objectContaining({ key: 'suspended', count: 1 }),
        expect.objectContaining({ key: 'paused', count: 3 }),
        expect.objectContaining({
          key: 'finished',
          count: 8,
          breakdownCoverage: 'missing',
          breakdownCanRefine: true,
        }),
      ]);
      expect(body.queryDurationMs).toEqual(expect.any(Number));
    });

    it('applies a service filter directly to VQueue metadata for stage totals', async () => {
      setResponder(() => [
        {
          service_name: 'Checkout',
          inbox: 5,
          running: 2,
          suspended: 1,
          paused: 3,
          finished: 8,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['Checkout'],
          },
        ],
        mode: { type: 'exact' },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                vm.service_name,
                SUM(vm.num_inbox) AS inbox,
                SUM(vm.num_running) AS running,
                SUM(vm.num_suspended) AS suspended,
                SUM(vm.num_paused) AS paused,
                SUM(vm.num_finished) AS finished
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('Checkout')
                AND (
                  vm.num_inbox > 0
                  OR vm.num_running > 0
                  OR vm.num_suspended > 0
                  OR vm.num_paused > 0
                  OR vm.num_finished > 0
                )
              GROUP BY vm.service_name",
        ]
      `);
      expect(body.appliedFilters).toEqual([
        {
          type: 'STRING_LIST',
          field: 'target_service_name',
          operation: 'IN',
          value: ['Checkout'],
        },
      ]);
      expect(body).toMatchObject({
        total: 19,
        isPartial: false,
        stageCountsArePartial: false,
      });
    });

    it('applies a non-highlighted status filter to the batch summary', async () => {
      setResponder(() => [
        {
          service_name: 'FlowControlUiStateService',
          bucket: 'ready-yielded-backing-off',
          count: 4,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['FlowControlUiStateService'],
          },
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        mode: { type: 'exact' },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE ss.target_service_name IN ('FlowControlUiStateService')
                AND ss.status IN ('invoked')
                AND ((ss.status = 'invoked' AND sis.in_flight IS NOT TRUE AND sis.retry_count > 0))
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
      expect(body.appliedFilters).toHaveLength(2);
      expect(body.total).toBe(4);
    });

    it('uses VQueue metadata for a highlighted batch status filter', async () => {
      setResponder(() => [
        {
          service_name: 'FlowControlUiStateService',
          inbox: 5,
          running: 2,
          suspended: 1,
          paused: 3,
          finished: 8,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['FlowControlUiStateService'],
          },
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        highlightFields: ['status'],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                vm.service_name,
                SUM(vm.num_inbox) AS inbox,
                SUM(vm.num_running) AS running,
                SUM(vm.num_suspended) AS suspended,
                SUM(vm.num_paused) AS paused,
                SUM(vm.num_finished) AS finished
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('FlowControlUiStateService')
                AND (
                  vm.num_inbox > 0
                  OR vm.num_running > 0
                  OR vm.num_suspended > 0
                  OR vm.num_paused > 0
                  OR vm.num_finished > 0
                )
              GROUP BY vm.service_name",
        ]
      `);
      expect(body.appliedFilters).toEqual([
        {
          type: 'STRING_LIST',
          field: 'target_service_name',
          operation: 'IN',
          value: ['FlowControlUiStateService'],
        },
      ]);
      expect(body).toMatchObject({
        mode: 'sampled',
        total: 19,
        isPartial: false,
        stageBuckets: [
          expect.objectContaining({
            key: 'inbox',
            count: 5,
            isIncluded: true,
          }),
          expect.objectContaining({ key: 'running', isIncluded: false }),
          expect.objectContaining({ key: 'suspended', isIncluded: false }),
          expect.objectContaining({ key: 'paused', isIncluded: false }),
          expect.objectContaining({ key: 'finished', isIncluded: false }),
        ],
      });
    });

    it('counts the filtered VQueue population without grouping', async () => {
      setResponder(() => [{ count: 8_340 }]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        view: 'count',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                COUNT(1) AS count
              FROM (
                SELECT
                  entry_kind,
                  stage,
                  status
                FROM sys_vqueues v
                WHERE v.stage = 'inbox'
                LIMIT 1000000
              ) v
              WHERE v.entry_kind = 'invocation'
                AND v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))",
        ]
      `);
      expect(body).toMatchObject({
        mode: 'sampled',
        total: 8_340,
        isPartial: true,
        appliedFilters: [
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        stageBuckets: [],
        statusBuckets: [],
        serviceBuckets: [],
      });
    });

    it('reads entries exactly and bounds the queues of a sampled metadata-filtered count', async () => {
      setResponder(() => [{ count: 8_340 }]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['FlowControlUiStateService'],
          },
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        view: 'count',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('FlowControlUiStateService')
                  AND (vm.num_inbox > 0)
                LIMIT 100000
              )
                AND v.entry_kind = 'invocation'
                AND v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))",
          "SELECT
                COUNT(1) AS queue_count
              FROM (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('FlowControlUiStateService')
                  AND (vm.num_inbox > 0)
                LIMIT 100001
              ) limited_service_queues",
        ]
      `);
      expect(body).toMatchObject({
        mode: 'exact',
        total: 8_340,
        isPartial: false,
      });
      expect(body.sample).toBeUndefined();
    });

    it('marks a sampled metadata-filtered count partial when its queues pass the bound', async () => {
      setResponder((statement) =>
        statement.includes('COUNT(1) AS queue_count')
          ? [{ queue_count: 100_001 }]
          : [{ count: 8_340 }],
      );

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['FlowControlUiStateService'],
          },
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        view: 'count',
      });

      expect(await response.json()).toMatchObject({
        mode: 'exact',
        total: 8_340,
        isPartial: true,
      });
    });

    it('uses one unbounded query for an exact metadata-filtered count', async () => {
      setResponder(() => [{ count: 8_340 }]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['FlowControlUiStateService'],
          },
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        mode: { type: 'exact' },
        view: 'count',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.id IN (
                SELECT vm.id
                FROM sys_vqueue_meta vm
                WHERE vm.service_name IN ('FlowControlUiStateService')
                  AND (vm.num_inbox > 0)
              )
                AND v.entry_kind = 'invocation'
                AND v.stage = 'inbox'
                AND (v.stage = 'inbox' AND v.status IN ('backing-off'))",
        ]
      `);
      expect(body).toMatchObject({
        mode: 'exact',
        total: 8_340,
        isPartial: false,
      });
    });

    it('translates a stage filter into status predicates', async () => {
      setResponder(() => [
        {
          service_name: 'FlowControlUiStateService',
          bucket: 'ready-yielded-backing-off',
          count: 4,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['FlowControlUiStateService'],
          },
          {
            type: 'STRING',
            field: 'stage',
            operation: 'EQUALS',
            value: 'inbox',
          },
          {
            type: 'STRING',
            field: 'status',
            operation: 'EQUALS',
            value: 'backing-off',
          },
        ],
        mode: { type: 'exact' },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE ss.target_service_name IN ('FlowControlUiStateService')
                AND ss.status IN ('invoked')
                AND ((ss.status = 'invoked' AND sis.in_flight IS NOT TRUE AND sis.retry_count > 0))
                AND ((ss.status IN ('inboxed', 'scheduled') OR (ss.status = 'invoked' AND sis.in_flight IS NOT TRUE)))
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
      expect(body.appliedFilters).toHaveLength(3);
      expect(body).toMatchObject({
        total: 4,
        isPartial: false,
        stageCountsArePartial: false,
      });
    });

    it('returns only the refinable status distributions for the breakdown view', async () => {
      setResponder((statement) =>
        statement.includes("stage = 'inbox'")
          ? [
              { status: 'new', count: 5 },
              { status: 'backing-off', count: 1 },
            ]
          : [
              { status: 'succeeded', count: 7 },
              { status: 'failed', count: 1 },
            ],
      );

      const response = await post('/v2/invocations/summary', {
        mode: { type: 'exact' },
        view: 'breakdowns',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
              GROUP BY v.status",
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'finished'
              GROUP BY v.status",
        ]
      `);
      expect(body.stageBuckets).toEqual([
        expect.objectContaining({
          key: 'inbox',
          count: 6,
          breakdownCoverage: 'full',
          breakdownCanRefine: false,
        }),
        expect.objectContaining({ key: 'running', count: 0 }),
        expect.objectContaining({ key: 'suspended', count: 0 }),
        expect.objectContaining({ key: 'paused', count: 0 }),
        expect.objectContaining({
          key: 'finished',
          count: 8,
          breakdownCoverage: 'full',
          breakdownCanRefine: false,
        }),
      ]);
      expect(body.statusBuckets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'new', count: 5 }),
          expect.objectContaining({ key: 'backing-off', count: 1 }),
          expect.objectContaining({ key: 'succeeded', count: 7 }),
          expect.objectContaining({ key: 'failed', count: 1 }),
        ]),
      );
    });

    it('keeps status and service filters as highlights', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_vqueue_meta')) {
          return [
            {
              service_name: 'Greeter',
              inbox: 5,
              running: 2,
              suspended: 0,
              paused: 0,
              finished: 3,
            },
            {
              service_name: 'Payments',
              inbox: 1,
              running: 0,
              suspended: 0,
              paused: 0,
              finished: 0,
            },
          ];
        }
        if (statement.includes("stage = 'inbox'")) {
          return [
            { status: 'new', count: 5 },
            { status: 'backing-off', count: 1 },
          ];
        }
        return [
          { status: 'succeeded', count: 2 },
          { status: 'failed', count: 1 },
        ];
      });

      const response = await post('/v2/invocations/summary', {
        highlightFields: ['status', 'target_service_name'],
        filters: [
          {
            type: 'STRING_LIST',
            field: 'status',
            operation: 'IN',
            value: ['backing-off'],
          },
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['Greeter'],
          },
        ],
        mode: { type: 'exact' },
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                vm.service_name,
                SUM(vm.num_inbox) AS inbox,
                SUM(vm.num_running) AS running,
                SUM(vm.num_suspended) AS suspended,
                SUM(vm.num_paused) AS paused,
                SUM(vm.num_finished) AS finished
              FROM sys_vqueue_meta vm
              WHERE vm.num_inbox > 0
                OR vm.num_running > 0
                OR vm.num_suspended > 0
                OR vm.num_paused > 0
                OR vm.num_finished > 0
              GROUP BY vm.service_name",
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
              GROUP BY v.status",
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'finished'
              GROUP BY v.status",
        ]
      `);
      expect(body.appliedFilters).toEqual([]);
      expect(body.stageCountsArePartial).toBe(false);
      expect(body.stageBuckets).toEqual([
        expect.objectContaining({ key: 'inbox', count: 6, isIncluded: true }),
        expect.objectContaining({
          key: 'running',
          count: 2,
          isIncluded: false,
        }),
        expect.objectContaining({
          key: 'suspended',
          count: 0,
          isIncluded: false,
        }),
        expect.objectContaining({ key: 'paused', count: 0, isIncluded: false }),
        expect.objectContaining({
          key: 'finished',
          count: 3,
          isIncluded: false,
        }),
      ]);
      expect(body.statusBuckets).toContainEqual({
        key: 'backing-off',
        label: 'Backing off',
        statuses: ['backing-off'],
        count: 1,
        isIncluded: true,
      });
      expect(
        body.statusBuckets.find(
          (bucket: { key: string }) => bucket.key === 'running',
        ).isIncluded,
      ).toBe(false);
      expect(body.serviceBuckets).toEqual([
        {
          service: 'Greeter',
          count: 10,
          statusBuckets: [
            {
              key: 'inbox',
              label: 'Inbox',
              statuses: ['scheduled', 'new', 'yielded', 'ready', 'backing-off'],
              count: 5,
              isIncluded: true,
            },
            {
              key: 'running',
              label: 'Running',
              statuses: ['running'],
              count: 2,
              isIncluded: false,
            },
            {
              key: 'suspended',
              label: 'Suspended',
              statuses: ['suspended'],
              count: 0,
              isIncluded: false,
            },
            {
              key: 'paused',
              label: 'Paused',
              statuses: ['paused'],
              count: 0,
              isIncluded: false,
            },
            {
              key: 'finished',
              label: 'Completed',
              statuses: ['succeeded', 'failed', 'cancelled', 'killed'],
              count: 3,
              isIncluded: false,
            },
          ],
          isIncluded: true,
        },
        {
          service: 'Payments',
          count: 1,
          statusBuckets: [
            {
              key: 'inbox',
              label: 'Inbox',
              statuses: ['scheduled', 'new', 'yielded', 'ready', 'backing-off'],
              count: 1,
              isIncluded: true,
            },
            {
              key: 'running',
              label: 'Running',
              statuses: ['running'],
              count: 0,
              isIncluded: false,
            },
            {
              key: 'suspended',
              label: 'Suspended',
              statuses: ['suspended'],
              count: 0,
              isIncluded: false,
            },
            {
              key: 'paused',
              label: 'Paused',
              statuses: ['paused'],
              count: 0,
              isIncluded: false,
            },
            {
              key: 'finished',
              label: 'Completed',
              statuses: ['succeeded', 'failed', 'cancelled', 'killed'],
              count: 0,
              isIncluded: false,
            },
          ],
          isIncluded: false,
        },
      ]);
    });

    it('returns live stages without the completed stage', async () => {
      setResponder(() => [
        {
          service_name: 'Greeter',
          inbox: 5,
          running: 2,
          suspended: 1,
          paused: 3,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        mode: { type: 'exact' },
        view: 'live-stages',
      });
      const body = await response.json();

      expect(sql).toHaveLength(1);
      expect(sql[0]).toContain('FROM sys_vqueue_meta vm');
      expect(sql[0]).not.toContain('sys_invocation_status');
      expect(body.total).toBe(11);
      expect(
        body.stageBuckets.map((stage: { key: string }) => stage.key),
      ).toEqual(['inbox', 'running', 'suspended', 'paused']);
      expect(body.serviceBuckets[0].statusBuckets).not.toContainEqual(
        expect.objectContaining({ key: 'finished' }),
      );
      expect(body.stageCountsArePartial).toBe(false);
    });
  });

  describe('VQueue sampled', () => {
    it('samples inbox and finished independently inside stage-pruned scans', async () => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_vqueue_meta')) {
          return [
            {
              service_name: 'Greeter',
              inbox: 100,
              running: 10,
              suspended: 0,
              paused: 0,
              finished: 100,
            },
          ];
        }
        return [{ status: 'new', count: 10 }];
      });

      const response = await post('/v2/invocations/summary', {
        mode: { type: 'sampled', sampleSize: 10 },
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                vm.service_name,
                SUM(vm.num_inbox) AS inbox,
                SUM(vm.num_running) AS running,
                SUM(vm.num_suspended) AS suspended,
                SUM(vm.num_paused) AS paused,
                SUM(vm.num_finished) AS finished
              FROM sys_vqueue_meta vm
              WHERE vm.num_inbox > 0
                OR vm.num_running > 0
                OR vm.num_suspended > 0
                OR vm.num_paused > 0
                OR vm.num_finished > 0
              GROUP BY vm.service_name",
          "SELECT
                sampled_inbox.status,
                COUNT(1) AS count
              FROM (
                SELECT
                  v.id,
                  v.status
                FROM sys_vqueues v
                WHERE v.stage = 'inbox'
                LIMIT 10
              ) sampled_inbox
              GROUP BY sampled_inbox.status",
          "SELECT
                sampled_finished.status,
                COUNT(1) AS count
              FROM (
                SELECT
                  v.id,
                  v.status
                FROM sys_vqueues v
                WHERE v.stage = 'finished'
                LIMIT 10
              ) sampled_finished
              GROUP BY sampled_finished.status",
        ]
      `);
      expect(body).toMatchObject({
        mode: 'sampled',
        isPartial: true,
        stageCountsArePartial: false,
        sample: { sampleSize: 10 },
      });
      expect(body.stageBuckets).toEqual([
        expect.objectContaining({ key: 'inbox', breakdownIsPartial: true }),
        expect.objectContaining({ key: 'running', breakdownIsPartial: false }),
        expect.objectContaining({
          key: 'suspended',
          breakdownIsPartial: false,
        }),
        expect.objectContaining({ key: 'paused', breakdownIsPartial: false }),
        expect.objectContaining({ key: 'finished', breakdownIsPartial: true }),
      ]);
    });

    it('keeps scope-filtered stage totals on VQueue metadata and reads their breakdowns exactly', async () => {
      setResponder((statement) => {
        if (statement.includes('SUM(vm.num_inbox)')) {
          return [
            {
              service_name: 'Greeter',
              inbox: 100,
              running: 10,
              suspended: 20,
              paused: 30,
              finished: 200,
            },
          ];
        }
        if (statement.includes("stage = 'inbox'")) {
          return [
            { status: 'new', count: 5 },
            { status: 'backing-off', count: 5 },
          ];
        }
        return [
          { status: 'succeeded', count: 8 },
          { status: 'failed', count: 2 },
        ];
      });

      const scopeFilter = {
        type: 'STRING' as const,
        field: 'scope' as const,
        operation: 'EQUALS' as const,
        value: 'susp-10',
      };
      const response = await post('/v2/invocations/summary', {
        filters: [scopeFilter],
        mode: { type: 'sampled', sampleSize: 10 },
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                vm.service_name,
                SUM(vm.num_inbox) AS inbox,
                SUM(vm.num_running) AS running,
                SUM(vm.num_suspended) AS suspended,
                SUM(vm.num_paused) AS paused,
                SUM(vm.num_finished) AS finished
              FROM sys_vqueue_meta vm
              WHERE vm.scope = 'susp-10'
                AND (
                  vm.num_inbox > 0
                  OR vm.num_running > 0
                  OR vm.num_suspended > 0
                  OR vm.num_paused > 0
                  OR vm.num_finished > 0
                )
              GROUP BY vm.service_name",
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'inbox'
                AND v.id IN (
                  SELECT vm.id
                  FROM sys_vqueue_meta vm
                  WHERE vm.scope = 'susp-10'
                    AND vm.num_inbox > 0
                  LIMIT 100000
                )
              GROUP BY v.status",
          "SELECT
                v.status,
                COUNT(1) AS count
              FROM sys_vqueues v
              WHERE v.stage = 'finished'
                AND v.id IN (
                  SELECT vm.id
                  FROM sys_vqueue_meta vm
                  WHERE vm.scope = 'susp-10'
                    AND vm.num_finished > 0
                  LIMIT 100000
                )
              GROUP BY v.status",
        ]
      `);
      expect(body).toMatchObject({ mode: 'exact', isPartial: true });
      expect(body.sample).toBeUndefined();
      expect(body.appliedFilters).toEqual([scopeFilter]);
      expect(body.stageCountsArePartial).toBe(false);
      expect(body.stageBuckets).toEqual([
        expect.objectContaining({
          key: 'inbox',
          count: 100,
          breakdownIsPartial: true,
        }),
        expect.objectContaining({
          key: 'running',
          count: 10,
          breakdownIsPartial: false,
        }),
        expect.objectContaining({
          key: 'suspended',
          count: 20,
          breakdownIsPartial: false,
        }),
        expect.objectContaining({
          key: 'paused',
          count: 30,
          breakdownIsPartial: false,
        }),
        expect.objectContaining({
          key: 'finished',
          count: 200,
          breakdownIsPartial: true,
        }),
      ]);
      expect(body.statusBuckets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'new', count: 50 }),
          expect.objectContaining({ key: 'backing-off', count: 50 }),
          expect.objectContaining({ key: 'running', count: 10 }),
          expect.objectContaining({ key: 'suspended', count: 20 }),
          expect.objectContaining({ key: 'paused', count: 30 }),
          expect.objectContaining({ key: 'succeeded', count: 160 }),
          expect.objectContaining({ key: 'failed', count: 40 }),
        ]),
      );
    });

    it('counts invocations outside a stage', async () => {
      setResponder(() => [{ count: 12 }]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'stage',
            operation: 'NOT_IN',
            value: ['finished', 'suspended'],
          },
        ],
        mode: { type: 'sampled', sampleSize: 1_000_000 },
        view: 'count',
      });

      expect(((await response.json()) as { total: number }).total).toBe(12);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                COUNT(1) AS count
              FROM (
                SELECT
                  entry_kind,
                  stage
                FROM sys_vqueues
                LIMIT 1000000
              ) v
              WHERE v.entry_kind = 'invocation'
                AND v.stage NOT IN ('finished', 'suspended')",
        ]
      `);
    });
  });

  describe('filtered invocation status and state', () => {
    it('applies a service filter to the status and state breakdown query', async () => {
      setResponder(() => [
        { service_name: 'Checkout', bucket: 'new', count: 5 },
        { service_name: 'Checkout', bucket: 'running', count: 2 },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['Checkout'],
          },
        ],
        mode: { type: 'exact' },
        view: 'breakdowns',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE ss.target_service_name IN ('Checkout')
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
      expect(body.appliedFilters).toEqual([
        {
          type: 'STRING_LIST',
          field: 'target_service_name',
          operation: 'IN',
          value: ['Checkout'],
        },
      ]);
      expect(body).toMatchObject({
        total: 7,
        isPartial: false,
        stageCountsArePartial: false,
      });
    });

    it('separates running and returns coarse per-service buckets', async () => {
      setResponder(() => [
        {
          service_name: 'Greeter',
          bucket: 'ready-yielded-backing-off',
          count: 5,
        },
        { service_name: 'Greeter', bucket: 'running', count: 2 },
        { service_name: 'Payments', bucket: 'succeeded', count: 2 },
        { service_name: 'Payments', bucket: 'killed', count: 1 },
        { service_name: 'Payments', bucket: 'cancelled', count: 3 },
      ]);

      const handlerFilter = {
        type: 'STRING' as const,
        field: 'target_handler_name' as const,
        operation: 'EQUALS' as const,
        value: 'run',
      };
      const response = await post('/v2/invocations/summary', {
        highlightFields: ['status', 'target_service_name'],
        filters: [
          handlerFilter,
          {
            type: 'STRING_LIST',
            field: 'status',
            operation: 'IN',
            value: ['backing-off'],
          },
          {
            type: 'STRING_LIST',
            field: 'target_service_name',
            operation: 'IN',
            value: ['Greeter'],
          },
        ],
        mode: { type: 'exact' },
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE ss.target_handler_name = 'run'
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
      expect(body.appliedFilters).toEqual([handlerFilter]);
      expect(body.statusBuckets).toContainEqual({
        key: 'ready-yielded-backing-off',
        label: 'Ready, yielded or backing off',
        statuses: ['ready', 'yielded', 'backing-off'],
        count: 5,
        isIncluded: true,
      });
      expect(body.stageBuckets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'inbox',
            breakdownCoverage: 'coarse',
            breakdownCanRefine: false,
          }),
          expect.objectContaining({
            key: 'finished',
            breakdownCoverage: 'full',
            breakdownCanRefine: false,
          }),
        ]),
      );
      expect(body.statusBuckets).toContainEqual({
        key: 'running',
        label: 'Running',
        statuses: ['running'],
        count: 2,
        isIncluded: false,
      });
      expect(
        body.statusBuckets.filter(({ key }: { key: string }) =>
          ['failed', 'cancelled', 'killed'].includes(key),
        ),
      ).toEqual([
        expect.objectContaining({
          key: 'failed',
          statuses: ['failed'],
          count: 0,
        }),
        expect.objectContaining({
          key: 'cancelled',
          statuses: ['cancelled'],
          count: 3,
        }),
        expect.objectContaining({
          key: 'killed',
          statuses: ['killed'],
          count: 1,
        }),
      ]);
      expect(body.isPartial).toBe(false);
      expect(body.serviceBuckets[0]).toMatchObject({
        service: 'Greeter',
        count: 7,
        isIncluded: true,
      });
      expect(body.serviceBuckets[0].statusBuckets).toContainEqual({
        key: 'ready-yielded-backing-off',
        label: 'Ready, yielded or backing off',
        statuses: ['ready', 'yielded', 'backing-off'],
        count: 5,
        isIncluded: true,
      });
    });

    it('limits invocation status before the sampled state join', async () => {
      setResponder(() => [
        {
          service_name: 'Greeter',
          bucket: 'ready-yielded-backing-off',
          count: 3,
        },
        {
          service_name: 'Greeter',
          bucket: 'running',
          count: 2,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING',
            field: 'target_handler_name',
            operation: 'EQUALS',
            value: 'run',
          },
        ],
        mode: { type: 'sampled', sampleSize: 5 },
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                sampled_invocations.target_service_name AS service_name,
                CASE
                  WHEN sampled_invocations.status = 'inboxed' THEN 'new'
                  WHEN sampled_invocations.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN sampled_invocations.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'success' THEN 'succeeded'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN sampled_invocations.status = 'completed' THEN 'failed'
                  ELSE sampled_invocations.status
                END AS bucket,
                COUNT(1) AS count
              FROM (
                SELECT
                  id, target_service_name, status, completion_result, completion_failure, target_handler_name
                FROM sys_invocation_status
                LIMIT 5
              ) sampled_invocations
              LEFT JOIN sys_invocation_state sis ON sis.id = sampled_invocations.id
                WHERE sampled_invocations.target_handler_name = 'run'
              GROUP BY
                sampled_invocations.target_service_name,
                CASE
                  WHEN sampled_invocations.status = 'inboxed' THEN 'new'
                  WHEN sampled_invocations.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN sampled_invocations.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'success' THEN 'succeeded'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN sampled_invocations.status = 'completed' THEN 'failed'
                  ELSE sampled_invocations.status
                END",
        ]
      `);
      expect(body).toMatchObject({ mode: 'sampled', isPartial: true });
      expect(body.stageCountsArePartial).toBe(true);
    });

    it('filters exact breakdowns by stage with status predicates', async () => {
      setResponder(() => [
        { service_name: 'Checkout', bucket: 'new', count: 5 },
        { service_name: 'Checkout', bucket: 'running', count: 2 },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'stage',
            operation: 'IN',
            value: ['inbox', 'running'],
          },
        ],
        mode: { type: 'exact' },
        view: 'breakdowns',
      });

      expect(response.status).toBe(200);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE ((ss.status IN ('inboxed', 'scheduled') OR (ss.status = 'invoked' AND sis.in_flight IS NOT TRUE)) OR (ss.status = 'invoked' AND sis.in_flight IS TRUE))
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
    });

    it('matches nothing for an empty status list', async () => {
      setResponder(() => []);

      const response = await post('/v2/invocations/summary', {
        filters: [
          { field: 'status', type: 'STRING_LIST', operation: 'IN', value: [] },
        ],
        mode: { type: 'exact' },
        view: 'stages',
      });

      expect(response.status).toBe(200);
      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE FALSE
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
    });

    it('returns exact legacy stages and breakdowns from one status scan', async () => {
      setResponder(() => [
        { service_name: 'Checkout', bucket: 'new', count: 5 },
        {
          service_name: 'Checkout',
          bucket: 'ready-yielded-backing-off',
          count: 7,
        },
        { service_name: 'Checkout', bucket: 'running', count: 3 },
        { service_name: 'Checkout', bucket: 'succeeded', count: 2 },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING_LIST',
            field: 'target_handler_name',
            operation: 'IN',
            value: ['run'],
          },
        ],
        mode: { type: 'exact' },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                ss.target_service_name AS service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END AS bucket,
                COUNT(1) AS count
              FROM sys_invocation_status ss
              LEFT JOIN sys_invocation_state sis ON sis.id = ss.id
              WHERE ss.target_handler_name IN ('run')
              GROUP BY
                ss.target_service_name,
                CASE
                  WHEN ss.status = 'inboxed' THEN 'new'
                  WHEN ss.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN ss.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN ss.status = 'completed' AND ss.completion_result = 'success' THEN 'succeeded'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (ss.status = 'completed' AND ss.completion_result = 'failure' AND LOWER(ss.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN ss.status = 'completed' THEN 'failed'
                  ELSE ss.status
                END",
        ]
      `);
      expect(body).toMatchObject({
        mode: 'exact',
        total: 17,
        isPartial: false,
        stageCountsArePartial: false,
      });
      expect(body.sample).toBeUndefined();
      expect(body.stageBuckets).toEqual([
        expect.objectContaining({
          key: 'inbox',
          count: 12,
          breakdownCoverage: 'coarse',
          breakdownCanRefine: false,
        }),
        expect.objectContaining({ key: 'running', count: 3 }),
        expect.objectContaining({ key: 'suspended', count: 0 }),
        expect.objectContaining({ key: 'paused', count: 0 }),
        expect.objectContaining({ key: 'finished', count: 2 }),
      ]);
      expect(body.statusBuckets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'new', count: 5 }),
          expect.objectContaining({
            key: 'ready-yielded-backing-off',
            count: 7,
          }),
          expect.objectContaining({ key: 'running', count: 3 }),
          expect.objectContaining({ key: 'succeeded', count: 2 }),
        ]),
      );
    });

    it('always marks a filtered legacy sample partial', async () => {
      setResponder(() => [
        {
          service_name: 'Checkout',
          bucket: 'new',
          count: 1,
        },
        {
          service_name: 'Checkout',
          bucket: 'running',
          count: 1,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING',
            field: 'target_handler_name',
            operation: 'EQUALS',
            value: 'run',
          },
        ],
        mode: { type: 'sampled', sampleSize: 5 },
        view: 'stages',
      });
      const body = await response.json();

      expect(sql).toMatchInlineSnapshot(`
        [
          "SELECT
                sampled_invocations.target_service_name AS service_name,
                CASE
                  WHEN sampled_invocations.status = 'inboxed' THEN 'new'
                  WHEN sampled_invocations.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN sampled_invocations.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'success' THEN 'succeeded'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN sampled_invocations.status = 'completed' THEN 'failed'
                  ELSE sampled_invocations.status
                END AS bucket,
                COUNT(1) AS count
              FROM (
                SELECT
                  id, target_service_name, status, completion_result, completion_failure, target_handler_name
                FROM sys_invocation_status
                LIMIT 5
              ) sampled_invocations
              LEFT JOIN sys_invocation_state sis ON sis.id = sampled_invocations.id
                WHERE sampled_invocations.target_handler_name = 'run'
              GROUP BY
                sampled_invocations.target_service_name,
                CASE
                  WHEN sampled_invocations.status = 'inboxed' THEN 'new'
                  WHEN sampled_invocations.status = 'invoked' AND sis.in_flight IS TRUE THEN 'running'
                  WHEN sampled_invocations.status = 'invoked' THEN 'ready-yielded-backing-off'
                  WHEN sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'success' THEN 'succeeded'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] killed')) THEN 'killed'
                  WHEN (sampled_invocations.status = 'completed' AND sampled_invocations.completion_result = 'failure' AND LOWER(sampled_invocations.completion_failure) IN ('[409] canceled', '[409] cancelled')) THEN 'cancelled'
                  WHEN sampled_invocations.status = 'completed' THEN 'failed'
                  ELSE sampled_invocations.status
                END",
        ]
      `);
      expect(body).toMatchObject({
        mode: 'sampled',
        sample: { sampleSize: 5 },
        total: 2,
        isPartial: true,
        stageCountsArePartial: true,
      });
    });

    it('keeps yielded in the coarse live-status bucket', async () => {
      setResponder(() => [
        {
          service_name: 'Greeter',
          bucket: 'ready-yielded-backing-off',
          count: 3,
        },
      ]);

      const response = await post('/v2/invocations/summary', {
        filters: [
          {
            type: 'STRING',
            field: 'target_handler_name',
            operation: 'EQUALS',
            value: 'run',
          },
        ],
        mode: { type: 'exact' },
        view: 'breakdowns',
      });
      const body = await response.json();

      expect(body.statusBuckets).toContainEqual({
        key: 'ready-yielded-backing-off',
        label: 'Ready, yielded or backing off',
        statuses: ['ready', 'yielded', 'backing-off'],
        count: 3,
        isIncluded: true,
      });
    });
  });
});
