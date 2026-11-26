import type { ReactNode } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ evaluate: vi.fn() }))
vi.mock("wouter", () => ({ useParams: () => ({ id: "1" }), Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }))
vi.mock("@workspace/api-client-react", () => ({ useGetInterview: () => ({ data: { companyName: "회사", resumeTitle: "이력서" } }), getGetInterviewQueryKey: (id: number) => ["interview", id], useEvaluateAnswers: () => ({ mutate: mocks.evaluate, isPending: false }) }))
import InterviewDetail from "./interview-detail"
const root = { id: 1, question: "React로 신뢰도를 높이는 방법은 무엇인가요?", answer: null as string | null }
const next = { id: 2, question: "다음 기본 질문은 협업 경험입니다.", answer: null }
function initial() { return { id: 1, status: "questions_generated", questions: [root, next], flow: { roots: [1, 2], groups: {} }, progress: { current: root, kind: "main", rootId: 1, rootIndex: 1, totalRoots: 2, completedRoots: 0, followUpIndex: 0, busy: false, done: false }, overallScore: null, overallFeedback: null } }
function followup() {
  const question = { id: 10, question: "스트리밍 중 답변과 출처를 어떻게 연결하시겠습니까?", answer: null }
  return { ...initial(), questions: [{ ...root, answer: "React로 스트리밍합니다." }, next, question, { id: 11, question: "아직 표시하면 안 되는 두 번째 꼬리질문", answer: null }], flow: { roots: [1, 2], groups: { "1": { status: "ready", ids: [10, 11] } } }, progress: { ...initial().progress, current: question, kind: "followup", followUpIndex: 1 } }
}
function mount() { const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }); return render(<QueryClientProvider client={client}><InterviewDetail /></QueryClientProvider>) }
afterEach(() => { vi.unstubAllGlobals(); mocks.evaluate.mockReset() })
describe("한 질문씩 면접 연습 화면", () => {
  it("기본 질문 한 개만 표시하고 제출하면 꼬리질문 한 개로 넘어간다", async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init) => Promise.resolve({ ok: true, json: async () => init?.method === "POST" ? followup() : initial() }))
    vi.stubGlobal("fetch", fetchMock); mount()
    expect(await screen.findByText(root.question)).toBeInTheDocument()
    expect(screen.queryByText(next.question)).not.toBeInTheDocument(); expect(screen.getAllByRole("textbox")).toHaveLength(1)
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "React로 스트리밍합니다." } })
    fireEvent.click(screen.getByRole("button", { name: "답변 제출하고 다음 질문" }))
    expect(await screen.findByText(followup().progress.current.question)).toBeInTheDocument()
    expect(screen.queryByText("아직 표시하면 안 되는 두 번째 꼬리질문")).not.toBeInTheDocument()
    expect(screen.getByRole("textbox")).toHaveValue("")
    expect(fetchMock).toHaveBeenCalledWith("/api/interviews/1/turn", expect.objectContaining({ body: JSON.stringify({ questionId: 1, answer: "React로 스트리밍합니다." }) }))
  })
  it("새로 열어도 서버에 저장된 꼬리질문 단계부터 이어간다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => followup() })); mount()
    expect(await screen.findByText("기본 질문 1/2 · 꼬리질문 1/2")).toBeInTheDocument()
    expect(screen.getAllByRole("textbox")).toHaveLength(1)
    expect(screen.queryByText(next.question)).not.toBeInTheDocument()
  })
  it("생성 실패가 생략 처리되면 다음 질문과 안내만 표시한다", async () => {
    const view = { ...initial(), questions: [{ ...root, answer: "저장된 답변입니다." }, next], notice: "꼬리질문을 생성하지 못해 건너뛰었습니다. 제출한 답변은 저장되어 있습니다.", progress: { ...initial().progress, current: next, rootId: 2, rootIndex: 2 } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => view })); mount();
    expect(await screen.findByText(next.question)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("건너뛰었습니다");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "꼬리질문 생성 다시 시도" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  })
  it("모든 답변 완료 후에만 전체 평가 버튼을 제공한다", async () => {
    const done = { ...initial(), status: "answers_submitted", progress: { ...initial().progress, done: true, current: null } }
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => done })); mount()
    const button = await screen.findByRole("button", { name: "면접 답변 평가 받기" })
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument(); fireEvent.click(button)
    await waitFor(() => expect(mocks.evaluate).toHaveBeenCalledWith({ id: 1 }, expect.any(Object)))
  })
  it("평가 완료 화면은 전체 기록 대신 문항별 네 영역과 페이지 이동을 제공한다", async () => {
    const completed = { ...initial(), status: "evaluated", questions: [{ ...root, answer: "첫 답변", score: 85, feedback: "첫 피드백" }, { ...next, answer: "다음 답변", score: 90, feedback: "다음 피드백" }], overallScore: 88, overallFeedback: "종합", progress: { ...initial().progress, done: true, current: null } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => completed })); mount();
    expect(await screen.findByRole("region", { name: "면접 피드백 보고서" })).toBeInTheDocument();
    expect(screen.queryByText(next.question)).not.toBeInTheDocument();
    expect(screen.queryByText("전체 질문·답변과 피드백")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음 문항" }));
    expect(screen.getByText(next.question)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "AI 피드백" })).toHaveTextContent("다음 피드백");
  })

})
