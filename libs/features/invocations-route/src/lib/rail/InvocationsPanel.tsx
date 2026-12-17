import type { ReactNode } from 'react';
import { ContentPanel, ContentPanelToolbar } from '@restate/ui-content-panel';
import { tv } from '@restate/util-styles';
import {
  InvocationResults,
  type InvocationResultsProps,
} from './InvocationResults';

const styles = tv({
  slots: {
    toolbar: 'gap-x-6',
    filters:
      'flex min-w-0 flex-[1_1_18rem] flex-wrap items-start gap-2 max-md:basis-full',
    controls:
      'ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 max-md:grow max-sm:gap-0.5 md:min-w-[min(100%,26rem)] md:pointer-coarse:min-w-[min(100%,27rem)]',
  },
});

export function InvocationsPanel({
  leading,
  filterBar,
  toolbarControls,
  ...results
}: InvocationResultsProps & {
  leading?: ReactNode;
  filterBar: ReactNode;
  toolbarControls: ReactNode;
}) {
  const s = styles();
  return (
    <ContentPanel>
      <ContentPanelToolbar variant="search" wrap className={s.toolbar()}>
        <div className={s.filters()}>
          {leading}
          {filterBar}
        </div>
        <div className={s.controls()}>{toolbarControls}</div>
      </ContentPanelToolbar>
      <InvocationResults {...results} />
    </ContentPanel>
  );
}
