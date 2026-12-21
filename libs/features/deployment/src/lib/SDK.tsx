import { Invocation } from '@restate/data-access-admin-api-spec';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const RESTATE_SDK_REGEXP =
  /restate-sdk-(?<sdk>[a-z]+)\/v?(?<version>\d+(?:\.\d+)*)?/;
export function getSDKVersion(value: Invocation['last_attempt_server'] = '') {
  if (!value) {
    return {};
  }
  const { sdk, version } = value.match(RESTATE_SDK_REGEXP)?.groups ?? {};
  if (sdk) {
    return { sdk, version };
  } else {
    return {};
  }
}

const langStyles = tv({
  base: 'aspect-square',
  variants: {
    lang: {
      typescript: 'py-1',
      go: 'mr-0.5',
      kotlin: 'py-1.25',
      rust: 'py-0.5',
      python: 'py-1',
      java: '-mt-2',
      ruby: 'p-0.5',
    },
  },
});
const LANG_ICONS = {
  typescript: IconName.Typescript,
  rust: IconName.Rust,
  go: IconName.Go,
  python: IconName.Python,
  java: IconName.Java,
  kotlin: IconName.Kotlin,
  ruby: IconName.Ruby,
} as const;

type Lang = keyof typeof LANG_ICONS;

const SDK_NAMES: Record<string, string> = {
  typescript: 'TypeScript',
  go: 'Go',
  kotlin: 'Kotlin',
  java: 'Java',
  rust: 'Rust',
  python: 'Python',
  ruby: 'Ruby',
};

export function sdkDisplayName(sdk: string) {
  return SDK_NAMES[sdk] ?? sdk.charAt(0).toUpperCase() + sdk.slice(1);
}

export function sdkIconName(sdk?: string) {
  return sdk && Object.keys(LANG_ICONS).includes(sdk)
    ? LANG_ICONS[sdk as Lang]
    : undefined;
}

function LanguageIcon({
  lang,
  className,
}: {
  lang: string;
  className?: string;
}) {
  const iconName = sdkIconName(lang);
  return (
    <Icon
      name={iconName ?? IconName.Code}
      className={langStyles({
        lang: iconName ? (lang as Lang) : undefined,
        className,
      })}
    />
  );
}

const sdkStyles = tv({
  base: 'flex items-center border border-transparent font-mono font-semibold text-subtle',
});
export function SDK({
  lastAttemptServer,
  className,
}: {
  lastAttemptServer: Invocation['last_attempt_server'];
  className?: string;
}) {
  const { sdk, version } = getSDKVersion(lastAttemptServer);

  if (!sdk) {
    return null;
  }

  return (
    <div className={sdkStyles({ className })}>
      <LanguageIcon lang={sdk} className="h-6 w-6 shrink-0 opacity-70" />
      <div className="inline-flex items-center gap-2">
        SDK/{sdk} {version && <div className="truncate">{version}</div>}
      </div>
    </div>
  );
}
export function MiniSDK({
  sdkVersion,
  className,
}: {
  sdkVersion: Invocation['last_attempt_server'] | null;
  className?: string;
}) {
  const { sdk, version } = getSDKVersion(sdkVersion || '');

  if (!sdk) {
    return null;
  }

  return (
    <div className={sdkStyles({ className })}>
      <HoverTooltip content={`SDK ${sdk}/${version || 'unknown version'}`}>
        <LanguageIcon lang={sdk} className="h-6 w-6 shrink-0 opacity-70" />
      </HoverTooltip>
    </div>
  );
}
