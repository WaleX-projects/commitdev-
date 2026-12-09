import {
  BedrockRuntimeClient,
  type ContentBlock,
  ConverseCommand,
  type Message,
  type Tool,
} from '@aws-sdk/client-bedrock-runtime'
import type { DocumentType } from '@smithy/types'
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

function toBedrockMessages(messages: LlmMessage[]): Message[] {
  return messages.map((msg) => {
    if (typeof msg.content === 'string') {
      return {
        role: msg.role,
        content: [{ text: msg.content }],
      }
    }

    const blocks: ContentBlock[] = msg.content.map((block): ContentBlock => {
      if (block.type === 'text') {
        return { text: block.text }
      }
      if (block.type === 'tool_use') {
        return {
          toolUse: {
            toolUseId: block.id,
            name: block.name,
            input: block.input as DocumentType,
          },
        }
      }
      return {
        toolResult: {
          toolUseId: block.tool_use_id,
          content: [{ text: block.content }],
          status: block.is_error ? 'error' : 'success',
        },
      }
    })

    return {
      role: msg.role,
      content: blocks,
    }
  })
}

function toBedrockTools(tools?: LlmToolDefinition[]): Tool[] | undefined {
  if (!tools || tools.length === 0) return undefined
  return tools.map((tool) => ({
    toolSpec: {
      name: tool.name,
      description: tool.description,
      inputSchema: {
        json: tool.input_schema as DocumentType,
      },
    },
  }))
}

export class BedrockLlmClient implements LlmClient {
  private readonly client: BedrockRuntimeClient
  private readonly modelId: string

  constructor(
    modelId = getEnv().AGENT_MODEL || 'global.moonshotai.kimi-k3',
    region = process.env.AWS_REGION ?? 'us-east-1',
  ) {
    this.client = new BedrockRuntimeClient({ region })
    this.modelId = modelId
  }

  async createMessage(params: {
    system: string
    messages: LlmMessage[]
    tools?: LlmToolDefinition[]
    maxTokens?: number
  }): Promise<LlmResponse> {
    const bedrockTools = toBedrockTools(params.tools)

    const response = await this.client.send(
      new ConverseCommand({
        modelId: this.modelId,
        system: params.system ? [{ text: params.system }] : undefined,
        messages: toBedrockMessages(params.messages),
        inferenceConfig: {
          maxTokens: params.maxTokens ?? 4096,
        },
        ...(bedrockTools ? { toolConfig: { tools: bedrockTools } } : {}),
      }),
    )

    const outputBlocks = response.output?.message?.content ?? []
    const blocks: LlmContentBlock[] = []

    for (const block of outputBlocks) {
      if (typeof block.text === 'string') {
        blocks.push({ type: 'text', text: block.text })
      } else if (block.toolUse?.toolUseId && block.toolUse?.name) {
        blocks.push({
          type: 'tool_use',
          id: block.toolUse.toolUseId,
          name: block.toolUse.name,
          input: (block.toolUse.input ?? {}) as Record<string, unknown>,
        })
      }
    }

    return {
      stopReason: response.stopReason ?? null,
      content: blocks,
    }
  }
}
