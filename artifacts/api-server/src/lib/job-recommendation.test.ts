import { describe, expect, it } from "vitest";
import { assessEvidence, parseSearchProfile, selectCandidatePool } from "./job-recommendation";
import type { DetailedPosting } from "./job-posting-details";
const resume = "IT 전략기획 사업관리 경험 10년 이상";
const posting: DetailedPosting = { source: "saramin", name: "회사", title: "IT 전략기획", jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=1", description: "담당업무: IT 전략기획. 역량: 사업관리 경험. 경력: 10년 이상", detailStatus: "available" };
const criteria = [
  { dimension: "duties", requirement: "IT 전략기획", evidence: "IT 전략기획", relation: "match", mandatory: false },
  { dimension: "skills", requirement: "사업관리 경험", evidence: "사업관리 경험", relation: "match", mandatory: false },
  { dimension: "experience", requirement: "10년 이상", evidence: "10년 이상", relation: "match", mandatory: true },
];
describe("근거 기반 추천", () => {
  it("이력서 원문 근거 없는 검색어 응답은 거절한다", () => {
    expect(() => parseSearchProfile({ queries: ["개발자"], evidence: ["없는 경력"] }, resume)).toThrow();
    expect(parseSearchProfile({ queries: ["IT 전략기획", "IT 전략기획", "사업관리"], evidence: ["IT 전략기획"] }, resume).queries).toEqual(["IT 전략기획", "사업관리"]);
  });
  it("검색어별 균등 수집, 중복 제거 및 교육 모집 제외", () => {
    const second = { ...posting, jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=2" };
    const result = selectCandidatePool([[posting, { ...posting, title: "교육생 모집", jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=3" }], [second, posting]], 2);
    expect(result).toEqual([posting, second]);
  });
  it("AI 총점 대신 서버 가중치로 계산한다", () => {
    const [result] = assessEvidence([{ index: 1, score: 0, assessment: "reject", criteria }], [posting], resume);
    expect(result).toMatchObject({ score: 100, assessment: "recommend", coverage: 100 });
  });
  it("이력서에 없는 경험은 명시적 불일치로 처리하지 않는다", () => {
    const [result] = assessEvidence([{ index: 1, criteria: criteria.map(item => ({ ...item, evidence: "없는 경력", relation: "mismatch", mandatory: true })) }], [posting], resume);
    expect(result.assessment).toBe("insufficient");
    expect(result.criteria.every(item => item.relation === "unknown")).toBe(true);
    expect(result.score).toBeNull();
  });
  it("공고에 없는 요구사항은 채점하지 않는다", () => {
    const [result] = assessEvidence([{ index: 1, criteria: [{ ...criteria[0], requirement: "자바 개발 필수" }] }], [posting], resume);
    expect(result.assessment).toBe("insufficient");
    expect(result.criteria).toEqual([]);
  });
  it("전이 가능한 경험은 관련 공고로 표시한다", () => {
    const [result] = assessEvidence([{ index: 1, criteria: criteria.map(item => ({ ...item, relation: "partial" })) }], [posting], resume);
    expect(result).toMatchObject({ score: 50, assessment: "related" });
  });
  it("필수 조건의 명시적 충돌은 추천에서 제외한다", () => {
    const [result] = assessEvidence([{ index: 1, criteria: criteria.map((item, index) => index === 2 ? { ...item, relation: "mismatch" } : item) }], [posting], resume);
    expect(result).toMatchObject({ score: 80, assessment: "reject" });
  });
  it("상세 미확보·누락·중복 순번은 추천으로 만들지 않는다", () => {
    expect(assessEvidence([{ index: 1, criteria }], [{ ...posting, detailStatus: "unavailable" }], resume)[0].assessment).toBe("insufficient");
    expect(assessEvidence([{ index: 2, criteria }], [posting], resume)[0].assessment).toBe("insufficient");
    expect(assessEvidence([{ index: 1, criteria }, { index: 1, criteria }], [posting], resume)[0].assessment).toBe("insufficient");
  });
});
