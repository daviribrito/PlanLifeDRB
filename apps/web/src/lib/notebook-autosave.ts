import type { SaveState } from './notebook';

export interface AutosaveOptions<P extends object, R> {
  /** Envia as mudanças juntadas (PATCH). */
  send: (patch: Partial<P>) => Promise<R>;
  /** Estado mostrado na tela ("Salvo", "Salvando…", erro). */
  onState: (s: SaveState) => void;
  /** Chamado a cada envio que deu certo, com a resposta do servidor. */
  onSaved?: (result: R) => void;
  /** Pausa na digitação antes de salvar (ms). */
  delay?: number;
  /** Espera antes de tentar de novo depois de uma falha (ms). */
  retryDelay?: number;
}

export interface Autosave<P extends object> {
  /** Junta a mudança às pendentes; salva depois da pausa, ou na hora com `now`. */
  change: (patch: Partial<P>, now?: boolean) => void;
  /** Salva o que está pendente agora (se já houver um envio em voo, o pendente vai logo depois dele). */
  flush: () => Promise<void>;
  /** Tira as mudanças pendentes e cancela o que estava agendado (ex.: página excluída). */
  discard: () => void;
  /** Há algo ainda não confirmado pelo servidor (pendente ou em voo). */
  busy: () => boolean;
}

/**
 * Salvamento automático do Caderno (BUG-004 do QA). Um envio por vez: o que for digitado enquanto um
 * PATCH está em voo espera ele voltar e sai em seguida, então os envios chegam na ordem em que foram
 * feitos e o texto mais novo é sempre o último gravado. "Salvo" só aparece quando não há nada pendente
 * nem em voo, e é isso que mantém o aviso de fechar a aba ligado até o texto mais novo estar gravado.
 */
export function createAutosave<P extends object, R>(opts: AutosaveOptions<P, R>): Autosave<P> {
  const delay = opts.delay ?? 700;
  const retryDelay = opts.retryDelay ?? 4000;
  let pending: Partial<P> = {};
  let inflight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const hasPending = () => Object.keys(pending).length > 0;
  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    clearTimer();
    timer = setTimeout(() => void flush(), ms);
  };

  async function flush(): Promise<void> {
    clearTimer();
    // Em voo: o que está pendente sai quando esse envio voltar (ver o fim desta função).
    if (inflight || !hasPending()) return;
    const patch = pending;
    pending = {};
    inflight = true;
    opts.onState('saving');
    let failed = false;
    try {
      const result = await opts.send(patch);
      opts.onSaved?.(result);
    } catch {
      // Devolve o que não foi salvo, sem passar por cima do que foi digitado depois.
      pending = { ...patch, ...pending };
      failed = true;
    } finally {
      inflight = false;
    }
    if (failed) {
      opts.onState('error');
      schedule(retryDelay);
    } else if (!hasPending()) {
      opts.onState('saved');
    } else if (timer) {
      // Ainda digitando: a pausa agendada manda o resto.
      opts.onState('pending');
    } else {
      await flush();
    }
  }

  return {
    change(patch, now = false) {
      pending = { ...pending, ...patch };
      opts.onState('pending');
      if (now) void flush();
      else schedule(delay);
    },
    flush,
    discard() {
      clearTimer();
      pending = {};
    },
    busy: () => inflight || hasPending(),
  };
}
