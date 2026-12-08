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
}): Promise<AgentResult> {
  const maxSteps = opts.maxSteps ?? 10;
  const messages: ChatMessage[] = [...opts.history, { role: 'user', content: opts.userMessage }];
  const actions: AgentAction[] = [];
  const defs = opts.tools.map((t) => t.def);

  for (let step = 1; step <= maxSteps; step++) {
    const res = await opts.provider.chat({ system: opts.system, messages, tools: defs, temperature: opts.temperature });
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
