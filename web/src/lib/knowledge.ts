import type { BeanItem } from "./api";

export interface BeanConnection {
  id: string;
  keywords: string[];
  weight: number;
}

export interface ConnectedBean extends BeanItem {
  body: string;
  connections: BeanConnection[];
}

const STOP_WORDS = new Set([
  "with", "that", "this", "from", "have", "were", "they", "when", "because", "after", "before",
  "about", "their", "there", "which", "would", "could", "should", "instead", "decision", "chosen",
  "그리고", "그래서", "하지만", "그러나", "당시", "기록", "있었다", "있습니다", "있었다고", "했습니다",
  "하기로", "경험", "때문에", "위해", "대한", "통해", "결정", "선택", "이유", "부분", "경우", "먼저",
]);

const KOREAN_PARTICLES = /(에서는|에서도|으로는|으로도|에게는|에게도|부터는|까지는|이라서|여서|에서|에게|으로|부터|까지|처럼|보다|라고|하고|이나|지만|은|는|이|가|을|를|의|에|로|도|만|와|과)$/;

function normalizeToken(raw: string): string {
  const lower = raw.normalize("NFKC").toLowerCase();
  if (/\p{Script=Hangul}/u.test(lower) && lower.length >= 3) {
    const stripped = lower.replace(KOREAN_PARTICLES, "");
    if (stripped.length >= 2) return stripped;
  }
  return lower;
}

export function extractKeywords(text: string): Set<string> {
  const terms = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  for (const raw of terms) {
    const token = normalizeToken(raw);
    const minLen = /\p{Script=Hangul}/u.test(token) ? 2 : 4;
    if (token.length >= minLen && /\p{L}/u.test(token) && !STOP_WORDS.has(token)) {
      out.add(token);
    }
  }
  return out;
}

export function stripLeadingHeading(approvedText: string): string {
  const [first, ...rest] = approvedText.trim().split(/\r?\n/);
  if (/^#{1,6}\s+/.test(first ?? "")) {
    return rest.join("\n").trim();
  }
  return approvedText.trim();
}

/**
 * Upgraded bilingual semantic connection graph combining explicit Bean tags
 * (weighted strongly) with normalized KO/EN title and body keywords.
 */
export function buildConnectedKnowledgeBase(items: BeanItem[]): ConnectedBean[] {
  const analyzed = items.map(item => ({
    item,
    body: stripLeadingHeading(item.approved_text),
    tagSet: new Set(item.tags.map(t => t.toLowerCase())),
    titleWords: extractKeywords(item.title),
    allWords: extractKeywords(`${item.title} ${item.summary} ${item.approved_text}`),
  }));

  return analyzed.map(current => {
    const connections: BeanConnection[] = [];
    for (const other of analyzed) {
      if (other.item.id === current.item.id) continue;
      const sharedTags = current.item.tags.filter(t => other.tagSet.has(t.toLowerCase()));
      const sharedWords = [...current.allWords].filter(w => other.allWords.has(w));
      const inTitles = sharedWords.filter(w => current.titleWords.has(w) && other.titleWords.has(w));
      const weight = sharedTags.length * 4 + inTitles.length * 2 + sharedWords.length;
      if (!sharedTags.length && !inTitles.length && sharedWords.length < 2) continue;

      const labels = [...new Set([...sharedTags, ...inTitles, ...sharedWords])].slice(0, 3);
      connections.push({ id: other.item.id, keywords: labels, weight });
    }
    connections.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
    return {
      ...current.item,
      body: current.body,
      connections: connections.slice(0, 6),
    };
  });
}
