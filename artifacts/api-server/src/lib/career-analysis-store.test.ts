import { beforeEach, describe, expect, it, vi } from "vitest";
import { careerInputHash } from "./career-analysis-state";

const memory = vi.hoisted(() => ({ rows: new Map<number, any>(), queue: Promise.resolve() }));
vi.mock("drizzle-orm", () => ({
  eq: (column: string, value: unknown) => ({ column, value }),
  and: (...conditions: unknown[]) => conditions,
}));
vi.mock("@workspace/db", () => {
  const matches = (row: any, condition: any): boolean => Array.isArray(condition)
    ? condition.every(item => matches(row, item))
    : row[condition.column] === condition.value;
  const tx = {
    select: () => ({ from: () => ({ where: (condition: unknown) => ({
      for: async () => [...memory.rows.values()].filter(row => matches(row, condition)).map(row => ({ ...row })),
    }) }) }),
    update: () => ({ set: (updates: object) => ({ where: (condition: unknown) => {
      const changed: any[] = [];
      for (const row of memory.rows.values()) {
        if (matches(row, condition)) {
          Object.assign(row, updates);
          changed.push({ ...row });
        }
      }
      return { returning: async () => changed };
    } }) }),
  };
  return {
    resumesTable: { id: "id", userId: "userId" },
    db: { transaction: (callback: (connection: typeof tx) => unknown) => {
      // DB의 행 잠금을 모사해 동시에 들어온 요청을 순차 처리한다.
      const task = memory.queue.then(() => callback(tx));
      memory.queue = task.then(() => undefined, () => undefined);
      return task;
    } },
  };
});

import { claimCareerAnalysis, finishCareerAnalysis, getCareerState, updateResumePreservingAnalysis } from "./career-analysis-store";

const savedResult = {
  strengths: [{ title: "기술 경험", evidence: "이력서 근거" }], recommendedJobs: [{ job: "개발자" }],
  summary: "원래 분석", salaryGuide: { min: 5000, max: 7000 }, typoIssues: [{ found: "오타", suggestion: "수정" }],
};

function seed(overrides: object = {}) {
  memory.rows.set(1, {
    id: 1, userId: 7, title: "이력서", content: "AWS 프로젝트", coverLetter: null,
    careerAnalysisResult: JSON.stringify(savedResult), careerAnalyzedAt: new Date("2026-11-01T00:00:00Z"),
    careerAnalysisInputHash: null, careerAnalysisPendingToken: null, careerAnalysisPendingAt: null, careerAnalysisError: null,
    ...overrides,
  });
}

describe("분석 결과 보존과 수정 후 재분석", () => {
  beforeEach(() => { memory.rows.clear(); memory.queue = Promise.resolve(); seed(); });

  it("예전 결과는 현재 저장본 기준으로 고정하고 연봉·표기점검·분석일을 보존한다", async () => {
    const state = await getCareerState(1, 7);
    expect(state).toMatchObject({ canAnalyze: false, needsReanalysis: false, result: savedResult, analyzedAt: "2026-11-01T00:00:00.000Z" });
    expect((await claimCareerAnalysis(1, 7)).kind).toBe("cached");
    expect((await getCareerState(1, 7))?.result).toEqual(savedResult);
  });

  it("첫 조회 전 기존 이력서를 수정해도 수정 전 입력을 기준으로 결과를 보존한다", async () => {
    const oldHash = careerInputHash(memory.rows.get(1));
    await updateResumePreservingAnalysis(1, 7, { content: "수정된 경력" });
    expect(memory.rows.get(1).careerAnalysisInputHash).toBe(oldHash);
    expect(await getCareerState(1, 7)).toMatchObject({ canAnalyze: true, needsReanalysis: true, result: savedResult, inProgress: false });
  });

  it("희망연봉·사진 등 AI 입력 외 항목 수정과 같은 내용 재저장은 재분석을 허용하지 않는다", async () => {
    await updateResumePreservingAnalysis(1, 7, { desiredSalary: 9000, photoUrl: "photo.jpg" });
    await updateResumePreservingAnalysis(1, 7, { content: "<p>AWS 프로젝트</p>" });
    expect((await getCareerState(1, 7))?.canAnalyze).toBe(false);
  });

  it("수정 후 성공한 분석을 저장한 다음에는 재요청도 같은 결과를 반환한다", async () => {
    await updateResumePreservingAnalysis(1, 7, { content: "새 경력" });
    const job = await claimCareerAnalysis(1, 7);
    expect(job.kind).toBe("started");
    if (job.kind !== "started") throw new Error("분석 예약 실패");
    const nextResult = { ...savedResult, summary: "수정본 분석" };
    await finishCareerAnalysis(1, job.token, job.inputHash, nextResult, null);
    expect(await getCareerState(1, 7)).toMatchObject({ canAnalyze: false, needsReanalysis: false, result: nextResult });
    expect((await claimCareerAnalysis(1, 7)).kind).toBe("cached");
  });

  it("분석 중 수정되면 오래된 결과를 버리고 기존 결과와 다시 분석 가능 상태를 유지한다", async () => {
    await updateResumePreservingAnalysis(1, 7, { content: "첫 수정" });
    const job = await claimCareerAnalysis(1, 7);
    if (job.kind !== "started") throw new Error("분석 예약 실패");
    await updateResumePreservingAnalysis(1, 7, { content: "분석 도중 두 번째 수정" });
    await finishCareerAnalysis(1, job.token, job.inputHash, { ...savedResult, summary: "오래된 수정본" }, null);
    expect(await getCareerState(1, 7)).toMatchObject({ inProgress: false, canAnalyze: true, result: savedResult });
  });

  it("동시 요청 두 개는 한 번만 예약하고 이전 작업 토큰의 늦은 결과는 무시한다", async () => {
    seed({ careerAnalysisResult: null });
    const jobs = await Promise.all([claimCareerAnalysis(1, 7), claimCareerAnalysis(1, 7)]);
    expect(jobs.map(job => job.kind)).toEqual(["started", "running"]);
    const token = memory.rows.get(1).careerAnalysisPendingToken;
    await finishCareerAnalysis(1, "old-token", careerInputHash(memory.rows.get(1)), savedResult, null);
    expect(memory.rows.get(1).careerAnalysisPendingToken).toBe(token);
    expect(memory.rows.get(1).careerAnalysisResult).toBeNull();
  });

  it("분석 실패 후에는 기존 결과를 유지하고 같은 수정본으로 재시도할 수 있다", async () => {
    await updateResumePreservingAnalysis(1, 7, { coverLetter: "새 자기소개서" });
    const job = await claimCareerAnalysis(1, 7);
    if (job.kind !== "started") throw new Error("분석 예약 실패");
    await finishCareerAnalysis(1, job.token, job.inputHash, null, "AI 연결 실패");
    expect(await getCareerState(1, 7)).toMatchObject({ result: savedResult, error: "AI 연결 실패", canAnalyze: true });
    expect((await claimCareerAnalysis(1, 7)).kind).toBe("started");
  });

  it("서버 중단으로 남은 오래된 예약은 만료시켜 재시도를 허용한다", async () => {
    seed({ careerAnalysisResult: null, careerAnalysisPendingToken: "stale", careerAnalysisPendingAt: new Date(Date.now() - 11 * 60 * 1000) });
    expect(await getCareerState(1, 7)).toMatchObject({ inProgress: false, canAnalyze: true });
  });

  it("다른 사용자 요청은 결과 조회·예약·수정을 허용하지 않는다", async () => {
    expect(await getCareerState(1, 99)).toBeNull();
    expect((await claimCareerAnalysis(1, 99)).kind).toBe("missing");
    expect(await updateResumePreservingAnalysis(1, 99, { content: "다른 사용자" })).toBeNull();
  });
});
