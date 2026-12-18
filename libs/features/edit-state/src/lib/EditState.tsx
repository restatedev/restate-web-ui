import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@restate/ui-dialog';
import { Form } from 'react-router';
import { Disclosure, DisclosurePanel } from '@restate/ui-disclosure';
import { Button, SubmitButton } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import {
  FormFieldCode,
  FormFieldInput,
  FormFieldSelect,
} from '@restate/ui-form-field';
import { ListBoxItem } from '@restate/ui-listbox';
import {
  createContext,
  Dispatch,
  FormEvent,
  FormEventHandler,
  PropsWithChildren,
  ReactNode,
  use,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  convertStateToObject,
  useGetVirtualObjectInbox,
  useGetVirtualObjectLock,
} from '@restate/data-access-admin-api-hooks';
import { showSuccessNotification } from '@restate/ui-notification';
import { Icon, IconName } from '@restate/ui-icons';
import { Callout } from '@restate/ui-callout';
import { tv } from '@restate/util-styles';
import { useQueryClient } from '@tanstack/react-query';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { Badge } from '@restate/ui-badge';
import { minifyJson } from '@restate/util-openapi';
import { useEditState, type EditStateValue } from './useEditState';

const valueFormatStyles = tv({
  base: 'shrink-0 [&_button]:gap-1 [&_button]:border-none [&_button]:bg-transparent [&_button]:px-1.5 [&_button]:py-1 [&_button]:text-xs [&_button]:font-normal [&_button]:text-muted [&_button]:shadow-none [&_button_[data-description]]:hidden [&_button:hover]:bg-tint-subtle [&_button:hover]:text-secondary [&>div]:rounded-lg [&>div]:border-none [&>div]:bg-transparent [&>div]:p-0 [&>div]:shadow-none',
});

const codeStyles = tv({
  base: 'mt-2 overflow-auto font-mono',
  variants: {
    isPending: {
      true: '[&_.view-line>span]:animate-scanlineSweep [&_.view-line>span]:[background-image:linear-gradient(90deg,var(--text-color-secondary)_0%,var(--text-color-secondary)_42%,var(--text-color-subtle)_50%,var(--text-color-secondary)_58%,var(--text-color-secondary)_100%)] [&_.view-line>span]:[background-size:250%_100%] [&_.view-line>span]:bg-clip-text [&_.view-line>span]:[background-position:100%_0] [&_.view-line>span]:bg-no-repeat [&_.view-line>span]:[-webkit-text-fill-color:transparent]',
    },
  },
});

const STATE_VALUE_EXPAND_THRESHOLD = 200;

type StateValueFormat = 'text' | 'binary';

type StateFormRowModel = {
  id: string;
  name?: string;
  value: string;
  defaultFormat: StateValueFormat;
};

type StateFormValues = Record<
  string,
  {
    text: string;
    defaultFormat: StateValueFormat;
  }
>;

function createStateFormRows(values: StateFormValues): StateFormRowModel[] {
  return Object.entries(values).map(([name, value]) => ({
    id: name,
    name,
    value: value.text,
    defaultFormat: value.defaultFormat,
  }));
}

function createStateFormRowId() {
  return Math.random().toString(36).slice(2);
}

const EditStateContext = createContext<{
  isEditing: boolean;
  key?: string;
  objectKey?: string;
  service?: string;
  resolveCodecMetadata?: boolean;
  scope?: string;
  setEditState: Dispatch<
    React.SetStateAction<{
      isEditing: boolean;
      isDeleting: boolean;
      key?: string;
      service?: string;
      objectKey?: string;
      resolveCodecMetadata?: boolean;
      scope?: string;
    }>
  >;
}>({
  isEditing: false,
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  setEditState: () => {},
});

export function useEditStateContext() {
  return use(EditStateContext).setEditState;
}

export function EditState({ children }: PropsWithChildren) {
  const [editState, setEditState] = useState<{
    isEditing: boolean;
    isDeleting: boolean;
    key?: string;
    objectKey?: string;
    service?: string;
    resolveCodecMetadata?: boolean;
    scope?: string;
  }>({
    isEditing: false,
    isDeleting: false,
    key: undefined,
    objectKey: undefined,
  });
  return (
    <EditStateContext.Provider value={{ ...editState, setEditState }}>
      <EditStateInner
        isOpen={editState.isEditing}
        service={editState.service}
        objectKey={editState.objectKey}
        stateKey={editState.key}
        resolveCodecMetadata={editState.resolveCodecMetadata}
        scope={editState.scope}
        isDeleting={editState.isDeleting}
        onOpenChange={(isEditing) => setEditState((s) => ({ ...s, isEditing }))}
      />
      {children}
    </EditStateContext.Provider>
  );
}

function EditStateInner({
  service,
  objectKey,
  stateKey: key,
  resolveCodecMetadata,
  scope,
  isOpen,
  onOpenChange,
  isDeleting,
}: PropsWithChildren<{
  service?: string;
  stateKey?: string;
  objectKey?: string;
  scope?: string;
  resolveCodecMetadata?: boolean;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  isDeleting?: boolean;
}>) {
  const [wasOpen, setWasOpen] = useState(isOpen);
  const [openCount, setOpenCount] = useState(0);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setOpenCount(openCount + 1);
    }
  }
  const { mutation, decodedQuery } = useEditState(service, objectKey, scope, {
    enabled: Boolean(isOpen && service && objectKey),
    openCount,
    resolveCodecMetadata,
    onSuccess(data, variables) {
      onOpenChange(false);
      showSuccessNotification(
        'The state mutation has been successfully accepted for processing.',
      );
    },
  });
  const isPartial = typeof key === 'string';

  const isSavingOrClosed = mutation.isPending || !isOpen;
  const settledQuery = useRef(decodedQuery);
  useEffect(() => {
    if (!isSavingOrClosed) {
      settledQuery.current = decodedQuery;
    }
  });
  const query = isSavingOrClosed ? settledQuery.current : decodedQuery;

  const activityQueryOptions = {
    enabled: Boolean(objectKey && service && isOpen),
    staleTime: 0,
    refetchOnMount: true,
  };
  const lock = useGetVirtualObjectLock(
    String(service),
    String(objectKey),
    scope,
    activityQueryOptions,
  );
  const inbox = useGetVirtualObjectInbox(
    String(service),
    String(objectKey),
    scope,
    activityQueryOptions,
  );
  const queryClient = useQueryClient();
  const hasActiveInvocations =
    Boolean(lock.data?.lockHolder) ||
    (inbox.data?.inboxCount ?? inbox.data?.rows?.length ?? 0) > 0;
  const isFetching = lock.isFetching || inbox.isFetching;
  const stateVersion = query.data?.version ?? '';
  const decodedValues = query.data?.values;
  const editorValue = useMemo(
    () => (typeof key === 'undefined' ? undefined : decodedValues?.[key]?.text),
    [key, decodedValues],
  );
  const valueProblem =
    !isPartial || !decodedValues
      ? undefined
      : !decodedValues[key]
        ? 'This state key no longer exists. It may have been deleted after the list was loaded.'
        : decodedValues[key].error
          ? "This value can't be decoded, so it can't be edited here."
          : undefined;
  const canSave =
    !isSavingOrClosed && (isDeleting || (Boolean(query.data) && !valueProblem));

  const submitHandler = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    if (!isPartial && !isDeleting) {
      const state: Record<string, EditStateValue> = {};
      const keep: string[] = [];
      for (const row of formData.getAll('state-row')) {
        if (typeof row !== 'string') {
          continue;
        }

        const name = formData.get(`state-key-${row}`);
        const fieldValue = formData.get(`state-value-${row}`);
        if (
          typeof name === 'string' &&
          name &&
          typeof fieldValue === 'string'
        ) {
          const format = formData.get(`state-format-${row}`);
          const original = decodedValues?.[name];
          if (
            original &&
            original.defaultFormat === format &&
            isSameValue(original.text, fieldValue)
          ) {
            keep.push(name);
          } else {
            state[name] = resolveValueFormat(fieldValue, format) ?? '';
          }
        }
      }
      mutation.mutate({ state, keep, partial: false });
      return;
    }
    const value = isDeleting ? '{}' : formData.get('value');
    if (typeof value === 'string') {
      const obj: Record<string, EditStateValue> = isPartial
        ? { [key]: resolveValueFormat(value, formData.get('value-format')) }
        : stringifyValues(JSON.parse(value));
      mutation.mutate({ state: obj, partial: isPartial });
    }
  };
  const error = query.error || mutation.error;

  return (
    <Dialog
      open={Boolean(isOpen && service && objectKey)}
      onOpenChange={(isOpen) => {
        onOpenChange(isOpen);
        if (!isOpen) {
          mutation.reset();
        } else {
          queryClient.invalidateQueries({ queryKey: lock.queryKey });
          queryClient.invalidateQueries({ queryKey: inbox.queryKey });
        }
      }}
    >
      <Button className="hidden" />
      <StateDialogContent
        service={service}
        stateKey={key}
        hasActiveInvocations={hasActiveInvocations}
        isDeleting={isDeleting}
        isFetching={isFetching}
        error={error}
        onSubmit={submitHandler}
        isSubmitting={mutation.isPending}
        isFetchingState={query.isPending}
        canSave={canSave}
        title={
          isPartial ? (
            <>
              Update{' '}
              <Badge
                size="sm"
                mono
                className="align-middle text-base font-medium"
              >
                {key}
              </Badge>
            </>
          ) : isDeleting ? (
            'Delete state'
          ) : (
            'Replace state'
          )
        }
        subtitle={
          <>
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="text-muted">in</span>
              <Badge
                size="sm"
                mono
                className="max-w-[20ch] min-w-0 align-middle"
              >
                <TruncateWithTooltip copyText={service}>
                  {service}
                </TruncateWithTooltip>
              </Badge>
            </span>
            <span aria-hidden className="text-subtle">
              ·
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="text-muted">key</span>
              <Badge
                size="sm"
                mono
                className="max-w-[20ch] min-w-0 align-middle"
              >
                <TruncateWithTooltip copyText={objectKey}>
                  {objectKey}
                </TruncateWithTooltip>
              </Badge>
            </span>
            {scope !== undefined && (
              <>
                <span aria-hidden className="text-subtle">
                  ·
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="text-muted">scope</span>
                  <Badge
                    size="sm"
                    mono
                    className="max-w-[20ch] min-w-0 align-middle"
                  >
                    <TruncateWithTooltip copyText={scope}>
                      {scope}
                    </TruncateWithTooltip>
                  </Badge>
                </span>
              </>
            )}
          </>
        }
      >
        {isDeleting && (
          <>
            <p className="mt-2 text-sm text-muted">
              Please confirm to proceed or close to keep the state.
            </p>
            <FormFieldInput
              autoFocus
              required
              pattern="delete"
              name="confirm"
              className="mt-2"
              placeholder='Type "delete" to confirm'
              errorMessage={(errors) => {
                const isMisMatch =
                  errors.validationDetails.patternMismatch &&
                  !errors.validationDetails.valueMissing;
                if (isMisMatch) {
                  return 'Type "delete" to confirm';
                }
                return errors.validationErrors;
              }}
            />
          </>
        )}
        {query.isPending && !isDeleting && !query.data && (
          <div className="min-h-20 w-full animate-pulse rounded-lg border border-default bg-emphasis shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]" />
        )}
        {query.data && !isDeleting && !isPartial && (
          <>
            <p className="mt-2 text-sm text-muted">
              Please update the current keys and values:
            </p>
            {decodedValues && (
              <StateFormRows
                key={JSON.stringify([service, objectKey, scope, stateVersion])}
                values={decodedValues}
                stateVersion={stateVersion}
                readonly={query.isPending}
                isPending={query.isPending}
                onInput={mutation.reset}
              />
            )}
          </>
        )}
        {valueProblem && !isDeleting && (
          <p className="mt-2 text-sm text-muted">{valueProblem}</p>
        )}
        {query.data && !isDeleting && isPartial && !valueProblem && (
          <>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-sm text-muted">
                Please update the current value:
              </p>
              {isPartial && (
                <ValueFormatSelect
                  key={`${service}/${objectKey}/${key}/${stateVersion}`}
                  name="value-format"
                  defaultFormat={
                    query.data?.values?.[key]?.defaultFormat ?? 'text'
                  }
                  disabled={query.isPending}
                />
              )}
            </div>
            <FormFieldCode
              autoFocus
              name="value"
              className={codeStyles({ isPending: query.isPending })}
              onInput={mutation.reset}
              readonly={query.isPending}
              value={editorValue}
            />
          </>
        )}
      </StateDialogContent>
    </Dialog>
  );
}

function StateFormRows({
  values,
  stateVersion,
  readonly,
  isPending,
  onInput,
}: {
  values: StateFormValues;
  stateVersion: string;
  readonly?: boolean;
  isPending?: boolean;
  onInput?: VoidFunction;
}) {
  const [stateRows, setStateRows] = useState(() => createStateFormRows(values));
  const rowsRef = useRef<HTMLDivElement | null>(null);

  const scrollRowsToBottom = () => {
    requestAnimationFrame(() => {
      const rows = rowsRef.current;
      rows?.scrollTo({ top: rows.scrollHeight, behavior: 'smooth' });
    });
  };

  return (
    <>
      <div
        ref={rowsRef}
        className="mt-2 flex max-h-[50vh] flex-col gap-1 overflow-y-auto rounded-xl border border-inset bg-inset p-1 shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]"
      >
        {stateRows.map((row) => (
          <StateFormRow
            key={row.id}
            field={row.id}
            name={row.name}
            value={row.value}
            defaultFormat={row.defaultFormat}
            readonly={readonly}
            isPending={isPending}
            onInput={onInput}
            onRemove={() =>
              setStateRows((rows) => rows.filter(({ id }) => id !== row.id))
            }
          />
        ))}
      </div>
      <Button
        variant="secondary"
        type="button"
        disabled={readonly}
        onClick={() => {
          setStateRows((rows) => [
            ...rows,
            {
              id: createStateFormRowId(),
              value: '',
              defaultFormat: 'text',
            },
          ]);
          scrollRowsToBottom();
        }}
        size="sm"
        className="mt-2 flex w-full items-center justify-center gap-1.5 border-dashed bg-transparent text-muted shadow-none hover:bg-subtle"
      >
        <Icon name={IconName.Plus} size="sm" /> Add key
      </Button>
    </>
  );
}

function StateFormRow({
  field,
  name,
  value,
  defaultFormat = 'text',
  readonly,
  isPending,
  onInput,
  onRemove,
}: {
  field: string;
  name?: string;
  value: string;
  defaultFormat?: StateValueFormat;
  readonly?: boolean;
  isPending?: boolean;
  onInput?: VoidFunction;
  onRemove: VoidFunction;
}) {
  const [isExpanded, setIsExpanded] = useState(
    value.length <= STATE_VALUE_EXPAND_THRESHOLD,
  );
  const [hasMountedEditor, setHasMountedEditor] = useState(isExpanded);
  const expandRow = () => {
    setIsExpanded(true);
    setHasMountedEditor(true);
  };

  return (
    <Disclosure
      open={isExpanded}
      onOpenChange={(expanded) => {
        setIsExpanded(expanded);
        if (expanded) {
          setHasMountedEditor(true);
        }
      }}
      className="group shrink-0 overflow-hidden rounded-[0.625rem] border border-default bg-surface shadow-xs"
    >
      <input type="hidden" name="state-row" value={field} />
      <div className="relative flex items-center gap-1.5 py-1.5 pr-2 pl-1.5">
        <Button
          slot="trigger"
          variant="icon"
          type="button"
          aria-label="Toggle value"
          className="absolute inset-0 z-0 h-full w-full rounded-none border-0 p-0 hover:bg-subtle/80 pressed:bg-muted"
        />
        <div className="relative z-10 flex max-w-[48ch] shrink-0 cursor-text items-center rounded-lg border border-transparent transition-[background-color,border-color,box-shadow] focus-within:border-inset focus-within:bg-inset focus-within:shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)] hover:border-default hover:bg-muted hover:shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]">
          <span className="shrink-0 border-r border-default/80 py-1 pr-2 pl-1.5 text-0.5xs font-medium text-subtle uppercase">
            key
          </span>
          <div className="min-w-0 shrink-0" onFocusCapture={expandRow}>
            <FormFieldInput
              required
              name={`state-key-${field}`}
              defaultValue={name}
              placeholder="key"
              className="[&_input]:[field-sizing:content] [&_input]:min-h-7 [&_input]:w-auto [&_input]:max-w-[40ch] [&_input]:min-w-[6ch] [&_input]:border-none [&_input]:bg-transparent [&_input]:px-1.5 [&_input]:py-1 [&_input]:font-mono [&_input]:text-xs [&_input]:shadow-none [&_input:focus]:outline-hidden [&>div]:min-h-7"
            />
          </div>
        </div>
        <div className="pointer-events-none min-h-7 flex-auto" />
        <ValueFormatSelect
          name={`state-format-${field}`}
          defaultFormat={defaultFormat}
          disabled={readonly}
          className="relative z-10"
        />
        <span
          aria-hidden
          className="pointer-events-none relative z-10 shrink-0 rounded-md p-1.5 text-subtle group-hover:text-secondary"
        >
          <Icon
            name={IconName.ChevronDown}
            size="md"
            className="transition-transform group-expanded:rotate-180"
          />
        </span>
        <Button
          variant="icon"
          type="button"
          onClick={onRemove}
          aria-label={name ? `Remove ${name}` : 'Remove key'}
          className="relative z-10 shrink-0 rounded-md p-1.5 text-subtle hover:bg-danger-subtle hover:text-danger"
        >
          <Icon name={IconName.Trash} size="sm" />
        </Button>
      </div>
      <DisclosurePanel className="border-t border-default/70 bg-subtle">
        <FormFieldCode
          name={`state-value-${field}`}
          value={value}
          mountEditor={hasMountedEditor}
          readonly={readonly}
          onInput={onInput}
          className={codeStyles({
            isPending,
            className:
              'mt-0 rounded-none border-none bg-transparent shadow-none focus-within:outline-none',
          })}
        />
      </DisclosurePanel>
    </Disclosure>
  );
}

function ValueFormatSelect({
  name,
  defaultFormat,
  disabled,
  className,
}: {
  name: string;
  defaultFormat: StateValueFormat;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <FormFieldSelect
      name={name}
      defaultSelectedKey={defaultFormat}
      disabled={disabled}
      placeholder="Value format"
      className={valueFormatStyles({ className })}
    >
      <ListBoxItem value="text">
        <div>Text</div>
        <div data-description className="text-xs opacity-70">
          Edit as text
        </div>
      </ListBoxItem>
      <ListBoxItem value="binary">
        <div>Binary (Base64)</div>
        <div data-description className="text-xs opacity-70">
          Edit as Base64, store decoded bytes
        </div>
      </ListBoxItem>
    </FormFieldSelect>
  );
}

function isSameValue(original: string, value: string) {
  return (minifyJson(original) ?? original) === (minifyJson(value) ?? value);
}

function resolveValueFormat(
  value: string,
  mode: FormDataEntryValue | null,
): EditStateValue {
  if (mode === 'binary') {
    return value ? { base64: value.trim() } : undefined;
  }
  return (minifyJson(value) ?? value) || undefined;
}

function stringifyValues(state: Record<string, unknown>) {
  return convertStateToObject(
    Array.from(Object.entries(state)).map(([name, value]) => ({
      name,
      value: JSON.stringify(value),
    })),
  );
}

function StateDialogContent({
  children,
  service,
  stateKey: key,
  hasActiveInvocations,
  isDeleting,
  isFetching,
  title,
  subtitle,
  onSubmit,
  error,
  isSubmitting,
  isFetchingState,
  canSave,
}: PropsWithChildren<{
  service?: string;
  stateKey?: string;
  hasActiveInvocations?: boolean;
  isDeleting?: boolean;
  isFetching?: boolean;
  isSubmitting?: boolean;
  isFetchingState?: boolean;
  canSave?: boolean;
  title?: ReactNode;
  subtitle?: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  error?: Error | null;
}>) {
  const isPartial = typeof key === 'string';
  const isWarning = (hasActiveInvocations && isPartial) || !isPartial;

  const formId = useId();

  return (
    <DialogContent className="max-w-2xl" surface="edit-state">
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <DialogTitle>{title}</DialogTitle>
          {subtitle && (
            <div className="flex flex-wrap items-center gap-1.5 text-0.5xs text-tertiary">
              {subtitle}
            </div>
          )}
        </div>
        <Callout
          intent={isWarning ? 'warning' : 'info'}
          isPending={isFetching}
          className="mt-2"
        >
          {hasActiveInvocations
            ? 'Currently, there are active invocations associated with this key. This mutation will be queued for processing once those invocations are complete.'
            : 'This mutation will be enqueued to be processed after any active invocations on this key.'}
          {hasActiveInvocations && isPartial && (
            <>
              <br />
              If the state of this key changes before this mutation is
              processed, the mutation will be discarded.
            </>
          )}
          {!isPartial && (
            <>
              <br />
              {isDeleting ? (
                <>
                  All state for this key will be <strong>deleted</strong>.
                </>
              ) : (
                <>
                  The new state will <strong>replace</strong> the previous
                  state.
                </>
              )}
            </>
          )}
        </Callout>
        <Form
          id={formId}
          method="POST"
          action={`/services/${service}/state`}
          onSubmit={onSubmit}
        >
          {children}

          <DialogFooter>
            <div className="flex flex-col gap-2">
              {error && <ErrorBanner error={error} />}
              <div className="flex gap-2">
                <DialogClose>
                  <Button
                    variant="secondary"
                    className="flex-auto"
                    disabled={isSubmitting}
                  >
                    Cancel
                  </Button>
                </DialogClose>
                <SubmitButton
                  form={formId}
                  className="flex-auto"
                  {...(isFetchingState && { isPending: true })}
                  disabled={!canSave}
                  variant={isDeleting ? 'destructive' : 'primary'}
                >
                  {isDeleting ? 'Delete' : 'Save'}
                </SubmitButton>
              </div>
            </div>
          </DialogFooter>
        </Form>
      </div>
    </DialogContent>
  );
}
