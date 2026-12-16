import type { z, ZodType } from "zod";
import { AiServiceError, type AiProviderGenerateResponse } from "./types.js";

const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "LANGUAGE",
]);

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1] ? match[1].trim() : trimmed;
}

export function parseAndValidateStructuredResponse<T>(
  response: AiProviderGenerateResponse,
  schema: ZodType<T, z.ZodTypeDef, unknown>,
): T {
  const finishReason = response.finishReason?.toUpperCase() ?? null;

  if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
    throw new AiServiceError({
      statusCode: 422,
      category: "PROVIDER_ERROR",
      message: `AI response was halted by provider policy (${finishReason}).`,
      retryable: false,
    });
  }

  const rawText = response.text;
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    if (finishReason === "MAX_TOKENS") {
      throw new AiServiceError({
        statusCode: 502,
        category: "TRUNCATED_RESPONSE",
        message:
          "AI response exceeded the configured max output token limit before producing output.",
        retryable: false,
      });
    }
    throw new AiServiceError({
      statusCode: 502,
      category: "EMPTY_RESPONSE",
      message: "AI provider returned an empty response.",
      retryable: true,
    });
  }

  const normalized = stripMarkdownCodeFence(rawText);

  if (finishReason === "MAX_TOKENS") {
    throw new AiServiceError({
      statusCode: 502,
      category: "TRUNCATED_RESPONSE",
      message:
        "AI structured output was truncated at AI_MAX_OUTPUT_TOKENS. Increase AI_MAX_OUTPUT_TOKENS or simplify input.",
      retryable: false,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(normalized);
  } catch {
    const looksTruncated =
      finishReason !== "STOP" &&
      ((normalized.startsWith("{") && !normalized.endsWith("}")) ||
        (normalized.startsWith("[") && !normalized.endsWith("]")));

    throw new AiServiceError({
      statusCode: 502,
      category: looksTruncated ? "TRUNCATED_RESPONSE" : "MALFORMED_JSON",
      message: looksTruncated
        ? "AI response appears truncated and is not complete JSON."
        : "AI provider returned malformed JSON that could not be parsed.",
      retryable: false,
    });
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    const sanitizedIssues = validated.error.issues.slice(0, 8).map((issue) => ({
      path: issue.path.join(".") || "root",
      code: issue.code,
      message: issue.message,
    }));

    throw new AiServiceError({
      statusCode: 422,
      category: "SCHEMA_VALIDATION_FAILED",
      message: "AI structured response failed strict schema validation and was rejected.",
      retryable: false,
      details: sanitizedIssues,
    });
  }

  return validated.data;
}
