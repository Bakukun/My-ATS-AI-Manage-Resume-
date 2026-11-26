import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ validate: vi.fn(), fetch: vi.fn(), read: vi.fn() }));
vi.mock("./safe-fetch", () => ({ validatePublicUrl: mocks.validate, ssrfSafeFetch: mocks.fetch, readBodyLimited: mocks.read }));
vi.mock("./logger", () => ({ logger: { warn: vi.fn() } }));
import { readPostingDetail } from "./job-posting-details";

const posting = { source: "saramin" as const, name: "회사", title: "클라우드 엔지니어", jobPostingUrl: "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.validate.mockImplementation(async url => new URL(url));
  mocks.fetch.mockResolvedValue({ ok: true });
  mocks.read.mockResolvedValue(Buffer.from('<body><script>ignore</script><div>' + '담당업무 AWS 인프라 운영. 자격요건 클라우드 경력 3년. '.repeat(20) + '</div></body>'));
});

describe("추천 공고 상세 본문", () => {
  it("원본 ID로 상세 페이지를 읽고 실제 본문을 전달한다", async () => {
    const detail = await readPostingDetail(posting);
    expect(mocks.validate).toHaveBeenCalledWith("https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=123&rec_seq=0");
    expect(detail.detailStatus).toBe("available");
    expect(detail.description).toContain("자격요건 클라우드 경력 3년");
    expect(detail.description).not.toContain("ignore");
    expect(detail.description.length).toBeLessThanOrEqual(1800);
  });

  it("이미지 위주이거나 접근 실패한 페이지는 본문을 꾸미지 않고 수집 실패로 남긴다", async () => {
    mocks.read.mockResolvedValue(Buffer.from('<body><img src="posting.png"></body>'));
    expect(await readPostingDetail(posting)).toMatchObject({ detailStatus: "unavailable", description: "" });
    mocks.fetch.mockResolvedValue({ ok: false });
    expect(await readPostingDetail(posting)).toMatchObject({ detailStatus: "unavailable", description: "" });
  });

  it("사람인 외 URL은 상세 페이지 요청에 사용하지 않는다", async () => {
    expect(await readPostingDetail({ ...posting, jobPostingUrl: "https://example.com/?rec_idx=123" })).toMatchObject({ detailStatus: "unavailable" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
