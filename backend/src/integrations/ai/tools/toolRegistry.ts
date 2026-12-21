import type { FunctionDeclaration } from "@google/genai";
import type { z, ZodType } from "zod";
import type { AiToolDescriptorDto, PreferencesInput } from "@careerpilot/shared";
import { logger } from "../../../utils/logger.js";
import { AppError } from "../../../utils/AppError.js";

export type PermissionKey = keyof PreferencesInput["permissions"];

export type ToolErrorHandlingStrategy = "fail_closed" | "return_structured_error";

export interface ToolAuditMetadata {
  readOnly: boolean;
  category: string;
  targetPhase: number;
  status: "active" | "planned";
}

export interface ToolExecutionContext {
  userId: string;
  permissions: PreferencesInput["permissions"];
  requestId: string;
}

export interface AiToolDefinition<
  TInput extends ZodType = ZodType,
  TOutput extends ZodType = ZodType,
> {
  name: string;
  description: string;
  inputSchema: TInput;
  outputSchema: TOutput;
  parametersJsonSchema: Record<string, unknown>;
  permissionRequirement: PermissionKey;
  errorHandlingStrategy: ToolErrorHandlingStrategy;
  auditMetadata: ToolAuditMetadata;
  execute: (args: z.infer<TInput>, context: ToolExecutionContext) => Promise<z.infer<TOutput>>;
}

export class AiToolRegistry {
  private readonly tools = new Map<string, AiToolDefinition>();

  public register<TInput extends ZodType, TOutput extends ZodType>(
    tool: AiToolDefinition<TInput, TOutput>,
  ): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Duplicate AI tool registration attempted for "${tool.name}".`);
    }
    this.tools.set(tool.name, tool as unknown as AiToolDefinition);
  }

  public get(name: string): AiToolDefinition | undefined {
    return this.tools.get(name);
  }

  public listDescriptors(): AiToolDescriptorDto[] {
    return Array.from(this.tools.values()).map((tool) => ({
      name: tool.name,
      description: tool.description,
      permissionRequirement: tool.permissionRequirement,
      status: tool.auditMetadata.status,
      targetPhase: tool.auditMetadata.targetPhase,
      readOnly: tool.auditMetadata.readOnly,
      auditCategory: tool.auditMetadata.category,
    }));
  }

  public toGeminiFunctionDeclarations(allowedNames?: string[]): FunctionDeclaration[] {
    const activeTools = Array.from(this.tools.values()).filter((tool) => {
      if (tool.auditMetadata.status !== "active") return false;
      if (allowedNames && !allowedNames.includes(tool.name)) return false;
      return true;
    });

    return activeTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema: tool.parametersJsonSchema,
    }));
  }

  public async executeToolCall(
    name: string,
    rawArgs: unknown,
    context: ToolExecutionContext,
  ): Promise<Record<string, unknown>> {
    const startedAt = Date.now();
    const tool = this.tools.get(name);

    if (!tool) {
      logger.warn("Blocked unknown AI tool call", {
        requestId: context.requestId,
        toolName: name,
      });
      throw new AppError(403, "UNKNOWN_AI_TOOL", `Tool "${name}" is not registered.`);
    }

    if (tool.auditMetadata.status !== "active") {
      logger.warn("Blocked planned future-phase AI tool call", {
        requestId: context.requestId,
        toolName: name,
        targetPhase: tool.auditMetadata.targetPhase,
      });
      throw new AppError(
        403,
        "TOOL_NOT_ACTIVE",
        `Tool "${name}" is planned for Phase ${tool.auditMetadata.targetPhase} and is not active.`,
      );
    }

    if (!context.permissions[tool.permissionRequirement]) {
      logger.warn("Blocked unauthorized AI tool call", {
        requestId: context.requestId,
        toolName: name,
        permissionRequirement: tool.permissionRequirement,
      });
      throw new AppError(
        403,
        "TOOL_PERMISSION_DENIED",
        `Permission "${tool.permissionRequirement}" is required to invoke tool "${name}".`,
      );
    }

    const parsedInput = tool.inputSchema.safeParse(rawArgs ?? {});
    if (!parsedInput.success) {
      logger.warn("Rejected invalid AI tool arguments", {
        requestId: context.requestId,
        toolName: name,
        issueCount: parsedInput.error.issues.length,
      });
      throw new AppError(
        400,
        "INVALID_TOOL_ARGUMENTS",
        `Invalid arguments provided for tool "${name}".`,
        parsedInput.error.issues,
      );
    }

    try {
      const rawOutput = await tool.execute(parsedInput.data, context);
      const parsedOutput = tool.outputSchema.safeParse(rawOutput);
      if (!parsedOutput.success) {
        throw new AppError(
          500,
          "INVALID_TOOL_OUTPUT",
          `Tool "${name}" produced an output violating its schema.`,
        );
      }

      logger.info("AI tool executed", {
        requestId: context.requestId,
        toolName: name,
        category: tool.auditMetadata.category,
        readOnly: tool.auditMetadata.readOnly,
        durationMs: Date.now() - startedAt,
        outcome: "success",
      });

      return { output: parsedOutput.data };
    } catch (err) {
      logger.warn("AI tool execution failed", {
        requestId: context.requestId,
        toolName: name,
        durationMs: Date.now() - startedAt,
        outcome: "error",
      });

      if (tool.errorHandlingStrategy === "return_structured_error" && !(err instanceof AppError)) {
        return {
          error: err instanceof Error ? err.message : "Tool execution failed.",
        };
      }
      throw err;
    }
  }
}
