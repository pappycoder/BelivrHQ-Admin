import type { Environment } from "./config";
export type Role = "owner" | "operator" | "viewer";
export interface Account {
  id: string;
  email: string;
  name: string;
  role: Role;
  environments: Environment[];
  password: string;
  secret: string;
  lastCounter: number;
  recovery: string[];
  disabled: boolean;
  createdAt: string;
}
export interface Session {
  id: string;
  accountId: string;
  expiresAt: number;
  absoluteExpiresAt: number;
  environment: Environment;
  mfaAt: number;
  liveUntil: number;
  createdAt: string;
}
export interface Invite {
  id: string;
  hash: string;
  email: string;
  role: Role;
  environments: Environment[];
  expiresAt: number;
  createdBy: string;
  used: boolean;
}
export interface Enrollment {
  id: string;
  inviteId: string;
  email: string;
  name: string;
  password: string;
  secret: string;
  recovery: string[];
  expiresAt: number;
}
export interface Audit {
  id: string;
  at: string;
  actor: string;
  environment: string;
  action: string;
  resource: string;
  outcome: string;
  detail: string;
  previous: string;
  signature: string;
}
export interface Challenge {
  id: string;
  accountId: string;
  sessionId: string;
  environment: Environment;
  action: string;
  resource: string;
  digest: string;
  auditEnvironment?: string;
  phrase: string;
  expiresAt: number;
  used: boolean;
}
export interface Job {
  id: string;
  kind: "live-to-staging";
  status:
    "queued" | "running" | "succeeded" | "failed" | "review" | "cancelled";
  actor: string;
  createdAt: string;
  expiresAt: number;
  startedAt?: string;
  finishedAt?: string;
  phase: string;
  freePlansConfirmed?: boolean;
  verification?: { database: boolean; auth: boolean; storage: boolean };
  receipt?: string;
  heartbeat?: number;
}
export interface SuperuserApproval {
  id: string;
  actor: string;
  sessionId: string;
  environment: Environment;
  digest: string;
  codeHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  status:
    | "sending"
    | "ready"
    | "locked"
    | "cancelled"
    | "provisioning"
    | "succeeded"
    | "failed"
    | "review";
}
export interface State {
  backupJobs?: BackupJob[];
  backupArtifacts?: BackupArtifact[];
  superuserApprovals?: SuperuserApproval[];
  version: 1;
  bootstrapHash: string;
  bootstrapExpiresAt: number;
  accounts: Account[];
  sessions: Session[];
  invites: Invite[];
  enrollments: Enrollment[];
  challenges: Challenge[];
  audit: Audit[];
  jobs: Job[];
  attempts: Record<string, { count: number; resetAt: number }>;
  observations: Record<string, Record<string, unknown>[]>;
  workerSeen: number;
}
export interface Actor {
  account: Account;
  session: Session;
}

export interface BackupJob {
  id: string;
  environment: Environment;
  actor: string;
  status: "queued" | "running" | "succeeded" | "failed";
  createdAt: string;
  expiresAt: number;
  heartbeat?: number;
  finishedAt?: string;
  phase: string;
  sha256?: string;
  bytes?: number;
}
export interface BackupArtifact {
  jobId: string;
  environment: Environment;
  expiresAt: number;
  fileName: string;
  sha256: string;
  bytes: number;
  encryptedZip: string;
}
