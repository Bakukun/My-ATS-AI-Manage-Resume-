import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
const mocks = vi.hoisted(() => ({ where: vi.fn(), scrape: vi.fn(), getAI: vi.fn(() => { throw new Error("AI must not be called"); }) }));
vi.mock("@workspace/db", () => ({ db: { select: () => ({ from: () => ({ where: mocks.where }) }) }, resumesTable: { id: "id", userId: "userId" } }));
vi.mock("drizzle-orm", () => ({ eq: (column: unknown, value: unknown) => ({ column, value }), and: (...conditions: unknown[]) => conditions }));
vi.mock("../middlewares/auth", () => ({ requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => { req.session = { userId: 7 } as typeof req.session; next(); } }));
vi.mock("../lib/job-scrapers", () => ({ scrapeSaramin: mocks.scrape }));
vi.mock("../lib/openai", () => ({ getAI: mocks.getAI }));
vi.mock("../lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
import router from "./recommended-postings";
const app = express(); app.use(express.json()); app.use("/api", router);
const posting = { source: "saramin", name: "회사", title: "AWS 엔지니어", jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=123" };
describe("키워드 공고 API", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.where.mockResolvedValue([{ id: 1, content: "AWS 운영 경험", coverLetter: "", careerAnalysisResult: "broken" }]); mocks.scrape.mockResolvedValue([posting]); });
  it("분석 결과가 없어도 원문 검색어로 조회하며 AI를 호출하지 않는다", async () => {
    const response = await request(app).post("/api/resumes/1/recommended-postings");
    expect(response.status).toBe(200); expect(response.body.keywords).toEqual(["AWS"]);
    expect(response.body.postings).toEqual([{ ...posting, searchKeywords: ["AWS"] }]);
    expect(mocks.getAI).not.toHaveBeenCalled();
    expect(mocks.where).toHaveBeenCalledWith([{ column: "id", value: 1 }, { column: "userId", value: 7 }]);
  });
  it("사용자가 지정한 키워드는 그대로 검색한다", async () => {
    const response = await request(app).post("/api/resumes/1/recommended-postings").send({ keywords: ["기술영업"] });
    expect(response.body.keywords).toEqual(["기술영업"]); expect(mocks.scrape).toHaveBeenCalledWith("기술영업", 8);
  });
  it("잘못된 ID·소유권·검색어는 외부 조회 전에 거절한다", async () => {
    expect((await request(app).post("/api/resumes/0/recommended-postings")).status).toBe(400);
    expect((await request(app).post("/api/resumes/1/recommended-postings").send({ keywords: [1] })).status).toBe(400);
    mocks.where.mockResolvedValue([]);
    expect((await request(app).post("/api/resumes/1/recommended-postings")).status).toBe(404);
    expect(mocks.scrape).not.toHaveBeenCalled();
  });
  it("자동 추출 불가 시 직접 입력을 안내한다", async () => {
    mocks.where.mockResolvedValue([{ content: "특수 전문직 경력" }]);
    const response = await request(app).post("/api/resumes/1/recommended-postings");
    expect(response.body).toMatchObject({ status: "no_keywords", postings: [] }); expect(mocks.scrape).not.toHaveBeenCalled();
  });
  it("키워드 하나의 검색 실패가 다른 결과를 지우지 않는다", async () => {
    mocks.scrape.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce([posting]);
    const response = await request(app).post("/api/resumes/1/recommended-postings").send({ keywords: ["전략기획", "AWS"] });
    expect(response.status).toBe(200); expect(response.body.postings).toHaveLength(1);
    expect(response.body.postings[0].searchKeywords).toEqual(["AWS"]);
  });
  it("빈 검색은 AI 오류가 아닌 검색 결과 없음으로 반환한다", async () => {
    mocks.scrape.mockResolvedValue([]);
    const response = await request(app).post("/api/resumes/1/recommended-postings");
    expect(response.body).toMatchObject({ status: "no_results", postings: [] }); expect(mocks.getAI).not.toHaveBeenCalled();
  });
});
