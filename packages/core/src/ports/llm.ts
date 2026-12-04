export type Msg =
  | { role: 'user'; content: string; image?: { mime: string; data: Uint8Array } }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[]; providerState?: unknown }
  | { role: 'tool'; toolCallId: string; content: string };
export interface ToolSpec { name: string; description: string; parameters: JsonSchema }
export interface ToolCall { id: string; name: string; args: unknown }
export type JsonSchema = Record<string, unknown>;

export interface LlmRequest {
  model: string;
  system: string;
  messages: Msg[];
  tools?: ToolSpec[];
  output?: { jsonSchema: JsonSchema };
  reasoning: 'off' | 'low' | 'medium' | 'high';
  maxOutputTokens: number;
  temperature?: number;
  cacheKey?: string;
}
export interface LlmResponse {
  text: string;
  toolCalls: ToolCall[];
  finish: 'stop' | 'length' | 'tool' | 'safety' | 'error';
  usage: { input: number; cachedInput: number; output: number; reasoning: number };
  providerState?: unknown;
  raw: unknown;
}
export interface LlmProvider {
  readonly id: string;
  readonly supports: { tools: boolean; jsonSchema: 'native' | 'prompt'; images: boolean; explicitCache: boolean; reasoningControl: boolean };
  call(req: LlmRequest, signal: AbortSignal): Promise<LlmResponse>;
}
