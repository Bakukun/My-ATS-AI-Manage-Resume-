import { describe, expect, it } from "vitest";
import { loadInterviewFlow, interviewProgress, parseFollowUps, GENERATION_LEASE_MS, type TurnQuestion } from "./interview-flow";
const main: TurnQuestion[] = [{ id: 1, question: "React 경험을 설명해주세요.", order: 1, answer: null }, { id: 2, question: "협업 경험을 설명해주세요.", order: 2, answer: null }];
describe("면접 한 질문씩 진행", () => {
  it("기본 질문 순서를 유지하고 답변 전에는 다음 질문으로 가지 않는다", () => {
    const flow = loadInterviewFlow(null, [...main].reverse());
    expect(flow.roots).toEqual([1, 2]);
    expect(interviewProgress(flow, main)).toMatchObject({ current: { id: 1 }, kind: "main", done: false });
  });
  it("기본 답변 → 꼬리질문 두 개 → 다음 기본 질문 순으로 진행하고 저장 상태를 복원한다", () => {
    const flow = loadInterviewFlow(null, main);
    flow.groups["1"] = { status: "ready", ids: [11, 12] };
    const questions = [{ ...main[0], answer: "React로 스트리밍합니다." }, main[1], { id: 11, question: "방법을 설명해주세요.", order: 1000, answer: null }, { id: 12, question: "검증 방법은 무엇인가요?", order: 1001, answer: null }];
    expect(interviewProgress(flow, questions)).toMatchObject({ current: { id: 11 }, kind: "followup", followUpIndex: 1 });
    questions[2].answer = "출처를 연결합니다.";
    const restored = loadInterviewFlow(JSON.stringify(flow), questions);
    expect(interviewProgress(restored, questions)).toMatchObject({ current: { id: 12 }, followUpIndex: 2 });
    questions[3].answer = "근거 문장을 검증합니다.";
    expect(interviewProgress(restored, questions)).toMatchObject({ current: { id: 2 }, kind: "main", completedRoots: 1 });
  });
  it("생성 중에는 기다리고 시간이 초과되면 다음 기본 질문으로 간다", () => {
    const flow = loadInterviewFlow(null, main);
    flow.groups["1"] = { status: "generating", ids: [], token: "claim", startedAt: 100 };
    const questions = [{ ...main[0], answer: "저장된 답변" }, main[1]];
    expect(interviewProgress(flow, questions, 101).busy).toBe(true);
    expect(interviewProgress(flow, questions, 101 + GENERATION_LEASE_MS)).toMatchObject({ busy: false, current: { id: 2 } });
  });
  it("모든 기본·꼬리 답변이 있어야 완료된다", () => {
    const flow = loadInterviewFlow(null, main.slice(0, 1)); flow.groups["1"] = { status: "ready", ids: [11] };
    const questions = [{ ...main[0], answer: "답변" }, { id: 11, question: "꼬리", order: 1000, answer: "상세 답변" }];
    expect(interviewProgress(flow, questions)).toMatchObject({ current: null, done: true, completedRoots: 1 });
  });
});
describe("답변 기반 꼬리질문", () => {
  const answer = "React로 LLM 답변 스트리밍과 원문 근거 하이라이팅을 구현하겠습니다.";
  it("React 구현 주장에 근거한 질문을 최대 두 개만 반환한다", () => {
    const question = "스트리밍 중 답변과 원문 출처를 어떤 식별자로 연결하시겠습니까?";
    const result = parseFollowUps({ questions: [{ question, answerQuote: "LLM 답변 스트리밍" }, { question: "출처가 누락되었을 때 사용자에게 어떻게 알리시겠습니까?", answerQuote: "원문 근거 하이라이팅" }, { question: "추가 질문을 생성하면 안됩니다.", answerQuote: "React" }] }, answer, "기본 질문");
    expect(result).toHaveLength(2); expect(result[0]).toContain("LLM 답변 스트리밍");
  });
  it("답변에 없는 근거와 중복 질문을 거절한다", () => {
    const question = "구체적인 스트리밍 구현 방식을 설명해주세요.";
    expect(() => parseFollowUps({ questions: [{ question, answerQuote: "Kubernetes 운영 경험" }] }, answer, "기본 질문")).toThrow();
    expect(parseFollowUps({ questions: [{ question, answerQuote: "React" }, { question, answerQuote: "React" }] }, answer, "기본 질문")).toHaveLength(1);
  });
});

describe("꼬리질문 실패 시 생략", () => {
  it("이전 실패 상태도 다음 기본 질문으로 진행한다", () => {
    const flow = loadInterviewFlow(null, main); flow.groups["1"] = { status: "failed", ids: [], error: "생성 실패" };
    expect(interviewProgress(flow, [{ ...main[0], answer: "보존할 답변" }, main[1]])).toMatchObject({ current: { id: 2 }, completedRoots: 1 });
  });
  it("마지막 기본 질문의 꼬리가 생략되면 완료되지만 미답변 기본 질문은 건너뛰지 않는다", () => {
    const flow = loadInterviewFlow(null, main.slice(0, 1)); flow.groups["1"] = { status: "skipped", ids: [] };
    expect(interviewProgress(flow, main.slice(0, 1)).done).toBe(false);
    expect(interviewProgress(flow, [{ ...main[0], answer: "답변" }])).toMatchObject({ done: true, current: null });
  });
});
