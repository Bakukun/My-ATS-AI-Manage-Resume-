import pg from "pg";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for interview migration");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("ALTER TABLE interview_sessions ADD COLUMN IF NOT EXISTS interview_flow text");
  console.log("[OK] interview_flow column is ready");
} finally { await client.end(); }
