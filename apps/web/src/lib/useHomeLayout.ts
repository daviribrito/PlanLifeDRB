import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { User } from '../api/types';
import { toast } from '../components/Toast';
import type { HomeWidget } from './home-layout';
import { defaultLayout, parseLayout, serializeLayout } from './home-widgets';

const SAVE_DELAY_MS = 500;
/** Mesma chave que `useApi('/auth/me')` usa no React Query. */
const ME_KEY = ['/auth/me', 'app'];

/**
 * Layout do Início: estado local (otimista) + salvamento na conta com debounce.
 * - `commit` aplica na hora e agenda o PATCH (500 ms; vários commits seguidos viram um PATCH).
 * - `reset` volta ao padrão (PATCH `homeLayout: null`).
 * - `flush` salva já (usado ao clicar em "Concluir" e ao sair da tela).
 * - Se o PATCH falhar: toast de erro e volta ao último layout confirmado pelo servidor.
 */
export function useHomeLayout(server: string | null | undefined) {
  const qc = useQueryClient();
  const [items, setItems] = useState<HomeWidget[]>(() => parseLayout(server));
  const itemsRef = useRef(items);
  // Último valor conhecido do servidor: confirmado pelo nosso PATCH OU recebido de fora (mesmo se
  // ignorado na tela por haver edição pendente). É a base do "nada mudou, não salva" e do rollback.
  const savedValue = useRef<string | null>(server ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  const wantDefault = useRef(false);
  const inflight = useRef(false);
  const alive = useRef(true);

  const apply = useCallback((next: HomeWidget[]) => {
    itemsRef.current = next;
    if (alive.current) setItems(next); // o PATCH do unmount pode falhar depois que a tela saiu
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (inflight.current || !dirty.current) return;
    dirty.current = false;
    const sent = itemsRef.current;
    const value = wantDefault.current ? null : serializeLayout(sent);
    wantDefault.current = false;
    if (value === savedValue.current) return;
    inflight.current = true;
    try {
      const user = await api<User>('/auth/me', { method: 'PATCH', body: { homeLayout: value } });
      savedValue.current = value;
      // Um GET /auth/me em voo (foco na janela, invalidateQueries de outra ação) pode ter sido
      // respondido pelo servidor ANTES do PATCH; se chegasse depois, sobrescreveria o cache com o
      // layout antigo e a tela "desfaria" a edição. Cancela antes de gravar o resultado.
      await qc.cancelQueries({ queryKey: ME_KEY });
      qc.setQueryData(ME_KEY, user);
    } catch (e) {
      toast(errorMessage(e), 'error');
      if (!dirty.current) apply(parseLayout(savedValue.current)); // rollback (se não houve edição mais nova)
    } finally {
      inflight.current = false;
      if (dirty.current) void flush();
    }
  }, [qc, apply]);

  const schedule = useCallback(() => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [flush]);

  const commit = useCallback(
    (next: HomeWidget[]) => {
      wantDefault.current = false;
      apply(next);
      schedule();
    },
    [apply, schedule],
  );

  const reset = useCallback(() => {
    apply(defaultLayout());
    wantDefault.current = true;
    schedule();
  }, [apply, schedule]);

  // Mudança vinda de fora (outra máquina, refetch ao focar a janela): adota se não há edição pendente.
  // Sempre registra o valor novo (senão, se a edição pendente voltasse ao valor antigo, o flush
  // acharia "nada mudou" e a tela ficaria diferente do servidor para sempre).
  useEffect(() => {
    const value = server ?? null;
    if (value === savedValue.current) return;
    savedValue.current = value;
    if (dirty.current || inflight.current) return; // a edição pendente vence (último a salvar)
    apply(parseLayout(value));
  }, [server, apply]);

  // Ao sair da tela, não perde a última edição. `alive` volta a true no remount do StrictMode.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void flush();
    };
  }, [flush]);

  return { items, commit, reset, flush };
}
