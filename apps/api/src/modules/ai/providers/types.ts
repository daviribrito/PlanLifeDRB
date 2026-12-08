/** Tipos neutros de provedor: o agente conversa com qualquer LLM através desta interface. */

export interface JsonSchema {
  type: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  callId: string;
  name: string;
  result: unknown;
}

export type ChatMessage =
  | { role: 'user'; content: string }
  /** providerData guarda o conteúdo bruto do provedor (ex.: thoughtSignature do Gemini) para reenvio fiel */
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[]; providerData?: unknown }
  | { role: 'tool'; results: ToolResult[] };

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolDef[];
  temperature: number;
}

export interface ChatResponse {
  text: string;
  toolCalls: ToolCall[];
  providerData?: unknown;
}

export interface LLMProvider {
  readonly id: string;
  chat(req: ChatRequest): Promise<ChatResponse>;
}
