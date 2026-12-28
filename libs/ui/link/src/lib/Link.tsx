import { focusRing } from '@restate/ui-focus';
import { AriaAttributes, forwardRef, useMemo } from 'react';
import {
  Link as AriaLink,
  LinkProps as AriaLinkProps,
  composeRenderProps,
  PressEvent,
} from 'react-aria-components';
import { useSearchParams, type NavigateOptions } from 'react-router';
import { tv, type Intent } from '@restate/util-styles';
import { buttonStyles, type ButtonSize } from '@restate/ui-button';

export type LinkRouterOptions = NavigateOptions;

declare module 'react-aria-components' {
  interface RouterConfig {
    routerOptions: LinkRouterOptions;
  }
}

export type LinkIntent = Extract<
  Intent,
  'info' | 'success' | 'warning' | 'danger'
>;

interface LinkProps
  extends
    Pick<
      AriaLinkProps,
      | 'autoFocus'
      | 'target'
      | 'rel'
      | 'className'
      | 'children'
      | 'href'
      | 'aria-label'
      | 'download'
    >,
    Pick<AriaAttributes, 'aria-current'> {
  className?: string;
  variant?:
    | 'primary'
    | 'secondary'
    | 'inherit'
    | 'toolbar'
    | 'button'
    | 'secondary-button'
    | 'destructive-button'
    | 'icon';
  intent?: LinkIntent;
  size?: ButtonSize;
  preserveQueryParams?: boolean | string[];
  onClick?: (event: Omit<PressEvent, 'target'>) => void;
  disabled?: boolean;
}

const styles = tv({
  extend: focusRing,
  base: 'rounded underline disabled:cursor-default disabled:no-underline',
  variants: {
    variant: {
      primary: 'text-accent decoration-accent/60 hover:decoration-accent',
      secondary:
        'text-secondary decoration-secondary/50 hover:decoration-secondary',
      inherit: 'text-current decoration-current/50 hover:decoration-current',
      toolbar:
        'inline-flex h-(--toolbar-control-height) shrink-0 items-center gap-1 rounded-lg px-2 text-0.5xs font-medium whitespace-nowrap text-muted no-underline transition-colors hover:bg-tint-subtle hover:text-secondary focus-visible:bg-tint-subtle focus-visible:text-secondary pressed:bg-tint',
      icon: 'flex items-center justify-center border-0 p-1 text-tertiary no-underline shadow-none hover:bg-tint disabled:bg-transparent pressed:bg-tint-strong',
    },
    intent: {
      info: 'text-info-strong decoration-info-strong/60 hover:decoration-info-strong',
      success:
        'text-success-strong decoration-success-strong/60 hover:decoration-success-strong',
      warning:
        'text-warning-strong decoration-warning-strong/60 hover:decoration-warning-strong',
      danger:
        'text-danger-strong decoration-danger-strong/60 hover:decoration-danger-strong',
    },
  },
  defaultVariants: {
    variant: 'primary',
  },
});

const buttonLinkStyles = tv({
  extend: buttonStyles,
  base: 'inline-block no-underline disabled:cursor-default',
});

const BUTTON_VARIANTS = {
  button: 'primary',
  'secondary-button': 'secondary',
  'destructive-button': 'destructive',
} as const;

function isButtonVariant(
  variant: LinkProps['variant'],
): variant is keyof typeof BUTTON_VARIANTS {
  return Boolean(variant && variant in BUTTON_VARIANTS);
}

interface HrefWithQueryParamsOptions {
  preserveQueryParams: boolean | string[];
  href: string;
  searchParams: URLSearchParams;
}

export function getHrefWithQueryParams({
  preserveQueryParams,
  href,
  searchParams,
}: HrefWithQueryParamsOptions): string {
  if (Array.isArray(preserveQueryParams)) {
    if (preserveQueryParams.length === 0) return href;
    const allowed = new Set(preserveQueryParams);
    const preserved = new URLSearchParams();
    for (const [k, v] of searchParams) {
      if (allowed.has(k)) preserved.append(k, v);
    }
    if (preserved.toString() === '') return href;

    const [pathPart = '', hashPart] = href.split('#');
    const [pathOnly = '', queryPart = ''] = pathPart.split('?');
    const hrefParams = new URLSearchParams(queryPart);
    const combined = new URLSearchParams();
    preserved.forEach((v, k) => {
      if (!hrefParams.has(k)) combined.append(k, v);
    });
    hrefParams.forEach((v, k) => combined.append(k, v));
    const queryStr = combined.toString();
    return (
      pathOnly +
      (queryStr ? '?' + queryStr : '') +
      (hashPart ? '#' + hashPart : '')
    );
  }

  if (preserveQueryParams && href.startsWith('?')) {
    const [hrefParams, hash] = href.split('#');
    const newSearchParams = new URLSearchParams(hrefParams);
    const combinedSearchParams = new URLSearchParams(searchParams);
    newSearchParams.forEach((_, key) => combinedSearchParams.delete(key));
    newSearchParams.forEach((value, key) => {
      if (value !== '') {
        combinedSearchParams.append(key, value);
      }
    });
    return '?' + combinedSearchParams.toString() + (hash ? `#${hash}` : '');
  }
  return href;
}

export function useHrefWithQueryParams({
  preserveQueryParams,
  href,
}: {
  preserveQueryParams: boolean | string[];
  href?: string;
}) {
  const [searchParams] = useSearchParams();

  const hrefWithQueryParams = useMemo(
    () =>
      href
        ? getHrefWithQueryParams({
            preserveQueryParams,
            href,
            searchParams,
          })
        : href,
    [preserveQueryParams, href, searchParams],
  );
  return hrefWithQueryParams;
}

const BaseLink = forwardRef<HTMLAnchorElement, LinkProps>(
  ({ href, onClick, disabled, size, intent, ...props }, ref) => {
    return (
      <AriaLink
        {...props}
        isDisabled={disabled}
        href={href}
        ref={ref}
        className={composeRenderProps(
          props.className,
          (className, renderProps) =>
            isButtonVariant(props.variant)
              ? buttonLinkStyles({
                  ...renderProps,
                  className,
                  size,
                  variant: BUTTON_VARIANTS[props.variant],
                })
              : styles({
                  ...renderProps,
                  className,
                  variant: props.variant,
                  intent,
                }),
        )}
        onPress={onClick}
      />
    );
  },
);

const QueryLink = forwardRef<HTMLAnchorElement, LinkProps>(
  ({ href, preserveQueryParams = true, ...props }, ref) => {
    const url = useHrefWithQueryParams({ href, preserveQueryParams });
    return <BaseLink {...props} href={url} ref={ref} />;
  },
);

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(
  ({ href, preserveQueryParams = true, ...props }, ref) =>
    href &&
    (Array.isArray(preserveQueryParams)
      ? preserveQueryParams.length > 0
      : preserveQueryParams && href.startsWith('?')) ? (
      <QueryLink
        {...props}
        href={href}
        preserveQueryParams={preserveQueryParams}
        ref={ref}
      />
    ) : (
      <BaseLink {...props} href={href} ref={ref} />
    ),
);
