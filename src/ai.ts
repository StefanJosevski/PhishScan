import type { Indicator, RiskTier } from "./analyzer";

const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");

export type AiReview = { tier: RiskTier; summary: string; indicators: Indicator[]; truncated: boolean };

// The server shows Gemini only this many characters (MAX_CHARS in server/gemini.ts).
export const AI_TEXT_LIMIT = 20000;
export type ChatMessage = { role: "user" | "model"; text: string };
export type ScanContext = { rating: RiskTier; review: string; reasons: string[] };

// Asks the server for Gemini's opinion. Returns null if anything goes wrong,
// so the normal rule-based result is still shown.
export async function fetchAiReview(text: string): Promise<AiReview | null> {
  if (text.trim() === "") return null;
  try {
    const res = await fetch(`${API_BASE}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(75000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.tier !== "high-risk" && data?.tier !== "suspicious" && data?.tier !== "safe") return null;
    const indicators: Indicator[] = (Array.isArray(data.indicators) ? data.indicators : []).map((i: any) => ({
      label: String(i?.label ?? "Flagged by AI review"),
      severity: i?.severity === "critical" ? "critical" : "moderate",
      explanation: String(i?.explanation ?? ""),
      technical: "Source: Gemini AI review",
    }));
    // Checked here too, in case the server is an older version that doesn't report it.
    const truncated = data.truncated === true || text.length > AI_TEXT_LIMIT;
    return { tier: data.tier, summary: String(data.summary ?? ""), indicators, truncated };
  } catch {
    return null;
  }
}

// Sends a follow-up question about the scanned email. Returns null on failure.
export async function sendChat(text: string, messages: ChatMessage[], scan: ScanContext): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, messages, scan }),
      signal: AbortSignal.timeout(75000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.reply === "string" && data.reply !== "" ? data.reply : null;
  } catch {
    return null;
  }
}
