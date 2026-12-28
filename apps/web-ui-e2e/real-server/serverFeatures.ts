import {
  getEnabledFeatures,
  metaQueryOptions,
} from '@restate/data-access-admin-api';
import { setQueryClient } from '@restate/util-react-query';
import { QueryClient } from '@tanstack/react-query';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    features: string[];
  }
}

// Asks the server for its features once, the same way the UI does.
export default async function readServerFeatures(project: TestProject) {
  const queryClient = new QueryClient();
  setQueryClient(queryClient);
  const meta = await queryClient.fetchQuery(
    metaQueryOptions(process.env['EXPLAIN_ON'] ?? ''),
  );
  if (!meta.version) {
    throw new Error(`No Restate server at ${process.env['EXPLAIN_ON']}`);
  }
  project.provide('features', getEnabledFeatures(meta));
}
