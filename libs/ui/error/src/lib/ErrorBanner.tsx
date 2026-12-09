import { Icon, IconName } from '@restate/ui-icons';
import { RestateError } from '@restate/util-errors';
import { PropsWithChildren } from 'react';
import { tv } from '@restate/util-styles';
import { RestateServerError } from './RestateServerError';

export interface ErrorProps {
  errors?: (Error | null)[] | (string | null)[] | (RestateError | null)[];
  error?: Error | string | RestateError | null;
  className?: string;
  isTransient?: boolean;
}

const styles = tv({
  base: 'rounded-xl bg-danger-muted p-3 text-left text-sm',
});

function SingleError({
  error,
  children,
  className,
  isTransient,
}: PropsWithChildren<{
  error?:
    | Error
    | null
    | string
    | {
        message: string;
        restate_code?: string | null;
      };
  className?: string;
  isTransient?: boolean;
}>) {
  if (!error) {
    return null;
  }

  if (error instanceof RestateError) {
    return (
      <RestateServerError
        error={error}
        className={className}
        isTransient={isTransient}
      >
        {children}
      </RestateServerError>
    );
  }

  return (
    <div className={styles({ className })}>
      <div className="flex items-start gap-2">
        <div className="shrink-0">
          <Icon
            size="lg"
            className="fill-danger text-danger"
            name={IconName.CircleX}
          />
        </div>
        <output className="max-h-28 flex-auto overflow-auto px-2 [word-break:break-word] text-danger-strong">
          {typeof error === 'string' ? error : error.message}
        </output>
        {children && <div className="shrink-0">{children}</div>}
      </div>
    </div>
  );
}

export function ErrorBanner({
  errors = [],
  error,
  children,
  className,
  isTransient,
}: PropsWithChildren<ErrorProps>) {
  const filteredErrors = errors.filter(Boolean);
  if (filteredErrors.length === 0 && !error) {
    return null;
  }
  if (filteredErrors.length === 1) {
    const [singleError] = filteredErrors;
    return (
      <SingleError
        error={singleError}
        children={children}
        className={className}
        isTransient={isTransient}
      />
    );
  }

  if (error) {
    return (
      <SingleError
        error={error}
        children={children}
        className={className}
        isTransient={isTransient}
      />
    );
  }

  return (
    <div className={styles({ className })}>
      <div className="flex">
        <div className="shrink-0">
          <Icon
            size="lg"
            className="fill-danger text-danger"
            name={IconName.CircleX}
          />
        </div>
        <div className="ml-3 flex flex-col gap-2">
          <h3 className="font-medium text-danger-strong">
            There were {filteredErrors.length} errors:
          </h3>
          <output className="max-h-20 overflow-auto [word-break:break-word] text-danger-strong">
            <ul className="list-disc space-y-1 pl-5">
              {filteredErrors.map((error) => (
                <li key={typeof error === 'string' ? error : error?.message}>
                  {typeof error === 'string' ? error : error?.message}
                </li>
              ))}
            </ul>
          </output>
          {children}
        </div>
      </div>
    </div>
  );
}
