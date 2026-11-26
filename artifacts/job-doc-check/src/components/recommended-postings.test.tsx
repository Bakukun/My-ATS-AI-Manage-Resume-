import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { RecommendedPostings } from "./recommended-postings"
const result = { postings: [{ name: "회사", title: "전략기획 담당자", jobPostingUrl: "https://www.saramin.co.kr/?rec_idx=123", searchKeywords: ["전략기획"] }], keywords: ["전략기획"], searchedAt: "2026-11-26T10:00:00Z", basis: "키워드 검색 결과입니다." }
afterEach(() => vi.unstubAllGlobals())
describe("키워드 공고 화면", () => {
  it("검색어와 원문을 표시하고 점수·AI 평가를 표시하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => result }))
    render(<RecommendedPostings resumeId={1} />)
    fireEvent.click(screen.getByRole("button", { name: "추천 공고 보기" }))
    expect(await screen.findByText("전략기획 담당자")).toBeInTheDocument()
    expect(screen.getByText("검색 키워드: 전략기획")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "공고 원문 보기" })).toHaveAttribute("href", result.postings[0].jobPostingUrl)
    expect(screen.queryByText(/적합도|미추천|평가 보류/)).not.toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: "검색 키워드" })).toHaveValue("전략기획")
  })
  it("직접 입력한 키워드를 JSON으로 보낸다", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => result }); vi.stubGlobal("fetch", fetchMock)
    render(<RecommendedPostings resumeId={1} />)
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "AWS, 기술영업" } })
    fireEvent.click(screen.getByRole("button", { name: "추천 공고 보기" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/resumes/1/recommended-postings", expect.objectContaining({ body: JSON.stringify({ keywords: ["AWS", "기술영업"] }) })))
    await screen.findByText("전략기획 담당자")
  })
  it("자동 추출 불가 시 입력 안내를 표시한다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...result, keywords: [], postings: [], message: "검색 키워드를 직접 입력해주세요." }) }))
    render(<RecommendedPostings resumeId={1} />); fireEvent.click(screen.getByRole("button", { name: "추천 공고 보기" }))
    expect(await screen.findByRole("status")).toHaveTextContent("직접 입력")
  })
  it("키워드가 7개면 요청 전에 안내한다", () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock)
    render(<RecommendedPostings resumeId={1} />)
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "기획,개발,운영,영업,회계,물류,구매" } })
    fireEvent.click(screen.getByRole("button", { name: "추천 공고 보기" }))
    expect(screen.getByRole("alert")).toHaveTextContent("최대 6개"); expect(fetchMock).not.toHaveBeenCalled()
  })
  it("이력서를 바꾸면 이전 검색과 입력을 초기화한다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => result }))
    const view = render(<RecommendedPostings resumeId={1} />)
    fireEvent.click(screen.getByRole("button", { name: "추천 공고 보기" })); await screen.findByText("전략기획 담당자")
    view.rerender(<RecommendedPostings resumeId={2} />)
    expect(screen.getByRole("textbox")).toHaveValue(""); expect(screen.queryByText("전략기획 담당자")).not.toBeInTheDocument()
  })
})
