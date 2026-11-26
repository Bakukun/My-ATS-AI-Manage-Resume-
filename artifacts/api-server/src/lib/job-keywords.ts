import type { ScrapedPosting } from "./job-scrapers";

// 이력서에 실제 등장하는 용어만 제안한다. 목록 밖 직무는 화면에서 직접 검색할 수 있다.
const terms = [
  "전략기획", "사업기획", "사업개발", "프로젝트 관리", "프로젝트관리", "프리세일즈", "기술영업", "서비스 기획", "서비스기획", "IT 컨설팅", "IT컨설팅",
  "클라우드", "DevOps", "백엔드", "프론트엔드", "풀스택", "데이터 분석", "데이터분석", "데이터 엔지니어", "머신러닝", "딥러닝", "정보보안", "네트워크", "임베디드",
  "AWS", "Azure", "Kubernetes", "Docker", "Terraform", "React", "Spring", "Python", "Java", "JavaScript", "TypeScript", "SQL", "C++", "C#", "SAP", "ERP",
  "회계", "재무", "인사", "마케팅", "디지털 마케팅", "영업관리", "물류", "구매", "품질관리", "생산관리", "기구설계", "회로설계", "AutoCAD", "CAD", "UX", "UI", "디자인", "간호", "연구개발",
];
const compact = (value: string) => value.toLowerCase().replace(/\s+/g, "");
function occurrence(text: string, term: string): number {
  if (/^[A-Za-z0-9+#]+$/.test(term)) {
    // Java와 JavaScript, SQL과 NoSQL을 서로 같은 기술로 추출하지 않는다.
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(^|[^A-Za-z0-9])(${escaped})(?=$|[^A-Za-z0-9])`, "i").exec(text);
    return match ? match.index + match[1].length : -1;
  }
  return compact(text).indexOf(compact(term));
}
export function extractResumeKeywords(text: string, analysis: unknown): string[] {
  const strengthText = analysis && typeof analysis === "object" && "strengths" in analysis && Array.isArray(analysis.strengths)
    ? analysis.strengths.flatMap((value: unknown) => value && typeof value === "object" && "title" in value && typeof value.title === "string" ? [value.title] : []).join(" ") : "";
  const candidates = terms.map((term, order) => ({ term, order, position: occurrence(text, term), strength: occurrence(strengthText, term) >= 0 }))
    .filter(item => item.position >= 0)
    .sort((a, b) => Number(b.strength) - Number(a.strength) || a.order - b.order);
  const seen = new Set<string>();
  return candidates.flatMap(item => {
    const key = compact(item.term);
    if (seen.has(key)) return [];
    seen.add(key); return [item.term];
  }).slice(0, 6);
}
export function parseSelectedKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > 6 || !raw.length) throw new Error("검색 키워드를 1~6개 입력해주세요.");
  const queries: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") throw new Error("검색 키워드 형식이 올바르지 않습니다.");
    const query = value.trim().replace(/\s+/g, " ");
    if (query.length < 2 || query.length > 30 || /[\x00-\x1f<>]/.test(query)) throw new Error("검색 키워드는 각각 2~30자로 입력해주세요.");
    if (!queries.includes(query)) queries.push(query);
  }
  return queries;
}
export interface KeywordPosting extends ScrapedPosting { searchKeywords: string[] }
export function selectKeywordPostings(groups: ScrapedPosting[][], keywords: string[], limit = 16): KeywordPosting[] {
  const unique = new Map<string, KeywordPosting>();
  const orderedIds: string[][] = [];
  groups.forEach((group, groupIndex) => {
    const query = keywords[groupIndex];
    if (!query) return;
    const relevance = (title: string) => query.toLowerCase().split(/\s+/).filter(term => term.length >= 2 && title.toLowerCase().includes(term)).length;
    const ids: string[] = [];
    for (const posting of [...group].sort((a, b) => relevance(b.title) - relevance(a.title))) {
      if (/교육생|연수생|교육과정|부트캠프|국비지원|국비교육/.test(posting.title)) continue;
      try {
        const url = new URL(posting.jobPostingUrl);
        const id = url.searchParams.get("rec_idx");
        if (url.protocol !== "https:" || url.hostname !== "www.saramin.co.kr" || !id || !/^\d+$/.test(id)) continue;
        const existing = unique.get(id);
        if (existing && !existing.searchKeywords.includes(query)) existing.searchKeywords.push(query);
        if (!existing) unique.set(id, { ...posting, searchKeywords: [query] });
        if (!ids.includes(id)) ids.push(id);
      } catch { /* 유효하지 않은 공고 링크 제외 */ }
    }
    orderedIds.push(ids);
  });
  const selected = new Set<string>();
  for (let index = 0; index < Math.max(0, ...orderedIds.map(ids => ids.length)); index++) {
    for (const ids of orderedIds) {
      const id = ids[index];
      if (id) selected.add(id);
      if (selected.size >= limit) return [...selected].map(id => unique.get(id)!);
    }
  }
  return [...selected].map(id => unique.get(id)!);
}
