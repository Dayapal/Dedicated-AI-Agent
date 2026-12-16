import type {
  ContentListUnion,
  FunctionCallingConfigMode,
  FunctionDeclaration,
  SchemaUnion,
  ToolConfig,
} from "@google/genai";
import type { AiErrorCategory, AiExecutionMeta, AiTokenUsage } from "@careerpilot/shared";
import { AppError } from "../../utils/AppError.js";

export interface AiFunctionCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AiProviderGenerateRequest {
  model: string;
  systemInstruction: string;
  contents: ContentListUnion;
  maxOutputTokens: number;
  temperature?: number;
  responseMimeType?: string;
  responseSchema?: SchemaUnion;
  responseJsonSchema?: unknown;
  tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
  toolConfig?: ToolConfig;
  abortSignal?: AbortSignal;
}

export interface AiProviderGenerateResponse {
  text: string | null;
  finishReason: string | null;
  functionCalls: AiFunctionCall[];
  usage: AiTokenUsage | null;
  modelVersion?: string;
}

export interface AiProvider {
  readonly name: string;
  isConfigured(): boolean;
  generateContent(request: AiProviderGenerateRequest): Promise<AiProviderGenerateResponse>;
}

export class AiServiceError extends AppError {
  public readonly category: AiErrorCategory;
  public readonly retryable: boolean;
  public readonly retryCount: number;

  constructor(options: {
    statusCode: number;
    category: AiErrorCategory;
    message: string;
    retryable: boolean;
    retryCount?: number;
    details?: unknown[];
  }) {
    super(options.statusCode, options.category, options.message, options.details ?? []);
    this.name = "AiServiceError";
    this.category = options.category;
    this.retryable = options.retryable;
    this.retryCount = options.retryCount ?? 0;
  }
}

export interface AiServiceExecutionResult<T> {
  data: T;
  meta: AiExecutionMeta;
}

export type ToolCallingMode = FunctionCallingConfigMode;
