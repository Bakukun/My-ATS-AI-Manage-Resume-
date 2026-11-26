import type { DetailedPosting } from "./job-posting-details";

export const normalizeEvidence = (value: string) => value.replace(/\s+/g, " ").trim();
export function verifiedQuote(value: unknown, source: string): string | null {
  if (typeof value !== "string") return null;
  const quote = normalizeEvidence(value);
  return quote.length >= 4 && normalizeEvidence(source).includes(quote) ? quote : null;
}
export interface SearchProfile { queries: string[]; evidence: string[] }
export function parseSearchProfile(raw: unknown, resume: string): SearchProfile {
  if (!raw || typeof raw !== "object") throw new Error("직무 검색 응답이 올바르지 않습니다.");
  const data = raw as Record<string, unknown>;
  const evidence = Array.isArray(data.evidence) ? data.evidence.flatMap(value => verifiedQuote(value, resume) ?? []) : [];
  const queries = evidence.length && Array.isArray(data.queries) ? [...new Set(data.queries.flatMap(value => {
    if (typeof value !== "string") return [];
    const query = value.trim().replace(/\s+/g, " ");
    return query.length >= 2 && query.length <= 30 && !/[\n{}<>]/.test(query) ? [query] : [];
  }))].slice(0, 6) : [];
  if (!queries.length) throw new Error("이력서 근거가 있는 검색어를 추출하지 못했습니다.");
  return { queries, evidence: [...new Set(evidence)].slice(0, 8) };
}
export function selectCandidatePool(groups: DetailedPosting[][] | import("./job-scrapers").ScrapedPosting[][], limit = 16, queries: string[] = []) {
  groups = groups.map((group, index) => {
    const terms = (queries[index] ?? "").toLowerCase().split(/\s+/).filter(term => term.length >= 2);
    const relevance = (title: string) => terms.reduce((sum, term) => sum + (title.toLowerCase().includes(term) ? 1 : 0), 0);
    return [...group].sort((a, b) => relevance(b.title) - relevance(a.title));
  });
  const seen = new Set<string>();
  const output: import("./job-scrapers").ScrapedPosting[] = [];
  // 검색어마다 차례로 선택해 첫 검색어가 전체 후보를 차지하지 않도록 한다.
  for (let index = 0; index < Math.max(0, ...groups.map(group => group.length)); index++) {
    for (const group of groups) {
      const item = group[index];
      if (!item || /교육생|연수생|교육과정|부트캠프|국비지원|국비교육/.test(item.title)) continue;
      try {
        const url = new URL(item.jobPostingUrl);
        const id = url.searchParams.get("rec_idx");
        if (url.protocol !== "https:" || url.hostname !== "www.saramin.co.kr" || !id || !/^\d+$/.test(id) || seen.has(id)) continue;
        seen.add(id); output.push(item);
        if (output.length >= limit) return output;
      } catch { /* 유효하지 않은 링크 제외 */ }
    }
  }
  return output;
}
type Dimension = "duties" | "skills" | "experience";
export interface Criterion {
  dimension: Dimension;
  requirement: string;
  evidence: string | null;
  relation: "match" | "partial" | "unknown" | "mismatch";
  mandatory: boolean;
}
export interface EvidencePosting extends DetailedPosting {
  assessment: "recommend" | "related" | "insufficient" | "reject";
  score: number | null;
  reason: string;
  criteria: Criterion[];
  coverage: number;
}
const weights: Record<Dimension, number> = { duties: 40, skills: 40, experience: 20 };
export function assessEvidence(raw: unknown, postings: DetailedPosting[], resume: string): EvidencePosting[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error("공고 조건 비교 응답이 없습니다.");
  const records = new Map<number, Record<string, unknown>[]>();
  for (const value of raw) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    const index = typeof item.index === "string" && /^\d+$/.test(item.index.trim()) ? Number(item.index) : item.index;
    if (typeof index === "number" && Number.isSafeInteger(index) && index >= 1 && index <= postings.length) records.set(index, [...(records.get(index) ?? []), item]);
  }
  return postings.map((posting, offset): EvidencePosting => {
    const items = records.get(offset + 1) ?? [];
    const fallback = (reason: string): EvidencePosting => ({ ...posting, assessment: "insufficient", score: null, reason, criteria: [], coverage: 0 });
    if (posting.detailStatus !== "available") return fallback("공고 상세 내용을 확보하지 못해 조건 비교를 보류했습니다.");
    if (items.length !== 1) return fallback("AI 응답의 공고 순번이 누락되거나 중복되어 평가를 보류했습니다.");
    const item = items[0];
    if (!Array.isArray(item.criteria)) return fallback("공고 조건별 비교 응답이 없어 평가를 보류했습니다.");
    const source = [posting.title, posting.careerText, posting.educationText, posting.description].filter(Boolean).join(" ");
    const criteria: Criterion[] = [];
    const seen = new Set<string>();
    for (const value of item.criteria.slice(0, 18)) {
      if (!value || typeof value !== "object") continue;
      const record = value as Record<string, unknown>;
      const dimension = record.dimension;
      const requirement = verifiedQuote(record.requirement, source);
      if ((dimension !== "duties" && dimension !== "skills" && dimension !== "experience") || !requirement || seen.has(requirement)) continue;
      seen.add(requirement);
      const evidence = verifiedQuote(record.evidence, resume);
      const relation = evidence && ["match", "partial", "mismatch"].includes(String(record.relation)) ? record.relation as Criterion["relation"] : "unknown";
      criteria.push({ dimension, requirement, evidence, relation, mandatory: record.mandatory === true });
    }
    if (!criteria.length) return fallback("원문에서 확인 가능한 비교 근거가 없어 평가를 보류했습니다.");
    let score = 0, covered = 0;
    for (const dimension of Object.keys(weights) as Dimension[]) {
      const conditions = criteria.filter(criterion => criterion.dimension === dimension);
      if (!conditions.length) continue;
      score += weights[dimension] * conditions.reduce((sum, criterion) => sum + (criterion.relation === "match" ? 1 : criterion.relation === "partial" ? 0.5 : 0), 0) / conditions.length;
      covered += weights[dimension] * conditions.filter(criterion => criterion.relation !== "unknown").length / conditions.length;
    }
    const mismatch = criteria.some(criterion => criterion.mandatory && criterion.relation === "mismatch");
    const assessment = mismatch ? "reject" : covered < 25 ? "insufficient" : score >= 65 && covered >= 60 ? "recommend" : score >= 30 ? "related" : criteria.some(criterion => criterion.relation === "unknown") ? "insufficient" : "reject";
    const count = (relation: Criterion["relation"]) => criteria.filter(criterion => criterion.relation === relation).length;
    const reason = `확인된 조건 ${criteria.length}개: 일치 ${count("match")}개, 관련 경험 ${count("partial")}개, 추가 확인 ${count("unknown")}개, 명시적 불일치 ${count("mismatch")}개.${mismatch ? " 필수 조건과의 명시적 불일치가 있습니다." : " 이력서에 없는 내용은 경험이 없다고 단정하지 않습니다."}`;
    return { ...posting, assessment, score: covered < 25 ? null : Math.round(score), reason, criteria, coverage: Math.round(covered) };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}
