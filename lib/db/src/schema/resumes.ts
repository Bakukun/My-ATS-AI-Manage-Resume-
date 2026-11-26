import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const resumesTable = pgTable("resumes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  title: text("title").notNull(),
  content: text("content"),
  coverLetter: text("cover_letter"),
  desiredSalary: integer("desired_salary"), // 희망 연봉 (만원 단위)
  photoUrl: text("photo_url"),
  fileUrl: text("file_url"),
  careerAnalysisResult: text("career_analysis_result"), // 커리어 분석 결과 (JSON string)
  careerAnalysisInputHash: text("career_analysis_input_hash"),
  careerAnalysisPendingToken: text("career_analysis_pending_token"),
  careerAnalysisPendingAt: timestamp("career_analysis_pending_at", { withTimezone: true }),
  careerAnalysisError: text("career_analysis_error"),
  careerAnalyzedAt: timestamp("career_analyzed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertResumeSchema = createInsertSchema(resumesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertResume = z.infer<typeof insertResumeSchema>;
export type Resume = typeof resumesTable.$inferSelect;
