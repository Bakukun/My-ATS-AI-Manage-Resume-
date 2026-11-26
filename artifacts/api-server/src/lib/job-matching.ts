import type { ScrapedPosting } from "./job-scrapers";

export interface PostingMatch extends ScrapedPosting {
  score: number;
  reason: string;
}

// AI가 반환한 순번만 원본 공고에 연결한다. 회사명과 URL은 수집 데이터에서 유지한다.
export function selectPostingMatches(raw: unknown, postings: ScrapedPosting[]): PostingMatch[] {
  if (!Array.isArray(raw)) throw new Error("공고 추천 응답 형식이 올바르지 않습니다.");
  const matches = new Map<number, PostingMatch>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { index, score, reason } = item as Record<string, unknown>;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 1 || index > postings.length) continue;
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) continue;
    if (typeof reason !== "string" || !reason.trim()) continue;
    if (!matches.has(index)) {
      matches.set(index, { ...postings[index - 1], score: Math.round(score), reason: reason.trim().slice(0, 1000) });
    }
  }
  if (raw.length > 0 && matches.size === 0) throw new Error("유효한 공고 추천 결과가 없습니다.");
  return [...matches.values()].sort((a, b) => b.score - a.score).slice(0, 5);
}

export function uniquePostings(postings: ScrapedPosting[]): ScrapedPosting[] {
  const unique = new Map<string, ScrapedPosting>();
  for (const posting of postings) {
    try {
      const url = new URL(posting.jobPostingUrl);
      if (url.protocol !== "https:" || url.hostname !== "www.saramin.co.kr") continue;
      const id = url.searchParams.get("rec_idx");
      if (!id || !/^\d+$/.test(id)) continue;
      if (!unique.has(id)) unique.set(id, posting);
    } catch {
      continue;
    }
  }
  return [...unique.values()];
}

export interface AssessedPosting extends ScrapedPosting {
  assessment: "recommend" | "reject" | "insufficient";
  score: number | null;
  reason: string;
}

function normalizePostingScore(value: unknown): number | null {
  if (typeof value === "string") {
    const match = value.trim().match(/^(\d+(?:\.\d+)?)(?:\s*(?:점|%|\/\s*100))?$/);
    value = match ? Number(match[1]) : null;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value);
}

export function assessAllPostings(raw: unknown, postings: ScrapedPosting[]): AssessedPosting[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("AI가 후보 공고 평가를 반환하지 않았습니다.");
  }
  const grouped = new Map<number, Record<string, unknown>[]>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const index = typeof record.index === "string" && /^\d+$/.test(record.index.trim())
      ? Number(record.index.trim()) : record.index;
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 1 || index > postings.length) continue;
    grouped.set(index, [...(grouped.get(index) ?? []), record]);
  }
  const assessed = new Map<number, AssessedPosting>();
  postings.forEach((posting, offset) => {
    const index = offset + 1;
    const records = grouped.get(index) ?? [];
    const defer = (reason: string) => assessed.set(index, { ...posting, assessment: "insufficient", score: null, reason });
    if (records.length !== 1) {
      defer(records.length ? "AI 응답의 공고 순번이 중복되어 평가를 보류했습니다." : "AI 응답에서 이 공고의 순번을 확인하지 못해 평가를 보류했습니다.");
      return;
    }
    const { assessment, score, reason } = records[0];
    if ((assessment !== "recommend" && assessment !== "reject" && assessment !== "insufficient") || typeof reason !== "string" || !reason.trim()) {
      defer("AI 응답의 평가 상태 또는 근거가 올바르지 않아 평가를 보류했습니다.");
      return;
    }
    const normalizedScore = assessment === "insufficient" ? null : normalizePostingScore(score);
    const invalidScore = assessment === "recommend" && normalizedScore === null;
    assessed.set(index, {
      ...posting,
      assessment: invalidScore ? "insufficient" : assessment,
      score: normalizedScore,
      reason: invalidScore
        ? `${reason.trim().slice(0, 800)} AI가 유효한 0~100 점수를 반환하지 않아 평가를 보류했습니다.`
        : reason.trim().slice(0, 1000),
    });
  });
  return [...assessed.values()].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

export function isRecommendedPosting(posting: AssessedPosting): boolean {
  return posting.assessment === "recommend" && posting.score !== null && posting.score >= 65;
}
