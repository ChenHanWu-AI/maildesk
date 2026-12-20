import type { CustomerStage, ThreadStage } from "./stage";

export interface ThreadRecord {
  id: number;
  customerId: number;
  subject: string;
  stage: ThreadStage;
  aiNote: string | null;
  unread: number;
  lastActivity: string;
}

export interface CustomerRecord {
  id: number;
  email: string;
  name: string;
  address: string;
  country: string | null;
  company: string;
  source: string;
  tags: string[];
  stage: CustomerStage;
  createdAt: string;
  lastSentAt: string | null;
  threads: ThreadRecord[];
}

export interface ImportCounts {
  total: number;
  success: number;
  duplicate: number;
  repeatedInFile: number;
  invalid: number;
  suppressed: number;
}
