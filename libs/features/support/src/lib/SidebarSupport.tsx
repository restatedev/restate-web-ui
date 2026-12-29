import { ThemeSwitch } from '@restate/features-theme';
import { Icon, IconName } from '@restate/ui-icons';
import { useSidebar } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

interface SupportLink {
  href: string;
  label: string;
  icon: IconName;
}

const LEARN: SupportLink[] = [
  {
    href: 'https://docs.restate.dev/',
    label: 'Documentation',
    icon: IconName.Docs,
  },
  {
    href: 'https://github.com/restatedev/examples',
    label: 'Examples',
    icon: IconName.Example,
  },
  {
    href: 'https://github.com/restatedev/ai-examples',
    label: 'AI examples',
    icon: IconName.AiExample,
  },
];

const COMMUNITY: SupportLink[] = [
  {
    href: 'https://discord.gg/skW3AZ6uGd',
    label: 'Discord',
    icon: IconName.Discord,
  },
  {
    href: 'https://slack.restate.dev/',
    label: 'Slack',
    icon: IconName.Slack,
  },
  {
    href: 'https://github.com/restatedev/restate',
    label: 'GitHub',
    icon: IconName.Github,
  },
];

const styles = tv({
  slots: {
    item: 'flex w-full items-center gap-2 rounded-xl border border-transparent p-0.5 text-0.5xs text-muted no-underline outline-offset-2 outline-focus transition-all duration-300 group-data-[collapsed=true]/sidebar:w-fit group-data-[collapsed=true]/sidebar:translate-x-[5px] group-data-[collapsed=true]/sidebar:gap-0 hover:bg-tint-subtle hover:text-secondary focus-visible:outline-2',
    iconBox: 'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
    icon: 'h-4.5 w-4.5 shrink-0 text-subtle',
    label:
      'max-w-full min-w-0 flex-auto truncate overflow-hidden pr-1 text-left opacity-100 transition-[max-width,opacity,padding] duration-300 group-data-[collapsed=true]/sidebar:max-w-0 group-data-[collapsed=true]/sidebar:pr-0 group-data-[collapsed=true]/sidebar:opacity-0',
  },
})();

export function SidebarSupport() {
  const { isCollapsed } = useSidebar();
  return (
    <div className="flex flex-col gap-0.5">
      {(isCollapsed ? [...LEARN, ...COMMUNITY] : LEARN).map((link) => (
        <HoverTooltip
          key={link.href}
          content={link.label}
          placement="right"
          disabled={!isCollapsed}
          offset={12}
        >
          <Link
            href={link.href}
            preserveQueryParams={false}
            target="_blank"
            rel="noreferrer noopener"
            className={styles.item()}
          >
            <span className={styles.iconBox()}>
              <Icon name={link.icon} className={styles.icon()} />
            </span>
            <span className={styles.label()}>{link.label}</span>
          </Link>
        </HoverTooltip>
      ))}
      {isCollapsed ? (
        <div className="flex w-11 justify-center">
          <ThemeSwitch isCompact />
        </div>
      ) : (
        <div className="mt-1 flex items-center gap-1 px-px">
          {COMMUNITY.map((link) => (
            <HoverTooltip key={link.href} content={link.label} placement="top">
              <Link
                variant="icon"
                href={link.href}
                preserveQueryParams={false}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={link.label}
                className="h-8 w-8"
              >
                <Icon name={link.icon} size="md" tone="subtle" />
              </Link>
            </HoverTooltip>
          ))}
          <div className="ml-auto">
            <ThemeSwitch />
          </div>
        </div>
      )}
    </div>
  );
}
