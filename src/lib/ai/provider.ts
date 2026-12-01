import type { AIProvider } from "@/types/lifeos";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function resolveConfiguredProvider(preferred?: AIProvider): AIProvider {
  const envProvider = (process.env.LIFEOS_AI_PROVIDER || "none").toLowerCase() as AIProvider;
  const candidate = preferred && preferred !== "none" ? preferred : envProvider;

  if (candidate === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (candidate === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (candidate === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  return "none";
}

export async function generateLlmCompletion(
  messages: LlmMessage[],
  preferredProvider?: AIProvider
): Promise<{ provider: AIProvider; text: string | null }> {
  const provider = resolveConfiguredProvider(preferredProvider);
  if (provider === "none") {
    return { provider: "none", text: null };
  }

  try {
    if (provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          messages,
          temperature: 0.2,
          max_tokens: 900,
        }),
      });
      if (!res.ok) return { provider, text: null };
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return { provider, text: json.choices?.[0]?.message?.content?.trim() ?? null };
    }

    if (provider === "gemini") {
      const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
      const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";
      const userParts = messages
        .filter((m) => m.role !== "system")
        .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
        .join("\n\n");

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: systemMsg ? { parts: [{ text: systemMsg }] } : undefined,
            contents: [{ role: "user", parts: [{ text: userParts }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
          }),
        }
      );
      if (!res.ok) return { provider, text: null };
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return { provider, text: json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null };
    }

    if (provider === "anthropic") {
      const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";
      const nonSystem = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.ANTHROPIC_API_KEY || "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || "claude-3-5-sonnet-latest",
          system: systemMsg,
          messages: nonSystem,
          max_tokens: 900,
          temperature: 0.2,
        }),
      });
      if (!res.ok) return { provider, text: null };
      const json = (await res.json()) as {
        content?: Array<{ text?: string }>;
      };
      return { provider, text: json.content?.[0]?.text?.trim() ?? null };
    }
  } catch (err) {
    console.warn("[LifeAI Provider Warning]", err);
  }

  return { provider, text: null };
}
