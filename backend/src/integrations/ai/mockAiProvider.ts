import type { AiProvider, AiProviderGenerateRequest, AiProviderGenerateResponse } from "./types.js";

export type MockAiStep =
  | AiProviderGenerateResponse
  | Error
  | ((
      request: AiProviderGenerateRequest,
    ) => AiProviderGenerateResponse | Promise<AiProviderGenerateResponse>);

export class MockAiProvider implements AiProvider {
  public readonly name = "mock-gemini";
  public readonly recordedRequests: AiProviderGenerateRequest[] = [];
  private readonly steps: MockAiStep[] = [];
  private configured: boolean;

  constructor(options?: { configured?: boolean; steps?: MockAiStep[] }) {
    this.configured = options?.configured ?? true;
    if (options?.steps) {
      this.steps.push(...options.steps);
    }
  }

  public setConfigured(configured: boolean): void {
    this.configured = configured;
  }

  public enqueue(...steps: MockAiStep[]): void {
    this.steps.push(...steps);
  }

  public reset(steps: MockAiStep[] = []): void {
    this.recordedRequests.length = 0;
    this.steps.length = 0;
    this.steps.push(...steps);
  }

  public isConfigured(): boolean {
    return this.configured;
  }

  public async generateContent(
    request: AiProviderGenerateRequest,
  ): Promise<AiProviderGenerateResponse> {
    this.recordedRequests.push(request);

    if (!this.configured) {
      throw new Error("MockAiProvider is not configured.");
    }

    const next = this.steps.shift();
    if (!next) {
      throw new Error("MockAiProvider queue is empty.");
    }

    if (next instanceof Error) {
      throw next;
    }

    if (typeof next === "function") {
      return next(request);
    }

    return next;
  }
}
