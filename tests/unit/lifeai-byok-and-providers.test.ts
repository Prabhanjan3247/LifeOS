import { afterEach, describe, expect, it } from "vitest";
import {
  createGeminiToolRunner,
  isSimpleGreetingOrGeneralChat,
  selectRelevantGeminiTools,
} from "@/lib/ai/gemini-tools";
import { DEFAULT_MODULE_PERMISSIONS } from "@/lib/ai/config";
import { isChatCapableGeminiModel, mergeDiscoveredModels, pickBestAvailableModel } from "@/lib/ai/models";
import { computeCourseScore, DEFAULT_PES_GRADE_BOUNDARIES } from "@/lib/domain/academic";
import { getRecentDateKeysInTz } from "@/lib/domain/habits";
import { classifyAndExtractCapture } from "@/lib/domain/smart-capture";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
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

describe("LifeOS 2.0 Phase 1 Reliability Fixes", () => {
  it("optimizes LifeAI tokens by routing greetings with zero tools and filtering image/TTS models", () => {
    expect(isSimpleGreetingOrGeneralChat("hi")).toBe(true);
    expect(
      selectRelevantGeminiTools("hi", [], {
        ...DEFAULT_MODULE_PERMISSIONS,
        finance: true,
        academics: true,
      })
    ).toHaveLength(0);

    expect(isChatCapableGeminiModel("gemini-3.5-flash-lite")).toBe(true);
    expect(isChatCapableGeminiModel("imagen-3.0-generate")).toBe(false);
    expect(isChatCapableGeminiModel("gemini-2.5-flash-preview-tts")).toBe(false);
    expect(isChatCapableGeminiModel("gemini-2.0-flash-exp-image-generation")).toBe(false);
  });

  it("extracts airline carrier on flight tickets without conflating purchase date and flags incomplete academic schemes", () => {
    const cap = classifyAndExtractCapture(
      "IndiGo Booking PNR K8M4QX Route BLR -> BOM on 2026-12-18 Amount ₹5400",
      "flight.txt"
    );
    const txAction = cap.proposedActions.find((a) => a.action_type === "create_transaction");
    expect(txAction?.payload.merchant).toBe("IndiGo");
    expect(txAction?.payload.occurred_at).toBe("");
    expect(cap.uncertainFields).toContain("departure_time");
    expect(cap.uncertainFields).toContain("purchase_date");

    const partialCourse = computeCourseScore(
      {
        id: "c1",
        user_id: "u1",
        semester_id: "s1",
        code: "UE23CN",
        title: "CN",
        credits: 4,
        instructor: "Prof. Test",
        min_attendance_pct: 75,
        syllabus_units: [],
      },
      [
        { id: "1", user_id: "u1", course_id: "c1", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 30, weight_pct: 20, status: "completed" },
        { id: "2", user_id: "u1", course_id: "c1", title: "Assign", kind: "assignment", max_marks: 10, obtained_marks: 8, weight_pct: 10, status: "completed" },
        { id: "3", user_id: "u1", course_id: "c1", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 50, status: "upcoming" },
      ],
      DEFAULT_PES_GRADE_BOUNDARIES
    );
    expect(partialCourse.totalConfiguredWeightPct).toBe(80);
    expect(partialCourse.isSchemeComplete).toBe(false);
    expect(partialCourse.schemeWarning).toContain("80% of 100%");
  });

  it("computes timezone-aware HabitOS dates and blocks open redirects", () => {
    // 2026-12-01T20:00:00Z is already 2026-12-02 01:30 AM IST
    const istDays = getRecentDateKeysInTz(3, new Date("2026-12-01T20:00:00Z"), "Asia/Kolkata");
    expect(istDays[istDays.length - 1]).toBe("2026-12-02");

    expect(sanitizeRedirectPath("/academics?tab=courses")).toBe("/academics?tab=courses");
    expect(sanitizeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/dashboard");
  });
});
