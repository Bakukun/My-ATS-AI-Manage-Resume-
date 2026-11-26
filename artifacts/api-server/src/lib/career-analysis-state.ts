import { createHash } from "node:crypto";
import { resumeHtmlToText } from "./resume-text";

export interface CareerInput {
  title: string;
  content: string | null;
  coverLetter: string | null;
}

export function careerInputHash(resume: CareerInput): string {
  // 실제 AI 입력에 쓰는 필드만 비교한다. 표시용 HTML 변경은 같은 텍스트로 취급한다.
  const input = [resume.title, resumeHtmlToText(resume.content), resumeHtmlToText(resume.coverLetter)];
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export function readCareerResult(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const result: unknown = JSON.parse(value);
    if (!result || typeof result !== "object") return null;
    const data = result as Record<string, unknown>;
    if (!Array.isArray(data.strengths) || !Array.isArray(data.recommendedJobs) || typeof data.summary !== "string") return null;
    return data;
  } catch {
    return null;
  }
}
