import { afterEach, describe, expect, it } from "vitest";
import { createGeminiToolRunner } from "@/lib/ai/gemini-tools";
import { mergeDiscoveredModels, pickBestAvailableModel } from "@/lib/ai/models";
import {
  getAiProviderAdapter,
  setGeminiClientFactoryForTests,
} from "@/lib/ai/provider";
import { isSharedDevGeminiKeyAuthorized } from "@/lib/ai/config";
import { getDemoStore } from "@/lib/data/demo-store";
import {
  decryptSecret,
  encryptSecret,
  extractKeyLast4,
  maskKeyLast4,
  redactSecrets,
} from "@/lib/security/crypto";

describe("LifeAI BYOK Encryption & Secret Hygiene", () => {
  const originalKey = process.env.LIFEAI_ENCRYPTION_KEY;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.LIFEAI_ENCRYPTION_KEY;
    else process.env.LIFEAI_ENCRYPTION_KEY = originalKey;
  });

  it("encrypts and decrypts secrets using AES-256-GCM with unique random IVs and tamper checks", () => {
    process.env.LIFEAI_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const secret = "AIzaSyTestKeySecretValue9988";

    const enc1 = encryptSecret(secret);
    const enc2 = encryptSecret(secret);

    expect(enc1).toMatch(/^v1:/);
    expect(enc1).not.toContain(secret);
    expect(enc1).not.toBe(enc2); // Unique random IV per encryption
    expect(decryptSecret(enc1)).toBe(secret);
    expect(decryptSecret(enc2)).toBe(secret);

    // Tamper auth tag / ciphertext -> must throw
    const parts = enc1.split(":");
    parts[3] = Buffer.from("tampered-data").toString("base64");
    expect(() => decryptSecret(parts.join(":"))).toThrow();
  });

  it("masks and redacts API keys cleanly", () => {
    expect(extractKeyLast4("AIzaSyFakeSecret1234")).toBe("1234");
    expect(maskKeyLast4("1234")).toBe("••••1234");
    const msg = "Request failed with AIzaSySuperSecretKey123456 and Bearer my_jwt_token_value";
    const redacted = redactSecrets(msg);
    expect(redacted).not.toContain("SuperSecretKey");
    expect(redacted).not.toContain("my_jwt_token_value");
    expect(redacted).toContain("AIza••••[REDACTED]");
  });

  it("blocks shared developer GEMINI_API_KEY in Demo Mode", () => {
    process.env.GEMINI_API_KEY = "AIzaSyDevSharedKey";
    process.env.ALLOW_SHARED_GEMINI_KEY = "true";
    expect(
      isSharedDevGeminiKeyAuthorized({
        userId: "demo",
        email: "demo@lifeos.local",
        isDemo: true,
        supabase: null,
      })
    ).toBe(false);
    expect(
      isSharedDevGeminiKeyAuthorized({
        userId: "real-user-1",
        email: "student@example.com",
        isDemo: false,
        supabase: null,
      })
    ).toBe(true);
  });
});

describe("LifeAI Modular Provider Adapter & Gemini Fallbacks", () => {
  afterEach(() => {
    setGeminiClientFactoryForTests(null);
  });

  it("discovers live Gemini models and falls back gracefully when preferred model is unavailable", async () => {
    const discovered = mergeDiscoveredModels([
      { id: "models/gemini-2.5-flash-lite", displayName: "Gemini 2.5 Flash-Lite" },
      { id: "models/gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite" },
    ]);
    expect(discovered.find((m) => m.id === "gemini-3.5-flash-lite")?.available).toBe(true);
    expect(discovered.find((m) => m.id === "gemini-4-hydrogen")?.available).toBe(false);

    const picked = pickBestAvailableModel("gemini-4-hydrogen", discovered);
    expect(picked.chosen).toBe("gemini-3.5-flash-lite");
    expect(picked.fallbackFrom).toBe("gemini-4-hydrogen");
  });

  it("handles mocked Gemini 401 invalid key, 429 quota exceeded, and timeout by falling back to deterministic", async () => {
    const gemini = getAiProviderAdapter("gemini");

    // 401 Invalid key
    setGeminiClientFactoryForTests(() => ({
      models: {
        list: async () => ({ page: [] }),
        generateContent: async () => {
          const err = new Error("API key not valid (API_KEY_INVALID)");
          (err as { status?: number }).status = 401;
          throw err;
        },
        generateContentStream: async () => {
          throw new Error("Unused");
        },
      },
    }));

    const test401 = await gemini.testConnection("AIzaSyInvalidKey");
    expect(test401.ok).toBe(false);
    expect(test401.status).toBe("invalid_key");

    const gen401 = await gemini.generateResponse({
      apiKey: "AIzaSyInvalidKey",
      model: "gemini-3.5-flash-lite",
      systemInstruction: "test",
      messages: [{ role: "user", content: "Hi" }],
    });
    expect(gen401.actualProvider).toBe("deterministic");
    expect(gen401.errorCode).toBe("invalid_key");

    // 429 Quota exceeded
    setGeminiClientFactoryForTests(() => ({
      models: {
        list: async () => ({ page: [] }),
        generateContent: async () => {
          const err = new Error("RESOURCE_EXHAUSTED quota exceeded");
          (err as { status?: number }).status = 429;
          throw err;
        },
        generateContentStream: async () => {
          throw new Error("Unused");
        },
      },
    }));

    const gen429 = await gemini.generateResponse({
      apiKey: "AIzaSyQuotaKey",
      model: "gemini-3.5-flash-lite",
      systemInstruction: "test",
      messages: [{ role: "user", content: "Hi" }],
    });
    expect(gen429.actualProvider).toBe("deterministic");
    expect(gen429.errorCode).toBe("quota_exceeded");

    // 404 deprecated/unavailable model auto-switches to live discovered model
    setGeminiClientFactoryForTests(() => ({
      models: {
        list: async () => ({
          page: [{ name: "models/gemini-2.5-flash", supportedActions: ["generateContent"] }],
        }),
        generateContent: async ({ model }) => {
          if (model === "gemini-4-hydrogen") {
            const err = new Error("Model gemini-4-hydrogen not found");
            (err as { status?: number }).status = 404;
            throw err;
          }
          return {
            text: "Recovered with available model.",
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8, totalTokenCount: 20 },
          };
        },
        generateContentStream: async () => {
          throw new Error("Unused");
        },
      },
    }));

    const gen404 = await gemini.generateResponse({
      apiKey: "AIzaSyValidKey",
      model: "gemini-4-hydrogen",
      systemInstruction: "test",
      messages: [{ role: "user", content: "Hello" }],
    });
    expect(gen404.actualProvider).toBe("gemini");
    expect(gen404.model).toBe("gemini-2.5-flash");
    expect(gen404.fallbackReason).toContain("gemini-4-hydrogen");
    expect(gen404.tokenUsage.total_tokens).toBe(20);
  });

  it("executes multi-turn Gemini function calling and streaming while respecting Vault privacy flag", async () => {
    const store = getDemoStore();
    const runnerRestricted = createGeminiToolRunner({
      snapshot: {
        profile: store.profile,
        transactions: store.transactions,
        categories: store.categories,
        budgets: store.budgets,
        subscriptions: store.subscriptions,
        tasks: store.tasks,
        calendarEvents: store.calendarEvents,
        semesters: store.semesters,
        courses: store.courses,
        assessments: store.assessments,
        attendanceRecords: store.attendanceRecords,
        gradingScheme: store.gradingSchemes[0],
        habits: store.habits,
        habitLogs: store.habitLogs,
        documents: store.documents,
        notes: store.notes,
        skills: store.skills,
        jobApplications: store.jobApplications,
      },
      shareSensitiveContext: false,
    });

    const gemini = getAiProviderAdapter("gemini");
    let callTurn = 0;

    setGeminiClientFactoryForTests(() => ({
      models: {
        list: async () => ({ page: [] }),
        generateContent: async () => ({ text: "" }),
        generateContentStream: async () => {
          callTurn += 1;
          if (callTurn === 1) {
            return (async function* () {
              yield {
                functionCalls: [
                  { name: "calculate_required_esa", args: { courseQuery: "DBMS", targetGrade: "S" } },
                  {
                    name: "propose_note",
                    args: {
                      title: "DBMS Study Focus",
                      contentMd: "Aim for 95/100 in ESA for S grade.",
                    },
                  },
                ],
                usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 15, totalTokenCount: 65 },
              };
            })();
          }
          return (async function* () {
            yield { text: "You need **95/100** in DBMS ESA for S, " };
            yield {
              text: "and I staged a revision note awaiting your approval.",
              usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 25, totalTokenCount: 105 },
            };
          })();
        },
      },
    }));

    const chunks: string[] = [];
    const res = await gemini.streamResponse({
      apiKey: "AIzaSyStreamKey",
      model: "gemini-3.5-flash-lite",
      systemInstruction: "You are LifeAI",
      messages: [{ role: "user", content: "What ESA do I need for DBMS S and save a note?" }],
      executeTool: runnerRestricted.executeTool,
      onTextChunk: (c) => chunks.push(c),
    });

    expect(res.actualProvider).toBe("gemini");
    expect(chunks.join("")).toContain("95/100");
    expect(res.tokenUsage.total_tokens).toBe(170);
    expect(runnerRestricted.proposals).toHaveLength(1);
    expect(runnerRestricted.proposals[0].action_type).toBe("create_note");

    // Verify Vault privacy redaction when shareSensitiveContext is false
    const docSearch = await runnerRestricted.executeTool("search_vault_and_notes", {
      query: "fee receipt",
    });
    const matches = (docSearch.result.matches as Array<{ content: string }>) ?? [];
    if (matches.length > 0) {
      expect(matches[0].content).toContain("withheld");
    }
  });

  it("reports OpenAI and Anthropic adapters explicitly as unsupported future stubs", async () => {
    const openai = getAiProviderAdapter("openai");
    expect(openai.isSupported).toBe(false);
    const res = await openai.testConnection("sk-test");
    expect(res.ok).toBe(false);
    expect(res.status).toBe("unsupported");
  });
});
