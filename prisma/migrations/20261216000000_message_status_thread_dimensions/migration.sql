-- 补齐历史 db push 引入的结构：AI 草稿状态与状态模型拆分维度
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'sent';
ALTER TABLE "Thread" ADD COLUMN IF NOT EXISTS "waitingOn" TEXT;
ALTER TABLE "Thread" ADD COLUMN IF NOT EXISTS "handler" TEXT;
