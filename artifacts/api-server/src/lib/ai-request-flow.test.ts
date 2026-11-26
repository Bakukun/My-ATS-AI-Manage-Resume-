import { describe, expect, it } from "vitest";
import { runAISequential, settleAISequential, aiFailureMessage } from "./ai-request-flow";
describe("서류심사 AI 순차 호출", () => {
  it("작업을 하나씩 실행하고 결과 순서를 유지한다", async () => {
    let active = 0, peak = 0;
    const events: string[] = [];
    const results = await runAISequential([1, 2, 3].map(id => async () => {
      active++; peak = Math.max(peak, active); events.push(`start${id}`);
      await Promise.resolve();
      events.push(`end${id}`); active--; return id;
    }));
    expect(results).toEqual([1, 2, 3]); expect(peak).toBe(1);
    expect(events).toEqual(["start1", "end1", "start2", "end2", "start3", "end3"]);
  });
  it("필수 심사가 실패하면 남은 작업을 호출하지 않는다", async () => {
    const error = new Error("security_policy_blocked"); let laterCalled = false;
    await expect(runAISequential([async () => { throw error; }, async () => { laterCalled = true; return 1; }])).rejects.toBe(error);
    expect(laterCalled).toBe(false);
  });
  it("보조 의견은 일부 실패해도 다음 의견을 순차적으로 확보한다", async () => {
    const events: number[] = [];
    const results = await settleAISequential([async () => { events.push(1); throw new Error("denied"); }, async () => { events.push(2); return "의견"; }]);
    expect(events).toEqual([1, 2]);
    expect(results).toMatchObject([{ status: "rejected" }, { status: "fulfilled", value: "의견" }]);
  });
});
describe("공급자 오류 안내", () => {
  it("정책 차단을 API 키 무효로 단정하지 않는다", () => {
    const error = Object.assign(new Error('403 "security_policy_blocked"'), { status: 403 });
    expect(aiFailureMessage(error)).toContain("보안 정책");
    expect(aiFailureMessage(error)).not.toContain("키가 유효하지");
  });
  it.each([401, 403, 429])("HTTP %s 원인을 구분한다", status => {
    const error = Object.assign(new Error("provider rejected"), { status });
    expect(aiFailureMessage(error)).toContain(status === 401 ? "인증" : status === 403 ? "접근" : "한도");
  });
});
