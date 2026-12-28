import { Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { EventDef, EventKind, Occurrence, Recurrence } from '../api/types';
import { brDate, shortDate, toMinutes, weekdayOf } from '../lib/format';
import { recurrenceSummary } from '../lib/routine-calc';
import { canQuiz } from '../lib/study-quiz';
import { useFlag } from '../lib/useAppInfo';
import { COLOR_CHOICES, KIND_LABEL, eventColor } from './icons';
import { StudyQuizSheet } from './StudyQuizSheet';
import { Check, DayPicker, Segmented, Sheet, Switch } from './ui';

export interface EventDraft {
  date?: string;
  startTime?: string;
  occurrence?: Occurrence;
}

type Repeat = 'none' | 'daily' | 'weekly' | 'monthly';
type Scope = 'this' | 'following' | 'all';

interface Form {
  title: string;
  kind: EventKind;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  repeat: Repeat;
  byWeekday: number[];
  until: string;
  important: boolean;
  reminderMinutes: string;
  color: string;
  description: string;
}

const plusHour = (t: string) => {
  const m = Math.min(toMinutes(t) + 60, 23 * 60 + 59);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Criar/ver/editar um evento. Em séries, pergunta o escopo como o Calendário. */
export function EventSheet({ draft, onClose }: { draft: EventDraft; onClose: () => void }) {
  const occ = draft.occurrence;
  const existing = useApi<EventDef>(occ ? `/routine/events/${occ.eventId}` : null);
  const def = existing.data;
  const [scope, setScope] = useState<Scope>('this');
  const [form, setForm] = useState<Form>(() => ({
    title: '',
    kind: 'event',
    date: draft.date ?? '',
    allDay: false,
    startTime: draft.startTime ?? '09:00',
    endTime: plusHour(draft.startTime ?? '09:00'),
    repeat: 'none',
    byWeekday: draft.date ? [weekdayOf(draft.date)] : [1],
    until: '',
    important: false,
    reminderMinutes: '15',
    color: '',
    description: '',
  }));
  const [error, setError] = useState('');
  // Sessão de estudo: perguntas da IA sobre o tema (só com o assistente ligado).
  const [quiz, setQuiz] = useState(false);
  const aiOn = useFlag('assistente_ia');

  useEffect(() => {
    if (!def || !occ) return;
    const r = def.recurrence;
    setForm({
      title: def.title,
      kind: def.kind,
      date: r ? occ.date : def.date,
      allDay: def.allDay,
      startTime: def.startTime ?? '09:00',
      endTime: def.endTime ?? plusHour(def.startTime ?? '09:00'),
      repeat: r ? r.freq : 'none',
      byWeekday: r?.byWeekday ?? [weekdayOf(def.date)],
      until: r?.until ?? '',
      important: def.important,
      reminderMinutes: def.reminderMinutes === null ? '' : String(def.reminderMinutes),
      color: def.color ?? '',
      description: def.description ?? '',
    });
  }, [def, occ]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const recurringExisting = !!def?.recurrence;

  function payload() {
    const recurrence: Recurrence | null =
      form.repeat === 'none'
        ? null
        : { freq: form.repeat, interval: 1, ...(form.repeat === 'weekly' ? { byWeekday: form.byWeekday } : {}), ...(form.until ? { until: form.until } : {}) };
    return {
      title: form.title.trim(),
      kind: form.kind,
      date: form.date,
      startTime: form.allDay ? null : form.startTime,
      endTime: form.allDay ? null : form.endTime,
      recurrence,
      important: form.important,
      reminderMinutes: form.reminderMinutes === '' ? null : Number(form.reminderMinutes),
      color: form.color || null,
      description: form.description.trim() || null,
    };
  }

  const save = useAction(
    async () => {
      const body = payload();
      if (!def) return api('/routine/events', { body });
      if (recurringExisting && scope !== 'all') {
        // ocorrência única/desta em diante: a data do formulário é a da ocorrência
        const { date, ...rest } = body;
        const patch = scope === 'this' ? { ...rest, recurrence: undefined, ...(date !== occ!.date ? { date } : {}) } : { ...rest, ...(date !== occ!.date ? { date } : {}) };
        return api(`/routine/events/${def.id}?scope=${scope}&occurrence=${occ!.date}`, { method: 'PATCH', body: patch });
      }
      const patch = recurringExisting ? { ...body, date: def.date } : body;
      return api(`/routine/events/${def.id}?scope=all`, { method: 'PATCH', body: patch });
    },
    { success: def ? 'Evento atualizado' : 'Evento criado', onSuccess: onClose, silentError: true },
  );

  const remove = useAction(
    () => api(`/routine/events/${def!.id}?scope=${recurringExisting ? scope : 'all'}${occ ? `&occurrence=${occ.date}` : ''}`, { method: 'DELETE' }),
    { success: 'Evento excluído', onSuccess: onClose },
  );

  const complete = useAction((on: boolean) => api(`/routine/events/${occ!.eventId}/occurrences/${occ!.date}/complete`, { method: on ? 'POST' : 'DELETE' }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Dê um título ao evento.');
    if (!form.allDay && toMinutes(form.endTime) <= toMinutes(form.startTime)) return setError('O fim precisa ser depois do início.');
    if (form.repeat === 'weekly' && form.byWeekday.length === 0) return setError('Escolha ao menos um dia da semana.');
    save.mutate(undefined, { onError: (err) => setError((err as Error).message) });
  }

  const color = form.color || eventColor({ color: null, kind: form.kind });

  if (quiz && occ) return <StudyQuizSheet occ={occ} onClose={onClose} onBack={() => setQuiz(false)} />;

  return (
    <Sheet
      title={def ? 'Evento' : 'Novo evento'}
      onClose={onClose}
      footer={
        <>
          {def && (
            <button type="button" className="btn destructive left" onClick={() => remove.mutate(undefined)} disabled={remove.isPending}>
              <Trash2 size={16} /> Excluir{recurringExisting ? (scope === 'this' ? ' esta' : scope === 'following' ? ' desta em diante' : ' série') : ''}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="event-form" className="btn primary" disabled={save.isPending || (!!occ && !def)}>
            {save.isPending ? <span className="spinner" /> : 'Salvar'}
          </button>
        </>
      }
    >
      {occ && (
        <div className="occ-banner" style={{ ['--ev' as string]: color }}>
          <Check on={occ.completed} color={color} label="Concluído" onChange={(v) => complete.mutate(v, { onSuccess: onClose })} />
          <div>
            <strong>{occ.completed ? 'Concluído' : 'Marcar como concluído'}</strong>
            <span className="footnote secondary">
              {shortDate(occ.date)}
              {occ.planId && ' · faz parte de um plano'}
              {occ.habitId && ' · ligado a um hábito'}
            </span>
          </div>
          {aiOn && canQuiz(occ) && (
            <button type="button" className="btn sm quiz-open" onClick={() => setQuiz(true)}>
              <Sparkles size={14} /> Perguntas da IA
            </button>
          )}
        </div>
      )}

      {occ && existing.isError && (
        <p className="form-error" role="alert">
          Não deu para carregar este evento. Feche e tente de novo.
        </p>
      )}
      {occ && !def && existing.isLoading && (
        <p className="footnote secondary" aria-live="polite">
          Carregando o evento…
        </p>
      )}
      <form id="event-form" className="form" onSubmit={submit} aria-busy={!!occ && !def}>
        <label className="field">
          <span>Título</span>
          <input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Ex.: Academia, Dentista, Estudar React" />
        </label>

        <div className="form-row">
          <label className="field">
            <span>Tipo</span>
            <select value={form.kind} onChange={(e) => set('kind', e.target.value as EventKind)}>
              {(Object.keys(KIND_LABEL) as EventKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{recurringExisting && scope !== 'all' ? 'Data desta ocorrência' : 'Data'}</span>
            <input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} required disabled={recurringExisting && scope === 'all'} />
          </label>
        </div>

        <div className="spread toggle-row">
          <span>Dia inteiro</span>
          <Switch checked={form.allDay} onChange={(v) => set('allDay', v)} label="Dia inteiro" />
        </div>
        {!form.allDay && (
          <div className="form-row">
            <label className="field">
              <span>Início</span>
              <input
                type="time"
                value={form.startTime}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => ({ ...f, startTime: v, endTime: toMinutes(f.endTime) <= toMinutes(v) ? plusHour(v) : f.endTime }));
                }}
              />
            </label>
            <label className="field">
              <span>Fim</span>
              <input type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} />
            </label>
          </div>
        )}

        {!(recurringExisting && scope === 'this') && (
          <div className="field">
            <span>Repetir</span>
            <Segmented<Repeat>
              label="Repetir"
              value={form.repeat}
              onChange={(v) => set('repeat', v)}
              options={[
                { value: 'none', label: 'Nunca' },
                { value: 'daily', label: 'Diário' },
                { value: 'weekly', label: 'Semanal' },
                { value: 'monthly', label: 'Mensal' },
              ]}
            />
            {form.repeat === 'weekly' && <DayPicker value={form.byWeekday} onChange={(v) => set('byWeekday', v)} />}
            <span className="rec-summary" aria-live="polite">
              <b>{recurrenceSummary({ repeat: form.repeat, byWeekday: form.byWeekday, until: form.until, date: form.date || draft.date || '2026-01-01' })}</b>
              {form.repeat !== 'none' && !form.allDay && form.startTime && ` · ${form.startTime}–${form.endTime}`}
            </span>
            {form.repeat !== 'none' && (
              <label className="field" style={{ marginTop: 6 }}>
                <span>Termina em (opcional)</span>
                <input type="date" value={form.until} min={form.date} onChange={(e) => set('until', e.target.value)} />
              </label>
            )}
          </div>
        )}

        <div className="form-row">
          <label className="field">
            <span>Lembrete</span>
            <select value={form.reminderMinutes} onChange={(e) => set('reminderMinutes', e.target.value)}>
              <option value="">Padrão (15 min)</option>
              <option value="0">Na hora</option>
              <option value="5">5 min antes</option>
              <option value="10">10 min antes</option>
              <option value="15">15 min antes</option>
              <option value="30">30 min antes</option>
              <option value="60">1 hora antes</option>
              <option value="1440">1 dia antes</option>
            </select>
          </label>
          <div className="field">
            <span>Cor</span>
            <div className="color-row" role="radiogroup" aria-label="Cor">
              <button type="button" role="radio" aria-checked={!form.color} className="swatch auto" onClick={() => set('color', '')} aria-label="Cor do tipo">
                A
              </button>
              {COLOR_CHOICES.slice(0, 8).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={form.color === c} className="swatch" style={{ background: c }} onClick={() => set('color', c)} aria-label={c} />
              ))}
            </div>
          </div>
        </div>

        <div className="spread toggle-row">
          <span>
            Importante <span className="footnote secondary">· avisa na véspera</span>
          </span>
          <Switch checked={form.important} onChange={(v) => set('important', v)} label="Importante" />
        </div>

        <label className="field">
          <span>Notas</span>
          <textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={3} />
        </label>

        {recurringExisting && (
          <div className="field scope-box">
            <span>Aplicar alterações em</span>
            <Segmented<Scope>
              label="Escopo"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'this', label: 'Só esta' },
                { value: 'following', label: 'Desta em diante' },
                { value: 'all', label: 'Todas' },
              ]}
            />
            <span className="hint">Ocorrência de {brDate(occ!.date)}.</span>
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}
