import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveState } from './notebook';
import { createAutosave } from './notebook-autosave';

type Draft = { title: string; body: string };

/** PATCH de mentira que só volta quando o teste manda (rede lenta). */
function slowServer() {
  const calls: { patch: Partial<Draft>; ok: (v: string) => void; fail: (e: Error) => void }[] = [];
  const send = vi.fn(
    (patch: Partial<Draft>) =>
      new Promise<string>((ok, fail) => {
        calls.push({ patch, ok, fail });
      }),
  );
  const at = (i: number) => {
    const c = calls[i];
    if (!c) throw new Error(`PATCH ${i + 1} não saiu`);
    return c;
  };
  return { calls, send, at };
}

const tick = () => vi.advanceTimersByTimeAsync(0);

describe('Caderno: salvamento automático com internet lenta (BUG-004)', () => {
  let states: SaveState[];
  const last = () => states[states.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    states = [];
  });
  afterEach(() => vi.useRealTimers());

  it('digitar com um salvamento em voo: não mostra "Salvo" até o texto mais novo voltar', async () => {
    const srv = slowServer();
    const saver = createAutosave<Draft, string>({ send: srv.send, onState: (s) => states.push(s) });

    saver.change({ body: 'Olá' });
    await vi.advanceTimersByTimeAsync(700); // pausa: sai o PATCH A
    expect(srv.calls).toHaveLength(1);

    saver.change({ body: 'Olá, mundo' });
    await vi.advanceTimersByTimeAsync(700); // nova pausa com A ainda em voo: B espera
    expect(srv.calls).toHaveLength(1);
    expect(saver.busy()).toBe(true);

    srv.at(0).ok('A');
    await tick();
    // A voltou, mas o texto mais novo ainda não foi gravado: nada de "Salvo" (o aviso de fechar a aba continua).
    expect(states).not.toContain('saved');
    expect(srv.calls).toHaveLength(2);
    expect(srv.at(1).patch).toEqual({ body: 'Olá, mundo' });
    expect(saver.busy()).toBe(true);

    srv.at(1).ok('B');
    await tick();
    expect(last()).toBe('saved');
    expect(saver.busy()).toBe(false);
  });

  it('os envios saem um por vez, na ordem: o texto mais novo é o último gravado', async () => {
    const srv = slowServer();
    const saver = createAutosave<Draft, string>({ send: srv.send, onState: (s) => states.push(s) });

    saver.change({ body: 'v1' }, true);
    saver.change({ body: 'v2' }, true);
    saver.change({ title: 'T', body: 'v3' }, true);
    await tick();
    expect(srv.calls).toHaveLength(1); // nunca dois PATCH em paralelo

    srv.at(0).ok('1');
    await tick();
    expect(srv.calls).toHaveLength(2);
    expect(srv.at(1).patch).toEqual({ title: 'T', body: 'v3' }); // as mudanças juntadas

    srv.at(1).ok('2');
    await tick();
    expect(srv.calls.map((c) => c.patch.body)).toEqual(['v1', 'v3']);
    expect(last()).toBe('saved');
  });

  it('se o envio seguinte falhar, mostra o erro, guarda o texto mais novo e tenta de novo', async () => {
    const srv = slowServer();
    const saver = createAutosave<Draft, string>({ send: srv.send, onState: (s) => states.push(s) });

    saver.change({ body: 'a' }, true);
    saver.change({ body: 'ab' }, true);
    srv.at(0).ok('A');
    await tick();
    srv.at(1).fail(new Error('rede'));
    await tick();
    expect(last()).toBe('error');
    expect(states).not.toContain('saved');
    expect(saver.busy()).toBe(true);

    await vi.advanceTimersByTimeAsync(4000);
    expect(srv.calls).toHaveLength(3);
    expect(srv.at(2).patch).toEqual({ body: 'ab' });
    srv.at(2).ok('C');
    await tick();
    expect(last()).toBe('saved');
  });

  it('falha com digitação no meio: o texto novo não é trocado pelo que falhou', async () => {
    const srv = slowServer();
    const saver = createAutosave<Draft, string>({ send: srv.send, onState: (s) => states.push(s) });

    saver.change({ body: 'velho', title: 'X' }, true);
    saver.change({ body: 'novo' });
    srv.at(0).fail(new Error('rede'));
    await tick();
    await vi.advanceTimersByTimeAsync(4000);
    expect(srv.at(1).patch).toEqual({ body: 'novo', title: 'X' });
  });

  it('ainda digitando quando o envio volta: espera a pausa e não manda no meio da palavra', async () => {
    const srv = slowServer();
    const saver = createAutosave<Draft, string>({ send: srv.send, onState: (s) => states.push(s) });

    saver.change({ body: 'a' }, true);
    saver.change({ body: 'ab' }); // pausa de 700 ms agendada
    srv.at(0).ok('A');
    await tick();
    expect(srv.calls).toHaveLength(1);
    expect(last()).toBe('pending');
    await vi.advanceTimersByTimeAsync(700);
    expect(srv.calls).toHaveLength(2);
  });

  it('caso normal: pausa de 700 ms, um envio e "Salvo"; descartar cancela o agendado', async () => {
    const srv = slowServer();
    const saved = vi.fn();
    const saver = createAutosave<Draft, string>({ send: srv.send, onState: (s) => states.push(s), onSaved: saved });

    saver.change({ body: 'x' });
    await vi.advanceTimersByTimeAsync(699);
    expect(srv.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    srv.at(0).ok('ok');
    await tick();
    expect(saved).toHaveBeenCalledWith('ok');
    expect(states).toEqual(['pending', 'saving', 'saved']);

    saver.change({ body: 'y' });
    saver.discard();
    await vi.advanceTimersByTimeAsync(5000);
    expect(srv.calls).toHaveLength(1);
    expect(saver.busy()).toBe(false);
    await saver.flush(); // nada pendente: não envia
    expect(srv.calls).toHaveLength(1);
  });
});
