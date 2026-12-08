import { Check as CheckIcon, X } from 'lucide-react';
import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Círculo de conclusão estilo Lembretes, com "pop" ao marcar. */
export function Check({ on, onChange, color, label, disabled }: { on: boolean; onChange: (v: boolean) => void; color?: string; label: string; disabled?: boolean }) {
  const [pop, setPop] = useState(false);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`check${on ? ' on' : ''}${pop ? ' pop' : ''}`}
      style={color ? ({ ['--c' as string]: color } as React.CSSProperties) : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (!on) setPop(true);
        onChange(!on);
      }}
      onAnimationEnd={() => setPop(false)}
    >
      <CheckIcon size={14} aria-hidden />
    </button>
  );
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/**
 * Folha modal centralizada, com o foco preso dentro dela. `dismissible={false}` esconde o X e ignora Esc e
 * clique fora: só para envio em andamento ou conteúdo que não pode ser perdido (ver DESIGN.md).
 */
export function Sheet({
  title,
  onClose,
  children,
  footer,
  wide,
  dismissible = true,
  describedBy,
  titleRef,
  stackedFooter,
  className,
  initialFocus,
}: {
  /** Variante visual extra (ex.: `nav-sheet`, folha de navegação que encosta no rodapé no celular). */
  className?: string;
  /** Seletor (dentro da folha) do elemento que recebe o foco ao abrir; padrão: primeiro campo ou botão. */
  initialFocus?: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  dismissible?: boolean;
  /** id do aviso principal da folha (`aria-describedby` do diálogo). */
  describedBy?: string;
  /** Para levar o foco ao título quando o conteúdo da folha muda de passo. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** No celular, botões do rodapé em coluna, com o último (a ação) em cima. */
  stackedFooter?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Sempre a versão atual, sem refazer o efeito: `onClose` costuma ser uma função nova a cada render, e
  // refazer o efeito roubava o foco de quem estava digitando.
  const close = useRef(() => {});
  close.current = () => dismissible && onClose();
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const first =
      (initialFocus ? ref.current?.querySelector<HTMLElement>(initialFocus) : null) ??
      ref.current?.querySelector<HTMLElement>('input:not(:disabled), select, textarea, button:not(.icon-btn):not(:disabled)');
    first?.focus({ preventScroll: true }); // não rola o corpo da folha para baixo do cabeçalho
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      const active = document.activeElement;
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      const outside = !ref.current.contains(active) || active === ref.current;
      if (active !== edge && !outside) return;
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prevFocus?.focus?.();
    };
  }, []);
  // Portal no body: a animação de entrada da página cria um contexto de empilhamento
  return createPortal(
    <div className={`scrim${className ? ` ${className}-scrim` : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div ref={ref} className={`sheet${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title} aria-describedby={describedBy}>
        <div className="sheet-head">
          <h2 ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          {dismissible && (
            <button type="button" className="icon-btn sm" onClick={onClose} aria-label="Fechar">
              <X size={16} />
            </button>
          )}
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className={`sheet-foot${stackedFooter ? ' stacked' : ''}`}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Caixa de aviso dentro de folha ou card (DESIGN.md › Cards / Containers). */
export function Notice({
  tone,
  icon,
  title,
  children,
  action,
  id,
  role,
}: {
  tone: 'danger' | 'warning' | 'success' | 'info';
  icon: ReactNode;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  id?: string;
  role?: 'alert';
}) {
  return (
    <div className={`notice ${tone}`} id={id} role={role}>
      {icon}
      <div className="notice-body">
        {title && <strong>{title}</strong>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
}

/** Segmentado em pílula: a pílula clara (.seg-thumb) desliza até a opção ativa (medida no DOM). */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => {
      const btn = box.querySelector<HTMLElement>('button[aria-pressed="true"]');
      setThumb(btn ? { x: btn.offsetLeft, w: btn.offsetWidth } : null);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [value, options.length]);
  return (
    <div ref={ref} className={`segmented${thumb ? ' has-thumb' : ''}`} role="group" aria-label={label}>
      {thumb && <span className="seg-thumb" aria-hidden style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} />}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span />
    </label>
  );
}

const DAY_LABELS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const DAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** Seletor de dias da semana, começando na segunda. */
export function DayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="day-chips" role="group" aria-label="Dias da semana">
      {order.map((d) => {
        const on = value.includes(d);
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={DAY_NAMES[d]}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
          >
            {DAY_LABELS[d]}
          </button>
        );
      })}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%', r }: { h?: number; w?: number | string; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} />;
}

/** Anel pequeno para listas (metas, planos). */
export function MiniRing({ value, color, size = 34, stroke = 5 }: { value: number; color: string; size?: number; stroke?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const r = requestAnimationFrame(() => setV(Math.max(0, Math.min(100, value))));
    return () => cancelAnimationFrame(r);
  }, [value]);
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  return (
    <svg className="mini-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ color }} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - v / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

export function Bar({ value, color }: { value: number; color?: string }) {
  return (
    <div className="bar" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%`, ['--bar-c' as string]: color } as React.CSSProperties} />
    </div>
  );
}
