import { useEffect, useState } from "react"
import { Link, useParams } from "wouter"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useGetInterview, useEvaluateAnswers, getGetInterviewQueryKey } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { ChevronLeft, Loader2 } from "lucide-react"
import { InterviewFeedback } from "@/components/interview-feedback"
interface Question { id: number; question: string; answer: string | null; score?: number | null; feedback?: string | null }
interface FlowView {
  notice?: string | null;
  id: number; status: string; overallScore: number | null; overallFeedback: string | null; questions: Question[];
  flow: { roots: number[]; groups: Record<string, { ids: number[] }> };
  progress: { current: Question | null; kind: "main" | "followup"; rootId: number | null; rootIndex: number; totalRoots: number; completedRoots: number; followUpIndex: number; busy: boolean; done: boolean; error?: string | null }
}
async function requestFlow(url: string, init?: RequestInit): Promise<FlowView> {
  const response = await fetch(url, { credentials: "include", ...init })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || "면접 진행 정보를 읽지 못했습니다.")
  return data
}
export default function InterviewDetail() {
  const params = useParams(), id = Number(params.id)
  const queryClient = useQueryClient()
  const key = ["interview-flow", id]
  const { data: metadata } = useGetInterview(id, { query: { queryKey: getGetInterviewQueryKey(id), enabled: Number.isSafeInteger(id) && id > 0 } })
  const { data, isLoading, error: loadError } = useQuery({ queryKey: key, enabled: Number.isSafeInteger(id) && id > 0,
    queryFn: () => requestFlow(`/api/interviews/${id}/flow`),
    refetchInterval: query => query.state.data?.progress.busy ? 2000 : false,
  })
  const evaluate = useEvaluateAnswers()
  const [answer, setAnswer] = useState(""), [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null)
  const current = data?.progress.current
  useEffect(() => { setAnswer(current?.answer ?? ""); setError(null) }, [id, current?.id])
  const submit = async () => {
    if (!current || !answer.trim() || saving) return
    setSaving(true); setError(null)
    try {
      const updated = await requestFlow(`/api/interviews/${id}/turn`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId: current.id, answer }) })
      queryClient.setQueryData(key, updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : "답변을 제출하지 못했습니다.")
      await queryClient.invalidateQueries({ queryKey: key })
    } finally { setSaving(false) }
  }
  const evaluateAll = () => {
    setError(null)
    evaluate.mutate({ id }, { onSuccess: () => { void queryClient.invalidateQueries({ queryKey: key }); void queryClient.invalidateQueries({ queryKey: getGetInterviewQueryKey(id) }) }, onError: err => setError(err instanceof Error ? err.message : "평가를 완료하지 못했습니다. 다시 시도해주세요.") })
  }
  if (isLoading) return <p role="status">면접 정보를 불러오는 중입니다.</p>
  if (loadError || !data) return <p role="alert">{loadError?.message || "면접 정보를 읽지 못했습니다."}</p>
  const progress = data.progress, completed = data.status === "evaluated"
  const busy = saving || progress.busy || evaluate.isPending
  const orderedIds = data.flow.roots.flatMap(root => [root, ...(data.flow.groups[String(root)]?.ids ?? [])])
  const history = orderedIds.map(questionId => data.questions.find(question => question.id === questionId)).filter((question): question is Question => !!question && !!question.answer && question.id !== current?.id)
  const root = data.questions.find(question => question.id === progress.rootId)
  const reportQuestions = data.flow.roots.flatMap((rootId, rootIndex) => [
    { id: rootId, label: `기본 질문 ${rootIndex + 1}` },
    ...(data.flow.groups[String(rootId)]?.ids ?? []).map((questionId, followUpIndex) => ({ id: questionId, label: `기본 질문 ${rootIndex + 1} · 꼬리질문 ${followUpIndex + 1}` })),
  ]).flatMap(item => {
    const question = data.questions.find(question => question.id === item.id)
    return question ? [{ ...question, label: item.label }] : []
  })
  return <div className="mx-auto max-w-4xl space-y-6">
    <div className="flex items-center gap-3"><Link href="/interviews" aria-label="면접 목록으로"><ChevronLeft /></Link><div><h1 className="text-3xl font-bold">면접 연습</h1><p className="text-muted-foreground">{metadata?.companyName} · {metadata?.resumeTitle}</p></div></div>
    {data.notice && <p role="status" className="rounded-lg border bg-slate-50 p-4 text-sm text-slate-600">{data.notice}</p>}
    {(error || progress.error) && <p role="alert" className="rounded-lg border border-red-200 p-4 text-red-600">{error || progress.error}</p>}
    {!data.questions.length ? <p role="status">면접 질문이 생성되지 않았습니다. 면접 목록에서 새 연습을 시작해주세요.</p> : completed ? <InterviewFeedback sessionId={id} questions={reportQuestions} overallScore={data.overallScore} overallFeedback={data.overallFeedback} /> : progress.done ? <Card><CardHeader><CardTitle>모든 질문에 답변했어요</CardTitle></CardHeader><CardContent><p className="mb-4">기본 질문과 꼬리질문 답변을 함께 평가합니다.</p><Button onClick={evaluateAll} disabled={busy}>{evaluate.isPending ? "답변 평가 중…" : "면접 답변 평가 받기"}</Button></CardContent></Card> : current ? <>
      <p className="text-sm text-muted-foreground">기본 질문 {progress.rootIndex}/{progress.totalRoots} · {progress.kind === "followup" ? `꼬리질문 ${progress.followUpIndex}/${data.flow.groups[String(progress.rootId)]?.ids.length ?? 0}` : "기본 질문"}</p>
      <p className="text-sm text-muted-foreground">기본 답변에 따라 꼬리질문이 최대 2개 이어집니다. 생성하지 못하면 다음 기본 질문으로 넘어갑니다.</p>
      {progress.kind === "followup" && root && <details className="rounded-lg border p-3 text-sm"><summary>기본 질문과 내 답변 확인</summary><p className="mt-2 font-semibold">{root.question}</p><p className="mt-2 whitespace-pre-wrap">{root.answer}</p></details>}
      <Card><CardHeader><CardTitle className="text-base leading-relaxed">{current.question}</CardTitle></CardHeader><CardContent className="space-y-4"><label className="block space-y-2"><span className="text-sm font-semibold">나의 답변</span><Textarea placeholder="답변을 입력하세요..." value={answer} onChange={event => setAnswer(event.target.value)} maxLength={12000} disabled={busy} className="min-h-[200px]" /></label><Button onClick={submit} disabled={busy || !answer.trim()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{saving || progress.busy ? "답변 저장 및 꼬리질문 준비 중…" : "답변 제출하고 다음 질문"}</Button><p className="text-xs text-muted-foreground">제출한 답변은 저장됩니다. 생성된 꼬리질문에 답하거나, 생성이 생략되면 다음 기본 질문으로 넘어갑니다.</p></CardContent></Card>
    </> : null}
    {!completed && history.length > 0 && <details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold">{completed ? "전체 질문·답변과 피드백" : "이전 질문과 제출한 답변"}</summary><div className="mt-4 space-y-5">{history.map(question => <article key={question.id}><h3 className="font-semibold">{question.question}</h3><p className="mt-2 whitespace-pre-wrap text-sm">{question.answer}</p>{question.score != null && <p className="mt-2 text-sm">평가: {question.score}점</p>}{question.feedback && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{question.feedback}</p>}</article>)}</div></details>}
  </div>
}
