// Real, rule-based phishing analysis. Replaces the old Math.random() result.
// Scores actual file/email/pasted content against known phishing patterns
// instead of picking a result at random.

export type RiskTier = "high-risk" | "suspicious" | "safe";

export type Indicator = {
  label: string;
  severity: "critical" | "moderate";
  explanation: string;
  technical: string;
};

export type AnalysisResult = {
  tier: RiskTier;
  score: number;
  indicators: Indicator[];
  checkedContent: boolean; // false if we only had a filename to go on
  aiSummary?: string; // Gemini's plain-language verdict, when available
  aiReviewed?: boolean; // true only if Gemini's review actually came back
};

const URGENCY_PHRASES = [
  "verify your account", "act now", "immediately", "within 24 hours",
  "suspended", "your account has been limited", "confirm your identity",
  "unusual activity", "click here", "final notice", "avoid suspension",
  "urgent action required", "your password will expire",
];

const CREDENTIAL_REQUEST_PHRASES = [
  "enter your password", "confirm your password", "update your payment method",
  "enter your ssn", "social security number", "verify your billing",
  "login to your account", "re-enter your credentials", "confirm your card number",
];

const SUSPICIOUS_LINK_PATTERNS = [
  /bit\.ly/i, /tinyurl/i, /goo\.gl/i, /\d+\.\d+\.\d+\.\d+/, // raw IP addresses
  /-secure\.(net|com|info)/i, /paypa1/i, /amaz0n/i, /micros0ft/i,
];

const KNOWN_BRANDS = ["paypal", "amazon", "microsoft", "apple", "google", "bank of america", "wells fargo", "chase", "netflix", "docusign"];

function extractLinks(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>]+/gi);
  return matches ?? [];
}

function extractSenderDomain(text: string): string | null {
  const fromMatch = text.match(/from:.*?[<@]([a-z0-9.-]+\.[a-z]{2,})/i);
  return fromMatch ? fromMatch[1].toLowerCase() : null;
}

const GIFT_CARD_PURCHASE_REQUEST = /\b(need you to|can you|could you|i want you to|please|kindly)\b.{0,60}\b(buy|purchase|get|pick up|grab)\b.{0,40}\bgift ?cards?\b/;
const SEND_CODES_REQUEST = /\b(send|email|text|share|forward|reply with|(photo|picture)s? of)\b.{0,60}\b(codes?|pins?)\b/;
const NEGATED_REQUEST = /\b(never|do not|don't)\s+(ever\s+)?(buy|purchase|send|share|pay)\b/;

const FEE = "\\b(fee|charge|pay|payment)\\b";
const FEE_PURPOSE = "\\b(redeliver\\w*|re-deliver\\w*|reschedul\\w*|new delivery|release|claim)\\b";
const FEE_REQUEST = new RegExp(`${FEE}.{0,80}${FEE_PURPOSE}|${FEE_PURPOSE}.{0,80}${FEE}|\\bre-?delivery (fee|charge|payment)\\b`);
const PARCEL_OR_PRIZE = /\b(package|parcel|delivery|shipment|prize|reward|winnings|gift card)\b/;
const NO_FEE = /\b(no|without( a| any)?) (\w+ )?(fee|charge|payment)\b|\bfree of charge\b/;

const URGENCY = /\b(act now|act (fast|today)|immediately|urgent(ly)?|within \d+ (hours?|days?)|today|tonight|expires?|final (notice|warning))\b/;
const ACCESS_THREAT = /\b(lose|losing)\b.{0,20}\baccess\b|\b(account|access|service|mailbox)\b.{0,50}\b(suspended|locked|closed|terminated|disabled|deactivated|revoked)\b/;

// Splits on sentence endings and blank lines, so a match can't span unrelated
// sentences. Decimal points (as in "$1.99") don't end a sentence.
function toSentences(text: string): string[] {
  return text
    .replace(/’/g, "'")
    .split(/\n\s*\n|(?<=[.!?])\s+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function analyzeContent(rawText: string, filename: string): AnalysisResult {
  const text = rawText.toLowerCase();
  const indicators: Indicator[] = [];
  let score = 0;

  // 1. Urgency / pressure language
  const urgencyHits = URGENCY_PHRASES.filter((p) => text.includes(p));
  if (urgencyHits.length > 0) {
    score += urgencyHits.length >= 2 ? 30 : 15;
    indicators.push({
      label: "Uses urgency to pressure you",
      severity: urgencyHits.length >= 2 ? "critical" : "moderate",
      explanation: "This message uses language designed to make you act quickly without thinking it through.",
      technical: `Matched phrases: ${urgencyHits.join(", ")}`,
    });
  }

  // 2. Requests for credentials / sensitive info
  const credHits = CREDENTIAL_REQUEST_PHRASES.filter((p) => text.includes(p));
  if (credHits.length > 0) {
    score += 30;
    indicators.push({
      label: "Asks for login details or sensitive information",
      severity: "critical",
      explanation: "Legitimate companies rarely ask you to re-enter passwords or account numbers through email links.",
      technical: `Matched phrases: ${credHits.join(", ")}`,
    });
  }

  // 3. Suspicious links
  const links = extractLinks(rawText);
  const suspiciousLinks = links.filter((l) => SUSPICIOUS_LINK_PATTERNS.some((p) => p.test(l)));
  if (suspiciousLinks.length > 0) {
    score += 35;
    indicators.push({
      label: "Contains a suspicious link",
      severity: "critical",
      explanation: "One or more links in this message point to an address that mimics a real company or hides its true destination.",
      technical: `Flagged URL(s): ${suspiciousLinks.join(", ")}`,
    });
  } else if (links.length > 0) {
    score += 5;
  }

  // 4. Sender domain vs. mentioned brand mismatch
  const senderDomain = extractSenderDomain(rawText);
  const mentionedBrand = KNOWN_BRANDS.find((b) => text.includes(b));
  if (senderDomain && mentionedBrand) {
    const brandSlug = mentionedBrand.replace(/\s+/g, "");
    if (!senderDomain.includes(brandSlug.slice(0, 5))) {
      score += 30;
      indicators.push({
        label: "Sender domain doesn't match the company mentioned",
        severity: "critical",
        explanation: `This message claims to be from ${mentionedBrand}, but the sending address doesn't match ${mentionedBrand}'s real domain.`,
        technical: `Sender domain: ${senderDomain} — mentioned brand: ${mentionedBrand}`,
      });
    }
  }

  // 5. Suspicious attachment extension in filename
  if (/\.(exe|scr|bat|js|vbs|jar)$/i.test(filename)) {
    score += 40;
    indicators.push({
      label: "Potentially dangerous attachment type",
      severity: "critical",
      explanation: "This file type can run code on your computer and is commonly used to deliver malware.",
      technical: `Filename: ${filename}`,
    });
  }

  const sentences = toSentences(text);
  const requests = sentences.filter((s) => !NEGATED_REQUEST.test(s));

  // 6. Gift card purchase or code requests
  const giftCardHit = text.includes("gift")
    ? requests.find((s) => GIFT_CARD_PURCHASE_REQUEST.test(s) || (/gift ?cards?/.test(text) && SEND_CODES_REQUEST.test(s)))
    : undefined;
  if (giftCardHit) {
    score += 35;
    indicators.push({
      label: "Asks you to buy gift cards or send their codes",
      severity: "critical",
      explanation: "Scammers ask for gift cards because the money is very hard to get back. Check with the person another way before buying anything.",
      technical: `Matched sentence: ${giftCardHit}`,
    });
  }

  // 7. Small fee to redeliver a package or release a prize
  const feeHit = PARCEL_OR_PRIZE.test(text)
    ? requests.find((s) => FEE_REQUEST.test(s) && !NO_FEE.test(s))
    : undefined;
  if (feeHit) {
    score += 35;
    indicators.push({
      label: "Asks for a fee to deliver a package or release a prize",
      severity: "critical",
      explanation: "A request to pay a small fee first is a common way to steal card details. Check with the company using contact details you find yourself.",
      technical: `Matched sentence: ${feeHit}`,
    });
  }

  // 8. "Act now or lose access" pressure combined with a link
  const hasLink = links.length > 0 || /\bwww\.\S+/.test(text);
  const plainText = sentences.join(" ");
  if (hasLink && URGENCY.test(plainText) && ACCESS_THREAT.test(plainText)) {
    score += 30;
    indicators.push({
      label: "Says to act now or lose access, and includes a link",
      severity: "critical",
      explanation: "Threatening to cut off your access is a common way to rush you into clicking. Go to the website yourself instead of using the link.",
      technical: "Urgent wording and a threat to your access, together with a link",
    });
  }

  const tier: RiskTier = score >= 50 ? "high-risk" : score >= 20 ? "suspicious" : "safe";

  return {
    tier,
    score,
    indicators,
    checkedContent: rawText.trim().length > 0,
  };
}

// Drops an item whose title or explanation repeats an earlier one, ignoring
// capitals and punctuation. The more serious severity is kept.
function removeDuplicates(indicators: Indicator[]): Indicator[] {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const same = (a: string, b: string) => normalize(a) !== "" && normalize(a) === normalize(b);
  const unique: Indicator[] = [];
  for (const item of indicators) {
    const at = unique.findIndex((u) => same(u.label, item.label) || same(u.explanation, item.explanation));
    if (at < 0) unique.push(item);
    else if (item.severity === "critical") unique[at] = { ...unique[at], severity: "critical" };
  }
  return unique;
}

// Combines the rule-based result with Gemini's opinion. The AI can raise the
// risk level but never lower it, and its reasons are added to the list.
export function mergeWithAi(
  base: AnalysisResult,
  ai: { tier: RiskTier; summary: string; indicators: Indicator[] } | null
): AnalysisResult {
  if (!ai) return base;
  const rank: Record<RiskTier, number> = { safe: 0, suspicious: 1, "high-risk": 2 };
  const tier = rank[ai.tier] > rank[base.tier] ? ai.tier : base.tier;
  const score =
    tier === base.tier ? base.score : Math.max(base.score, tier === "high-risk" ? 50 : 20);
  return {
    ...base,
    aiReviewed: true,
    tier,
    score,
    aiSummary: ai.summary && rank[ai.tier] >= rank[tier] ? ai.summary : undefined,
    indicators: removeDuplicates([...base.indicators, ...ai.indicators]),
  };
}
