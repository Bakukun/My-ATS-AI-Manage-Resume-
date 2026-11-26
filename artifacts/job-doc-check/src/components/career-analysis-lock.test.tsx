import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CareerAnalysisPanel, type CareerAnalysisState } from "./career-analysis-panel"

const stored: CareerAnalysisState = {
  inProgress: false, error: null, analyzedAt: "2026-11-26T10:00:00Z", canAnalyze: false, needsReanalysis: false,
  result: {
    strengths: [], ncsCategories: [], recommendedJobs: [], summary: "고정된 분석", salaryGuide: { min: 5000, max: 7000, basis: "기존 결과" },
    typoIssues: [{ found: "오타", suggestion: "수정", note: "기존 표기 점검" }],
  },
}

function viewPanel(revision = "original") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  const view = render(<QueryClientProvider client={client}><CareerAnalysisPanel resumeId={1} resumeRevision={revision} /></QueryClientProvider>)
  return { ...view, client }
}

afterEach(() => vi.unstubAllGlobals())

describe("이력서 수정에 따른 재분석 버튼", () => {
  it("같은 이력서의 저장 결과를 표시하고 완료 버튼으로 AI 재호출을 막는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => stored })
    vi.stubGlobal("fetch", fetchMock)
    viewPanel()
    const button = await screen.findByRole("button", { name: "분석 완료" })
    expect(button).toBeDisabled()
    expect(screen.getByText("연 5,000~7,000만원")).toBeInTheDocument()
    fireEvent.click(button)
    expect(fetchMock.mock.calls.every(([, options]) => options.method !== "POST")).toBe(true)
  })

  it("같은 ID라도 저장된 내용이 변경되면 상태를 다시 조회하고 재분석 버튼을 활성화한다", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => stored })
      .mockResolvedValue({ ok: true, json: async () => ({ ...stored, canAnalyze: true, needsReanalysis: true }) })
    vi.stubGlobal("fetch", fetchMock)
    const { client, rerender } = viewPanel()
    expect(await screen.findByRole("button", { name: "분석 완료" })).toBeDisabled()
    rerender(<QueryClientProvider client={client}><CareerAnalysisPanel resumeId={1} resumeRevision="edited" /></QueryClientProvider>)
    expect(await screen.findByRole("button", { name: "다시 분석하기" })).toBeEnabled()
    expect(screen.getByRole("status")).toHaveTextContent("이력서가 수정되었습니다")
    expect(screen.getByText("연 5,000~7,000만원")).toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([, options]) => options.method !== "POST")).toBe(true)
  })

  it("수정본 분석 중에도 기존 결과를 보여주고 재분석을 중복 실행하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...stored, inProgress: true, needsReanalysis: true }) }))
    viewPanel()
    expect(await screen.findByRole("button", { name: "분석 중…" })).toBeDisabled()
    expect(screen.getByText("연 5,000~7,000만원")).toBeInTheDocument()
  })

  it("최초 분석 실패 상태에서는 수정 없이 재시도할 수 있다", async () => {
    const failed = { ...stored, result: null, analyzedAt: null, error: "AI 연결 실패", canAnalyze: true }
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => failed })
    vi.stubGlobal("fetch", fetchMock)
    viewPanel()
    const button = await screen.findByRole("button", { name: "커리어 분석 시작하기" })
    expect(button).toBeEnabled()
    fireEvent.click(button)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/resumes/1/career-analysis", expect.objectContaining({ method: "POST" })))
  })
})
