import * as RadixToast from '@radix-ui/react-toast';
import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { createActionRunner, type ActionRunner, type Toast } from '../lib/actions';

interface ActionsValue {
  busy: string | null;
  runAction: ActionRunner;
  notify: (toast: Toast) => void;
}

const ActionsContext = createContext<ActionsValue | null>(null);

interface Item extends Toast {
  id: number;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const notify = useCallback((toast: Toast) => {
    setItems((curr) => [...curr.slice(-3), { ...toast, id: Date.now() + Math.random() }]);
  }, []);

  const runAction = useMemo(() => createActionRunner(notify, setBusy), [notify]);

  return (
    <ActionsContext.Provider value={{ busy, runAction, notify }}>
      <RadixToast.Provider duration={5000} swipeDirection="right">
        {children}
        {items.map((t) => (
          <RadixToast.Root
            key={t.id}
            className={`toast ${t.tone === 'bad' ? 'bad' : ''}`}
            type={t.tone === 'bad' ? 'foreground' : 'background'}
            onOpenChange={(open) => {
              if (!open) setItems((curr) => curr.filter((i) => i.id !== t.id));
            }}
          >
            <RadixToast.Description>{t.text}</RadixToast.Description>
            <RadixToast.Close className="btn btn-quiet" aria-label="Dismiss">
              <X size={14} />
            </RadixToast.Close>
          </RadixToast.Root>
        ))}
        <RadixToast.Viewport className="toast-viewport" />
      </RadixToast.Provider>
    </ActionsContext.Provider>
  );
}

export function useActions(): ActionsValue {
  const ctx = useContext(ActionsContext);
  if (!ctx) throw new Error('useActions must be used inside ToastProvider');
  return ctx;
}
