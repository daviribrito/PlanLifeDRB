import { ArrowUp, Check, History, MessageSquarePlus, Sparkles, X, CircleX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { queryClient, useApi } from '../api/hooks';
import type { AiAction, AiChatResponse, AiConversation, AiSettings } from '../api/types';

interface Msg {
  role: 'user' | 'assistant';
  content: string;
  actions?: AiAction[];
  error?: boolean;
}

const TOOL_LABEL: Record<string, string> = {
  get_overview: 'Consultou seu resumo',
  list_agenda: 'Consultou a agenda',
  create_event: 'Criou evento',
  update_event: 'Alterou evento',
  delete_event: 'Excluiu evento',
  preview_study_plan: 'Simulou o plano',
  create_study_plan: 'Criou plano de estudos',
  list_plans: 'Consultou planos',
  delete_plan: 'Excluiu plano',
  list_habit_templates: 'Consultou modelos de hábito',
  list_habits: 'Consultou hábitos',
  create_habit: 'Criou hábito',
  checkin_habit: 'Marcou hábito',
  get_finance_summary: 'Consultou finanças',
  add_transaction: 'Lançou transação',
  create_goal: 'Criou meta',
  add_goal_contribution: 'Registrou aporte',
  set_budget: 'Definiu orçamento',
  simulate_savings: 'Simulou investimento',
};

const SUGGESTIONS = [
  'Quero estudar programação por 3 meses, seg a sex das 19h às 21h. Roadmap: lógica, JavaScript, Node.js, banco de dados',
  'Adicione o hábito de academia seg, qua e sex às 6h30',
  'Gastei R$ 45,90 no almoço hoje',
  'Quanto preciso guardar por mês para juntar R$ 20 mil em 2 anos?',
];

function summarize(a: AiAction): string {
  const r = a.result as Record<string, unknown> | null;
  if (!a.ok) return (r?.error as string) ?? 'falhou';
  if (a.tool === 'create_study_plan' && r) return `${r.sessions} sessões até ${String(r.endDate).split('-').reverse().join('/')}`;
  if (a.tool === 'preview_study_plan' && r) return `${r.sessions} sessões${Number(r.conflicts) ? ` · ${r.conflicts} conflito(s)` : ''}`;
  if (a.tool === 'create_event' && r) return `${r.title}${r.date ? ` · ${String(r.date).split('-').reverse().join('/')}` : ''}${r.startTime ? ` ${r.startTime}` : ''}`;
  if ((a.tool === 'create_habit' || a.tool === 'create_goal') && r) return String(r.name ?? '');
  if (a.tool === 'add_transaction' && r) return `${r.category} · R$ ${String(r.amount).replace('.', ',')}`;
  return '';
}

/** Botão flutuante com ícone de IA + painel de conversa (Ctrl/⌘ + K abre). */
export function AiAssistant() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const settings = useApi<AiSettings>(open ? '/ai/settings' : null);
  const history = useApi<AiConversation[]>(open && showHistory ? '/ai/conversations' : null);
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 120);
  }, [open]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, busy]);

  async function send(content = text) {
    const message = content.trim();
    if (!message || busy) return;
    setText('');
    setMsgs((m) => [...m, { role: 'user', content: message }]);
    setBusy(true);
    try {
      const r = await api<AiChatResponse>('/ai/chat', { body: { message, conversationId } });
      setConversationId(r.conversationId);
      setMsgs((m) => [...m, { role: 'assistant', content: r.reply, actions: r.actions.filter((a) => a.mutates || !a.ok) }]);
      if (r.changedData) queryClient.invalidateQueries();
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: errorMessage(e), error: true }]);
    } finally {
      setBusy(false);
    }
  }

  async function loadConversation(id: string) {
    const c = await api<{ id: string; messages: { role: 'user' | 'assistant'; content: string; actions: AiAction[] }[] }>(`/ai/conversations/${id}`);
    setConversationId(c.id);
    setMsgs(c.messages.map((m) => ({ role: m.role, content: m.content, actions: m.actions?.filter((a) => a.mutates || !a.ok) })));
    setShowHistory(false);
  }

  const notConfigured = settings.data && !settings.data.configured;

  return (
    <>
      <button className={`ai-orb${open ? ' open' : ''}`} onClick={() => setOpen(!open)} aria-label={open ? 'Fechar assistente' : 'Abrir assistente de IA (Ctrl+K)'} aria-expanded={open}>
        {open ? <X size={22} /> : <Sparkles size={22} />}
      </button>

      {open && (
        <aside className="ai-panel" role="dialog" aria-label="Assistente de IA">
          <header className="ai-head">
            <div>
              <h2>Assistente</h2>
              <span className="caption secondary">{settings.data?.provider ? `${settings.data.provider === 'gemini' ? 'Gemini' : 'OpenAI'} · ${settings.data.model}` : 'IA'}</span>
            </div>
            <div className="hstack">
              <button className={`icon-btn sm${showHistory ? ' on' : ''}`} onClick={() => setShowHistory(!showHistory)} aria-label="Conversas anteriores">
                <History size={16} />
              </button>
              <button
                className="icon-btn sm"
                onClick={() => {
                  setMsgs([]);
                  setConversationId(undefined);
                  setShowHistory(false);
                }}
                aria-label="Nova conversa"
              >
                <MessageSquarePlus size={16} />
              </button>
            </div>
          </header>

          {showHistory ? (
            <div className="ai-body">
              {(history.data ?? []).length === 0 ? (
                <p className="secondary callout">Nenhuma conversa ainda.</p>
              ) : (
                <ul className="ai-history">
                  {history.data!.map((c) => (
                    <li key={c.id}>
                      <button onClick={() => loadConversation(c.id)}>
                        <span className="title">{c.title}</span>
                        <span className="caption secondary">
                          {new Date(c.updatedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} · {c.messages} mensagens
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="ai-body" ref={scroller} aria-live="polite">
              {notConfigured ? (
                <div className="ai-empty">
                  <Sparkles size={24} />
                  <strong>Conecte uma IA</strong>
                  <p>Cole o token do Gemini (ou outro provedor) em Ajustes para o assistente começar a trabalhar.</p>
                  <Link className="btn primary sm" to="/config" onClick={() => setOpen(false)}>
                    Abrir Ajustes
                  </Link>
                  <Link className="footnote" to="/guide#assistente-de-ia" onClick={() => setOpen(false)}>
                    Como conectar e usar o assistente
                  </Link>
                </div>
              ) : msgs.length === 0 ? (
                <div className="ai-empty">
                  <Sparkles size={24} />
                  <strong>O que vamos organizar?</strong>
                  <p>Peça rotinas, planos de estudo por dias, semanas ou meses, hábitos, lançamentos e metas.</p>
                  <Link className="footnote" to="/guide#assistente-de-ia" onClick={() => setOpen(false)}>
                    Como usar o assistente
                  </Link>
                  <div className="ai-suggestions">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} onClick={() => send(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                msgs.map((m, i) => (
                  <div key={i} className={`bubble ${m.role}${m.error ? ' error' : ''}`}>
                    <p>{m.content}</p>
                    {m.actions && m.actions.length > 0 && (
                      <ul className="ai-actions">
                        {m.actions.map((a, j) => (
                          <li key={j} className={a.ok ? 'ok' : 'fail'}>
                            {a.ok ? <Check size={14} /> : <CircleX size={14} />}
                            <span>
                              <b>{TOOL_LABEL[a.tool] ?? a.tool}</b>
                              {summarize(a) && <span className="secondary"> · {summarize(a)}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))
              )}
              {busy && (
                <div className="bubble assistant typing" aria-label="Pensando">
                  <i />
                  <i />
                  <i />
                </div>
              )}
            </div>
          )}

          <form
            className="ai-input"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <textarea
              ref={input}
              value={text}
              rows={1}
              onChange={(e) => {
                setText(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Peça algo ao assistente…"
              aria-label="Mensagem para o assistente"
              disabled={!!notConfigured}
            />
            <button className="send" disabled={!text.trim() || busy || !!notConfigured} aria-label="Enviar">
              <ArrowUp size={18} />
            </button>
          </form>
          <p className="ai-hint">Enter envia · Shift+Enter quebra linha · cole o roadmap inteiro se quiser</p>
        </aside>
      )}
    </>
  );
}
