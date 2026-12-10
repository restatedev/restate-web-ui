import { describe, expect, it } from 'vitest';
import { createInvocationV2QueryTestHarness } from './invocationsV2/tests/testUtils.js';

describe('GET /query/invocations/:invocationId/journal/:entryIndex/payloads', () => {
  const { get, setResponder, sql } = createInvocationV2QueryTestHarness();

  it('reads raw bytes only for V1 input entries', async () => {
    setResponder(() => [
      {
        entry_type: 'Command: Input',
        entry_json: JSON.stringify({
          Command: { Input: { payload: [123, 125] } },
        }),
      },
    ]);

    const response = await get('/invocations/inv_1/journal/0/payloads');

    expect(sql).toEqual([
      "SELECT entry_type, entry_json, CASE WHEN entry_type = 'Input' THEN raw END AS raw FROM sys_journal WHERE id = 'inv_1' AND index = 0",
    ]);
    expect(await response.json()).toEqual({ parameters: 'e30=' });
  });
});
