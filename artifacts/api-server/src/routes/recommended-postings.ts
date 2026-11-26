import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { db, resumesTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { scrapeSaramin } from "../lib/job-scrapers";
import { extractResumeKeywords, parseSelectedKeywords, selectKeywordPostings } from "../lib/job-keywords";
import { resumeHtmlToText } from "../lib/resume-text";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.post("/resumes/:id/recommended-postings", requireAuth, async (req, res): Promise<void> => {
  const resumeId = Number(req.params.id);
  if (!Number.isSafeInteger(resumeId) || resumeId < 1) {
    res.status(400).json({ error: "올바른 이력서 ID가 필요합니다." }); return;
  }
  try {
    const [resume] = await db.select().from(resumesTable).where(and(eq(resumesTable.id, resumeId), eq(resumesTable.userId, req.session.userId!)));
    if (!resume) { res.status(404).json({ error: "이력서를 찾을 수 없습니다." }); return; }
    const resumeText = resumeHtmlToText([resume.content, resume.coverLetter].filter(Boolean).join("\n\n"));
    let analysis: unknown = null;
    try { analysis = JSON.parse(resume.careerAnalysisResult ?? "null"); } catch { /* 분석이 없어도 원문 키워드로 검색 가능 */ }
    let keywords: string[];
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, "keywords")) {
      try { keywords = parseSelectedKeywords(req.body.keywords); }
      catch (err) { res.status(400).json({ error: (err as Error).message }); return; }
    } else {
      keywords = extractResumeKeywords(resumeText, analysis);
    }
    const basis = "이력서에서 선택하거나 직접 입력한 키워드로 검색한 관련 공고입니다. 자격요건·경력·마감 여부는 공고 원문에서 확인해주세요.";
    const searchedAt = new Date().toISOString();
    if (!keywords.length) {
      res.json({ postings: [], keywords, searchedAt, basis, sourceCount: 0, candidateCount: 0, status: "no_keywords", message: "자동으로 선택할 직무·기술 용어를 찾지 못했습니다. 검색 키워드를 직접 입력해주세요." }); return;
    }
    // 공고 검색만 수행한다. AI 호출, 상세본문 수집, 적합도 계산은 하지 않는다.
    const settled = await Promise.allSettled(keywords.map(keyword => scrapeSaramin(keyword, 8)));
    const results = settled.map(result => result.status === "fulfilled" ? result.value : []);
    const failedSearchCount = settled.filter(result => result.status === "rejected").length;
    const sourceCount = results.reduce((sum, group) => sum + group.length, 0);
    const postings = selectKeywordPostings(results, keywords);
    logger.info({ resumeId, sourceCount, displayedCount: postings.length, failedSearchCount }, "Keyword posting search completed");
    res.json({ postings, keywords, searchedAt, basis, sourceCount, candidateCount: postings.length,
      status: postings.length ? "found" : "no_results",
      message: postings.length ? null : "검색된 관련 공고가 없습니다. 키워드를 짧게 바꾸거나 다른 직무·기술 용어로 검색해주세요. 채용 사이트 연결 상태도 영향을 줄 수 있습니다.",
    });
  } catch (err) {
    logger.error({ err, resumeId }, "Keyword posting search failed");
    res.status(502).json({ error: "채용공고를 검색하지 못했습니다. 잠시 후 다시 시도해주세요." });
  }
});
export default router;
