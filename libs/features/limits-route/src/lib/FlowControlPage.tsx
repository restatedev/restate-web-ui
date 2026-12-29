import { useEffect } from 'react';
import { useLocation } from 'react-router';
import type { ContentPanelTabs } from '@restate/ui-content-panel';
import { Icon, IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import { ScopeChip } from '@restate/features-scope-switcher';
import { Link } from '@restate/ui-link';

export type FlowControlTabId = 'rules' | 'counters' | 'vqueues';

const tabSearches = new Map<string, string>();

export function rememberTabSearch(search: string) {
  const result = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(search)) {
    if (key.startsWith('filter_') || key === 'sort' || key === 'rule')
      result.append(key, value);
  }
  return result.size ? '?' + result.toString() : '';
}

export function useFlowControlTabs(
  baseUrl: string,
  selectedId: FlowControlTabId,
): ContentPanelTabs {
  const { search } = useLocation();
  const path = (id: FlowControlTabId) => `${baseUrl}/flow-control/${id}`;
  const current = path(selectedId);
  useEffect(() => {
    tabSearches.set(current, rememberTabSearch(search));
  }, [current, search]);
  const href = (id: FlowControlTabId) =>
    path(id) +
    (selectedId === id
      ? rememberTabSearch(search)
      : (tabSearches.get(path(id)) ?? ''));
  return {
    selectedId,
    items: [
      {
        id: 'rules',
        label: (
          <>
            <Icon name={IconName.Filters} size="sm" />
            Rules
          </>
        ),
        href: href('rules'),
      },
      {
        id: 'counters',
        label: (
          <>
            <Icon name={IconName.Gauge} size="sm" className="!fill-none" />
            Limit counters
          </>
        ),
        href: href('counters'),
      },
      {
        id: 'vqueues',
        label: (
          <>
            <Icon name={IconName.Layers} size="sm" className="rotate-90" />
            VQueues
          </>
        ),
        href: href('vqueues'),
      },
    ],
  };
}

export function FlowControlHeader() {
  return (
    <ListPageHeader
      icon={IconName.FlowControl}
      title="Flow control"
      trailing={<ScopeChip />}
    >
      Set concurrency limits, check usage, and inspect queues.{' '}
      <Link
        href="https://docs.restate.dev/services/flow-control"
        variant="secondary"
        target="_blank"
        rel="noopener noreferrer"
      >
        Learn more
      </Link>
    </ListPageHeader>
  );
}
