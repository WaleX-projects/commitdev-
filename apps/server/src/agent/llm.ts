import Anthropic from '@anthropic-ai/sdk'
import { getEnv } from '../env.ts'

export interface LlmToolDefinition {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export type LlmContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }

export interface LlmMessage {
  role: 'user' | 'assistant'
  content: string | LlmContentBlock[]
}

export interface LlmResponse {
  stopReason: string | null
  content: LlmContentBlock[]
}

export interface LlmClient {
  createMessage(params: {
    system: string
    messages: LlmMessage[]
    tools?: LlmToolDefinition[]
    maxTokens?: number
  }): Promise<LlmResponse>
}

export class AnthropicLlmClient implements LlmClient {
  private readonly client: Anthropic
  private readonly model: string

  constructor(apiKey = getEnv().ANTHROPIC_API_KEY, model = getEnv().AGENT_MODEL) {
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not configured')
    }
    this.client = new Anthropic({ apiKey })
    this.model = model
  }

  async createMessage(params: {
    system: string
    messages: LlmMessage[]
    tools?: LlmToolDefinition[]
    maxTokens?: number
  }): Promise<LlmResponse> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: params.maxTokens ?? 4096,
      system: params.system,
      tools: params.tools as Anthropic.Messages.Tool[] | undefined,
      messages: params.messages as Anthropic.Messages.MessageParam[],
    })

    const blocks: LlmContentBlock[] = []
    for (const block of response.content) {
      if (block.type === 'text') {
        blocks.push({ type: 'text', text: block.text })
      } else if (block.type === 'tool_use') {
        blocks.push({
          type: 'tool_use',
          id: block.id,
          name: block.name,
          input: (block.input ?? {}) as Record<string, unknown>,
        })
      }
    }

    return {
      stopReason: response.stop_reason,
      content: blocks,
    }
  }
}
