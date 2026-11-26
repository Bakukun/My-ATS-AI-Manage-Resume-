import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, resumesTable, type Resume } from "@workspace/db";
import { careerInputHash, readCareerResult } from "./career-analysis-state";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const PENDING_TIMEOUT_MS = 10 * 60 * 1000;

// 기존 분석은 현재 저장된 결과와 입력을 기준으로 보존한다. 분석 시각은 바꾸지 않는다.
async function prepareResume(tx: Transaction, resume: Resume): Promise<Resume> {
  const updates: Partial<Resume> = {};
  if (readCareerResult(resume.careerAnalysisResult) && !resume.careerAnalysisInputHash) {
    updates.careerAnalysisInputHash = careerInputHash(resume);
  }
  if (resume.careerAnalysisPendingToken && (!resume.careerAnalysisPendingAt || Date.now() - resume.careerAnalysisPendingAt.getTime() > PENDING_TIMEOUT_MS)) {
    updates.careerAnalysisPendingToken = null;
    updates.careerAnalysisPendingAt = null;
    updates.careerAnalysisError = "분석이 중단되었습니다. 다시 시도해주세요.";
  }
  if (!Object.keys(updates).length) return resume;
  const [updated] = await tx.update(resumesTable).set(updates).where(eq(resumesTable.id, resume.id)).returning();
  return updated;
}

function serializeCareerState(resume: Resume) {
  const result = readCareerResult(resume.careerAnalysisResult);
  const needsReanalysis = !!result && resume.careerAnalysisInputHash !== careerInputHash(resume);
  const inProgress = !!resume.careerAnalysisPendingToken;
  return {
    inProgress,
    error: resume.careerAnalysisError,
    analyzedAt: resume.careerAnalyzedAt?.toISOString() ?? null,
    result,
    needsReanalysis,
    canAnalyze: !inProgress && (!result || needsReanalysis),
  };
}

export async function getCareerState(id: number, userId: number) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(resumesTable).where(and(eq(resumesTable.id, id), eq(resumesTable.userId, userId))).for("update");
    if (!row) return null;
    return serializeCareerState(await prepareResume(tx, row));
  });
}

// 행 잠금으로 여러 탭이나 서버에서 같은 분석을 동시에 시작하지 못하게 한다.
export async function claimCareerAnalysis(id: number, userId?: number) {
  return db.transaction(async tx => {
    const condition = userId === undefined ? eq(resumesTable.id, id) : and(eq(resumesTable.id, id), eq(resumesTable.userId, userId));
    const [row] = await tx.select().from(resumesTable).where(condition).for("update");
    if (!row) return { kind: "missing" as const };
    const resume = await prepareResume(tx, row);
    if (resume.careerAnalysisPendingToken) return { kind: "running" as const };
    const state = serializeCareerState(resume);
    if (!state.canAnalyze) return { kind: "cached" as const, state };
    const token = randomUUID();
    await tx.update(resumesTable).set({
      careerAnalysisPendingToken: token,
      careerAnalysisPendingAt: new Date(),
      careerAnalysisError: null,
    }).where(eq(resumesTable.id, id));
    return { kind: "started" as const, resume, token, inputHash: careerInputHash(resume) };
  });
}

export async function finishCareerAnalysis(id: number, token: string, inputHash: string, result: unknown, error: string | null) {
  return db.transaction(async tx => {
    const [resume] = await tx.select().from(resumesTable).where(eq(resumesTable.id, id)).for("update");
    if (!resume || resume.careerAnalysisPendingToken !== token) return;
    const updates: Partial<Resume> = { careerAnalysisPendingToken: null, careerAnalysisPendingAt: null, careerAnalysisError: error };
    if (careerInputHash(resume) !== inputHash) {
      updates.careerAnalysisError = "분석 중 이력서가 변경되었습니다. 저장된 내용으로 다시 분석해주세요.";
    } else if (!error && result) {
      updates.careerAnalysisResult = JSON.stringify(result);
      updates.careerAnalysisInputHash = inputHash;
      updates.careerAnalyzedAt = new Date();
    }
    await tx.update(resumesTable).set(updates).where(eq(resumesTable.id, id));
  });
}

// 수정 전에 기존 결과의 기준 해시를 확정해, 예전 데이터도 변경 여부를 판별한다.
export async function updateResumePreservingAnalysis(id: number, userId: number, updates: Partial<Resume>) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(resumesTable).where(and(eq(resumesTable.id, id), eq(resumesTable.userId, userId))).for("update");
    if (!row) return null;
    await prepareResume(tx, row);
    const [updated] = await tx.update(resumesTable).set(updates).where(eq(resumesTable.id, id)).returning();
    return updated;
  });
}
