/**
 * Servidor MCP (Model Context Protocol) do PlanLifeDRB, transporte Streamable HTTP sem estado (ADR 0010).
 *
 * Expõe as mesmas ferramentas do assistente interno (modules/ai/tools.ts), então valem as mesmas
 * validações e regras de negócio. O Cofre de Senhas não existe aqui. As ferramentas aparecem conforme
 * os escopos da chave: sem `write` somem as que alteram dados; sem `finance` somem as de finanças.
 */
import type { FastifyInstance } from 'fastify';
import type { ApiKeyPrincipal, Scope } from '../../lib/api-keys.js';
import { AppError } from '../../lib/errors.js';
import type { Services } from '../../services.js';
import { type AiTool, buildTools, executeTool } from '../ai/tools.js';

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;

export const FINANCE_TOOLS = new Set([
  'get_finance_summary',
  'add_transaction',
  'create_goal',
  'add_goal_contribution',
  'set_budget',
  'simulate_savings',
]);

const INSTRUCTIONS = `PlanLifeDRB é o sistema pessoal de rotina, agenda, planos de estudo, hábitos e finanças do usuário.
- Comece com get_overview para saber a data, a hora e o fuso do usuário e o que já está na agenda.
- Nunca invente IDs: busque-os com as ferramentas de listagem.
- Para rotinas de estudo, use preview_study_plan e confira conflitos antes de create_study_plan.
- Datas em YYYY-MM-DD, horários HH:mm (24h), valores de finanças em reais.
- O Cofre de Senhas não é acessível por aqui.`;

type JsonRpcId = string | number | null;
interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: Record<string, unknown>;
}

const rpcError = (id: JsonRpcId, code: number, message: string) => ({ jsonrpc: '2.0' as const, id, error: { code, message } });
const rpcResult = (id: JsonRpcId, result: unknown) => ({ jsonrpc: '2.0' as const, id, result });

/** Escopos efetivos: chave usa os dela; sessão do navegador (JWT) pode tudo que o MCP oferece. */
export function effectiveScopes(key: ApiKeyPrincipal | null): Scope[] {
  return key ? key.scopes : ['read', 'write', 'finance'];
}

/** Ferramentas visíveis para estes escopos, já adaptadas (get_overview sem finanças se não houver escopo). */
export function toolsForScopes(services: Services, scopes: Scope[]): AiTool[] {
  const canWrite = scopes.includes('write');
  const canFinance = scopes.includes('finance');
  return buildTools(services)
    .filter((t) => (canWrite || !t.mutates) && (canFinance || !FINANCE_TOOLS.has(t.def.name)))
    .map((t) =>
      t.def.name === 'get_overview' && !canFinance
        ? {
            ...t,
            run: async (userId: string, args: Record<string, unknown>) => {
              const { finance: _f, ...rest } = (await t.run(userId, args)) as Record<string, unknown>;
              return rest;
            },
          }
        : t,
    );
}

function toolDescriptor(t: AiTool) {
  return {
    name: t.def.name,
    description: t.def.description,
    inputSchema: t.def.parameters,
    annotations: {
      readOnlyHint: !t.mutates,
      destructiveHint: t.mutates && t.def.name.startsWith('delete_'),
      openWorldHint: false,
    },
  };
}

async function handle(msg: JsonRpcRequest, ctx: { services: Services; userId: string; scopes: Scope[]; version: string }) {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return isNotification ? null : rpcError(id, -32600, 'Requisição JSON-RPC inválida');
  }
  if (isNotification) return null; // notifications/initialized, cancelled… nada a responder

  const params = msg.params ?? {};
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : SUPPORTED_PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'planlifedrb', title: 'PlanLifeDRB', version: ctx.version },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: toolsForScopes(ctx.services, ctx.scopes).map(toolDescriptor) });
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
      const tools = toolsForScopes(ctx.services, ctx.scopes);
      if (!tools.some((t) => t.def.name === name)) {
        const exists = buildTools(ctx.services).some((t) => t.def.name === name);
        return exists
          ? rpcResult(id, { content: [{ type: 'text', text: `A chave não tem permissão para ${name}.` }], isError: true })
          : rpcError(id, -32602, `Ferramenta desconhecida: ${name}`);
      }
      const r = await executeTool(tools, ctx.userId, name, args);
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(r.result ?? null) }], isError: !r.ok });
    }
    default:
      return rpcError(id, -32601, `Método não suportado: ${msg.method}`);
  }
}

/** Prefixo: /api/mcp. Autenticação e limite por usuário ficam no escopo que registra. */
export async function mcpRoutes(app: FastifyInstance, { services, version }: { services: Services; version: string }) {
  app.post('/', async (req, reply) => {
    const body = req.body as unknown;
    const batch = Array.isArray(body);
    const messages = (batch ? body : [body]) as JsonRpcRequest[];
    if (messages.length === 0 || messages.length > 20 || messages.some((m) => !m || typeof m !== 'object')) {
      return reply.code(400).send(rpcError(null, -32600, 'Requisição JSON-RPC inválida'));
    }
    const ctx = { services, userId: req.user.id, scopes: effectiveScopes(req.apiKey), version };
    const out = [];
    for (const m of messages) {
      const r = await handle(m, ctx);
      if (r) out.push(r);
    }
    if (out.length === 0) return reply.code(202).send();
    return reply.header('Content-Type', 'application/json').send(batch ? out : out[0]);
  });

  // Sem stream do servidor (SSE) e sem sessão: GET e DELETE não se aplicam a este servidor sem estado.
  const notAllowed = async (_req: unknown, reply: { header(k: string, v: string): unknown }) => {
    reply.header('Allow', 'POST');
    throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Use POST para falar com o MCP');
  };
  app.get('/', notAllowed);
  app.delete('/', notAllowed);
}
