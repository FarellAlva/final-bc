import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';

export function FormDialog({
  title,
  description,
  submitLabel,
  open,
  onOpenChange,
  onSubmit,
  busy,
  submitDisabled,
  children
}: {
  title: string;
  description?: string;
  submitLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => Promise<void> | void;
  busy?: boolean;
  submitDisabled?: boolean;
  children: ReactNode;
}) {
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await onSubmit();
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog" aria-describedby={description ? undefined : undefined}>
          <div className="dialog-head">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description ? <Dialog.Description>{description}</Dialog.Description> : <Dialog.Description className="visually-hidden">{title}</Dialog.Description>}
            </div>
            <Dialog.Close className="btn btn-quiet" aria-label="Close">
              <X size={16} />
            </Dialog.Close>
          </div>
          <form className="form" onSubmit={submit}>
            {children}
            <div className="form-actions">
              <Dialog.Close className="btn" type="button">
                Cancel
              </Dialog.Close>
              <button type="submit" className="btn btn-primary" disabled={busy || submitDisabled}>
                {busy ? 'Working…' : submitLabel}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
