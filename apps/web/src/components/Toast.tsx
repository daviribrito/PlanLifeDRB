import { Check, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

type Kind = 'ok' | 'error';
interface Item {
  id: number;
  text: string;
  kind: Kind;
}

let push: ((t: Item) => void) | null = null;
let seq = 0;

/** Mostra um aviso rápido no rodapé (sucesso ou erro). */
export function toast(text: string, kind: Kind = 'ok') {
  push?.({ id: ++seq, text, kind });
}

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    push = (t) => {
      setItems((list) => [...list.slice(-2), t]);
      setTimeout(() => setItems((list) => list.filter((x) => x.id !== t.id)), t.kind === 'error' ? 5200 : 2800);
    };
    return () => {
      push = null;
    };
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span className="toast-ico" aria-hidden>
            {t.kind === 'error' ? <CircleAlert size={16} /> : <Check size={16} />}
          </span>
          {t.text}
        </div>
      ))}
    </div>
  );
}
