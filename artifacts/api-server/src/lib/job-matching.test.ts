import { describe, expect, it } from "vitest";
import { selectPostingMatches, uniquePostings, assessAllPostings, isRecommendedPosting } from "./job-matching";
import type { ScrapedPosting } from "./job-scrapers";

const postings: ScrapedPosting[] = Array.from({ length: 7 }, (_, index) => ({
  source: "saramin", name: `기업 ${index}`, title: "개발자", jobPostingUrl: `https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=${index + 1}`,
}));

describe("공고 추천 결과 검증", () => {
  it("유효한 순번만 연결하고 중복·범위 밖 점수를 제외한 뒤 5개를 점수순으로 반환한다", () => {
    const matches = selectPostingMatches([
      ...postings.map((_, index) => ({ index: index + 1, score: 70 + index, reason: "경험 근거" })),
      { index: 1, score: 99, reason: "중복" },
      { index: 99, score: 99, reason: "없는 공고" },
      { index: 1, score: 101, reason: "범위 밖 점수" },
    ], postings);
    expect(matches).toHaveLength(5);
    expect(matches.map(match => match.score)).toEqual([76, 75, 74, 73, 72]);
    expect(selectPostingMatches([{ index: 1, score: 101, reason: "오류" }, { index: 2, score: 80, reason: "유효" }], postings)).toHaveLength(1);
  });

  it("추적 파라미터가 다른 동일 공고를 합치고 개별 공고 ID가 없는 링크를 제외한다", () => {
    expect(uniquePostings([
      postings[0], { ...postings[0], jobPostingUrl: `${postings[0].jobPostingUrl}&tracking=abc` },
      { ...postings[1], jobPostingUrl: "https://www.saramin.co.kr/zf_user/search/recruit" },
      { ...postings[1], jobPostingUrl: "https://fake.example/?rec_idx=2" },
    ])).toEqual([postings[0]]);
  });

  it("비정상 AI 결과를 성공한 빈 추천으로 처리하지 않는다", () => {
    expect(() => selectPostingMatches(null, postings)).toThrow();
    expect(() => selectPostingMatches([{ index: 99, score: 90, reason: "오류" }], postings)).toThrow();
    expect(selectPostingMatches([], postings)).toEqual([]);
  });
});


describe("공고별 평가 검증", () => {
  it("빈 응답은 거절하고 중복 순번은 어느 결과도 임의로 선택하지 않는다", () => {
    expect(() => assessAllPostings([], postings)).toThrow();
    const result = assessAllPostings([{ index: 1, assessment: "recommend", score: 80, reason: "경험 일치" }, { index: 1, assessment: "reject", score: 20, reason: "중복" }], postings.slice(0, 2));
    expect(result.every(item => item.assessment === "insufficient")).toBe(true);
  });

  it("정보 부족에는 점수를 붙이지 않고 65점 이상 추천만 선택한다", () => {
    const results = assessAllPostings([
      { index: 1, assessment: "recommend", score: 80, reason: "경험 일치" },
      { index: 2, assessment: "recommend", score: 40, reason: "낮은 적합도" },
      { index: 3, assessment: "insufficient", score: 100, reason: "본문 수집 실패" },
    ], postings.slice(0, 3));
    expect(results.filter(isRecommendedPosting)).toHaveLength(1);
    expect(results.find(posting => posting.assessment === "insufficient")?.score).toBeNull();
  });
});

 describe("점수 형식 복구", () => {
  it.each([85, "85", "85점", "85/100", "85 / 100", "85%", " 85.4점 "])("명확한 숫자 표현 %s를 변환한다", score => {
    const [result] = assessAllPostings([{ index: 1, assessment: "recommend", score, reason: "경험 일치" }], postings.slice(0, 1));
    expect(result.score).toBe(85);
    expect(isRecommendedPosting(result)).toBe(true);
  });
  it.each([null, undefined, "", "정보 부족", "약 85점 이상", "85/200", true, {}, [], -1, 101, Infinity, NaN])("유효하지 않은 점수 %s는 평가 보류한다", score => {
    const [result] = assessAllPostings([{ index: 1, assessment: "recommend", score, reason: "검토 근거" }], postings.slice(0, 1));
    expect(result.assessment).toBe("insufficient");
    expect(result.score).toBeNull();
    expect(result.reason).toContain("평가를 보류");
    expect(isRecommendedPosting(result)).toBe(false);
  });
  it("점수가 없는 공고와 함께 정상 평가를 보존한다", () => {
    const results = assessAllPostings([
      { index: 1, assessment: "recommend", score: "82점", reason: "경험 일치" },
      { index: 2, assessment: "reject", score: null, reason: "정보 부족" },
      { index: 3, assessment: "recommend", score: 76, reason: "직무 일치" },
    ], postings.slice(0, 3));
    expect(results.filter(isRecommendedPosting).map(result => result.score)).toEqual([82, 76]);
    expect(results).toHaveLength(3);
  });
});

describe("실제 응답 회귀 검증", () => {
  it("미추천 null 점수를 유지하고 숫자 문자열 순번을 원본에 연결한다", () => {
    const result = assessAllPostings([{ index: "1", assessment: "reject", score: null, reason: "교육생 모집" }], postings.slice(0, 1));
    expect(result[0]).toMatchObject({ assessment: "reject", score: null, reason: "교육생 모집", jobPostingUrl: postings[0].jobPostingUrl });
  });
  it("순번이 없는 항목을 배열 위치로 추측하지 않고 다른 정상 추천을 유지한다", () => {
    const result = assessAllPostings([
      { index: null, assessment: "recommend", score: 99, reason: "연결 불가" },
      { index: 2, assessment: "recommend", score: 80, reason: "경험 일치" },
    ], postings.slice(0, 2));
    expect(result.filter(isRecommendedPosting)).toEqual([expect.objectContaining({ jobPostingUrl: postings[1].jobPostingUrl, score: 80 })]);
    expect(result.find(item => item.jobPostingUrl === postings[0].jobPostingUrl)?.reason).toContain("순번");
  });
});
