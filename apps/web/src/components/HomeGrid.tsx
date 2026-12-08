import { ArrowLeftRight, ArrowUpDown, Eye, EyeOff, GripVertical, LayoutGrid, Minus, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { HomeWidget } from '../lib/home-layout';
import { HOME_WIDGET_MAX_SPAN } from '../lib/home-layout';
import { initialDragState, nextDragState } from '../lib/home-drag';
import { applyOrder, clampSize, hiddenCodes, hideWidget, isKnown, minSize, moveWidget, resizeWidget, showWidget, widgetName } from '../lib/home-widgets';
import { Empty } from './ui';

/** Colunas disponíveis: 4 no desktop (tamanhos livres), 2 até 1080px, 1 até 720px (tamanhos só limitados, valor salvo intacto). */
function useColumns() {
  const calc = () => (window.matchMedia('(max-width: 720px)').matches ? 1 : window.matchMedia('(max-width: 1080px)').matches ? 2 : 4);
  const [cols, setCols] = useState(calc);
  useEffect(() => {
    const qs = [window.matchMedia('(max-width: 720px)'), window.matchMedia('(max-width: 1080px)')];
    const on = () => setCols(calc());
    qs.forEach((q) => q.addEventListener('change', on));
    return () => qs.forEach((q) => q.removeEventListener('change', on));
  }, []);
  return cols;
}

interface Props {
  items: HomeWidget[];
  /** Conteúdo (um card) de cada widget conhecido, por letra. */
  content: Record<string, ReactNode>;
  editing: boolean;
  onCommit: (next: HomeWidget[]) => void;
  onEdit: () => void;
}

/**
 * Grade da tela de Início. Fora do modo edição é só layout; no modo edição cada widget ganha uma
 * camada com: arrastar (mouse: em qualquer ponto; toque: pela alça), alça de redimensionar no canto,
 * botões de tamanho/ocultar e teclado (setas movem, Shift+setas redimensionam).
 * Durante o arraste a ordem é só visual (CSS `order`, o DOM não muda); o layout é confirmado ao soltar.
 */
export function HomeGrid({ items, content, editing, onCommit, onEdit }: Props) {
  const cols = useColumns();
  const wide = cols === 4;
  const gridRef = useRef<HTMLDivElement>(null);
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [live, setLive] = useState<{ code: string; w: number; h: number } | null>(null);
  const [msg, setMsg] = useState('');
  const focusCode = useRef<string | null>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  /** Remove os listeners do arraste em andamento (se a grade desmontar no meio do gesto). */
  const stopGesture = useRef<(() => void) | null>(null);
  useEffect(() => () => stopGesture.current?.(), []);

  const visible = items.filter((i) => isKnown(i.code) && content[i.code] != null);
  const hidden = hiddenCodes(items);
  const sizeOf = (i: HomeWidget) => (live && live.code === i.code ? live : clampSize(i.code, i.w, i.h));
  const order = (code: string, idx: number) => (dragOrder ? dragOrder.indexOf(code) : idx);

  // Depois de mover/mostrar por teclado o DOM é reordenado: devolve o foco ao mesmo widget.
  useLayoutEffect(() => {
    const code = focusCode.current;
    if (!code) return;
    focusCode.current = null;
    // Sem widget para focar (ocultou o último visível): vai para a bandeja de ocultos, não para o <body>.
    const el =
      gridRef.current?.querySelector<HTMLElement>(`[data-hw="${code}"] .hw-chrome`) ?? trayRef.current?.querySelector<HTMLElement>('button');
    el?.focus();
  }, [items]);

  const commit = (next: HomeWidget[], say: string, focus?: string) => {
    if (focus) focusCode.current = focus;
    setMsg(say);
    onCommit(next);
  };

  const move = (code: string, delta: number) => {
    const idx = visible.findIndex((i) => i.code === code);
    const to = idx + delta;
    if (to < 0 || to >= visible.length) return setMsg(`${widgetName(code)} já está ${delta < 0 ? 'no início' : 'no fim'}.`);
    commit(moveWidget(items, code, to), `${widgetName(code)} movido para a posição ${to + 1} de ${visible.length}.`, code);
  };

  const resizeBy = (code: string, dw: number, dh: number) => {
    const cur = sizeOf(visible.find((i) => i.code === code)!);
    const next = clampSize(code, cur.w + dw, cur.h + dh);
    if (next.w === cur.w && next.h === cur.h) {
      const m = minSize(code);
      return setMsg(`${widgetName(code)}: tamanho ${dw + dh < 0 ? `mínimo é ${m.w} por ${m.h}` : `máximo é ${HOME_WIDGET_MAX_SPAN}`}.`);
    }
    commit(resizeWidget(items, code, next.w, next.h), `${widgetName(code)}: ${next.w} por ${next.h}.`, code);
  };

  const hide = (code: string) => {
    const idx = visible.findIndex((i) => i.code === code);
    const neighbor = visible[idx + 1] ?? visible[idx - 1];
    commit(hideWidget(items, code), `${widgetName(code)} ocultado.`, neighbor?.code ?? code);
  };

  const onKey = (e: KeyboardEvent<HTMLElement>, code: string) => {
    if (e.target !== e.currentTarget) return;
    const k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    e.preventDefault();
    if (e.shiftKey) {
      if (!wide) return setMsg('Tamanhos só podem ser alterados em telas largas.');
      if (k === 'ArrowRight') resizeBy(code, 1, 0);
      else if (k === 'ArrowLeft') resizeBy(code, -1, 0);
      else if (k === 'ArrowDown') resizeBy(code, 0, 1);
      else resizeBy(code, 0, -1);
    } else move(code, k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1);
  };

  const startDrag = (e: ReactPointerEvent<HTMLElement>, code: string) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, .hw-resize')) return;
    // Toque rola a página: só arrasta pela alça.
    if (e.pointerType !== 'mouse' && !t.closest('.hw-grip')) return;
    e.preventDefault();
    let state = initialDragState(visible.map((i) => i.code));
    let cur = state.order;
    setDragging(code);
    setDragOrder(cur);
    /** O DOM já mostra a ordem `state.order` (React aplicou o `order` de cada widget)? */
    const reflowed = () =>
      state.order.every((c, i) => gridRef.current?.querySelector<HTMLElement>(`[data-hw="${c}"]`)?.style.order === String(i));
    const onMove = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-hw]');
      const over = el?.dataset.hw ? { code: el.dataset.hw, rect: el.getBoundingClientRect() } : null;
      // Histerese contra o ciclo de trocas entre widgets de tamanhos diferentes (ver lib/home-drag.ts).
      state = nextDragState(state, { dragged: code, over, x: ev.clientX, y: ev.clientY, reflowed: !state.settled && reflowed() });
      if (state.order !== cur) {
        cur = state.order;
        setDragOrder(cur);
      }
    };
    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onEsc);
      stopGesture.current = null;
    };
    const end = (cancel: boolean) => {
      detach();
      setDragging(null);
      setDragOrder(null);
      if (!cancel && cur.some((c, i) => c !== visible[i]!.code)) {
        const pos = cur.indexOf(code) + 1;
        commit(applyOrder(items, cur), `${widgetName(code)} movido para a posição ${pos} de ${cur.length}.`, code);
      }
    };
    const onUp = () => end(false);
    const onCancel = () => end(true);
    const onEsc = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      end(true);
      setMsg('Movimento cancelado.');
    };
    stopGesture.current?.();
    stopGesture.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onEsc);
  };

  const startResize = (e: ReactPointerEvent<HTMLElement>, code: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const shell = handle.closest<HTMLElement>('[data-hw]')!;
    const rect = shell.getBoundingClientRect();
    const cur = sizeOf(visible.find((i) => i.code === code)!);
    const gap = parseFloat(getComputedStyle(gridRef.current!).columnGap) || 16;
    const colStep = (rect.width + gap) / cur.w;
    const rowStep = (rect.height + gap) / cur.h;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let result = cur;
    handle.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      result = clampSize(code, cur.w + Math.round((ev.clientX - x0) / colStep), cur.h + Math.round((ev.clientY - y0) / rowStep));
      setLive({ code, ...result });
    };
    const end = (cancel: boolean) => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      handle.removeEventListener('lostpointercapture', onCancel);
      setLive(null);
      if (!cancel && (result.w !== cur.w || result.h !== cur.h)) commit(resizeWidget(items, code, result.w, result.h), `${widgetName(code)}: ${result.w} por ${result.h}.`);
    };
    const onUp = () => end(false);
    const onCancel = () => end(true);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    // Captura perdida sem pointerup (ex.: alt+tab no meio do gesto): cancela em vez de deixar listeners pendurados.
    handle.addEventListener('lostpointercapture', onCancel);
  };

  if (!editing && visible.length === 0) {
    return (
      <Empty
        icon={<LayoutGrid size={24} />}
        title="Início sem widgets"
        action={
          <button className="btn tinted sm" onClick={onEdit}>
            Editar Início
          </button>
        }
      >
        Todos os widgets estão ocultos. Escolha quais mostrar.
      </Empty>
    );
  }

  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">
        {msg}
      </p>
      {editing && hidden.length > 0 && (
        <div ref={trayRef} className="hw-tray">
          <span className="footnote secondary">Ocultos</span>
          {hidden.map((c) => (
            <button
              key={c}
              className="btn tinted sm"
              onClick={() => commit(showWidget(items, c), `${widgetName(c)} exibido.`, c)}
              aria-label={`Mostrar ${widgetName(c)}`}
            >
              <Eye size={14} /> {widgetName(c)}
            </button>
          ))}
        </div>
      )}
      <div ref={gridRef} className={`hgrid${editing ? ' editing' : ''}`} style={{ ['--hcols' as string]: cols }}>
        {visible.map((i, idx) => {
          const s = sizeOf(i);
          const m = minSize(i.code);
          const name = widgetName(i.code);
          return (
            <div
              key={i.code}
              data-hw={i.code}
              className={`hw${dragging === i.code ? ' dragging' : ''}${live?.code === i.code ? ' resizing' : ''}`}
              // --i: ordem de leitura para a entrada escalonada dos cartões (home.css).
              style={{ gridColumn: `span ${Math.min(s.w, cols)}`, gridRow: wide ? `span ${s.h}` : undefined, order: order(i.code, idx), ['--i' as string]: idx + 4 }}
            >
              <div className="hw-body" inert={editing || undefined}>
                {content[i.code]}
              </div>
              {editing && (
                <div
                  className="hw-chrome"
                  role="group"
                  tabIndex={0}
                  aria-label={`${name}, posição ${idx + 1} de ${visible.length}${wide ? `, ${s.w} por ${s.h}` : ''}. Setas movem${wide ? ', Shift e setas redimensionam' : ''}.`}
                  onKeyDown={(e) => onKey(e, i.code)}
                  onPointerDown={(e) => startDrag(e, i.code)}
                >
                  <span className="hw-grip" aria-hidden="true">
                    <GripVertical size={16} />
                  </span>
                  <span className="hw-title">
                    <strong>{name}</strong>
                    {wide && (
                      <span className="hw-size num" aria-hidden="true">
                        {s.w}×{s.h}
                      </span>
                    )}
                  </span>
                  <div className="hw-tools">
                    {wide && (
                      <>
                        <span className="hw-stepper" role="group" aria-label={`Largura de ${name}`}>
                          <button type="button" aria-label={`Reduzir largura de ${name}`} disabled={s.w <= m.w} onClick={() => resizeBy(i.code, -1, 0)}>
                            <Minus size={14} />
                          </button>
                          <ArrowLeftRight size={14} aria-hidden="true" />
                          <button type="button" aria-label={`Aumentar largura de ${name}`} disabled={s.w >= HOME_WIDGET_MAX_SPAN} onClick={() => resizeBy(i.code, 1, 0)}>
                            <Plus size={14} />
                          </button>
                        </span>
                        <span className="hw-stepper" role="group" aria-label={`Altura de ${name}`}>
                          <button type="button" aria-label={`Reduzir altura de ${name}`} disabled={s.h <= m.h} onClick={() => resizeBy(i.code, 0, -1)}>
                            <Minus size={14} />
                          </button>
                          <ArrowUpDown size={14} aria-hidden="true" />
                          <button type="button" aria-label={`Aumentar altura de ${name}`} disabled={s.h >= HOME_WIDGET_MAX_SPAN} onClick={() => resizeBy(i.code, 0, 1)}>
                            <Plus size={14} />
                          </button>
                        </span>
                      </>
                    )}
                    <button type="button" className="hw-hide" aria-label={`Ocultar ${name}`} title="Ocultar" onClick={() => hide(i.code)}>
                      <EyeOff size={14} />
                    </button>
                  </div>
                  {wide && <span className="hw-resize" aria-hidden="true" title="Arraste para redimensionar" onPointerDown={(e) => startResize(e, i.code)} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
