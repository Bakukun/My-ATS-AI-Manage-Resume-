import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { ChevronLeft, ChevronRight } from "lucide-react"
export interface FeedbackQuestion {
  id: number; question: string; answer: string | null; score?: number | null; feedback?: string | null; label: string
}
interface Props { sessionId: number; questions: FeedbackQuestion[]; overallScore: number | null; overallFeedback: string | null }
export function InterviewFeedback({ sessionId, questions, overallScore, overallFeedback }: Props) {
  const [page, setPage] = useState(0)
  useEffect(() => setPage(0), [sessionId])
  const index = Math.max(0, Math.min(page, questions.length - 1))
  const question = questions[index]
  return <section aria-label="면접 피드백 보고서" className="space-y-4">
    <div className="rounded-xl border bg-primary/5 p-4">
      <div className="flex items-center justify-between gap-4"><h2 className="font-bold">면접 평가 완료</h2><p className="text-sm">종합 점수 <strong className="ml-2 text-xl text-primary">{overallScore == null ? "평가 없음" : `${overallScore}점`}</strong></p></div>
      {overallFeedback && <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold">종합 피드백 펼치기</summary><p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed">{overallFeedback}</p></details>}
    </div>
    {!question ? <p>표시할 문항별 피드백이 없습니다.</p> : <>
      <nav aria-label="피드백 페이지 이동" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3">
        <Button variant="outline" size="sm" disabled={index === 0} onClick={() => setPage(index - 1)}><ChevronLeft className="mr-1 h-4 w-4" />이전 문항</Button>
        <div className="flex flex-wrap items-center gap-2"><span aria-live="polite" className="text-sm font-semibold">문항 {index + 1} / {questions.length}</span><label className="sr-only" htmlFor={`feedback-page-${sessionId}`}>피드백 문항 선택</label><select id={`feedback-page-${sessionId}`} className="max-w-full rounded-md border bg-background px-2 py-1 text-sm" value={index} onChange={event => setPage(Number(event.target.value))}>{questions.map((item, itemIndex) => <option key={item.id} value={itemIndex}>{itemIndex + 1}. {item.label}</option>)}</select></div>
        <Button variant="outline" size="sm" disabled={index === questions.length - 1} onClick={() => setPage(index + 1)}>다음 문항<ChevronRight className="ml-1 h-4 w-4" /></Button>
      </nav>
      <article key={question.id} aria-label={question.label} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <section aria-label="질문" className="min-w-0 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4"><h3 className="mb-2 text-sm font-bold text-indigo-700">질문 · {question.label}</h3><p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words pr-2 font-semibold leading-relaxed">{question.question}</p></section>
          <section aria-label="평가점수" className="flex flex-col justify-center rounded-xl border border-indigo-200 bg-white p-4 text-center"><h3 className="text-sm font-bold text-slate-600">평가점수</h3><p className="mt-2 text-3xl font-bold text-primary">{question.score == null ? <span className="text-base">평가 없음</span> : <>{question.score}<span className="ml-1 text-sm font-normal text-slate-500">/100</span></>}</p></section>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-label="나의 답변" className="min-w-0 rounded-xl border bg-white p-4"><h3 className="mb-3 border-b pb-2 text-sm font-bold text-slate-700">나의 답변</h3><div tabIndex={0} aria-label="답변 내용" className="max-h-[35vh] overflow-y-auto whitespace-pre-wrap break-words pr-2 text-sm leading-7 focus:outline-primary">{question.answer?.trim() ? question.answer : "제출된 답변이 없습니다."}</div></section>
          <section aria-label="AI 피드백" className="min-w-0 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4"><h3 className="mb-3 border-b border-emerald-200 pb-2 text-sm font-bold text-emerald-800">AI 피드백</h3><div tabIndex={0} aria-label="피드백 내용" className="max-h-[35vh] overflow-y-auto whitespace-pre-wrap break-words pr-2 text-sm leading-7 focus:outline-primary">{question.feedback?.trim() ? question.feedback : "이 문항의 피드백이 없습니다."}</div></section>
        </div>
      </article>
    </>}
  </section>
}
