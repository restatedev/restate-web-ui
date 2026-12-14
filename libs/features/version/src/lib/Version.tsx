import { useRestateContext } from '@restate/features-restate-context';
import { HoverTooltip } from '@restate/ui-tooltip';

export function Version({ uiVersion }: { uiVersion?: string }) {
  const { version } = useRestateContext();

  if (!version) {
    return null;
  }

  const badge = (
    <span className="mt-0.5 items-center rounded-xl bg-surface/50 px-2 font-mono text-2xs leading-4 text-muted ring-1 ring-tint ring-inset">
      v{version}
    </span>
  );

  if (!uiVersion) {
    return badge;
  }

  return (
    <HoverTooltip
      content={`Restate server v${version}, UI ${/^\d/.test(uiVersion) ? `v${uiVersion}` : uiVersion}`}
      className="inline-block"
    >
      {badge}
    </HoverTooltip>
  );
}
