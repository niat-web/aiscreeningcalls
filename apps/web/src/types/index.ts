export type TelephonyProvider = "plivo";
export type UserRole = "admin" | "manager" | "recruiter" | "viewer" | string;

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  isPlatformAdmin?: boolean;
  theme?: "light" | "dark";
  organization: {
    id: string;
    name: string;
    slug: string;
    _count: {
      users: number;
    };
  };
}

export interface MetricStat {
  label: string;
  value: string;
  change: string;
  tone?: "default" | "success" | "warning";
}

export type ConversationEngine = "pipeline" | "gemini-live" | "announcement" | "keypad";

export type KeypadAction = "snooze" | "transfer" | "optout" | "record" | "repeat" | "hangup";

export interface KeypadOption {
  action: KeypadAction;
  minutes?: number;
  number?: string;
  label?: string;
  say?: string;
}

export interface KeypadConfig {
  menuPrompt: string;
  timeoutSeconds?: number;
  maxRetries?: number;
  options: Record<string, KeypadOption>;
}

export interface AgentRecord {
  id: string;
  name: string;
  /** User who created the agent. null for agents created before ownership tracking. */
  createdById?: string | null;
  createdAt: string;
  updatedAt: string;
  /** True when idle past the platform inactivity window (computed on the list route). */
  inactive?: boolean;
  /** Whole days since last activity when inactive. */
  inactiveDays?: number;
  conversationEngine: ConversationEngine;
  geminiModel: string;
  geminiVoice: string;
  telephonyProvider: TelephonyProvider;
  telephonyCredentialId: string;
  costPerMinute?: string;
  welcomeMessage: string;
  prompt: string;
  keypadConfig?: KeypadConfig | null;
  llmProvider: string;
  llmModel: string;
  llmTokens: number;
  llmTemperature: number;
  llmCredentialId: string;
  language: string;
  sttProvider: string;
  sttModel: string;
  sttCredentialId: string;
  keywords: string;
  ttsProvider: string;
  ttsModel: string;
  ttsVoiceName: string;
  ttsCredentialId: string;
  geminiCredentialId: string;
  ttsBufferSize: number;
  ttsSpeedRate: number;
  ttsSampleRate: number;
  ttsSimilarityBoost: number;
  ttsStability: number;
  ttsStyleExaggeration: number;
  preciseTranscript: boolean;
  interruptAfterWords: number;
  responseRate: string;
  endpointingMs: number;
  linearDelayMs: number;
  userOnlineDetection: boolean;
  userOnlinePrompt: string;
  invokeAfterSeconds: number;
  ambientNoise: string;
  noiseCancellation: boolean;
  recordingEnabled: boolean;
  voicemailDetection: boolean;
  dtmfEnabled: boolean;
  autoReschedule: boolean;
  autoCallbackEnabled: boolean;
  finalCallMessage: string;
  hangupOnSilence: boolean;
  hangupOnSilenceSeconds: number;
  callTimeoutSeconds: number;
  analyticsWebhookUrl: string;
  summarizationEnabled: boolean;
  extractionEnabled: boolean;
  extractionPrompt: string;
  ratingTemplate: string;
  knowledgeBaseIds?: string[];
  // Custom personalization variable names (e.g. ["role","date","time"]) used as
  // {role} etc. in the welcome/prompt. name/phone/email are always-available
  // built-ins and are NOT stored here.
  variables?: string[];
  inboundNumberId?: string;
  // Google Calendar tool (Agent Setup → Tools).
  calendarEnabled: boolean;
  calendarCredentialId: string;
  calendarHostEmail: string;
  calendarEventName: string;
  calendarEventDurationMinutes: number;
}

export interface RatingTemplateRecord {
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  columnHeaders: string[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeBaseSummary {
  id: string;
  name: string;
  description: string;
  sourceType: string;
  sourceFileName: string;
  contentChars: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeBaseRecord extends KnowledgeBaseSummary {
  content: string;
}

export interface CallRecord {
  id: string;
  studentName: string;
  phone: string;
  email: string | null;
  campaignName: string;
  agentName: string;
  duration: string;
  status: "Completed" | "No Answer" | "Failed" | "Running" | "Pending" | "Queued" | "Busy" | "Timeout";
  provider: TelephonyProvider;
  startedAt: string;
  summary: string;
  transcript: Array<{ speaker: "Bot" | "Candidate"; text: string }>;
  /** S3 URL of the call recording (MP3) if recording was enabled. */
  recordingUrl?: string | null;
  /** Google Calendar auto-scheduling result: created | skipped | failed | null. */
  calendarStatus?: string | null;
  /** Meet / event link when an event was created. */
  calendarEventUrl?: string | null;
  /** Skip/fail reason when no event was created. */
  calendarError?: string | null;
}

export interface CampaignRecord {
  id: string;
  name: string;
  agentName: string;
  telephonyProvider: TelephonyProvider;
  fromNumber: string;
  status: "Running" | "Paused" | "Completed" | "Draft";
  callWindowStart: string;
  callWindowEnd: string;
  timezone: string;
  totalStudents: number;
  completedStudents: number;
  failedStudents: number;
  pendingStudents: number;
  createdAt: string;
  // Optional scheduled start (ISO). Set when the campaign was created with a
  // "Schedule start" time. Defensive (`?`) so the UI degrades gracefully
  // against API responses that don't include it.
  scheduledStartAt?: string | null;
}

export interface BatchRecord {
  id: string;
  name: string;
  agentName: string;
  telephonyProvider: TelephonyProvider;
  fromNumber: string;
  totalItems: number;
  processedItems: number;
  successCount: number;
  failedCount: number;
  // Whole-batch airtime, summed server-side across every call. Optional for
  // back-compat with responses that don't include it (create/update).
  totalDurationSeconds?: number;
  status: "Running" | "Paused" | "Completed" | "Draft";
  scheduledStartAt?: string | null;
  createdAt: string;
}

export interface SkillRating {
  rating: number | null;
  reason: string;
  evidence: string;
}

// Non-screening rating templates (lead qualification, sales, etc.) produce
// these generic fields instead of skill scores.
export interface TemplateFieldValue {
  label: string;
  kind: string; // "score" | "boolean" | "label"
  value: string;
  reason: string;
}

// Stage 2: header-based dynamic ratings. One per column header in the row's
// rating template. `kind` is decided by the LLM at rating time.
export interface RatingCellValue {
  value: string;
  reason: string;
  kind: string; // "rating" | "boolean" | "label" | "text"
}

export interface RatingRow {
  id: string;
  ratingStatus: "pending" | "rated" | "failed" | "skipped" | string;
  callStatus: string;
  source: "test" | "campaign" | "batch";
  candidateName: string;
  candidatePhone?: string | null;
  phone: string;
  agentId: string;
  agentName: string;
  campaignName: string;
  provider: TelephonyProvider;
  durationSeconds: number;
  duration: string;
  startedAt: string;
  startedAtIso: string;
  endedAtIso: string | null;
  recordingUrl: string | null;
  agentSkills: string[];
  selfIntroRating: number | null;
  selfIntroReason: string;
  communicationRating: number | null;
  communicationReason: string;
  skillRatings: Record<string, SkillRating>;
  ratingTemplate: string;
  templateFields: Record<string, TemplateFieldValue>;
  cells: Record<string, RatingCellValue>;
  columnHeaders: string[];
  remarks: string;
  // Transcript-derived follow-up fields (blank for attended/scored candidates).
  followUpStatus: string; // "Call Status" column — why the candidate was unavailable
  callBack: string;       // "Call Back" column — short phrase of when to call back
  overallRating: number | null;
  ratingModel: string;
  ratingError: string | null;
  ratingGeneratedAt: string | null;
  endReason: string;
  subStatus: string | null;
  callbackNote: string | null;
}

export interface RatingsResponse {
  rows: RatingRow[];
  columnHeaders: string[];
  skillColumns: string[];
  pendingCount: number;
  total: number;
}

export interface RatingDetail extends RatingRow {
  transcript: Array<{ speaker: "Agent" | "Candidate"; text: string }>;
  summary: string;
}

export interface NumberRecord {
  id: string;
  provider: TelephonyProvider;
  phoneNumber: string;
  label: string;
  isActive: boolean;
  isDefaultOutbound: boolean;
  // True when this number can answer inbound calls (i.e. it isn't the
  // org's default outbound dialer). Server-derived. Defaults to true
  // for backwards compatibility if the field is missing.
  isInboundCapable?: boolean;
  assignedAgentId?: string;
  assignedAgentName?: string;
}

export interface ProviderSettings {
  activeProvider: TelephonyProvider | "";
  plivo: {
    authId: string;
    authToken: string;
    defaultNumber: string;
  };
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  /** True for the workspace owner (earliest-created member) — owner-only controls. */
  isOwner?: boolean;
}

export interface ServiceSettings {
  apiKey: string;
  defaultModel: string;
}

export interface StorageSettings {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  bucketName: string;
}

export interface CartesiaSettings {
  apiKey: string;
  defaultVoiceId: string;
  sttModel: string;
  ttsModel: string;
}

export interface GeminiSettings {
  apiKey: string;
  defaultModel: string;
  defaultVoice: string;
}

export interface SettingsRecord {
  providers: ProviderSettings;
  aiServices: {
    gemini: GeminiSettings;
    cartesia: CartesiaSettings;
  };
  storage: StorageSettings;
  team: TeamMember[];
}

export interface StudentRecord {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  status: string;
  lastCalledAt: string;
}

export interface DashboardOverview {
  stats: MetricStat[];
  callVolume: Array<{ day: string; value: number }>;
  callVolume30?: Array<{ day: string; value: number }>;
  activeCampaigns: CampaignRecord[];
  recentCalls: CallRecord[];
  totalCost: number;
  plan: string;
  limits: {
    maxAgents: number;
    maxSeats: number;
    monthlyMinuteLimit: number;
    maxConcurrentCalls: number;
  };
  usage: {
    agents: number;
    seats: number;
    monthMinutes: number;
  };
}
