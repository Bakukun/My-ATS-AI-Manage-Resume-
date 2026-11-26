import { useEffect, useRef, useState } from "react"
import { ExternalLink, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
interface Posting { name: string; title: string; jobPostingUrl: string; searchKeywords: string[]; careerText?: string; educationText?: string; location?: string }
interface SearchResult { postings: Posting[]; keywords: string[]; searchedAt: string; basis: string; message?: string | null }
export function RecommendedPostings({ resumeId }: { resumeId: number }) {
  const [result, setResult] = useState<SearchResult | null>(null)
  const [keywordText, setKeywordText] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    request.current?.abort()
    setResult(null); setKeywordText(""); setError(null); setLoading(false)
    return () => request.current?.abort()
  }, [resumeId])
  const search = async () => {
    const keywords = keywordText.split(/[,，、\n]/).map(value => value.trim()).filter(Boolean)
    if (keywords.length > 6 || keywords.some(value => value.length < 2 || value.length > 30)) {
      setError("검색 키워드는 최대 6개, 각각 2~30자로 입력해주세요."); return
    }
    request.current?.abort()
    const controller = new AbortController(); request.current = controller
    setLoading(true); setError(null); setResult(null)
    try {
      const response = await fetch(`/api/resumes/${resumeId}/recommended-postings`, {
        method: "POST", credentials: "include", signal: controller.signal,
        ...(keywords.length ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keywords }) } : {}),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "채용공고를 검색하지 못했습니다.")
      if (!controller.signal.aborted) { setResult(data); setKeywordText(data.keywords.join(", ")) }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "연결을 확인하고 다시 시도해주세요.")
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  return <section className="space-y-3" aria-label="추천 채용공고" aria-busy={loading}>
    <h3 className="text-sm font-bold text-slate-700">추천 채용공고</h3>
    <label className="block space-y-1 text-sm text-slate-700">
      <span>검색 키워드</span>
      <input className="w-full rounded-md border bg-background px-3 py-2" value={keywordText} onChange={event => setKeywordText(event.target.value)} disabled={loading} maxLength={200} placeholder="예: 전략기획, 사업개발, AWS" />
    </label>
    <p className="text-xs text-slate-500">쉼표로 구분해 최대 6개까지 입력하세요. 비워두면 이력서에 적힌 직무·기술 용어를 자동으로 선택합니다.</p>
    <Button variant="outline" size="sm" onClick={search} disabled={loading}>
      {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{loading ? "공고 검색 중…" : result ? "다시 검색" : "추천 공고 보기"}
    </Button>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {result && <>
      <p className="text-xs text-slate-500">검색어 {result.keywords.join(" · ")} · {new Date(result.searchedAt).toLocaleString("ko-KR")}</p>
      <p className="text-xs text-slate-500">{result.basis}</p>
      <p className="text-xs text-slate-500">관련 공고 {result.postings.length}개</p>
      {!result.postings.length && <p role="status" className="rounded-lg border p-4 text-sm text-slate-600">{result.message || "검색된 공고가 없습니다. 키워드를 변경해주세요."}</p>}
      {result.postings.map(posting => <article key={posting.jobPostingUrl} className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
        <p className="text-xs text-slate-500">{posting.name} · 사람인</p>
        <h4 className="text-sm font-bold text-slate-800">{posting.title}</h4>
        <p className="text-xs text-slate-500">{[posting.location, posting.careerText, posting.educationText].filter(Boolean).join(" · ")}</p>
        <div className="flex flex-wrap gap-1">{(posting.searchKeywords ?? []).map(keyword => <Badge variant="outline" key={keyword}>검색 키워드: {keyword}</Badge>)}</div>
        <a href={posting.jobPostingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 underline underline-offset-4">공고 원문 보기<ExternalLink className="h-3.5 w-3.5" /></a>
      </article>)}
    </>}
  </section>
}
