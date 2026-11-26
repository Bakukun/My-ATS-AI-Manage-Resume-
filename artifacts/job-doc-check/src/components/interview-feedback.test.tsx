import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { InterviewFeedback, type FeedbackQuestion } from "./interview-feedback"
const questions: FeedbackQuestion[] = [
  { id: 1, label: "기본 질문 1", question: "프로젝트에서 해결한 문제는 무엇인가요?", answer: "첫 번째 답변입니다.", score: 85, feedback: "근거를 구체적으로 제시했습니다." },
  { id: 2, label: "기본 질문 1 · 꼬리질문 1", question: "어떤 지표로 효과를 검증했나요?", answer: "두 번째 답변입니다.", score: 0, feedback: "측정 근거를 보완해주세요." },
  { id: 3, label: "기본 질문 2", question: "협업 경험을 설명해주세요.", answer: "세 번째 답변입니다.", score: null, feedback: null },
]
const props = { sessionId: 1, questions, overallScore: 70, overallFeedback: "종합 의견입니다." }
describe("면접 피드백 문항별 페이지", () => {
  it("질문·답변·점수·피드백을 별도 영역으로 보여주고 다른 문항은 표시하지 않는다", () => {
    render(<InterviewFeedback {...props} />)
    expect(within(screen.getByRole("region", { name: "질문" })).getByText(questions[0].question)).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "나의 답변" })).getByText(questions[0].answer!)).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "평가점수" })).toHaveTextContent("85")
    expect(within(screen.getByRole("region", { name: "AI 피드백" })).getByText(questions[0].feedback!)).toBeInTheDocument()
    expect(screen.queryByText(questions[1].question)).not.toBeInTheDocument()
    expect(screen.getByText("종합 피드백 펼치기").parentElement).not.toHaveAttribute("open")
  })
  it("이전·다음으로 한 문항씩 이동하고 첫/마지막에서는 해당 버튼을 비활성화한다", () => {
    render(<InterviewFeedback {...props} />)
    expect(screen.getByRole("button", { name: "이전 문항" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "다음 문항" }))
    expect(screen.getByText(questions[1].question)).toBeInTheDocument()
    expect(screen.queryByText(questions[0].answer!)).not.toBeInTheDocument()
    expect(screen.getByRole("region", { name: "평가점수" })).toHaveTextContent("0/100")
    fireEvent.click(screen.getByRole("button", { name: "다음 문항" }))
    expect(screen.getByRole("button", { name: "다음 문항" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "이전 문항" }))
    expect(screen.getByText("문항 2 / 3")).toBeInTheDocument()
  })
  it("문항 선택으로 바로 이동하며 평가 없는 문항을 0점으로 만들지 않는다", () => {
    render(<InterviewFeedback {...props} />)
    fireEvent.change(screen.getByRole("combobox", { name: "피드백 문항 선택" }), { target: { value: "2" } })
    expect(screen.getByText(questions[2].question)).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "평가점수" })).toHaveTextContent("평가 없음")
    expect(screen.getByRole("region", { name: "AI 피드백" })).toHaveTextContent("이 문항의 피드백이 없습니다.")
  })
  it("긴 답변과 피드백도 잘라내지 않는다", () => {
    const text = "긴 문장입니다. ".repeat(100) + "마지막 근거 문장"
    render(<InterviewFeedback {...props} questions={[{ ...questions[0], answer: text, feedback: text }]} />)
    expect(screen.getByLabelText("답변 내용").textContent).toBe(text)
    expect(screen.getByLabelText("피드백 내용").textContent).toBe(text)
    expect(screen.getByRole("button", { name: "다음 문항" })).toBeDisabled()
  })
  it("다른 면접을 열면 첫 문항부터 표시한다", () => {
    const view = render(<InterviewFeedback {...props} />)
    fireEvent.click(screen.getByRole("button", { name: "다음 문항" }))
    view.rerender(<InterviewFeedback {...props} sessionId={2} />)
    expect(screen.getByText("문항 1 / 3")).toBeInTheDocument()
  })
})
