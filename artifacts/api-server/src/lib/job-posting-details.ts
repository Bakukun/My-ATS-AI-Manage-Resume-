import * as cheerio from "cheerio";
import type { ScrapedPosting } from "./job-scrapers";
import { validatePublicUrl, ssrfSafeFetch, readBodyLimited } from "./safe-fetch";
import { logger } from "./logger";

export interface DetailedPosting extends ScrapedPosting {
  description: string;
  detailStatus: "available" | "unavailable";
}

export async function readPostingDetail(posting: ScrapedPosting): Promise<DetailedPosting> {
  const fallback: DetailedPosting = { ...posting, description: "", detailStatus: "unavailable" };
  try {
    const original = new URL(posting.jobPostingUrl);
    const id = original.searchParams.get("rec_idx");
    if (original.hostname !== "www.saramin.co.kr" || !id || !/^\d+$/.test(id)) return fallback;
    // 기존 공고 가져오기에서 사용하는 사람인 상세 본문 주소를 사용한다.
    const url = await validatePublicUrl(`https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=${id}&rec_seq=0`);
    if (!url) return fallback;
    const response = await ssrfSafeFetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "ko-KR,ko;q=0.9",
        "Referer": posting.jobPostingUrl,
      },
      timeoutMs: 8000,
    });
    if (!response?.ok) return fallback;
    const buffer = await readBodyLimited(response, 5 * 1024 * 1024);
    const $ = cheerio.load(buffer.toString("utf8"));
    $("script,style,nav,header,footer,noscript,iframe,svg,form").remove();
    const description = ($("body").text() || $.root().text()).replace(/\s+/g, " ").trim();
    if (description.length < 80) return fallback;
    return { ...posting, description: description.slice(0, 4500), detailStatus: "available" };
  } catch (err) {
    logger.warn({ err, url: posting.jobPostingUrl }, "Posting detail unavailable");
    return fallback;
  }
}

export async function enrichPostings(postings: ScrapedPosting[]): Promise<DetailedPosting[]> {
  const results: DetailedPosting[] = [];
  // 외부 사이트에 한 번에 요청이 몰리지 않도록 세 개씩 가져온다.
  for (let start = 0; start < postings.length; start += 3) {
    results.push(...await Promise.all(postings.slice(start, start + 3).map(readPostingDetail)));
  }
  return results;
}
