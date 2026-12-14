import { useRestateContext } from '@restate/features-restate-context';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { type ReactNode, useRef } from 'react';
import { useFocusable } from 'react-aria';

const badgeStyles = tv({
  base: 'mt-0.5 items-center rounded-xl bg-surface/50 px-2 font-mono text-2xs leading-4 text-muted ring-1 ring-tint outline-offset-2 outline-focus ring-inset focus-visible:outline-2',
});

function formatUiVersion(uiVersion: string) {
  if (/^\d+\.\d+\.\d+/.test(uiVersion)) {
    return `v${uiVersion}`;
  }
  if (/^[0-9a-f]{40}$/i.test(uiVersion)) {
    return uiVersion.slice(0, 7);
  }
  return uiVersion;
}

export function Version({ uiVersion }: { uiVersion?: string }) {
  const { version } = useRestateContext();

  if (!version) {
    return null;
  }

  if (!uiVersion) {
    return <span className={badgeStyles()}>v{version}</span>;
  }

  return (
    <Tooltip delay={500}>
      <TooltipTrigger>
        <FocusableBadge>v{version}</FocusableBadge>
      </TooltipTrigger>
      <TooltipContent size="sm">
        Restate server v{version}, UI {formatUiVersion(uiVersion)}
      </TooltipContent>
    </Tooltip>
  );
}

function FocusableBadge({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { focusableProps } = useFocusable({}, ref);

  return (
    <span ref={ref} {...focusableProps} tabIndex={0} className={badgeStyles()}>
      {children}
    </span>
  );
}
