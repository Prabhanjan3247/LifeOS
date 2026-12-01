const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
  "how", "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "using",
  "was", "were", "what", "when", "where", "which", "who", "why", "will", "with",
]);

export const MIN_RAG_RELEVANCE_THRESHOLD = 0.34;

export function chunkText(text: string, chunkSize = 800, overlap = 120): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(normalized.length, start + chunkSize);
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

export function extractContentKeywords(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

export function computeKeywordRelevance(
  query: string,
  text: string,
  title: string = ""
): number {
  const terms = extractContentKeywords(query);
  if (terms.length === 0) return 0;

  const lower = text.toLowerCase();
  const titleLower = title.toLowerCase();
  let hits = 0;
  let titleHits = 0;

  for (const term of terms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRegex = new RegExp(`\\b${escaped}\\b`, "i");
    if (wordRegex.test(lower) || lower.includes(term)) {
      hits += 1;
    }
    if (titleLower && (wordRegex.test(titleLower) || titleLower.includes(term))) {
      titleHits += 1;
    }
  }

  if (hits === 0) return 0;
  const termRatio = hits / terms.length;
  const titleBonus = (titleHits / terms.length) * 0.2;
  return Math.min(1, Math.round((termRatio + titleBonus) * 100) / 100);
}
