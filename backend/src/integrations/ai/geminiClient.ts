import { GoogleGenAI } from "@google/genai";

interface CachedClient {
  apiKey: string;
  timeoutMs: number;
  client: GoogleGenAI;
}

let cachedClient: CachedClient | null = null;

/**
 * Returns a centralized GoogleGenAI client instance.
 * SDK-level retries are disabled (`attempts: 1`) so CareerPilot's AiService
 * controls bounded retries, backoff, and token/cost telemetry explicitly.
 */
export function getGeminiClient(apiKey: string, timeoutMs: number): GoogleGenAI {
  if (cachedClient && cachedClient.apiKey === apiKey && cachedClient.timeoutMs === timeoutMs) {
    return cachedClient.client;
  }

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: {
        attempts: 1,
      },
    },
  });

  cachedClient = { apiKey, timeoutMs, client };
  return client;
}

export function resetGeminiClientForTests(): void {
  cachedClient = null;
}
