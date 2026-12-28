import { type AiTool, executeTool } from './tools.js';
import type { ChatMessage, LLMProvider, ToolResult } from './providers/types.js';

export interface AgentAction {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  mutates: boolean;
  result: unknown;
}

export interface AgentResult {
  reply: string;
  actions: AgentAction[];
  steps: number;
  truncated: boolean;
}

/**
 * Laço de function calling: modelo responde → se pediu ferramentas, executamos e devolvemos os
 * resultados → repete até vir uma resposta em texto (ou atingir o limite de passos).
 */
export async function runAgent(opts: {
  provider: LLMProvider;
  system: string;
  history: ChatMessage[];
  userMessage: string;
  tools: AiTool[];
  userId: string;
  temperature: number;
  maxSteps?: number;
  /**
   * Tempo após o qual não se inicia outra chamada ao modelo. Com o limite de 25 s por chamada
   * (providers/http.ts), a resposta sai antes do maxDuration de 60 s da função na Vercel.
   */
  timeBudgetMs?: number;
}): Promise<AgentResult> {
  const maxSteps = opts.maxSteps ?? 10;
  const deadline = Date.now() + (opts.timeBudgetMs ?? 30_000);
  const messages: ChatMessage[] = [...opts.history, { role: 'user', content: opts.userMessage }];
  const actions: AgentAction[] = [];
  const defs = opts.tools.map((t) => t.def);

  for (let step = 1; step <= maxSteps; step++) {
    if (step > 1 && Date.now() >= deadline) {
      return {
        reply: 'Executei parte das ações, mas a resposta estava demorando demais. Confira o que foi feito abaixo e me peça para continuar.',
        actions,
        steps: step - 1,
        truncated: true,
      };
    }
    let res;
    try {
      res = await opts.provider.chat({ system: opts.system, messages, tools: defs, temperature: opts.temperature });
    } catch (err) {
      // Sem nenhuma ação feita, o erro sobe (o serviço pode tentar outra IA). Com ações já feitas,
      // repetir em outra IA duplicaria eventos: devolve o que foi feito e o motivo.
      if (actions.length === 0) throw err;
      return {
        reply: `Executei parte das ações, mas a IA parou de responder (${(err as Error).message}). Confira o que foi feito abaixo e me peça para continuar.`,
        actions,
        steps: step,
        truncated: true,
      };
    }
    if (res.toolCalls.length === 0) {
      return { reply: res.text || 'Pronto.', actions, steps: step, truncated: false };
    }
    messages.push({ role: 'assistant', content: res.text, toolCalls: res.toolCalls, providerData: res.providerData });
    const results: ToolResult[] = [];
    for (const call of res.toolCalls) {
      const r = await executeTool(opts.tools, opts.userId, call.name, call.args);
      actions.push({ tool: call.name, args: call.args, ok: r.ok, mutates: r.mutates, result: r.result });
      results.push({ callId: call.id, name: call.name, result: r.result });
    }
    messages.push({ role: 'tool', results });
  }
  return {
    reply: 'Executei várias ações, mas atingi o limite de passos desta conversa. Confira o que foi feito abaixo e me diga se devo continuar.',
    actions,
    steps: maxSteps,
    truncated: true,
  };
}
