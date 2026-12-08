import { CalendarRange, CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import { useAction } from '../api/hooks';
import type { StudyPreview } from '../api/types';
import { brDate, plural, shortDate } from '../lib/format';
import { DayPicker, Sheet } from './ui';

/** "JavaScript | 30h" → { title, hours } ; "React | 8 sessões" → { title, sessions } */
function parseTopics(text: string) {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*(\d+[.)-]|[-*•])\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const [title, extra] = line.split('|').map((s) => s.trim());
      const hours = extra?.match(/(\d+(?:[.,]\d+)?)\s*h/i);
      const sessions = extra?.match(/(\d+)\s*sess/i);
      return {
        title: title!.slice(0, 200),
        ...(sessions ? { sessions: Number(sessions[1]) } : hours ? { hours: Number(hours[1]!.replace(',', '.')) } : {}),
      };
    });
}

/** Plano de estudos/rotina com foco por um período, com pré-visualização antes de gravar. */
export function StudyPlanSheet({ onClose, defaultStart }: { onClose: () => void; defaultStart: string }) {
  const [f, setF] = useState({
    title: '',
    startDate: defaultStart,
    value: '3',
    unit: 'months' as 'days' | 'weeks' | 'months',
    weekdays: [1, 2, 3, 4, 5],
    startTime: '19:00',
    endTime: '21:00',
    topics: '',
    reviewEvery: '5',
  });
  const [preview, setPreview] = useState<StudyPreview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setPreview(null);
  };

  const body = () => ({
    title: f.title.trim(),
    startDate: f.startDate,
    duration: { value: Number(f.value), unit: f.unit },
    weekdays: f.weekdays,
    startTime: f.startTime,
    endTime: f.endTime,
    topics: parseTopics(f.topics),
    ...(Number(f.reviewEvery) >= 2 ? { reviewEvery: Number(f.reviewEvery) } : {}),
  });

  async function runPreview() {
    setError('');
    if (!f.title.trim()) return setError('Dê um nome ao plano.');
    setLoading(true);
    try {
      setPreview(await api<StudyPreview>('/routine/plans/study/preview', { body: body() }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  const create = useAction(() => api('/routine/plans/study', { body: body() }), {
    success: 'Plano criado na sua agenda',
    onSuccess: onClose,
  });

  return (
    <Sheet
      wide
      title="Plano de estudos"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          {preview ? (
            <button className="btn primary" onClick={() => create.mutate(undefined)} disabled={create.isPending || preview.sessions.length === 0}>
              {create.isPending ? <span className="spinner" /> : `Criar ${plural(preview.sessions.length, 'sessão', 'sessões')}`}
            </button>
          ) : (
            <button className="btn primary" onClick={runPreview} disabled={loading}>
              {loading ? <span className="spinner" /> : 'Pré-visualizar'}
            </button>
          )}
        </>
      }
    >
      <div className="plan-grid">
        <div className="form">
          <label className="field">
            <span>Nome do plano</span>
            <input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Ex.: Estudar Programação" />
          </label>
          <div className="form-row">
            <label className="field">
              <span>Começa em</span>
              <input type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </label>
            <label className="field">
              <span>Duração</span>
              <div className="hstack">
                <input type="number" min={1} max={730} value={f.value} onChange={(e) => set('value', e.target.value)} style={{ width: 80 }} />
                <select value={f.unit} onChange={(e) => set('unit', e.target.value as typeof f.unit)}>
                  <option value="days">dias</option>
                  <option value="weeks">semanas</option>
                  <option value="months">meses</option>
                </select>
              </div>
            </label>
          </div>
          <div className="field">
            <span>Dias de estudo</span>
            <DayPicker value={f.weekdays} onChange={(v) => set('weekdays', v)} />
          </div>
          <div className="form-row">
            <label className="field">
              <span>Das</span>
              <input type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} />
            </label>
            <label className="field">
              <span>Até</span>
              <input type="time" value={f.endTime} onChange={(e) => set('endTime', e.target.value)} />
            </label>
            <label className="field">
              <span>Revisão a cada</span>
              <select value={f.reviewEvery} onChange={(e) => set('reviewEvery', e.target.value)}>
                <option value="0">sem revisão</option>
                <option value="3">3 sessões</option>
                <option value="4">4 sessões</option>
                <option value="5">5 sessões</option>
                <option value="7">7 sessões</option>
                <option value="10">10 sessões</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Roadmap (um tópico por linha, em ordem)</span>
            <textarea
              rows={7}
              value={f.topics}
              onChange={(e) => set('topics', e.target.value)}
              placeholder={'Lógica de programação\nJavaScript | 30h\nNode.js | 20h\nBanco de dados | 6 sessões'}
            />
            <span className="hint">Opcional: “| 30h” ou “| 6 sessões” define o peso. Sem tópicos, vira um bloco recorrente.</span>
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <aside className="plan-preview" aria-live="polite">
          {!preview ? (
            <div className="empty">
              <CalendarRange size={24} />
              <strong>Pré-visualização</strong>
              <p>Veja quantas sessões cabem, a data final e se algo choca com sua agenda antes de criar.</p>
            </div>
          ) : (
            <>
              <div className="pv-stats">
                <div>
                  <b className="num">{preview.sessions.length}</b>
                  <span>sessões</span>
                </div>
                <div>
                  <b className="num">{preview.totalHours}h</b>
                  <span>de estudo</span>
                </div>
                <div>
                  <b className="num">{brDate(preview.endDate).slice(0, 5)}</b>
                  <span>termina</span>
                </div>
              </div>
              {preview.conflicts.length > 0 && (
                <p className="pv-warn">
                  <CircleAlert size={16} /> {plural(preview.conflicts.length, 'conflito', 'conflitos')} com a agenda, ex.: {shortDate(preview.conflicts[0]!.date)} ({preview.conflicts[0]!.with.join(', ')})
                </p>
              )}
              {preview.warnings.map((w) => (
                <p key={w} className="pv-warn">
                  <CircleAlert size={16} /> {w}
                </p>
              ))}
              <ol className="pv-list">
                {preview.sessions.slice(0, 12).map((s, i) => (
                  <li key={i} className={s.type}>
                    <span className="num">{shortDate(s.date)}</span>
                    <span>{s.title}</span>
                  </li>
                ))}
                {preview.sessions.length > 12 && <li className="more">+ {preview.sessions.length - 12} sessões até {shortDate(preview.endDate)}</li>}
              </ol>
            </>
          )}
        </aside>
      </div>
    </Sheet>
  );
}
