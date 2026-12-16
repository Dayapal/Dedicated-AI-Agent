import { getGeminiClient } from "./geminiClient.js";
import {
  AiServiceError,
  type AiProvider,
  type AiProviderGenerateRequest,
  type AiProviderGenerateResponse,
} from "./types.js";

export interface GeminiProviderConfig {
  apiKey?: string;
  timeoutMs: number;
}

export class GeminiProvider implements AiProvider {
  public readonly name = "gemini";
  private readonly getConfig: () => GeminiProviderConfig;

  constructor(getConfig: () => GeminiProviderConfig) {
    this.getConfig = getConfig;
  }

  public isConfigured(): boolean {
    const apiKey = this.getConfig().apiKey;
    return typeof apiKey === "string" && apiKey.trim().length > 0;
  }

  public async generateContent(
    request: AiProviderGenerateRequest,
  ): Promise<AiProviderGenerateResponse> {
    const { apiKey, timeoutMs } = this.getConfig();
    if (!apiKey || apiKey.trim().length === 0) {
      throw new AiServiceError({
        statusCode: 503,
        category: "MISSING_API_KEY",
        message: "GEMINI_API_KEY is not configured on the backend.",
        retryable: false,
      });
    }

    const client = getGeminiClient(apiKey.trim(), timeoutMs);
    const response = await client.models.generateContent({
      model: request.model,
      contents: request.contents,
      config: {
        systemInstruction: request.systemInstruction,
        maxOutputTokens: request.maxOutputTokens,
        temperature: request.temperature,
        responseMimeType: request.responseMimeType,
        responseSchema: request.responseSchema,
        responseJsonSchema: request.responseJsonSchema,
        tools: request.tools,
        toolConfig: request.toolConfig,
        abortSignal: request.abortSignal,
      },
    });

    const firstCandidate = response.candidates?.[0];
    const finishReason = firstCandidate?.finishReason ? String(firstCandidate.finishReason) : null;

    const functionCalls = (response.functionCalls ?? [])
      .filter((fc): fc is typeof fc & { name: string } => typeof fc.name === "string")
      .map((fc) => ({
        id: fc.id,
        name: fc.name,
        args: (fc.args && typeof fc.args === "object" ? fc.args : {}) as Record<string, unknown>,
      }));

    let text: string | null = null;
    try {
      text = response.text ?? null;
    } catch {
      text = null;
    }

    const usageMeta = response.usageMetadata;
    const usage = usageMeta
      ? {
          inputTokens:
            typeof usageMeta.promptTokenCount === "number" ? usageMeta.promptTokenCount : null,
          outputTokens:
            typeof usageMeta.candidatesTokenCount === "number"
              ? usageMeta.candidatesTokenCount
              : null,
          totalTokens:
            typeof usageMeta.totalTokenCount === "number" ? usageMeta.totalTokenCount : null,
        }
      : null;

    return {
      text,
      finishReason,
      functionCalls,
      usage,
      modelVersion: response.modelVersion,
    };
  }
}
