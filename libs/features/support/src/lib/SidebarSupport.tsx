import { ThemeSwitch } from '@restate/features-theme';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { sidebarButtonStyles, useSidebar } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { HoverTooltip } from '@restate/ui-tooltip';
import { Button } from 'react-aria-components';

interface SupportLink {
  href: string;
  label: string;
  icon: IconName;
}

const DISCORD = {
  href: 'https://discord.gg/skW3AZ6uGd',
  label: 'Discord',
  description: 'Ask the team and other users',
  icon: IconName.Discord,
};

const SLACK = {
  href: 'https://slack.restate.dev/',
  label: 'Slack',
  description: 'The same help, if you prefer Slack',
  icon: IconName.Slack,
};

const GITHUB = {
  href: 'https://github.com/restatedev/restate',
  label: 'GitHub',
  icon: IconName.Github,
};

const LEARN = [
  {
    href: 'https://docs.restate.dev/',
    label: 'Documentation',
    description: 'Guides, SDK references and server settings',
    icon: IconName.Docs,
  },
  {
    href: 'https://github.com/restatedev/examples',
    label: 'Examples',
    description: 'Services and workflows you can run',
    icon: IconName.Example,
  },
  {
    href: 'https://github.com/restatedev/ai-examples',
    label: 'AI examples',
    description: 'Agents, MCP and A2A',
    icon: IconName.AiExample,
  },
];

const REPORT = {
  href: 'https://github.com/restatedev/restate/issues/new',
  label: 'Report an issue',
  description: 'Bugs and feature requests on GitHub',
  icon: IconName.Github,
};

const ICON_LINKS: SupportLink[] = [DISCORD, SLACK, GITHUB];
const MENU_LINKS = [...LEARN, REPORT];
const COLLAPSED_MENU_LINKS = [...LEARN, DISCORD, SLACK, REPORT];

const styles = sidebarButtonStyles();

function SupportMenu() {
  const { isCollapsed } = useSidebar();
  const links = isCollapsed ? COLLAPSED_MENU_LINKS : MENU_LINKS;
  return (
    <HoverTooltip
      content="Docs and help"
      placement="right"
      disabled={!isCollapsed}
      offset={12}
    >
      <Dropdown>
        <DropdownTrigger>
          <Button
            aria-label="Docs and help"
            className={styles.button({
              className: 'cursor-default text-secondary hover:text-primary',
            })}
          >
            <span className={styles.iconBox()}>
              <Icon name={IconName.Docs} size="md" tone="subtle" />
            </span>
            <span className={styles.label()}>Docs and help</span>
            {!isCollapsed && (
              <Icon
                name={IconName.ChevronsUpDown}
                size="xs"
                tone="subtle"
                className="mr-2 shrink-0"
              />
            )}
          </Button>
        </DropdownTrigger>
        <DropdownPopover placement={isCollapsed ? 'right bottom' : 'top left'}>
          <DropdownSection className="mt-1">
            <DropdownMenu aria-label="Docs and help">
              {links.map((link) => (
                <DropdownItem
                  key={link.href}
                  href={link.href}
                  value={link.label}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <Icon
                    name={link.icon}
                    size="md"
                    tone="dimmed"
                    className="mt-0.5 shrink-0 self-start"
                  />
                  <span className="flex flex-col gap-0.5 whitespace-normal">
                    <span>{link.label}</span>
                    <span className="text-xs font-normal opacity-70">
                      {link.description}
                    </span>
                  </span>
                </DropdownItem>
              ))}
            </DropdownMenu>
          </DropdownSection>
        </DropdownPopover>
      </Dropdown>
    </HoverTooltip>
  );
}

export function SidebarSupport() {
  const { isCollapsed } = useSidebar();
  return (
    <div className="flex flex-col gap-1.5">
      <SupportMenu />
      {isCollapsed ? (
        <div className="flex w-11 justify-center">
          <ThemeSwitch isCompact />
        </div>
      ) : (
        <div className="flex items-center gap-1 pr-px">
          {ICON_LINKS.map((link) => (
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
