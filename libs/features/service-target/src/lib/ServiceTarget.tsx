import type { ServiceType } from '@restate/data-access-admin-api-spec';
import { useServiceCatalog } from '@restate/data-access-admin-api-hooks';
import { SERVICE_TYPE_LABELS } from '@restate/features-explainers';
import { useRestateContext } from '@restate/features-restate-context';
import { virtualObjectInstanceHref } from '@restate/features-virtual-object-instance';
import {
  Scope,
  ScopeLinkChip,
  type ScopeLinkFrom,
  ScopeMark,
  TargetDetails,
} from '@restate/features-vqueue-ui';
import { workflowRunHref } from '@restate/features-workflow-run';
import {
  Chip,
  ChipGroup,
  ChipSegment,
  ChipText,
  type ChipGroupDensity,
  type ChipGroupVariant,
  type ChipSegmentTone,
} from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import {
  TruncateMiddle,
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { serviceHref } from '@restate/util-panel';
import { tv } from '@restate/util-styles';
import {
  createContext,
  useContext,
  type ComponentType,
  type CSSProperties,
  type PropsWithChildren,
  type ReactNode,
} from 'react';

const styles = tv({
  slots: {
    root: 'inline-flex max-w-full min-w-0 flex-auto items-center align-middle',
    group: 'w-full',
    scope: 'max-w-none',
    scopeChip:
      'flex-[0_1_auto] [&_[data-chip-root]]:w-full [&>[data-chip]]:w-full',
    serviceChip: 'flex-[0_1_auto] [&>[data-chip-root]]:w-full',
    keyChip: 'flex-[0_2_auto] [&>[data-chip-root]]:w-full',
    handlerChip: 'flex-[0_1_auto] [&>[data-chip-root]]:w-full',
    trailingChip: 'flex-[0_1_auto] [&>[data-chip-root]]:w-full',
    chip: 'max-w-full text-xs font-medium text-tertiary',
    service: 'min-w-0 pl-2 font-medium text-tertiary',
    key: 'min-w-0 pr-2.5 pl-2 font-mono text-[90%] text-muted',
    handler: 'min-w-0 pr-2 pl-1 font-medium text-muted italic',
    trailing: 'min-w-0 px-1.5 text-muted',
    endContent: 'ml-1 flex shrink-0 items-center',
    serviceIcon: 'h-3 w-3 shrink-0 text-subtle',
    icon: 'h-3.5 w-3.5 shrink-0 text-subtle',
    handlerIcon: '-mr-1 h-5 w-5 shrink-0 text-subtle',
  },
  variants: {
    compactHeader: {
      true: {
        group:
          'max-[440px]:[&_[data-chip-root]]:text-0.5xs max-[440px]:[&_[data-chip-segment-inner]]:gap-0.5 max-[440px]:[&_[data-chip-segment-inner]]:px-1.5',
        serviceIcon: 'max-[375px]:hidden',
        icon: 'max-[440px]:size-3 max-[375px]:hidden',
        handlerIcon: 'max-[440px]:mr-0 max-[440px]:size-3 max-[375px]:hidden',
      },
    },
    isHeader: {
      true: {
        scope: 'text-0.5xs',
        service: 'text-0.5xs',
        key: 'text-tertiary',
        handler: 'text-0.5xs text-tertiary',
        group:
          'mix-blend-normal! [&>[data-chip]]:mix-blend-tone [&>[data-scope]]:mix-blend-tone',
      },
      false: {},
    },
  },
});

const flatStyles = tv({ base: 'contents' });

const fitStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 items-center',
    chip: 'max-w-full text-xs font-medium text-tertiary',
    scopeChip: 'min-w-[calc(var(--chip-gap)*2+14px)] flex-[0_9999_auto]',
    serviceChip: 'min-w-7 flex-[0_3_auto]',
    keyChip: '',
    handlerChip: 'min-w-7 flex-[0_1_auto]',
    trailingChip: 'min-w-7 flex-[0_1_auto]',
    scope:
      'flex h-lh max-w-[max(12px+var(--chip-pr),(100cqi-var(--fit-width))*999)] min-w-0 flex-auto flex-wrap justify-center gap-x-[5px] overflow-hidden pr-(--chip-pr)',
    scopeIcon: '-mx-px h-lh',
    scopeValue: '-mr-(--chip-pr) min-w-[2ch] grow basis-0',
    muted: 'text-muted',
    fitIcon: '-ml-0.5 size-3 shrink-0 text-subtle',
    endChip: '',
    group: '',
  },
  variants: {
    hasHandler: {
      true: { keyChip: '@max-[12rem]/chips:hidden' },
      false: { keyChip: 'max-w-[calc(100%-1.75rem)]' },
    },
    isShortKey: {
      true: { keyChip: 'flex-none' },
      false: {
        keyChip:
          'min-w-[min(4.75rem,50%)] flex-[0_10_auto] [&>[data-chip-root]]:flex-1',
      },
    },
    isShortHandler: {
      true: { handlerChip: '@min-[16rem]/chips:flex-none' },
      false: {},
    },
    withIcons: {
      true: { root: '[--chip-height-sm:1.375rem]' },
      false: {},
    },
    withEndContent: {
      true: { endChip: '[&_[data-chip-text]]:pr-0' },
      false: {},
    },
    align: {
      start: {},
      end: { group: 'justify-end' },
    },
  },
  compoundVariants: [
    {
      isShortKey: false,
      withIcons: true,
      class: { keyChip: 'min-w-[min(5.75rem,55%)]' },
    },
    {
      isShortKey: false,
      withIcons: true,
      withEndContent: true,
      class: { keyChip: 'min-w-[min(7rem,60%)]' },
    },
  ],
});

const FIT_SHORT_LENGTH = 9;
const FIT_ICON_LENGTH = 2.5;

function getFitWidthWithScope(texts: string[], hasIcons: boolean) {
  const length =
    texts.join('').length +
    (hasIcons ? (texts.length - 1) * FIT_ICON_LENGTH : 0);
  return {
    '--fit-width': `calc(${length} * 0.55em + ${texts.length} * (var(--chip-gap) * 2 + 2px) + 17px)`,
  } as CSSProperties;
}

const flatSegmentStyles = tv({
  base: 'min-w-0',
  variants: {
    isFirst: {
      true: '',
      false: '-ml-0.5',
    },
  },
});

export interface ServiceTargetProps {
  scope?: string;
  service: string;
  serviceKey?: string;
  handler?: string;
  serviceType?: ServiceType | 'service' | 'virtual_object' | 'workflow';
  showScope?: boolean;
  showHandler?: boolean;
  links?: ServiceTargetLinks;
  className?: string;
  chipClassName?: string;
  variant?: ChipGroupVariant;
  density?: ChipGroupDensity;
  endContent?: ReactNode;
  flat?: boolean;
  fitIcons?: boolean;
  fitAlign?: 'start' | 'end';
  segmentClassNames?: Partial<Record<ServiceTargetSegment, string>>;
}

export type ServiceTargetSegment =
  | 'scope'
  | 'service'
  | 'serviceKey'
  | 'handler';

export interface ServiceTargetLink {
  href: string;
  ariaLabel?: string;
}

export type ServiceTargetLinks =
  | 'auto'
  | 'service'
  | false
  | Partial<
      Record<Exclude<ServiceTargetSegment, 'scope'>, ServiceTargetLink | false>
    >;

type ServiceTargetServiceType = ServiceTargetProps['serviceType'];

function resolveServiceType(serviceType?: ServiceTargetServiceType) {
  return serviceType === 'service'
    ? 'Service'
    : serviceType === 'virtual_object'
      ? 'VirtualObject'
      : serviceType === 'workflow'
        ? 'Workflow'
        : serviceType;
}

function TargetLinkChevron({ isMarked = false }: { isMarked?: boolean }) {
  return (
    <Icon
      name={IconName.ChevronRight}
      size="sm"
      tone="subtle"
      className="-mr-1"
      {...(isMarked && { 'data-target-link-chevron': true })}
    />
  );
}

export function getServiceTargetEntityLink({
  baseUrl,
  scope,
  service,
  serviceKey,
  serviceType,
}: {
  baseUrl: string;
  scope?: string;
  service: string;
  serviceKey: string;
  serviceType?: ServiceTargetServiceType;
}): ServiceTargetLink | undefined {
  const resolvedServiceType = resolveServiceType(serviceType);
  const identityScope = scope === undefined ? {} : { scope };
  return resolvedServiceType === 'VirtualObject'
    ? {
        href: virtualObjectInstanceHref(baseUrl, {
          service,
          key: serviceKey,
          ...identityScope,
        }),
        ariaLabel: `Open Virtual Object ${service} / ${serviceKey}`,
      }
    : resolvedServiceType === 'Workflow'
      ? {
          href: workflowRunHref(baseUrl, {
            service,
            id: serviceKey,
            ...identityScope,
          }),
          ariaLabel: `Open workflow run ${service} / ${serviceKey}`,
        }
      : undefined;
}

function resolveSegmentLink({
  links,
  segment,
  automaticLink,
  fallbackAriaLabel,
}: {
  links?: ServiceTargetLinks;
  segment: Exclude<ServiceTargetSegment, 'scope'>;
  automaticLink?: ServiceTargetLink;
  fallbackAriaLabel: string;
}): ServiceTargetLink | undefined {
  if (links === false || (links === 'service' && segment !== 'service'))
    return undefined;
  const link = typeof links === 'object' ? links[segment] : automaticLink;
  return link
    ? {
        ...link,
        ariaLabel: link.ariaLabel ?? fallbackAriaLabel,
      }
    : undefined;
}

function ServiceTargetDetails({
  scope,
  service,
  serviceKey,
  handler,
  serviceType: resolvedServiceType,
}: Pick<
  ServiceTargetProps,
  'scope' | 'service' | 'serviceKey' | 'handler' | 'serviceType'
>) {
  const serviceLabel =
    resolvedServiceType === 'Service' ||
    resolvedServiceType === 'VirtualObject' ||
    resolvedServiceType === 'Workflow'
      ? SERVICE_TYPE_LABELS[resolvedServiceType]
      : 'Service';
  const keyLabel =
    resolvedServiceType === 'Workflow'
      ? 'Workflow ID'
      : resolvedServiceType === 'VirtualObject'
        ? 'Object key'
        : 'Service key';
  return (
    <TargetDetails
      items={[
        { term: 'Scope', description: scope },
        { term: serviceLabel, description: service },
        { term: keyLabel, description: serviceKey },
        { term: 'Handler', description: handler && `${handler}()` },
      ]}
    />
  );
}

// Tenant view reuses this markup with scope and service links omitted.
export function ServiceTargetContent({
  scope,
  service,
  serviceKey,
  handler,
  serviceType,
  showScope = true,
  showHandler = true,
  links,
  className,
  chipClassName,
  variant,
  density,
  endContent,
  flat = false,
  fitIcons = false,
  fitAlign = 'start',
  segmentClassNames,
  children,
}: PropsWithChildren<ServiceTargetProps>) {
  const { baseUrl } = useRestateContext();
  const resolvedServiceType = resolveServiceType(serviceType);
  const resolvedDensity =
    density ?? (variant === 'header' ? 'default' : 'compact');
  const hasServiceKey = typeof serviceKey === 'string';
  const hasVisibleScope = showScope && Boolean(scope);
  const hasVisibleHandler = showHandler && Boolean(handler);
  const hasTrailingContent = Boolean(children);
  const target = [
    service,
    ...(hasServiceKey ? [serviceKey] : []),
    ...(hasVisibleHandler ? [handler] : []),
  ].join('/');
  const handlerHref = handler
    ? serviceHref(baseUrl, { service, handler })
    : undefined;
  const entity = hasServiceKey
    ? getServiceTargetEntityLink({
        baseUrl,
        scope,
        service,
        serviceKey,
        serviceType: resolvedServiceType,
      })
    : undefined;
  const automaticHandlerLink = handlerHref
    ? {
        href: handlerHref,
        ariaLabel: `Open ${service} / ${handler} handler`,
      }
    : undefined;
  const scopeLinkFrom: ScopeLinkFrom | undefined =
    links === false ? undefined : variant === 'header' ? 'own-page' : 'list';
  const serviceLink = resolveSegmentLink({
    links,
    segment: 'service',
    automaticLink: { href: serviceHref(baseUrl, { service }) },
    fallbackAriaLabel: `Open service ${service}`,
  });
  const serviceKeyLink = resolveSegmentLink({
    links,
    segment: 'serviceKey',
    automaticLink: entity,
    fallbackAriaLabel: `Open service key ${serviceKey}`,
  });
  const handlerLink = resolveSegmentLink({
    links,
    segment: 'handler',
    automaticLink: automaticHandlerLink,
    fallbackAriaLabel: `Open ${service} / ${handler} handler`,
  });
  const tooltipContent = (
    <ServiceTargetDetails
      scope={scope}
      service={service}
      serviceKey={serviceKey}
      handler={hasVisibleHandler ? handler : undefined}
      serviceType={resolvedServiceType}
    />
  );
  const fitKeyIcon =
    resolvedServiceType === 'Workflow'
      ? IconName.Workflow
      : resolvedServiceType === 'VirtualObject'
        ? IconName.VirtualObject
        : undefined;
  if (density === 'fit') {
    const isShortKey = (serviceKey?.length ?? 0) <= FIT_SHORT_LENGTH;
    const fit = fitStyles({
      hasHandler: hasVisibleHandler,
      isShortKey,
      isShortHandler: (handler?.length ?? 0) <= FIT_SHORT_LENGTH,
      withIcons: fitIcons,
      align: fitAlign,
      withEndContent: Boolean(endContent) && !hasTrailingContent,
    });
    const chip = fit.chip({ className: chipClassName });
    const fitChips: {
      segment: ServiceTargetSegment;
      tone: ChipSegmentTone;
      containerClassName: string;
      link?: ServiceTargetLink;
      content: ReactNode;
    }[] = [
      ...(hasVisibleScope
        ? [
            {
              segment: 'scope' as const,
              tone: 'scope' as const,
              containerClassName: fit.scopeChip(),
              content: (
                <span
                  className={fit.scope()}
                  style={getFitWidthWithScope(
                    [
                      scope?.slice(0, 4) ?? '',
                      service,
                      ...(hasServiceKey ? [serviceKey ?? ''] : []),
                      ...(hasVisibleHandler ? [`${handler}()`] : []),
                    ],
                    Boolean(fitIcons),
                  )}
                >
                  <ScopeMark className={fit.scopeIcon()} />
                  <ChipText className={fit.scopeValue()}>{scope}</ChipText>
                </span>
              ),
            },
          ]
        : []),
      {
        segment: 'service',
        tone: 'raised',
        containerClassName: fit.serviceChip(),
        link: serviceLink,
        content: fitIcons ? (
          <>
            <Icon name={IconName.Box} className={fit.fitIcon()} />
            <ChipText>{service}</ChipText>
          </>
        ) : (
          service
        ),
      },
      ...(hasServiceKey
        ? [
            {
              segment: 'serviceKey' as const,
              tone: 'subtle' as const,
              containerClassName: fit.keyChip(),
              link: serviceKeyLink,
              content: (
                <>
                  {fitIcons && fitKeyIcon && (
                    <Icon name={fitKeyIcon} className={fit.fitIcon()} />
                  )}
                  <ChipText fade={false} className={fit.muted()}>
                    {!serviceKey ? (
                      <>&nbsp;</>
                    ) : isShortKey && !hasVisibleHandler ? (
                      serviceKey
                    ) : (
                      <TruncateMiddle
                        monospace={false}
                        text={serviceKey}
                        start={3}
                        end={3}
                      />
                    )}
                  </ChipText>
                </>
              ),
            },
          ]
        : []),
      ...(hasVisibleHandler
        ? [
            {
              segment: 'handler' as const,
              tone: 'muted' as const,
              containerClassName: fit.handlerChip(),
              link: handlerLink,
              content: <ChipText className={fit.muted()}>{handler}()</ChipText>,
            },
          ]
        : []),
    ];
    const fitEndContent = endContent && (
      <span
        className={styles({ isHeader: variant === 'header' }).endContent()}
        data-service-target-end-content
      >
        {endContent}
      </span>
    );
    return (
      <span className={fit.root({ className })} data-service-target>
        <TruncateWithTooltip
          tooltipContent={tooltipContent}
          copyText={target}
          containerClassName="min-w-0 flex-auto"
          overflowVisible
          alwaysShow
        >
          <ChipGroup variant={variant} density="fit" className={fit.group()}>
            {fitChips.map((item, index) => {
              const chipProps = {
                left: index === 0 ? 'straight' : 'angled',
                right:
                  index === fitChips.length - 1 && !hasTrailingContent
                    ? 'straight'
                    : 'angled',
                className: chip,
                containerClassName:
                  index === fitChips.length - 1 && !hasTrailingContent
                    ? fit.endChip({ className: item.containerClassName })
                    : item.containerClassName,
                children: (
                  <ChipSegment tone={item.tone}>
                    {item.content}
                    {!hasTrailingContent &&
                      index === fitChips.length - 1 &&
                      fitEndContent}
                  </ChipSegment>
                ),
              } as const;
              return item.segment === 'scope' ? (
                <ScopeLinkChip
                  key={item.segment}
                  {...chipProps}
                  scope={scope}
                  linkFrom={scopeLinkFrom}
                />
              ) : (
                <Chip
                  key={item.segment}
                  {...chipProps}
                  href={item.link?.href}
                  aria-label={item.link?.ariaLabel}
                />
              );
            })}
            {hasTrailingContent && (
              <Chip
                left="angled"
                right="straight"
                className={chip}
                containerClassName={fit.trailingChip()}
              >
                <ChipSegment tone="muted">
                  {children}
                  {fitEndContent}
                </ChipSegment>
              </Chip>
            )}
          </ChipGroup>
        </TruncateWithTooltip>
      </span>
    );
  }

  const identityChevronSegment =
    hasServiceKey && serviceKeyLink
      ? 'serviceKey'
      : serviceLink
        ? 'service'
        : undefined;
  const {
    root,
    group,
    scope: scopeStyle,
    scopeChip,
    serviceChip: serviceChipContainer,
    keyChip: keyChipContainer,
    handlerChip: handlerChipContainer,
    trailingChip,
    chip,
    service: serviceStyle,
    key,
    handler: handlerStyle,
    trailing,
    endContent: endContentStyle,
    serviceIcon,
    icon,
    handlerIcon,
  } = styles({
    isHeader: variant === 'header',
    compactHeader: variant === 'header' && hasVisibleHandler,
  });
  const serviceChip = (
    <Chip
      left={hasVisibleScope ? 'angled' : 'straight'}
      right={
        hasServiceKey || hasVisibleHandler || hasTrailingContent
          ? 'angled'
          : 'straight'
      }
      size="lg"
      className={chip({ className: chipClassName })}
      containerClassName={serviceChipContainer()}
      href={serviceLink?.href}
      aria-label={serviceLink?.ariaLabel}
    >
      <ChipSegment tone="raised" className={serviceStyle()}>
        <Icon
          name={IconName.Box}
          className={serviceIcon()}
          {...(flat && { 'data-target-icon': true })}
        />
        <TruncateTooltipTrigger>{service}</TruncateTooltipTrigger>
        {identityChevronSegment === 'service' && (
          <TargetLinkChevron isMarked={flat} />
        )}
        {!hasServiceKey &&
          !hasVisibleHandler &&
          !hasTrailingContent &&
          endContent && (
            <span className={endContentStyle()} data-service-target-end-content>
              {endContent}
            </span>
          )}
      </ChipSegment>
    </Chip>
  );
  const handlerChip = handler ? (
    <Chip
      left="angled"
      right={hasTrailingContent ? 'angled' : 'straight'}
      size="lg"
      className={chip({ className: chipClassName })}
      containerClassName={handlerChipContainer()}
      href={handlerLink?.href}
      aria-label={handlerLink?.ariaLabel}
    >
      <ChipSegment tone="muted" className={handlerStyle()}>
        <Icon
          name={IconName.Function}
          className={handlerIcon()}
          {...(flat && { 'data-target-handler-icon': true })}
        />
        <TruncateTooltipTrigger>{handler}()</TruncateTooltipTrigger>
        {handlerLink && <TargetLinkChevron isMarked={flat} />}
        {!hasTrailingContent && endContent && (
          <span className={endContentStyle()} data-service-target-end-content>
            {endContent}
          </span>
        )}
      </ChipSegment>
    </Chip>
  ) : null;
  const keyIcon =
    resolvedServiceType === 'Workflow'
      ? IconName.Workflow
      : resolvedServiceType === 'VirtualObject'
        ? IconName.VirtualObject
        : undefined;
  const serviceKeyChip = hasServiceKey ? (
    <Chip
      left="angled"
      right={hasVisibleHandler || hasTrailingContent ? 'angled' : 'straight'}
      size="lg"
      className={chip({ className: chipClassName })}
      containerClassName={keyChipContainer()}
      href={serviceKeyLink?.href}
      aria-label={serviceKeyLink?.ariaLabel}
    >
      <ChipSegment tone="subtle" className={key()}>
        {keyIcon && (
          <Icon
            name={keyIcon}
            className={icon()}
            {...(flat && { 'data-target-icon': true })}
          />
        )}
        <TruncateTooltipTrigger>
          {serviceKey || <>&nbsp;</>}
        </TruncateTooltipTrigger>
        {identityChevronSegment === 'serviceKey' && (
          <TargetLinkChevron isMarked={flat} />
        )}
        {!hasVisibleHandler && !hasTrailingContent && endContent && (
          <span className={endContentStyle()} data-service-target-end-content>
            {endContent}
          </span>
        )}
      </ChipSegment>
    </Chip>
  ) : null;

  if (flat) {
    const flatChips: [ServiceTargetSegment, ReactNode][] = [
      ['service', serviceChip],
      ['serviceKey', serviceKeyChip],
      ['handler', hasVisibleHandler ? handlerChip : null],
    ];
    return (
      <span className={flatStyles({ className })} data-service-target>
        <ChipGroup
          variant={variant}
          density={resolvedDensity}
          className="contents"
        >
          {hasVisibleScope && (
            <Scope
              value={scope}
              className={chip({ className: chipClassName })}
              containerClassName={scopeChip({
                className: segmentClassNames?.scope,
              })}
              segmentClassName={scopeStyle()}
              relationship="target"
              linkFrom={scopeLinkFrom}
            />
          )}
          {flatChips.map(
            ([segment, segmentChip]) =>
              segmentChip && (
                <TruncateWithTooltip
                  key={segment}
                  tooltipContent={tooltipContent}
                  copyText={target}
                  containerClassName={flatSegmentStyles({
                    isFirst: segment === 'service' && !hasVisibleScope,
                    className: segmentClassNames?.[segment],
                  })}
                  alwaysShow={hasVisibleScope}
                  overflowVisible
                >
                  {segmentChip}
                </TruncateWithTooltip>
              ),
          )}
        </ChipGroup>
      </span>
    );
  }

  return (
    <span className={root({ className })} data-service-target>
      <TruncateWithTooltip
        tooltipContent={tooltipContent}
        copyText={target}
        containerClassName="min-w-0 flex-auto"
        alwaysShow={hasVisibleScope}
        overflowVisible
      >
        <ChipGroup
          variant={variant}
          density={resolvedDensity}
          className={group()}
        >
          {hasVisibleScope && (
            <Scope
              value={scope}
              className={chip({ className: chipClassName })}
              containerClassName={scopeChip()}
              segmentClassName={scopeStyle()}
              relationship="target"
              linkFrom={scopeLinkFrom}
            />
          )}
          {serviceChip}
          {serviceKeyChip}
          {hasVisibleHandler && handlerChip}
          {hasTrailingContent && (
            <Chip
              left="angled"
              right="straight"
              size="lg"
              className={chip({ className: chipClassName })}
              containerClassName={trailingChip()}
            >
              <ChipSegment tone="muted" className={trailing()}>
                {children}
                {endContent && (
                  <span
                    className={endContentStyle()}
                    data-service-target-end-content
                  >
                    {endContent}
                  </span>
                )}
              </ChipSegment>
            </Chip>
          )}
        </ChipGroup>
      </TruncateWithTooltip>
    </span>
  );
}

const ServiceCatalogContext = createContext<
  ReturnType<typeof useServiceCatalog>['data'] | null
>(null);

export function ServiceCatalogProvider({ children }: PropsWithChildren) {
  const { data } = useServiceCatalog();
  return (
    <ServiceCatalogContext.Provider value={data}>
      {children}
    </ServiceCatalogContext.Provider>
  );
}

function CatalogServiceTarget(
  props: PropsWithChildren<Omit<ServiceTargetProps, 'serviceType'>>,
) {
  const { data: services } = useServiceCatalog();
  return (
    <ServiceTargetContent
      {...props}
      serviceType={services.get(props.service)?.ty}
    />
  );
}

function DefaultServiceTarget({
  serviceType,
  ...props
}: PropsWithChildren<ServiceTargetProps>) {
  const catalog = useContext(ServiceCatalogContext);
  if (serviceType || catalog) {
    return (
      <ServiceTargetContent
        {...props}
        serviceType={serviceType ?? catalog?.get(props.service)?.ty}
      />
    );
  }
  return <CatalogServiceTarget {...props} />;
}

// Tenant view overrides the renderer here, avoiding changes to tables, journals, and popovers.
// Without an override, the main app uses its existing catalog-aware renderer.
const ServiceTargetContext =
  createContext<ComponentType<PropsWithChildren<ServiceTargetProps>>>(
    DefaultServiceTarget,
  );

export interface ServiceTargetProviderProps {
  component: ComponentType<PropsWithChildren<ServiceTargetProps>>;
}

export function ServiceTargetProvider({
  component,
  children,
}: PropsWithChildren<ServiceTargetProviderProps>) {
  return (
    <ServiceTargetContext.Provider value={component}>
      {children}
    </ServiceTargetContext.Provider>
  );
}

export function ServiceTarget(props: PropsWithChildren<ServiceTargetProps>) {
  const Component = useContext(ServiceTargetContext);
  return <Component {...props} />;
}
