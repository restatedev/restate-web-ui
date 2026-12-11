import { type FormEvent, useId } from 'react';
import { Button, SubmitButton } from '@restate/ui-button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@restate/ui-dialog';
import { FormFieldInput } from '@restate/ui-form-field';
import { MAX_SAVED_VIEW_NAME_LENGTH } from './savedViewsStore';

export function SaveViewDialog({
  isOpen,
  onOpenChange,
  suggestedName,
  onSave,
  title = 'Save view',
  description = 'Keeps the filters, sort and columns under a name, so you can open them again in one click. Views are saved in this browser.',
  submitLabel = 'Save view',
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  suggestedName?: string;
  onSave: (name: string) => void;
  title?: string;
  description?: string;
  submitLabel?: string;
}) {
  const formId = useId();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(
      new FormData(event.currentTarget).get('name') ?? '',
    ).trim();
    if (!name) return;
    onOpenChange(false);
    onSave(name);
  };
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" surface="save-view">
        <div className="flex flex-col gap-2">
          <DialogTitle>{title}</DialogTitle>
          <p className="text-sm text-muted">{description}</p>
          <form id={formId} onSubmit={submit} className="mt-2">
            <FormFieldInput
              name="name"
              label="Name"
              defaultValue={suggestedName}
              maxLength={MAX_SAVED_VIEW_NAME_LENGTH}
              required
              autoFocus
            />
          </form>
          <DialogFooter>
            <div className="flex gap-2">
              <DialogClose>
                <Button variant="secondary" className="flex-auto">
                  Cancel
                </Button>
              </DialogClose>
              <SubmitButton form={formId} className="flex-auto">
                {submitLabel}
              </SubmitButton>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
