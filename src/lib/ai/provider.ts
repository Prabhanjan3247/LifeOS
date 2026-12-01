import crypto from "node:crypto";
import { GoogleGenAI, type Content, type FunctionDeclaration } from "@google/genai";
import {
  DEFAULT_GEMINI_MODEL,
  PREFERRED_GEMINI_MODELS,
  mergeDiscoveredModels,
  normalizeGeminiModelName,
  pickBestAvailableModel,
} from "@/lib/ai/models";
import { redactSecrets } from "@/lib/security/crypto";
import type { AIProvider, AiModelOption, AiTokenUsage } from "@/types/lifeos";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ProviderToolCallResult {
  result: Record<string, unknown>;
}

export type ProviderToolExecutor = (
  name: string,
  args: Record<string, unknown>
) => Promise<ProviderToolCallResult> | ProviderToolCallResult;

export interface AiProviderGenerateInput {
  apiKey?: string | null;
  model?: string;
  systemInstruction: string;
  messages: LlmMessage[];
  functionDeclarations?: FunctionDeclaration[];
  executeTool?: ProviderToolExecutor;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  onTextChunk?: (delta: string) => void;
  onStatus?: (status: string) => void;
}

export interface AiProviderTestResult {
  ok: boolean;
  status: "connected" | "invalid_key" | "quota_exceeded" | "unavailable" | "unsupported";
  message: string;
  activeModel?: string;
  models?: AiModelOption[];
}

export interface AiProviderExecutionResult {
  provider: AIProvider;
  actualProvider: "deterministic" | "gemini";
  model: string;
  text: string | null;
  fallbackReason?: string;
  errorCode?: string;
  tokenUsage: AiTokenUsage;
}

export interface AIProviderAdapter {
  readonly id: AIProvider;
  readonly name: string;
  readonly isSupported: boolean;
  readonly supportsFunctionCalling: boolean;
  readonly supportsStreaming: boolean;
  listModels(apiKey?: string, forceRefresh?: boolean): Promise<AiModelOption[]>;
  testConnection(apiKey: string, preferredModel?: string): Promise<AiProviderTestResult>;
  generateResponse(input: AiProviderGenerateInput): Promise<AiProviderExecutionResult>;
  streamResponse(input: AiProviderGenerateInput): Promise<AiProviderExecutionResult>;
}

interface GeminiClientLike {
  models: {
    list: (params?: { config?: { pageSize?: number } }) => Promise<AsyncIterable<{
      name?: string;
      displayName?: string;
      description?: string;
      supportedActions?: string[];
    }> | { page?: Array<{ name?: string; displayName?: string; description?: string; supportedActions?: string[] }> }>;
    generateContent: (params: {
      model: string;
      contents: Content[];
      config?: Record<string, unknown>;
    }) => Promise<{
      text?: string;
      candidates?: Array<{ content?: Content }>;
      functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    }>;
    generateContentStream: (params: {
      model: string;
      contents: Content[];
      config?: Record<string, unknown>;
    }) => Promise<AsyncIterable<{
      text?: string;
      candidates?: Array<{ content?: Content }>;
      functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    }>>;
  };
}

export type GeminiClientFactory = (apiKey: string) => GeminiClientLike;

let customGeminiFactory: GeminiClientFactory | null = null;
export function setGeminiClientFactoryForTests(factory: GeminiClientFactory | null): void {
  customGeminiFactory = factory;
}

function createGeminiClient(apiKey: string): GeminiClientLike {
  if (customGeminiFactory) {
    return customGeminiFactory(apiKey);
  }
  return new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike;
}

const modelDiscoveryCache = new Map<string, { expiresAt: number; models: AiModelOption[] }>();

function hashKeyForCache(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey, "utf8").digest("hex").slice(0, 24);
}

function classifyGeminiError(err: unknown): {
  status: "invalid_key" | "quota_exceeded" | "model_unavailable" | "timeout" | "transient" | "unavailable";
  message: string;
} {
  const rawMessage = err instanceof Error ? err.message : String(err ?? "Unknown Gemini error");
  const safeMsg = redactSecrets(rawMessage);
  const lower = safeMsg.toLowerCase();
  const statusCode =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : undefined;

  if (
    statusCode === 401 ||
    statusCode === 403 ||
    lower.includes("api key not valid") ||
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("unauthorized")
  ) {
    return {
      status: "invalid_key",
      message: "Gemini API key was rejected (401/403). Please verify your Google AI Studio key.",
    };
  }
  if (
    statusCode === 429 ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return {
      status: "quota_exceeded",
      message: "Gemini API rate limit or quota exceeded (429). Fell back to deterministic LifeAI.",
    };
  }
  if (
    statusCode === 404 ||
    lower.includes("not found") ||
    lower.includes("not supported for generatecontent") ||
    lower.includes("deprecated")
  ) {
    return {
      status: "model_unavailable",
      message: safeMsg,
    };
  }
  if (
    lower.includes("abort") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  ) {
    return {
      status: "timeout",
      message: "Gemini request timed out. Fell back to deterministic LifeAI.",
    };
  }
  if ((statusCode && statusCode >= 500) || lower.includes("fetch failed") || lower.includes("network")) {
    return {
      status: "transient",
      message: safeMsg,
    };
  }
  return {
    status: "unavailable",
    message: safeMsg,
  };
}

async function withRetries<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      if (classified.status !== "transient" || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  throw lastError;
}

function buildCombinedAbortSignal(timeoutMs: number, external?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!external) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([external, timeoutSignal]);
  }
  return external;
}

function extractGeminiContents(messages: LlmMessage[]): Content[] {
  return messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
}

export class DeterministicProviderAdapter implements AIProviderAdapter {
  readonly id: AIProvider = "none";
  readonly name = "Deterministic Engine (Local & Private)";
  readonly isSupported = true;
  readonly supportsFunctionCalling = true;
  readonly supportsStreaming = false;

  async listModels(): Promise<AiModelOption[]> {
    return [
      {
        id: "deterministic",
        label: "LifeAI Deterministic Engine",
        description: "Zero-key local financial, academic, timetable, and RAG computations",
        tier: "efficient",
        available: true,
      },
    ];
  }

  async testConnection(): Promise<AiProviderTestResult> {
    return {
      ok: true,
      status: "connected",
      message: "Deterministic engine is active locally with zero external data transfer.",
      activeModel: "deterministic",
    };
  }

  async generateResponse(_input?: AiProviderGenerateInput): Promise<AiProviderExecutionResult> {
    void _input;
    return {
      provider: "none",
      actualProvider: "deterministic",
      model: "deterministic",
      text: null,
      tokenUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
  }

  async streamResponse(input: AiProviderGenerateInput): Promise<AiProviderExecutionResult> {
    return this.generateResponse(input);
  }
}

export class GeminiProviderAdapter implements AIProviderAdapter {
  readonly id: AIProvider = "gemini";
  readonly name = "Google Gemini (Official @google/genai SDK)";
  readonly isSupported = true;
  readonly supportsFunctionCalling = true;
  readonly supportsStreaming = true;

  async listModels(apiKey?: string, forceRefresh = false): Promise<AiModelOption[]> {
    if (!apiKey) {
      return [...PREFERRED_GEMINI_MODELS];
    }

    const cacheKey = hashKeyForCache(apiKey);
    const cached = modelDiscoveryCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.models;
    }

    const ai = createGeminiClient(apiKey);
    const discovered: Array<{ id: string; displayName?: string; description?: string }> = [];

    const pagerOrList = await ai.models.list({ config: { pageSize: 50 } });
    const collectItem = (m: {
      name?: string;
      displayName?: string;
      description?: string;
      supportedActions?: string[];
    }) => {
      const id = normalizeGeminiModelName(m.name || "");
      if (!id.toLowerCase().includes("gemini")) return;
      if (
        m.supportedActions &&
        m.supportedActions.length > 0 &&
        !m.supportedActions.includes("generateContent")
      ) {
        return;
      }
      if (id.includes("embedding") || id.includes("aqa") || id.includes("imagen")) return;
      discovered.push({
        id,
        displayName: m.displayName,
        description: m.description,
      });
    };

    if (pagerOrList && Symbol.asyncIterator in pagerOrList) {
      for await (const item of pagerOrList as AsyncIterable<{
        name?: string;
        displayName?: string;
        description?: string;
        supportedActions?: string[];
      }>) {
        collectItem(item);
      }
    } else if (pagerOrList && "page" in pagerOrList && Array.isArray(pagerOrList.page)) {
      for (const item of pagerOrList.page) {
        collectItem(item);
      }
    }

    const merged = mergeDiscoveredModels(discovered);
    modelDiscoveryCache.set(cacheKey, {
      expiresAt: Date.now() + 5 * 60 * 1000,
      models: merged,
    });
    return merged;
  }

  async testConnection(apiKey: string, preferredModel?: string): Promise<AiProviderTestResult> {
    if (!apiKey.trim()) {
      return {
        ok: false,
        status: "invalid_key",
        message: "Please enter a Gemini API key to test the connection.",
      };
    }

    try {
      const models = await this.listModels(apiKey.trim(), true);
      const { chosen, fallbackFrom } = pickBestAvailableModel(preferredModel, models);
      const ai = createGeminiClient(apiKey.trim());

      await withRetries(
        () =>
          ai.models.generateContent({
            model: chosen,
            contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }],
            config: {
              temperature: 0,
              maxOutputTokens: 16,
              abortSignal: AbortSignal.timeout(12_000),
            },
          }),
        1
      );

      return {
        ok: true,
        status: "connected",
        activeModel: chosen,
        models,
        message: fallbackFrom
          ? `Connected to Google Gemini! Note: '${fallbackFrom}' is not active on this key, so LifeAI selected verified model '${chosen}'.`
          : `Connected to Google Gemini using verified model '${chosen}'.`,
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      return {
        ok: false,
        status:
          classified.status === "invalid_key"
            ? "invalid_key"
            : classified.status === "quota_exceeded"
              ? "quota_exceeded"
              : "unavailable",
        message: classified.message,
      };
    }
  }

  private async runWithModelFallback(
    input: AiProviderGenerateInput,
    streaming: boolean
  ): Promise<AiProviderExecutionResult> {
    const apiKey = input.apiKey?.trim();
    if (!apiKey) {
      return {
        provider: "gemini",
        actualProvider: "deterministic",
        model: "deterministic",
        text: null,
        fallbackReason: "No Gemini API key configured.",
        tokenUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      };
    }

    const ai = createGeminiClient(apiKey);
    const requestedModel = normalizeGeminiModelName(
      input.model || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
    );

    let activeModel = requestedModel;
    let fallbackReason: string | undefined;

    const executeLoopForModel = async (modelId: string): Promise<AiProviderExecutionResult> => {
      const contents: Content[] = extractGeminiContents(input.messages);
      const toolsConfig =
        input.functionDeclarations && input.functionDeclarations.length > 0
          ? [{ functionDeclarations: input.functionDeclarations }]
          : undefined;

      const totalUsage: AiTokenUsage = {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      };

      const maxToolRounds = 5;
      let finalText = "";

      for (let round = 0; round < maxToolRounds; round++) {
        const signal = buildCombinedAbortSignal(input.timeoutMs ?? 25_000, input.abortSignal);
        const configPayload: Record<string, unknown> = {
          systemInstruction: input.systemInstruction,
          temperature: input.temperature ?? 0.2,
          maxOutputTokens: input.maxOutputTokens ?? 1400,
          abortSignal: signal,
          ...(toolsConfig ? { tools: toolsConfig } : {}),
        };

        let roundText = "";
        const roundFunctionCalls: Array<{ name?: string; args?: Record<string, unknown> }> = [];
        let modelContent: Content | undefined;

        if (streaming) {
          const stream = await withRetries(
            () =>
              ai.models.generateContentStream({
                model: modelId,
                contents,
                config: configPayload,
              }),
            round === 0 ? 1 : 0
          );

          for await (const chunk of stream) {
            if (input.abortSignal?.aborted) {
              throw new DOMException("Aborted by user", "AbortError");
            }
            if (chunk.text) {
              roundText += chunk.text;
              input.onTextChunk?.(chunk.text);
            }
            if (chunk.functionCalls && chunk.functionCalls.length > 0) {
              roundFunctionCalls.push(...chunk.functionCalls);
            }
            if (chunk.candidates?.[0]?.content) {
              modelContent = chunk.candidates[0].content;
            }
            if (chunk.usageMetadata) {
              totalUsage.prompt_tokens += chunk.usageMetadata.promptTokenCount ?? 0;
              totalUsage.completion_tokens += chunk.usageMetadata.candidatesTokenCount ?? 0;
              totalUsage.total_tokens =
                totalUsage.prompt_tokens + totalUsage.completion_tokens;
            }
          }
        } else {
          const response = await withRetries(
            () =>
              ai.models.generateContent({
                model: modelId,
                contents,
                config: configPayload,
              }),
            1
          );
          roundText = response.text ?? "";
          if (response.functionCalls) {
            roundFunctionCalls.push(...response.functionCalls);
          }
          modelContent = response.candidates?.[0]?.content;
          if (response.usageMetadata) {
            totalUsage.prompt_tokens += response.usageMetadata.promptTokenCount ?? 0;
            totalUsage.completion_tokens += response.usageMetadata.candidatesTokenCount ?? 0;
            totalUsage.total_tokens =
              totalUsage.prompt_tokens + totalUsage.completion_tokens;
          }
        }

        finalText += roundText;

        if (roundFunctionCalls.length === 0 || !input.executeTool) {
          return {
            provider: "gemini",
            actualProvider: "gemini",
            model: modelId,
            text: finalText.trim() || null,
            fallbackReason,
            tokenUsage: totalUsage,
          };
        }

        // Record the model's function-call turn in history, execute validated LifeOS tools, and pass responses back.
        contents.push(
          modelContent ?? {
            role: "model",
            parts: roundFunctionCalls.map((fc) => ({
              functionCall: {
                name: fc.name || "unknown",
                args: fc.args ?? {},
              },
            })),
          }
        );

        const toolResponseParts: Array<{
          functionResponse: { name: string; response: Record<string, unknown> };
        }> = [];

        for (const fc of roundFunctionCalls) {
          const toolName = fc.name || "unknown";
          input.onStatus?.(`Running verified LifeOS tool: ${toolName}...`);
          const toolResult = await input.executeTool(toolName, fc.args ?? {});
          toolResponseParts.push({
            functionResponse: {
              name: toolName,
              response: toolResult.result,
            },
          });
        }

        contents.push({
          role: "user",
          parts: toolResponseParts,
        });
      }

      return {
        provider: "gemini",
        actualProvider: "gemini",
        model: modelId,
        text: finalText.trim() || null,
        fallbackReason,
        tokenUsage: totalUsage,
      };
    };

    try {
      return await executeLoopForModel(activeModel);
    } catch (err) {
      const classified = classifyGeminiError(err);

      if (classified.status === "model_unavailable") {
        try {
          const discovered = await this.listModels(apiKey);
          const best = pickBestAvailableModel(undefined, discovered);
          if (best.chosen && best.chosen !== activeModel) {
            fallbackReason = `Model '${activeModel}' was unavailable on your Gemini account; automatically switched to '${best.chosen}'.`;
            activeModel = best.chosen;
            return await executeLoopForModel(activeModel);
          }
        } catch (retryErr) {
          const retryClassified = classifyGeminiError(retryErr);
          return {
            provider: "gemini",
            actualProvider: "deterministic",
            model: requestedModel,
            text: null,
            fallbackReason: retryClassified.message,
            errorCode: retryClassified.status,
            tokenUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          };
        }
      }

      return {
        provider: "gemini",
        actualProvider: "deterministic",
        model: requestedModel,
        text: null,
        fallbackReason: classified.message,
        errorCode: classified.status,
        tokenUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      };
    }
  }

  async generateResponse(input: AiProviderGenerateInput): Promise<AiProviderExecutionResult> {
    return this.runWithModelFallback(input, false);
  }

  async streamResponse(input: AiProviderGenerateInput): Promise<AiProviderExecutionResult> {
    return this.runWithModelFallback(input, true);
  }
}

export class UnsupportedFutureProviderAdapter implements AIProviderAdapter {
  readonly isSupported = false;
  readonly supportsFunctionCalling = false;
  readonly supportsStreaming = false;

  constructor(
    readonly id: AIProvider,
    readonly name: string
  ) {}

  async listModels(): Promise<AiModelOption[]> {
    return [];
  }

  async testConnection(): Promise<AiProviderTestResult> {
    return {
      ok: false,
      status: "unsupported",
      message: `${this.name} is an architectural extension stub and is not yet enabled in this release. Select Deterministic or Google Gemini.`,
    };
  }

  async generateResponse(_input?: AiProviderGenerateInput): Promise<AiProviderExecutionResult> {
    void _input;
    return {
      provider: this.id,
      actualProvider: "deterministic",
      model: "deterministic",
      text: null,
      fallbackReason: `${this.name} adapter is not enabled in this release; executed deterministic engine instead.`,
      errorCode: "unsupported",
      tokenUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
  }

  async streamResponse(input: AiProviderGenerateInput): Promise<AiProviderExecutionResult> {
    return this.generateResponse(input);
  }
}

const ADAPTER_REGISTRY: Record<AIProvider, AIProviderAdapter> = {
  none: new DeterministicProviderAdapter(),
  gemini: new GeminiProviderAdapter(),
  openai: new UnsupportedFutureProviderAdapter("openai", "OpenAI (Future Extension)"),
  anthropic: new UnsupportedFutureProviderAdapter("anthropic", "Anthropic Claude (Future Extension)"),
};

export function getAiProviderAdapter(provider: AIProvider): AIProviderAdapter {
  return ADAPTER_REGISTRY[provider] ?? ADAPTER_REGISTRY.none;
}

export function resolveConfiguredProvider(preferred?: AIProvider): AIProvider {
  if (preferred === "gemini" && process.env.GEMINI_API_KEY && process.env.ALLOW_SHARED_GEMINI_KEY === "true") {
    return "gemini";
  }
  return "none";
}

export async function generateLlmCompletion(
  messages: LlmMessage[],
  preferred?: AIProvider
): Promise<{ provider: AIProvider; text: string | null }> {
  const provider = resolveConfiguredProvider(preferred);
  if (provider !== "gemini" || !process.env.GEMINI_API_KEY) {
    return { provider: "none", text: null };
  }
  const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";
  const result = await getAiProviderAdapter("gemini").generateResponse({
    apiKey: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    systemInstruction: systemMsg,
    messages,
  });
  return {
    provider: result.actualProvider === "gemini" ? "gemini" : "none",
    text: result.text,
  };
}
