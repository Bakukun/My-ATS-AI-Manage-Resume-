import { describe, expect, it } from "vitest";
import { extractResumeKeywords, parseSelectedKeywords, selectKeywordPostings } from "./job-keywords";
const posting = { source: "saramin" as const, name: "회사", title: "전략기획 담당자", jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=1" };
describe("키워드 공고 검색", () => {
  it("이력서에 있는 용어만 추출하고 기존 강점에서 확인된 용어를 먼저 제안한다", () => {
    const keywords = extractResumeKeywords("전략기획 및 AWS 운영, Python 개발", { strengths: [{ title: "AWS 운영 역량" }, { title: "Azure 전문가" }] });
    expect(keywords[0]).toBe("AWS"); expect(keywords).toContain("전략기획"); expect(keywords).not.toContain("Azure");
  });
  it("기술 이름 일부가 다른 기술 이름으로 오인되지 않는다", () => {
    const keywords = extractResumeKeywords("JavaScript, NoSQL, C++ 개발", null);
    expect(keywords).toContain("JavaScript"); expect(keywords).toContain("C++");
    expect(keywords).not.toContain("Java"); expect(keywords).not.toContain("SQL");
  });
  it("띄어쓰기 차이는 통합하고 최대 여섯 개만 제안한다", () => {
    const keywords = extractResumeKeywords("프로젝트관리 서비스기획 AWS Azure Docker React Python Java SQL", null);
    expect(keywords.filter(value => value.replace(/\s/g, "") === "프로젝트관리")).toHaveLength(1);
    expect(keywords).toHaveLength(6);
  });
  it("자동 추출 목록에 없는 분야는 빈 제안을 반환한다", () => { expect(extractResumeKeywords("특수 전문직 이력", null)).toEqual([]); });
  it("직접 입력한 검색어를 검증하고 중복을 제거한다", () => {
    expect(parseSelectedKeywords([" 특수 전문직 ", "특수 전문직"])).toEqual(["특수 전문직"]);
    for (const invalid of [[], Array(7).fill("기획"), ["a"], [7], ["x".repeat(31)], "AWS"]) expect(() => parseSelectedKeywords(invalid)).toThrow();
  });
  it("중복 공고에 검색어를 모으고 교육 모집과 잘못된 링크를 제외한다", () => {
    const results = selectKeywordPostings([[posting, { ...posting, title: "교육생 모집", jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=2" }], [posting, { ...posting, jobPostingUrl: "https://fake.example/?rec_idx=3" }]], ["전략기획", "사업개발"]);
    expect(results).toEqual([{ ...posting, searchKeywords: ["전략기획", "사업개발"] }]);
    expect(results[0]).not.toHaveProperty("score");
  });
  it("검색어별로 번갈아 선택해 한 분야에만 치우치지 않는다", () => {
    const item = (id: number) => ({ ...posting, jobPostingUrl: `https://www.saramin.co.kr/?rec_idx=${id}` });
    expect(selectKeywordPostings([[item(1), item(2)], [item(3)]], ["기획", "개발"], 2).map(value => value.jobPostingUrl)).toEqual([item(1).jobPostingUrl, item(3).jobPostingUrl]);
  });
});
