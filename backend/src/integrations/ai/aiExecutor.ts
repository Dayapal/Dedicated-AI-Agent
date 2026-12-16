import crypto from "node:crypto";
import type {
  Content,
  ContentListUnion,
  FunctionDeclaration,
  Part,
  SchemaUnion,
} from "@google/genai";
import { FunctionCallingConfigMode } from "@google/genai";
import type { z, ZodType } from "zod";
import type { AiExecutionMeta, AiStatusDto, AiTokenUsage } from "@careerpilot/shared";
import { env } from "../../config/env.js";
import { classifyAiError, isSupportedGeminiModel } from "./errorClassifier.js";
import { GeminiProvider } from "./geminiProvider.js";
import { parseAndValidateStructuredResponse } from "./structuredValidator.js";
import { recordAiExecution } from "./usageTracker.js";
import {
  AiServiceError,
  type AiProvider,
  type AiProviderGenerateRequest,
  type AiProviderGenerateResponse,
  type AiServiceExecutionResult,
} from "./types.js";

export interface AiRuntimeSettings {
  aiEnabled: boolean;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  maxOutputTokens: number;
  retryBaseDelayMs?: number;
}

export interface ExecuteStructuredOptions<T> {
  operationName: string;
  promptVersion: string;
  systemInstruction: string;
  contents: ContentListUnion;
  schema: ZodType<T, z.ZodTypeDef, unknown>;
  responseSchema?: SchemaUnion;
  responseJsonSchema?: unknown;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface ToolLoopCallHandlerResult {
  response: Record<string, unknown>;
}

export interface ExecuteWithToolsOptions {
  operationName: string;
  promptVersion: string;
  systemInstruction: string;
  contents: ContentListUnion;
  functionDeclarations: FunctionDeclaration[];
  allowedFunctionNames: string[];
  maxToolRounds?: number;
  temperature?: number;
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<ToolLoopCallHandlerResult>;
}

export interface ExecuteWithToolsResult {
  text: string;
  toolInvocations: Array<{
    name: string;
    args: Record<string, unknown>;
    response: Record<string, unknown>;
  }>;
  meta: AiExecutionMeta;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mergeTokenUsage(acc: AiTokenUsage | null, next: AiTokenUsage | null): AiTokenUsage | null {
  if (!acc) return next;
  if (!next) return acc;

  const addNullable = (a: number | null, b: number | null): number | null => {
    if (a === null && b === null) return null;
    return (a ?? 0) + (b ?? 0);
  };

  return {
    inputTokens: addNullable(acc.inputTokens, next.inputTokens),
    outputTokens: addNullable(acc.outputTokens, next.outputTokens),
    totalTokens: addNullable(acc.totalTokens, next.totalTokens),
  };
}

export class AiService {
  private provider: AiProvider;
  private getSettings: () => AiRuntimeSettings;

  constructor(options?: { provider?: AiProvider; getSettings?: () => AiRuntimeSettings }) {
    this.getSettings =
      options?.getSettings ??
      (() => ({
        aiEnabled: env.AI_ENABLED,
        model: env.GEMINI_MODEL,
        timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
        maxRetries: env.AI_MAX_RETRIES,
        maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
        retryBaseDelayMs: 400,
      }));

    this.provider =
      options?.provider ??
      new GeminiProvider(() => ({
        apiKey: env.GEMINI_API_KEY,
        timeoutMs: this.getSettings().timeoutMs,
      }));
  }

  public setProvider(provider: AiProvider): void {
    this.provider = provider;
  }

  public getStatus(): AiStatusDto {
    const settings = this.getSettings();
    const configured = this.provider.isConfigured();
    return {
      aiEnabled: settings.aiEnabled,
      configured,
      ready: settings.aiEnabled && configured,
      provider: this.provider.name,
      model: settings.model,
      timeoutMs: settings.timeoutMs,
      maxRetries: settings.maxRetries,
      maxOutputTokens: settings.maxOutputTokens,
      externalDisclosure:
        "When you trigger AI parsing, CareerPilot AI sends only the locally extracted resume text to Google Gemini via the backend. API credentials, cookies, and raw files are never shared, and all AI proposals require manual human review.",
    };
  }

  private assertReady(): AiRuntimeSettings {
    const settings = this.getSettings();

    if (!settings.aiEnabled) {
      throw new AiServiceError({
        statusCode: 503,
        category: "AI_DISABLED",
        message: "AI integration is disabled via AI_ENABLED=false. Use local parsing or enable AI.",
        retryable: false,
      });
    }

    if (!this.provider.isConfigured()) {
      throw new AiServiceError({
        statusCode: 503,
        category: "MISSING_API_KEY",
        message:
          "GEMINI_API_KEY is not configured on the backend. Add it to backend/.env or use the local deterministic parser.",
        retryable: false,
      });
    }

    if (this.provider.name === "gemini" && !isSupportedGeminiModel(settings.model)) {
      throw new AiServiceError({
        statusCode: 400,
        category: "UNSUPPORTED_MODEL",
        message: `Configured model "${settings.model}" is not in the supported Gemini model list.`,
        retryable: false,
      });
    }

    return settings;
  }

  private async runAttemptWithTimeout(
    request: Omit<AiProviderGenerateRequest, "abortSignal">,
    timeoutMs: number,
  ): Promise<AiProviderGenerateResponse> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new AiServiceError({
              statusCode: 504,
              category: "TIMEOUT",
              message: `AI request exceeded timeout of ${timeoutMs}ms.`,
              retryable: true,
            }),
          );
        }, timeoutMs);
      });

      return await Promise.race([
        this.provider.generateContent({ ...request, abortSignal: controller.signal }),
        timeoutPromise,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async invokeWithRetry(
    request: Omit<AiProviderGenerateRequest, "abortSignal">,
    settings: AiRuntimeSettings,
  ): Promise<{ response: AiProviderGenerateResponse; retryCount: number }> {
    let retryCount = 0;
    const baseDelay = settings.retryBaseDelayMs ?? 400;

    while (true) {
      try {
        const response = await this.runAttemptWithTimeout(request, settings.timeoutMs);
        return { response, retryCount };
      } catch (err) {
        const classified = classifyAiError(err);
        if (!classified.retryable || retryCount >= settings.maxRetries) {
          throw new AiServiceError({
            statusCode: classified.statusCode,
            category: classified.category,
            message: classified.message,
            retryable: classified.retryable,
            retryCount,
          });
        }

        retryCount += 1;
        const backoffMs = Math.round(baseDelay * Math.pow(2, retryCount - 1));
        if (backoffMs > 0) {
          await sleep(backoffMs);
        }
      }
    }
  }

  public async executeStructured<T>(
    options: ExecuteStructuredOptions<T>,
  ): Promise<AiServiceExecutionResult<T>> {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    const settings = this.getSettings();
    let retryCount = 0;
    let usage: AiTokenUsage | null = null;

    try {
      const readySettings = this.assertReady();

      const request: Omit<AiProviderGenerateRequest, "abortSignal"> = {
        model: readySettings.model,
        systemInstruction: options.systemInstruction,
        contents: options.contents,
        maxOutputTokens: options.maxOutputTokens ?? readySettings.maxOutputTokens,
        temperature: options.temperature ?? 0.1,
        responseMimeType: "application/json",
        responseSchema: options.responseSchema,
        responseJsonSchema: options.responseJsonSchema,
      };

      const result = await this.invokeWithRetry(request, readySettings);
      retryCount = result.retryCount;
      usage = result.response.usage;

      const parsed = parseAndValidateStructuredResponse(result.response, options.schema);

      const meta: AiExecutionMeta = {
        requestId,
        operationName: options.operationName,
        provider: this.provider.name,
        model: readySettings.model,
        usage,
        durationMs: Date.now() - startedAt,
        status: "success",
        retryCount,
        sanitizedErrorCategory: null,
        timestamp: new Date().toISOString(),
        promptVersion: options.promptVersion,
      };

      await recordAiExecution(meta);
      return { data: parsed, meta };
    } catch (err) {
      const classified = classifyAiError(err);
      const effectiveRetryCount = err instanceof AiServiceError ? err.retryCount : retryCount;
      const meta: AiExecutionMeta = {
        requestId,
        operationName: options.operationName,
        provider: this.provider.name,
        model: settings.model,
        usage,
        durationMs: Date.now() - startedAt,
        status: "failed",
        retryCount: effectiveRetryCount,
        sanitizedErrorCategory: classified.category,
        timestamp: new Date().toISOString(),
        promptVersion: options.promptVersion,
      };

      await recordAiExecution(meta);

      if (err instanceof AiServiceError) {
        throw err;
      }

      throw new AiServiceError({
        statusCode: classified.statusCode,
        category: classified.category,
        message: classified.message,
        retryable: classified.retryable,
        retryCount: effectiveRetryCount,
      });
    }
  }

  public async executeWithTools(options: ExecuteWithToolsOptions): Promise<ExecuteWithToolsResult> {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    const settings = this.getSettings();
    const maxRounds = Math.min(Math.max(options.maxToolRounds ?? 4, 1), 6);
    let totalRetries = 0;
    let totalUsage: AiTokenUsage | null = null;
    const toolInvocations: ExecuteWithToolsResult["toolInvocations"] = [];

    try {
      const readySettings = this.assertReady();
      const conversation: Content[] =
        typeof options.contents === "string"
          ? [{ role: "user", parts: [{ text: options.contents }] }]
          : Array.isArray(options.contents)
            ? (options.contents as Content[])
            : [options.contents as Content];

      for (let round = 0; round < maxRounds; round++) {
        const result = await this.invokeWithRetry(
          {
            model: readySettings.model,
            systemInstruction: options.systemInstruction,
            contents: conversation,
            maxOutputTokens: readySettings.maxOutputTokens,
            temperature: options.temperature ?? 0.2,
            tools: [{ functionDeclarations: options.functionDeclarations }],
            toolConfig: {
              functionCallingConfig: {
                mode: FunctionCallingConfigMode.AUTO,
                allowedFunctionNames: options.allowedFunctionNames,
              },
            },
          },
          readySettings,
        );

        totalRetries += result.retryCount;
        totalUsage = mergeTokenUsage(totalUsage, result.response.usage);

        const calls = result.response.functionCalls;
        if (calls.length === 0) {
          const text = result.response.text ?? "";
          if (!text.trim()) {
            throw new AiServiceError({
              statusCode: 502,
              category: "EMPTY_RESPONSE",
              message: "AI tool assistant returned an empty final response.",
              retryable: false,
            });
          }

          const meta: AiExecutionMeta = {
            requestId,
            operationName: options.operationName,
            provider: this.provider.name,
            model: readySettings.model,
            usage: totalUsage,
            durationMs: Date.now() - startedAt,
            status: "success",
            retryCount: totalRetries,
            sanitizedErrorCategory: null,
            timestamp: new Date().toISOString(),
            promptVersion: options.promptVersion,
          };

          await recordAiExecution(meta);
          return { text, toolInvocations, meta };
        }

        const modelParts: Part[] = calls.map((call) => ({
          functionCall: {
            id: call.id,
            name: call.name,
            args: call.args,
          },
        }));
        conversation.push({ role: "model", parts: modelParts });

        const responseParts: Part[] = [];
        for (const call of calls) {
          const toolResult = await options.onToolCall(call.name, call.args);
          toolInvocations.push({
            name: call.name,
            args: call.args,
            response: toolResult.response,
          });
          responseParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: toolResult.response,
            },
          });
        }
        conversation.push({ role: "user", parts: responseParts });
      }

      throw new AiServiceError({
        statusCode: 502,
        category: "PROVIDER_ERROR",
        message: `AI tool loop exceeded maximum allowed rounds (${maxRounds}).`,
        retryable: false,
      });
    } catch (err) {
      const classified = classifyAiError(err);
      const meta: AiExecutionMeta = {
        requestId,
        operationName: options.operationName,
        provider: this.provider.name,
        model: settings.model,
        usage: totalUsage,
        durationMs: Date.now() - startedAt,
        status: "failed",
        retryCount: totalRetries,
        sanitizedErrorCategory: classified.category,
        timestamp: new Date().toISOString(),
        promptVersion: options.promptVersion,
      };
      await recordAiExecution(meta);

      if (err instanceof AiServiceError) {
        throw err;
      }

      throw new AiServiceError({
        statusCode: classified.statusCode,
        category: classified.category,
        message: classified.message,
        retryable: classified.retryable,
        retryCount: totalRetries,
      });
    }
  }
}

export const aiService = new AiService();
