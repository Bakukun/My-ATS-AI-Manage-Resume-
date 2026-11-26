import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
const mocks = vi.hoisted(() => ({ ai: vi.fn(), session: {} as Record<string, any>, questions: [] as Record<string, any>[], nextId: 10, tail: Promise.resolve() }));
vi.mock("drizzle-orm", () => ({ eq: (field: string, value: unknown) => ({ field, value }), and: (...conditions: unknown[]) => conditions }));
vi.mock("@workspace/db", () => {
  const sessionTable = { type: "session", id: "id", userId: "userId" }, questionTable = { type: "question", id: "id", sessionId: "sessionId", order: "order" }, companyTable = { type: "company", id: "id", userId: "userId" };
  const match = (row: any, conditions: any): boolean => Array.isArray(conditions) ? conditions.every(condition => match(row, condition)) : row[conditions.field] === conditions.value;
  function builder(operation: string, initial?: any) {
    let table = initial, conditions: any, values: any;
    let execution: Promise<any> | undefined;
    const execute = () => execution ??= Promise.resolve().then(() => {
      const source = table.type === "session" ? [mocks.session] : table.type === "question" ? mocks.questions : [{ id: 2, userId: 1, name: "회사", jobDescription: "React 개발" }];
      const rows = conditions ? source.filter(row => match(row, conditions)) : source;
      if (operation === "update") { rows.forEach(row => Object.assign(row, values)); return rows; }
      if (operation === "insert") { const added = (Array.isArray(values) ? values : [values]).map(value => ({ id: mocks.nextId++, answer: null, feedback: null, score: null, ...value })); mocks.questions.push(...added); return added; }
      return rows.map(row => ({ ...row }));
    });
    const chain: any = { from: (value: any) => { table = value; return chain; }, where: (value: any) => { conditions = value; return chain; }, orderBy: () => chain, for: () => chain, set: (value: any) => { values = value; return chain; }, values: (value: any) => { values = value; return chain; }, returning: execute, then: (resolve: any, reject: any) => execute().then(resolve, reject) };
    return chain;
  }
  const db: any = { select: () => builder("select"), update: (table: any) => builder("update", table), insert: (table: any) => builder("insert", table), transaction: (callback: any) => {
    const operation = mocks.tail.then(() => callback(db)); mocks.tail = operation.catch(() => undefined); return operation;
  } };
  return { db, interviewSessionsTable: sessionTable, interviewQuestionsTable: questionTable, companiesTable: companyTable };
});
vi.mock("../middlewares/auth", () => ({ requireAuth: (req: any, _res: any, next: () => void) => { req.session = { userId: Number(req.header("x-user-id") ?? 1) }; req.log = { error: vi.fn() }; next(); } }));
vi.mock("../lib/openai", () => ({ getAI: async () => ({ model: "test", openai: { chat: { completions: { create: mocks.ai } } } }) }));
import router from "./interview-turns";
const app = express(); app.use(express.json()); app.use("/api", router);
const answer = "React로 LLM 답변 스트리밍을 구현하겠습니다.";
const completion = () => ({ choices: [{ message: { content: JSON.stringify({ questions: [{ question: "스트리밍 답변의 출처를 어떤 방법으로 연결하시겠습니까?", answerQuote: "LLM 답변 스트리밍" }, { question: "스트리밍 중 오류가 발생하면 사용자에게 어떻게 알리시겠습니까?", answerQuote: "LLM 답변 스트리밍" }] }) } }] });
const turn = (questionId: number, value = answer) => request(app).post("/api/interviews/1/turn").send({ questionId, answer: value });
describe("질문별 면접 API", () => {
  beforeEach(() => {
    mocks.ai.mockReset(); mocks.ai.mockResolvedValue(completion()); mocks.nextId = 10; mocks.tail = Promise.resolve();
    mocks.session = { id: 1, userId: 1, companyId: 2, status: "questions_generated", interviewFlow: null };
    mocks.questions = [{ id: 1, sessionId: 1, order: 1, question: "React 경험을 설명해주세요.", answer: null }, { id: 2, sessionId: 1, order: 2, question: "협업 경험을 설명해주세요.", answer: null }];
  });
  it("기본 답변을 저장하고 꼬리 둘을 한 개씩 진행한 뒤 다음 기본 질문으로 간다", async () => {
    const first = await turn(1); expect(first.status).toBe(200); expect(first.body.progress).toMatchObject({ current: { id: 10 }, kind: "followup" });
    expect(mocks.questions[0].answer).toBe(answer); expect(mocks.ai.mock.calls[0][0].messages[1].content).toContain(answer);
    const second = await turn(10, "출처 ID를 함께 전달합니다."); expect(second.body.progress.current.id).toBe(11);
    const third = await turn(11, "오류 메시지를 표시합니다."); expect(third.body.progress.current.id).toBe(2);
    expect(mocks.ai).toHaveBeenCalledTimes(1);
  });
  it("같은 기본 답변 재전송은 꼬리질문을 중복 생성하지 않는다", async () => {
    await turn(1); const result = await turn(1);
    expect(result.status).toBe(200); expect(mocks.questions).toHaveLength(4); expect(mocks.ai).toHaveBeenCalledTimes(1);
  });
  it("미래 질문 답변과 다른 사용자 접근은 차단한다", async () => {
    expect((await turn(2)).status).toBe(409);
    expect((await request(app).get("/api/interviews/1/flow").set("x-user-id", "99")).status).toBe(404);
    expect(mocks.ai).not.toHaveBeenCalled(); expect(mocks.questions[1].answer).toBeNull();
  });
  it("AI 실패 시 답변을 보존하고 오류 대신 다음 기본 질문으로 넘어간다", async () => {
    mocks.ai.mockRejectedValueOnce(Object.assign(new Error("security_policy_blocked"), { status: 403 }));
    const response = await turn(1);
    expect(response.status).toBe(200); expect(response.body.progress.current.id).toBe(2);
    expect(response.body.notice).toContain("건너뛰었습니다");
    expect(mocks.questions[0].answer).toBe(answer);
    expect(JSON.parse(mocks.session.interviewFlow).groups["1"].status).toBe("skipped");
    const view = await request(app).get("/api/interviews/1/flow"); expect(view.body.progress.current.id).toBe(2);
    expect(mocks.ai).toHaveBeenCalledTimes(1);
  });
  it("유효한 답변 기반 꼬리가 없으면 재시도 없이 생략한다", async () => {
    mocks.ai.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ questions: [] }) } }] });
    expect((await turn(1)).body.progress.current.id).toBe(2);
    expect(mocks.questions).toHaveLength(2);
  });
  it("이미 실패로 멈춘 면접을 조회하면 이어가고 마지막 생략은 평가 가능 상태가 된다", async () => {
    mocks.questions[0].answer = answer;
    mocks.session.interviewFlow = JSON.stringify({ version: 1, roots: [1, 2], groups: { "1": { status: "failed", ids: [], error: "과거 실패" } } });
    expect((await request(app).get("/api/interviews/1/flow")).body.progress.current.id).toBe(2);
    mocks.ai.mockRejectedValueOnce(new Error("timeout"));
    const finished = await turn(2, "협업 답변입니다.");
    expect(finished.body.progress.done).toBe(true); expect(finished.body.status).toBe("answers_submitted");
    expect(mocks.questions[0].answer).toBe(answer);
  });
  it("생성 시간이 만료되면 토큰을 해제하고 다음 질문을 반환한다", async () => {
    mocks.questions[0].answer = answer;
    mocks.session.interviewFlow = JSON.stringify({ version: 1, roots: [1, 2], groups: { "1": { status: "generating", ids: [], token: "expired", startedAt: 1 } } });
    const view = await request(app).get("/api/interviews/1/flow");
    expect(view.body.progress.current.id).toBe(2); expect(view.body.flow.groups["1"].token).toBeUndefined();
  });
  it("동시 제출이 있어도 꼬리질문 생성은 한 번만 실행한다", async () => {
    let resolveAI!: (value: any) => void, started!: () => void;
    const began = new Promise<void>(resolve => { started = resolve; });
    mocks.ai.mockImplementationOnce(() => { started(); return new Promise(resolve => { resolveAI = resolve; }); });
    const pending = turn(1).then(response => response);
    await began;
    expect((await turn(1)).status).toBe(409);
    resolveAI(completion()); expect((await pending).status).toBe(200);
    expect(mocks.ai).toHaveBeenCalledTimes(1); expect(mocks.questions).toHaveLength(4);
  });
});
