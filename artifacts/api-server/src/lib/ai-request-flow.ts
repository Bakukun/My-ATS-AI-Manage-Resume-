// 작업은 Promise가 아닌 함수로 받아 호출 시점부터 순차 실행한다.
export async function runAISequential<T>(tasks: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = [];
  for (const task of tasks) results.push(await task());
  return results;
}
export async function settleAISequential<T>(tasks: (() => Promise<T>)[]): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = [];
  for (const task of tasks) {
    try { results.push({ status: "fulfilled", value: await task() }); }
    catch (reason) { results.push({ status: "rejected", reason }); }
  }
  return results;
}
export function aiFailureMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
  if (detail.includes("security_policy_blocked")) return "AI 공급자가 보안 정책으로 이 요청을 차단했습니다. 간단한 연결 테스트가 성공하더라도 심사 요청은 별도로 차단될 수 있습니다. 반복 재시도하지 말고 공급자 측 정책 또는 차단 내역을 확인해주세요.";
  if (status === 401) return "AI API 인증에 실패했습니다. 관리자 페이지(/admin)의 API 키를 확인해주세요.";
  if (status === 403) return "AI 공급자가 요청 접근을 거부했습니다. 모델 권한·계정 상태·접근 정책을 확인해주세요. 이 응답만으로 API 키 오류라고 단정할 수 없습니다.";
  if (status === 429) return "AI 공급자의 호출 한도를 초과했습니다. 다른 AI 작업을 멈추고 공급자가 안내한 대기 시간 이후 다시 시도해주세요.";
  return `AI 심사 중 오류가 발생했습니다. (원인: ${detail})`;
}
