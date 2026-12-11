import { useEffect, useRef, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { showSuccessNotification } from '@restate/ui-notification';
import { SplitButton } from '@restate/ui-split-button';
import { SubmitShortcutKey } from '@restate/ui-keyboard';
import { HoverTooltip } from '@restate/ui-tooltip';
import { useAdminBaseUrl } from '@restate/data-access-admin-api';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { toCurl, toRestateSql, toSingleLine, trimStatement } from './sql';

export const textButtonStyles = tv({
  base: 'flex shrink-0 items-center gap-1.5',
});

export const LIMIT_OPTIONS = [100, 1000, 10000, null] as const;
export type RowLimit = (typeof LIMIT_OPTIONS)[number];
export const DEFAULT_LIMIT: RowLimit = 1000;

export function limitParam(limit: RowLimit) {
  return limit === null ? 'none' : String(limit);
}

export function parseLimit(value: string | null | undefined): RowLimit {
  if (value === 'none') return null;
  const parsed = Number(value);
  return LIMIT_OPTIONS.find((option) => option === parsed) ?? DEFAULT_LIMIT;
}

export function isMac() {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPod|iPhone|iPad/.test(navigator.platform)
  );
}

export function useRunShortcut(onRun: () => void, enabled = true) {
  const ref = useRef(onRun);
  useEffect(() => {
    ref.current = onRun;
  });
  useEffect(() => {
    if (!enabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
      if (event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest('.monaco-editor') ||
          target.closest('[role=dialog]') ||
          target.closest('[data-ignore-shortcut="true"]'))
      ) {
        return;
      }
      event.preventDefault();
      ref.current();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [enabled]);
}

function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="font-normal text-muted tabular-nums">
      {((now - startedAt) / 1000).toFixed(1)} s
    </span>
  );
}

export function RunButton({
  isRunning,
  startedAt,
  onRun,
  onCancel,
  label = 'Run',
}: {
  isRunning: boolean;
  startedAt: number | null;
  onRun: () => void;
  onCancel: () => void;
  label?: string;
}) {
  if (isRunning) {
    return (
      <Button
        variant="secondary"
        size="xs"
        onClick={onCancel}
        className={textButtonStyles()}
      >
        <Spinner size="xs" />
        Cancel
        {startedAt !== null && <Elapsed startedAt={startedAt} />}
      </Button>
    );
  }
  return (
    <HoverTooltip
      content={`Runs the statement at the cursor, or the selection (${isMac() ? '⌘' : 'Ctrl'}↵)`}
    >
      <Button
        variant="primary"
        size="xs"
        onClick={onRun}
        className={textButtonStyles()}
      >
        <Icon name={IconName.Play} size="sm" />
        {label}
      </Button>
    </HoverTooltip>
  );
}

const runStyles = tv({
  base: 'flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-1 text-sm font-medium',
  variants: {
    isSplit: { true: '-mr-px rounded-r-none', false: '' },
  },
});

const RUN_MODES = {
  run: {
    label: 'Run',
    description: 'The statement at the cursor, or the selection',
  },
  explain: {
    label: 'Explain',
    description: 'Shows how the server would run it, without running it',
  },
} as const;

export function RunSplitButton({
  isRunning,
  startedAt,
  isDisabled = false,
  onRun,
  onExplain,
  onCancel,
}: {
  isRunning: boolean;
  startedAt: number | null;
  isDisabled?: boolean;
  onRun: () => void;
  onExplain: () => void;
  onCancel: () => void;
}) {
  if (isRunning) {
    return (
      <Button variant="secondary" onClick={onCancel} className={runStyles()}>
        <Spinner size="sm" />
        Cancel
        {startedAt !== null && <Elapsed startedAt={startedAt} />}
      </Button>
    );
  }
  if (isDisabled) {
    return (
      <Button variant="primary" disabled className={runStyles()}>
        <Icon name={IconName.Play} size="sm" className="fill-current" />
        Run
      </Button>
    );
  }
  return (
    <SplitButton
      mini={false}
      variant="primary"
      className="shrink-0 text-sm"
      splitClassName="rounded-r-lg px-1.5"
      onSelect={(key) => (key === 'explain' ? onExplain() : onRun())}
      menus={(Object.keys(RUN_MODES) as (keyof typeof RUN_MODES)[]).map(
        (mode) => (
          <DropdownItem key={mode} value={mode}>
            <span className="flex flex-col">
              <span className="font-medium">{RUN_MODES[mode].label}</span>
              <span className="text-xs opacity-80">
                {RUN_MODES[mode].description}
              </span>
            </span>
          </DropdownItem>
        ),
      )}
    >
      <Button
        variant="primary"
        onClick={onRun}
        aria-keyshortcuts="Meta+Enter Control+Enter"
        className={runStyles({ isSplit: true })}
      >
        <Icon name={IconName.Play} size="sm" className="fill-current" />
        Run
      </Button>
    </SplitButton>
  );
}

const runBlockStyles = tv({
  slots: {
    root: 'flex h-full w-40 shrink-0 border-r',
    run: 'flex h-full min-w-0 flex-1 cursor-default items-center justify-center gap-2 px-3.5 text-sm font-semibold -outline-offset-2 outline-focus transition-[background-color,color] duration-150 focus-visible:outline-2',
    more: 'flex w-6 shrink-0 cursor-default items-center justify-center -outline-offset-2 outline-focus transition-[background-color,color] duration-150 focus-visible:outline-2',
  },
  variants: {
    state: {
      ready: {
        root: 'border-accent',
        run: 'bg-linear-to-b from-accent/90 to-accent text-inverse shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-highlight/20%)] hover:from-accent-hover hover:to-accent-hover pressed:from-accent-pressed pressed:to-accent-pressed',
        more: 'bg-linear-to-b from-accent/90 to-accent text-inverse shadow-[inset_1px_0_0_0_--theme(--box-shadow-color-highlight/25%),inset_0_1px_0_0_--theme(--box-shadow-color-highlight/20%)] hover:from-accent-hover hover:to-accent-hover pressed:from-accent-pressed pressed:to-accent-pressed',
      },
      running: {
        root: 'border-default',
        run: 'bg-surface text-primary hover:bg-tint-subtle pressed:bg-tint',
      },
      disabled: {
        root: 'border-default',
        run: 'bg-tint-subtle text-subtle',
        more: 'border-l border-default bg-tint-subtle text-subtle',
      },
    },
  },
});

const menuItemStyles = tv({
  slots: {
    text: 'flex min-w-0 flex-1 flex-col',
    title: 'font-medium',
    description: 'text-xs opacity-80',
    keys: 'text-xs tracking-wider opacity-70',
  },
});

export const FORMAT_KEYS = isMac() ? '⇧⌥F' : 'Shift+Alt+F';

const CANCEL_DELAY_MS = 500;

function useCancelReady(startedAt: number | null) {
  const [readyFor, setReadyFor] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    const timer = setTimeout(
      () => setReadyFor(startedAt),
      Math.max(0, startedAt + CANCEL_DELAY_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [startedAt]);
  return startedAt !== null && readyFor === startedAt;
}

export function RunBlock({
  isRunning,
  isRendering = false,
  startedAt,
  isDisabled = false,
  onRun,
  onExplain,
  onFormat,
  onCancel,
}: {
  isRunning: boolean;
  isRendering?: boolean;
  startedAt: number | null;
  isDisabled?: boolean;
  onRun: () => void;
  onExplain: () => void;
  onFormat: () => void;
  onCancel: () => void;
}) {
  const canCancel = useCancelReady(isRunning ? startedAt : null);
  const isBusy = !canCancel && (isRunning || isRendering);
  const s = runBlockStyles({
    state: canCancel ? 'running' : isDisabled ? 'disabled' : 'ready',
  });
  const m = menuItemStyles();
  if (canCancel && startedAt !== null) {
    return (
      <div className={s.root()} data-run-block>
        <AriaButton className={s.run()} onPress={onCancel}>
          <Spinner size="xs" />
          Cancel
          <Elapsed startedAt={startedAt} />
        </AriaButton>
      </div>
    );
  }
  return (
    <div className={s.root()} data-run-block>
      <AriaButton
        className={s.run()}
        onPress={onRun}
        isDisabled={isDisabled || isBusy}
        aria-keyshortcuts="Meta+Enter Control+Enter"
      >
        Run
        {isBusy ? <Spinner size="xs" /> : !isDisabled && <SubmitShortcutKey />}
      </AriaButton>
      <Dropdown>
        <DropdownTrigger>
          <AriaButton
            className={s.more()}
            isDisabled={isDisabled || isBusy}
            aria-label="Explain or format"
          >
            <Icon name={IconName.ChevronDown} size="xs" />
          </AriaButton>
        </DropdownTrigger>
        <DropdownPopover placement="top start">
          <DropdownMenu
            aria-label="Explain or format"
            onSelect={(key) => (key === 'format' ? onFormat() : onExplain())}
          >
            <DropdownItem value="explain">
              <span className={m.text()}>
                <span className={m.title()}>Explain</span>
                <span className={m.description()}>Shows the plan only</span>
              </span>
            </DropdownItem>
            <DropdownItem value="format">
              <span className={m.text()}>
                <span className={m.title()}>Format</span>
                <span className={m.description()}>Tidies the query</span>
              </span>
              <kbd className={m.keys()}>{FORMAT_KEYS}</kbd>
            </DropdownItem>
          </DropdownMenu>
        </DropdownPopover>
      </Dropdown>
    </div>
  );
}

export function LimitMenu({
  value,
  onChange,
}: {
  value: RowLimit;
  onChange: (value: RowLimit) => void;
}) {
  return (
    <Dropdown>
      <DropdownTrigger>
        <Button variant="ghost" size="xs" className="tabular-nums">
          {value === null ? 'No limit' : `Limit ${formatNumber(value)}`}
          <Icon name={IconName.ChevronsUpDown} size="xs" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover placement="bottom end">
        <DropdownSection title="Rows to show">
          <DropdownMenu
            aria-label="Row limit"
            selectable
            selectedItems={[limitParam(value)]}
            onSelect={(key) => onChange(parseLimit(key))}
          >
            {LIMIT_OPTIONS.map((option) => (
              <DropdownItem key={limitParam(option)} value={limitParam(option)}>
                {option === null ? 'No limit' : formatNumber(option)}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
        <p className="max-w-56 px-4 pb-3 text-xs text-muted">
          Added as LIMIT to SELECT statements that don’t have one.
        </p>
      </DropdownPopover>
    </Dropdown>
  );
}

type CopyFormat = 'curl' | 'cli' | 'link';

const COPY_LABELS: Record<CopyFormat, string> = {
  curl: 'curl command',
  cli: 'Restate CLI command',
  link: 'Link to this query',
};

const COPY_DESCRIPTIONS: Record<CopyFormat, string> = {
  curl: 'Runs it against this server’s admin API',
  cli: 'Runs it with restate sql',
  link: 'Opens this page with the statement',
};

const COPY_DONE: Record<CopyFormat, string> = {
  curl: 'Copied the curl command',
  cli: 'Copied the CLI command',
  link: 'Copied the link',
};

export function CopyAsMenu({
  getStatement,
  placement = 'bottom start',
  plain = false,
  variant = 'ghost',
  isDisabled = false,
}: {
  getStatement: () => string | undefined;
  placement?: 'bottom start' | 'bottom end' | 'top start' | 'top end';
  plain?: boolean;
  variant?: 'ghost' | 'secondary';
  isDisabled?: boolean;
}) {
  const baseUrl = useAdminBaseUrl();
  const copy = async (format: CopyFormat) => {
    const raw = getStatement();
    if (!raw?.trim()) return;
    const statement = trimStatement(raw);
    const adminUrl = new URL(baseUrl || '/', window.location.href).href;
    const text =
      format === 'curl'
        ? toCurl(toSingleLine(statement), adminUrl)
        : format === 'cli'
          ? toRestateSql(toSingleLine(statement))
          : linkTo(statement);
    await navigator.clipboard.writeText(text);
    showSuccessNotification(COPY_DONE[format]);
  };
  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant={variant}
          size="xs"
          disabled={isDisabled}
          className={textButtonStyles()}
        >
          <Icon name={IconName.Copy} size="xs" />
          Copy as
          <Icon name={IconName.ChevronsUpDown} size="xs" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover placement={placement}>
        <DropdownMenu
          aria-label="Copy the statement as"
          onSelect={(key) => void copy(key as CopyFormat)}
        >
          {(Object.keys(COPY_LABELS) as CopyFormat[]).map((format) => (
            <DropdownItem key={format} value={format}>
              {plain ? (
                <span className="flex flex-col">
                  <span className="font-medium">{COPY_LABELS[format]}</span>
                  <span className="text-xs opacity-80">
                    {COPY_DESCRIPTIONS[format]}
                  </span>
                </span>
              ) : (
                COPY_LABELS[format]
              )}
            </DropdownItem>
          ))}
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}

function linkTo(statement: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('query', statement);
  url.searchParams.delete('panel');
  url.searchParams.delete('row');
  return url.href;
}
