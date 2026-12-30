import { Dialog } from '@restate/ui-dialog';
import {
  createContext,
  type PropsWithChildren,
  type ReactNode,
  use,
  useCallback,
  useState,
} from 'react';

const OpenFormContext = createContext<
  ((content: ReactNode) => void) | undefined
>(undefined);

export function useOpenCompleteForm() {
  const openForm = use(OpenFormContext);
  if (!openForm) {
    throw new Error('A Complete form needs a CompleteFormHost around it.');
  }
  return openForm;
}

export function CompleteFormHost({ children }: PropsWithChildren) {
  const hasOuterHost = Boolean(use(OpenFormContext));
  const [form, setForm] = useState<{
    id: number;
    isOpen: boolean;
    content?: ReactNode;
  }>({ id: 0, isOpen: false });
  const openForm = useCallback(
    (content: ReactNode) =>
      setForm(({ id }) => ({ id: id + 1, isOpen: true, content })),
    [],
  );
  if (hasOuterHost) {
    return children;
  }
  return (
    <OpenFormContext value={openForm}>
      {children}
      {form.content && (
        <Dialog
          key={form.id}
          open={form.isOpen}
          onOpenChange={(isOpen) =>
            setForm((current) => ({ ...current, isOpen }))
          }
        >
          {form.content}
        </Dialog>
      )}
    </OpenFormContext>
  );
}
