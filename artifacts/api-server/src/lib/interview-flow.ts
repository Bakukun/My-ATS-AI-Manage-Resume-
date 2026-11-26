export interface TurnQuestion { id: number; question: string; order: number; answer: string | null; feedback?: string | null; score?: number | null }
export interface FollowUpGroup { status: "generating" | "ready" | "failed" | "skipped"; ids: number[]; token?: string; startedAt?: number; error?: string }
export interface InterviewFlow { version: 1; roots: number[]; groups: Record<string, FollowUpGroup> }
export const GENERATION_LEASE_MS = 150_000;
export function loadInterviewFlow(raw: string | null | undefined, questions: TurnQuestion[]): InterviewFlow {
  if (raw) {
    const value = JSON.parse(raw) as InterviewFlow;
    if (value.version !== 1 || !Array.isArray(value.roots) || !value.groups || typeof value.groups !== "object" || value.roots.some(id => !questions.some(question => question.id === id))) throw new Error("저장된 면접 진행 정보를 읽을 수 없습니다.");
    return value;
  }
  return { version: 1, roots: [...questions].sort((a, b) => a.order - b.order).map(question => question.id), groups: {} };
}
export function interviewProgress(flow: InterviewFlow, questions: TurnQuestion[], now = Date.now()) {
  const map = new Map(questions.map(question => [question.id, question]));
  let completedRoots = 0;
  for (const rootId of flow.roots) {
    const root = map.get(rootId)!;
    const group = flow.groups[String(rootId)];
    const expired = group?.status === "generating" && now - (group.startedAt ?? 0) >= GENERATION_LEASE_MS;
    if (root.answer?.trim() && group && (group.status === "skipped" || group.status === "failed" || expired)) {
      completedRoots++;
      continue;
    }
    const rootState = { rootId, rootIndex: completedRoots + 1, totalRoots: flow.roots.length, completedRoots };
    if (!root.answer?.trim() || !group || group.status !== "ready") {
      const busy = group?.status === "generating" && now - (group.startedAt ?? 0) < GENERATION_LEASE_MS;
      return { ...rootState, current: root, kind: "main" as const, followUpIndex: 0, busy, done: false, error: group?.status === "failed" ? group.error : group?.status === "generating" && !busy ? "꼬리질문 생성 시간이 초과됐습니다. 다시 시도해주세요." : null };
    }
    if (!group.ids.length || group.ids.some(id => !map.has(id))) throw new Error("꼬리질문 저장 정보가 올바르지 않습니다.");
    for (const [index, id] of group.ids.entries()) {
      const question = map.get(id)!;
      if (!question.answer?.trim()) return { ...rootState, current: question, kind: "followup" as const, followUpIndex: index + 1, busy: false, done: false, error: null };
    }
    completedRoots++;
  }
  return { rootId: null, rootIndex: flow.roots.length, totalRoots: flow.roots.length, completedRoots, current: null, kind: "main" as const, followUpIndex: 0, busy: false, done: true, error: null };
}
export function parseFollowUps(raw: unknown, answer: string, mainQuestion: string): string[] {
  if (!raw || typeof raw !== "object" || !("questions" in raw) || !Array.isArray(raw.questions)) throw new Error("꼬리질문 응답이 올바르지 않습니다.");
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  const seen = new Set<string>();
  const output: string[] = [];
  for (const item of raw.questions.slice(0, 2)) {
    if (!item || typeof item !== "object") continue;
    const { question, answerQuote } = item as Record<string, unknown>;
    if (typeof question !== "string" || typeof answerQuote !== "string") continue;
    const text = normalize(question), quote = normalize(answerQuote);
    if (text.length < 12 || text.length > 700 || quote.length < 4 || quote.length > 250 || !normalize(answer).includes(quote) || text === normalize(mainQuestion) || seen.has(text)) continue;
    seen.add(text);
    output.push(`답변 중 “${quote}”에 대해: ${text}`);
  }
  if (!output.length) throw new Error("답변에 근거한 꼬리질문을 생성하지 못했습니다. 다시 시도해주세요.");
  return output;
}
