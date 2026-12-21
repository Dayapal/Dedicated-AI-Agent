import { ApiError } from "@google/genai";
import type { AiErrorCategory } from "@careerpilot/shared";
import { AiServiceError } from "./types.js";

export const SUPPORTED_GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
] as const;

export function isSupportedGeminiModel(model: string): boolean {
  const trimmed = model.trim();
  return (SUPPORTED_GEMINI_MODELS as readonly string[]).includes(trimmed);
}

export function sanitizeAiErrorMessage(rawMessage: string): string {
  return rawMessage
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .slice(0, 300);
}

export interface ClassifiedAiError {
  statusCode: number;
  category: AiErrorCategory;
  message: string;
  retryable: boolean;
}

export function classifyAiError(err: unknown): ClassifiedAiError {
  if (err instanceof AiServiceError) {
    return {
      statusCode: err.statusCode,
      category: err.category,
      message: sanitizeAiErrorMessage(err.message),
      retryable: err.retryable,
    };
  }

  if (
    err instanceof Error &&
    (err.name === "AbortError" || /timed?\s*out|abort/i.test(err.message))
  ) {
    return {
      statusCode: 504,
      category: "TIMEOUT",
      message: "AI request timed out before the provider responded.",
      retryable: true,
    };
  }

  const status = extractHttpStatus(err);
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (
    status === 401 ||
    /api_key_invalid|invalid api key|unauthenticated|permission_denied.*api key/i.test(rawMessage)
  ) {
    return {
      statusCode: 502,
      category: "INVALID_CREDENTIALS",
      message: "Gemini API credentials were rejected by the provider. Verify GEMINI_API_KEY.",
      retryable: false,
    };
  }

  if (status === 403) {
    if (/quota|billing/i.test(lower)) {
      return {
        statusCode: 429,
        category: "QUOTA_EXHAUSTED",
        message: "Gemini API quota or billing limit has been reached.",
        retryable: false,
      };
    }
    return {
      statusCode: 502,
      category: "INVALID_CREDENTIALS",
      message: "Gemini API access was denied for the configured credentials.",
      retryable: false,
    };
  }

  if (
    status === 404 ||
    /model.*not found|is not found for api version|unsupported model/i.test(lower)
  ) {
    return {
      statusCode: 400,
      category: "UNSUPPORTED_MODEL",
      message: `Configured Gemini model is unavailable or unsupported. Supported defaults: ${SUPPORTED_GEMINI_MODELS.join(", ")}.`,
      retryable: false,
    };
  }

  if (status === 429 || /resource_exhausted|too many requests|rate limit/i.test(lower)) {
    if (/quota|billing|exceeded your current quota|daily/i.test(lower)) {
      return {
        statusCode: 429,
        category: "QUOTA_EXHAUSTED",
        message: "Gemini API quota exhausted. Please check your Gemini plan or try later.",
        retryable: false,
      };
    }
    return {
      statusCode: 429,
      category: "RATE_LIMIT",
      message: "Gemini API rate limit reached. Please retry shortly.",
      retryable: true,
    };
  }

  if (
    /econnreset|enotfound|econnrefused|etimedout|eai_again|network|fetch failed|socket hang up/i.test(
      lower,
    )
  ) {
    return {
      statusCode: 503,
      category: "NETWORK_ERROR",
      message: "Network failure while contacting the AI provider.",
      retryable: true,
    };
  }

  if (status === 408 || status === 500 || status === 502 || status === 503 || status === 504) {
    return {
      statusCode: 503,
      category: "PROVIDER_ERROR",
      message: "Gemini AI service is temporarily unavailable. Please retry shortly.",
      retryable: true,
    };
  }

  if (status === 400) {
    return {
      statusCode: 400,
      category: "PROVIDER_ERROR",
      message: `AI provider rejected the request: ${sanitizeAiErrorMessage(rawMessage)}`,
      retryable: false,
    };
  }

  return {
    statusCode: 502,
    category: "PROVIDER_ERROR",
    message: "Unexpected failure while communicating with the AI provider.",
    retryable: false,
  };
}

function extractHttpStatus(err: unknown): number | undefined {
  if (err instanceof ApiError && typeof err.status === "number") {
    return err.status;
  }
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number") {
      return status;
    }
  }
  return undefined;
}
