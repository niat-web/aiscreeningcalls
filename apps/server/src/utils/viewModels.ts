import {
  isAgentInactive,
  daysSinceActive,
  effectiveLastActiveAt
} from "./agentActivity.js";

interface AgentEntity {
  id: string;
  name: string;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastActiveAt?: Date | null;
  conversationEngine: string;
  geminiModel: string;
  geminiVoice: string;
  telephonyProvider: string;
  telephonyCredentialId: string | null;
  welcomeMessage: string;
  systemPrompt: string;
  language: string;
  llmProvider: string;
  llmModel: string;
  llmMaxTokens: number;
  llmTemperature: number;
  llmCredentialId: string | null;
  sttProvider: string;
  sttModel: string;
  sttCredentialId: string | null;
  keywords: string | null;
  ttsProvider: string;
  ttsModel: string;
  ttsVoiceId: string | null;
  ttsCredentialId: string | null;
  geminiCredentialId: string | null;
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
  userOnlinePrompt: string | null;
  invokeAfterSeconds: number;
  ambientNoise: string;
  noiseCancellation: boolean;
  voicemailDetection: boolean;
  dtmfEnabled: boolean;
  keypadConfigJson?: unknown;
  autoReschedule: boolean;
  autoCallbackEnabled: boolean;
  hangupOnSilence: boolean;
  hangupOnSilenceSeconds: number;
  callTimeoutSeconds: number;
  finalMessage: string | null;
  analyticsWebhookUrl: string | null;
  summarizationEnabled: boolean;
  extractionEnabled: boolean;
  extractionPrompt: string | null;
  ratingTemplate: string | null;
  knowledgeBaseIds: string[] | null;
  variables: string[] | null;
  inboundNumberId: string | null;
  calendarEnabled: boolean;
  calendarCredentialId: string | null;
  calendarHostEmail: string | null;
  calendarEventName: string | null;
  calendarEventDurationMinutes: number;
}

interface PhoneNumberEntity {
  id: string;
  provider: string;
  phoneNumber: string;
  label: string;
  isActive: boolean;
  isDefaultOutbound: boolean;
  assignedAgentId: string | null;
}

interface StudentEntity {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  latestStatus: string;
  lastCalledAt: Date | null;
}

interface CampaignEntity {
  id: string;
  name: string;
  telephonyProvider: string;
  fromNumber: string;
  status: string;
  callWindowStart: string;
  callWindowEnd: string;
  timezone: string;
  scheduledStartAt?: Date | null;
  createdAt: Date;
}

interface BatchEntity {
  id: string;
  agentId: string;
  name: string;
  telephonyProvider: string;
  fromNumber: string;
  totalItems: number;
  processedItems: number;
  successCount: number;
  failedCount: number;
  status: string;
  scheduledStartAt?: Date | null;
  createdAt: Date;
}

interface CallTurnEntity {
  speaker: string;
  text: string;
  sequence: number;
}

interface CallEntity {
  id: string;
  telephonyProvider: string;
  status: string;
  startedAt: Date;
  durationSeconds: number | null;
  summaryText: string | null;
  targetName: string | null;
  targetPhone: string | null;
  targetEmail: string | null;
  // Google Calendar auto-scheduling result (set by the calendar worker).
  calendarStatus?: string | null;
  calendarEventUrl?: string | null;
  calendarError?: string | null;
  student: StudentEntity | null;
  campaign: CampaignEntity | null;
  agent: AgentEntity | null;
  // Optional: list endpoints SHOULD NOT eagerly load turns (per-row joins
  // were sending ~7 KB of transcript per row × 50 rows = ~400 KB responses).
  // Detail endpoints still pass turns; mapCall returns an empty transcript
  // array when they are absent.
  turns?: Array<CallTurnEntity>;
}

function sentenceCase(value: string) {
  if (!value) {
    return "";
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
}

function titleCase(value: string) {
  return value
    .split(/[\s-_]+/)
    .filter(Boolean)
    .map((part) => sentenceCase(part.toLowerCase()))
    .join(" ");
}

function presentCallStatus(status: string) {
  switch (status) {
    case "completed":
      return "Completed";
    case "no-answer":
      return "No Answer";
    case "failed":
      return "Failed";
    case "in-progress":
    case "ringing":
      return "Running";
    case "pending":
      return "Pending";
    case "queued":
      return "Queued";
    default:
      return titleCase(status);
  }
}

export function formatDuration(durationSeconds?: number | null) {
  if (durationSeconds == null) {
    return "--";
  }

  const minutes = Math.floor(durationSeconds / 60);
  const seconds = durationSeconds % 60;

  return `${minutes}m ${seconds}s`;
}

export function formatRelativeTime(value?: Date | null) {
  if (!value) {
    return "--";
  }

  const diff = Date.now() - value.getTime();
  const minute = 60_000;
  const hour = minute * 60;
  const day = hour * 24;

  if (diff < hour) {
    const minutes = Math.max(1, Math.floor(diff / minute));
    return `${minutes}m ago`;
  }

  if (diff < day) {
    const hours = Math.max(1, Math.floor(diff / hour));
    return `${hours}h ago`;
  }

  if (diff < day * 7) {
    const days = Math.max(1, Math.floor(diff / day));
    return `${days}d ago`;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(value);
}

export function formatUpdatedAt(value?: Date | null) {
  if (!value) {
    return "";
  }

  const diff = Date.now() - value.getTime();
  const day = 1000 * 60 * 60 * 24;
  const days = Math.max(0, Math.floor(diff / day));

  if (days === 0) {
    return "Updated today";
  }

  if (days === 1) {
    return "Updated 1 day ago";
  }

  return `Updated ${days} days ago`;
}

export function maskSecret(value?: string | null) {
  if (!value) {
    return "";
  }

  const visibleTail = value.slice(-4);

  return `${"•".repeat(Math.max(8, value.length - 4))}${visibleTail}`;
}

export function computeCompletionRate(calls: Array<{ status: string }>) {
  if (calls.length === 0) {
    return "0%";
  }

  const completed = calls.filter((call) => call.status === "completed").length;

  return `${Math.round((completed / calls.length) * 100)}%`;
}

export function summarizeTranscript(turns: Array<CallTurnEntity>) {
  return turns.map((turn: CallTurnEntity) => `${titleCase(turn.speaker)}: ${turn.text}`).join("\n");
}

export function mapAgent(agent: AgentEntity, inactivityThresholdDays?: number) {
  // Inactivity is computed only when the caller passes the platform threshold
  // (the agents-list route). Every other caller omits it and the fields stay
  // false/null — so behaviour is unchanged everywhere except the list.
  const inactive =
    inactivityThresholdDays !== undefined
      ? isAgentInactive(agent, inactivityThresholdDays)
      : false;
  return {
    id: agent.id,
    name: agent.name,
    createdById: agent.createdById ?? null,
    inactive,
    inactiveDays: inactive ? daysSinceActive(agent) : 0,
    lastActiveAt: effectiveLastActiveAt(agent).toISOString(),
    // ISO string — frontend renders absolute date+time in the browser's locale.
    createdAt: agent.createdAt.toISOString(),
    updatedAt: formatUpdatedAt(agent.updatedAt),
    conversationEngine: agent.conversationEngine as "pipeline" | "gemini-live",
    geminiModel: agent.geminiModel,
    geminiVoice: agent.geminiVoice,
    telephonyProvider: agent.telephonyProvider as "plivo",
    telephonyCredentialId: agent.telephonyCredentialId ?? "",
    costPerMinute: "",
    welcomeMessage: agent.welcomeMessage,
    prompt: agent.systemPrompt,
    llmProvider: titleCase(agent.llmProvider),
    llmModel: agent.llmModel,
    llmTokens: agent.llmMaxTokens,
    llmTemperature: agent.llmTemperature,
    llmCredentialId: agent.llmCredentialId ?? "",
    language: agent.language,
    sttProvider: titleCase(agent.sttProvider),
    sttModel: agent.sttModel,
    sttCredentialId: agent.sttCredentialId ?? "",
    keywords: agent.keywords ?? "",
    ttsProvider: titleCase(agent.ttsProvider),
    ttsModel: agent.ttsModel,
    ttsVoiceName: agent.ttsVoiceId ?? "Not configured",
    ttsCredentialId: agent.ttsCredentialId ?? "",
    geminiCredentialId: agent.geminiCredentialId ?? "",
    ttsBufferSize: agent.ttsBufferSize,
    ttsSpeedRate: agent.ttsSpeedRate,
    ttsSampleRate: agent.ttsSampleRate,
    ttsSimilarityBoost: agent.ttsSimilarityBoost,
    ttsStability: agent.ttsStability,
    ttsStyleExaggeration: agent.ttsStyleExaggeration,
    preciseTranscript: agent.preciseTranscript,
    interruptAfterWords: agent.interruptAfterWords,
    responseRate: agent.responseRate,
    endpointingMs: agent.endpointingMs,
    linearDelayMs: agent.linearDelayMs,
    userOnlineDetection: agent.userOnlineDetection,
    userOnlinePrompt: agent.userOnlinePrompt ?? "",
    invokeAfterSeconds: agent.invokeAfterSeconds,
    ambientNoise: agent.ambientNoise,
    noiseCancellation: agent.noiseCancellation,
    voicemailDetection: agent.voicemailDetection,
    dtmfEnabled: agent.dtmfEnabled,
    keypadConfig: agent.keypadConfigJson ?? null,
    autoReschedule: agent.autoReschedule,
    autoCallbackEnabled: (agent as unknown as { autoCallbackEnabled?: boolean }).autoCallbackEnabled ?? false,
    finalCallMessage: agent.finalMessage ?? "",
    hangupOnSilence: agent.hangupOnSilence,
    hangupOnSilenceSeconds: agent.hangupOnSilenceSeconds,
    callTimeoutSeconds: agent.callTimeoutSeconds,
    analyticsWebhookUrl: agent.analyticsWebhookUrl ?? "",
    summarizationEnabled: agent.summarizationEnabled,
    extractionEnabled: agent.extractionEnabled,
    extractionPrompt: agent.extractionPrompt ?? "",
    ratingTemplate: agent.ratingTemplate ?? "screening",
    knowledgeBaseIds: agent.knowledgeBaseIds ?? [],
    variables: agent.variables ?? [],
    inboundNumberId: agent.inboundNumberId ?? undefined,
    calendarEnabled: (agent as unknown as { calendarEnabled?: boolean }).calendarEnabled ?? false,
    calendarCredentialId: agent.calendarCredentialId ?? "",
    calendarHostEmail: agent.calendarHostEmail ?? "",
    calendarEventName: agent.calendarEventName ?? "",
    calendarEventDurationMinutes:
      (agent as unknown as { calendarEventDurationMinutes?: number }).calendarEventDurationMinutes ?? 30
  };
}

export function mapPhoneNumber(number: PhoneNumberEntity, assignedAgentName?: string) {
  // A number is treated as "inbound-capable" unless it's the org's
  // default outbound dialer. Plivo numbers technically support both,
  // but the inbound assignment is mutually exclusive (only one agent
  // can answer a given DID), so this keeps the UI clean.
  const isInboundCapable = !number.isDefaultOutbound;
  return {
    id: number.id,
    provider: number.provider as "plivo",
    phoneNumber: number.phoneNumber,
    label: number.label,
    isActive: number.isActive,
    isDefaultOutbound: number.isDefaultOutbound,
    isInboundCapable,
    assignedAgentId: number.assignedAgentId ?? undefined,
    assignedAgentName
  };
}

export function mapCall(call: CallEntity) {
  return {
    id: call.id,
    studentName: call.student?.name ?? call.targetName ?? "Unknown student",
    phone: call.student?.phone ?? call.targetPhone ?? "--",
    email: call.student?.email ?? call.targetEmail ?? null,
    campaignName: call.campaign?.name ?? "--",
    agentName: call.agent?.name ?? "--",
    duration: formatDuration(call.durationSeconds),
    status: presentCallStatus(call.status) as "Completed" | "No Answer" | "Failed" | "Running",
    provider: call.telephonyProvider as "plivo",
    startedAt: formatRelativeTime(call.startedAt),
    summary: call.summaryText ?? "",
    // Google Calendar auto-scheduling result (null when the agent never had the
    // calendar tool enabled). Lets the UI show "event created + Meet link" or the
    // skip/fail reason.
    calendarStatus: call.calendarStatus ?? null,
    calendarEventUrl: call.calendarEventUrl ?? null,
    calendarError: call.calendarError ?? null,
    transcript: (call.turns ?? []).map((turn) => ({
      speaker: turn.speaker === "assistant" ? ("Bot" as const) : ("Candidate" as const),
      text: turn.text
    }))
  };
}

export interface CampaignStudentCounts {
  total: number;
  completed: number;
  failed: number;
  pending: number;
}

export function mapCampaign(
  campaign: CampaignEntity & {
    agent: AgentEntity;
    students: Array<StudentEntity>;
  }
) {
  const completedStudents = campaign.students.filter((student) =>
    ["completed", "timeout", "silence-timeout"].includes(student.latestStatus)
  ).length;
  const failedStudents = campaign.students.filter((student) =>
    ["failed", "no-answer", "busy"].includes(student.latestStatus)
  ).length;
  const pendingStudents = Math.max(0, campaign.students.length - completedStudents - failedStudents);

  return {
    id: campaign.id,
    name: campaign.name,
    agentName: campaign.agent.name,
    telephonyProvider: campaign.telephonyProvider as "plivo",
    fromNumber: campaign.fromNumber,
    status: titleCase(campaign.status) as "Running" | "Paused" | "Completed" | "Draft",
    callWindowStart: campaign.callWindowStart,
    callWindowEnd: campaign.callWindowEnd,
    timezone: campaign.timezone,
    totalStudents: campaign.students.length,
    completedStudents,
    failedStudents,
    pendingStudents,
    scheduledStartAt: campaign.scheduledStartAt ? campaign.scheduledStartAt.toISOString() : null,
    createdAt: campaign.createdAt.toISOString()
  };
}

/**
 * Slim version for list endpoints. Identical wire shape to mapCampaign but
 * takes pre-computed counts (from a single groupBy over the Student table)
 * instead of an inlined students array. Eliminates the N×M serialization
 * blowup on the campaigns list endpoint.
 */
export function mapCampaignSummary(
  campaign: CampaignEntity & { agent: AgentEntity },
  counts: CampaignStudentCounts
) {
  return {
    id: campaign.id,
    name: campaign.name,
    agentName: campaign.agent.name,
    telephonyProvider: campaign.telephonyProvider as "plivo",
    fromNumber: campaign.fromNumber,
    status: titleCase(campaign.status) as "Running" | "Paused" | "Completed" | "Draft",
    callWindowStart: campaign.callWindowStart,
    callWindowEnd: campaign.callWindowEnd,
    timezone: campaign.timezone,
    totalStudents: counts.total,
    completedStudents: counts.completed,
    failedStudents: counts.failed,
    pendingStudents: counts.pending,
    scheduledStartAt: campaign.scheduledStartAt ? campaign.scheduledStartAt.toISOString() : null,
    // ISO string — frontend renders absolute date+time in the browser's
    // locale + timezone.
    createdAt: campaign.createdAt.toISOString()
  };
}

export function mapStudent(student: StudentEntity) {
  return {
    id: student.id,
    name: student.name,
    phone: student.phone,
    email: student.email,
    status: titleCase(student.latestStatus),
    lastCalledAt: formatRelativeTime(student.lastCalledAt)
  };
}

export interface CallRatingEntity {
  id: string;
  callId: string;
  candidatePhone: string | null;
  candidateName: string | null;
  selfIntroRating: number | null;
  selfIntroReason: string | null;
  communicationRating: number | null;
  communicationReason: string | null;
  skillRatings: unknown;
  template: string | null;
  templateFields: unknown;
  cells: unknown;
  columnHeaders: string[];
  remarks: string | null;
  followUpStatus: string | null;
  callBack: string | null;
  overallRating: number | null;
  model: string;
  status: string;
  errorMessage: string | null;
  generatedAt: Date;
}

export interface RatedCallEntity {
  id: string;
  telephonyProvider: string;
  status: string;
  subStatus: string | null;
  endReason?: string | null;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  ratingStatus: string;
  campaignId: string | null;
  organizationId: string;
  targetName: string | null;
  targetPhone: string | null;
  extractedDataJson: unknown;
  student: StudentEntity | null;
  campaign: CampaignEntity | null;
  agent: (AgentEntity & { ratingSkills?: unknown }) | null;
  rating: CallRatingEntity | null;
}

export function mapRatedCall(call: RatedCallEntity) {
  const skillRatings =
    call.rating?.skillRatings && typeof call.rating.skillRatings === "object"
      ? (call.rating.skillRatings as Record<string, { rating: number | null; reason: string; evidence: string }>)
      : {};

  const templateFields =
    call.rating?.templateFields && typeof call.rating.templateFields === "object"
      ? (call.rating.templateFields as Record<
          string,
          { label: string; kind: string; value: string; reason: string }
        >)
      : {};
  const ratingTemplate = call.rating?.template ?? call.agent?.ratingTemplate ?? "screening";

  // ─── Stage 2: unified header-based view ──────────────────────────────
  // New ratings persist into `cells` + `columnHeaders`. Old rows (with only
  // skillRatings / templateFields / selfIntroRating / communicationRating)
  // are mapped on-read into the same shape so the Ratings page renders both
  // the new and the legacy data uniformly.
  const liveCells =
    call.rating?.cells && typeof call.rating.cells === "object"
      ? (call.rating.cells as Record<string, { value: string; reason: string; kind: string }>)
      : null;

  const cells: Record<string, { value: string; reason: string; kind: string }> = {};
  let columnHeaders: string[] = Array.isArray(call.rating?.columnHeaders)
    ? (call.rating!.columnHeaders as string[])
    : [];

  if (liveCells && columnHeaders.length > 0) {
    for (const header of columnHeaders) {
      const c = liveCells[header];
      if (c) cells[header] = { value: c.value ?? "", reason: c.reason ?? "", kind: c.kind || "text" };
    }
  } else {
    // Legacy projection: fold old shape into cells so the UI is unified.
    if (call.rating?.selfIntroRating != null || call.rating?.selfIntroReason) {
      cells["Self Intro"] = {
        value: call.rating?.selfIntroRating != null ? String(call.rating.selfIntroRating) : "N/A",
        reason: call.rating?.selfIntroReason ?? "",
        kind: "rating"
      };
    }
    if (call.rating?.communicationRating != null || call.rating?.communicationReason) {
      cells["Communication"] = {
        value: call.rating?.communicationRating != null ? String(call.rating.communicationRating) : "N/A",
        reason: call.rating?.communicationReason ?? "",
        kind: "rating"
      };
    }
    for (const [skill, v] of Object.entries(skillRatings)) {
      cells[skill] = {
        value: v.rating != null ? String(v.rating) : "N/A",
        reason: v.reason ?? "",
        kind: "rating"
      };
    }
    for (const [, f] of Object.entries(templateFields)) {
      const label = f.label || "";
      if (!label) continue;
      const kind =
        f.kind === "score" ? "rating"
          : f.kind === "boolean" ? "boolean"
            : f.kind === "label" ? "label"
              : "text";
      cells[label] = { value: f.value ?? "", reason: f.reason ?? "", kind };
    }
    columnHeaders = Object.keys(cells);
  }

  const source: "test" | "campaign" | "batch" = call.campaignId ? "campaign" : "test";
  const agentSkills = Array.isArray(call.agent?.ratingSkills)
    ? ((call.agent?.ratingSkills as unknown[]).filter((v): v is string => typeof v === "string"))
    : [];

  const resolvedPhone = call.student?.phone ?? call.targetPhone ?? call.rating?.candidatePhone ?? null;
  const resolvedName = call.student?.name ?? call.targetName ?? call.rating?.candidateName ?? null;

  return {
    id: call.id,
    ratingStatus: call.ratingStatus,
    callStatus: presentCallStatus(call.status),
    source,
    candidateName: resolvedName ?? "Test Caller",
    candidatePhone: resolvedPhone,
    phone: resolvedPhone ?? "--",
    agentId: call.agent?.id ?? "",
    agentName: call.agent?.name ?? "--",
    campaignName: call.campaign?.name ?? "--",
    provider: call.telephonyProvider as "plivo",
    durationSeconds: call.durationSeconds ?? 0,
    duration: formatDuration(call.durationSeconds),
    startedAt: formatRelativeTime(call.startedAt),
    startedAtIso: call.startedAt.toISOString(),
    endedAtIso: call.endedAt ? call.endedAt.toISOString() : null,
    agentSkills,
    selfIntroRating: call.rating?.selfIntroRating ?? null,
    selfIntroReason: call.rating?.selfIntroReason ?? "",
    communicationRating: call.rating?.communicationRating ?? null,
    communicationReason: call.rating?.communicationReason ?? "",
    skillRatings,
    ratingTemplate,
    templateFields,
    cells,
    columnHeaders,
    remarks: call.rating?.remarks ?? "",
    followUpStatus: call.rating?.followUpStatus ?? "",
    callBack: call.rating?.callBack ?? "",
    overallRating: call.rating?.overallRating ?? null,
    ratingModel: call.rating?.model ?? "",
    ratingError: call.rating?.errorMessage ?? null,
    ratingGeneratedAt: call.rating?.generatedAt ? formatRelativeTime(call.rating.generatedAt) : null,
    endReason: presentEndReason(call.status, call.subStatus, call.endReason),
    subStatus: call.subStatus ?? null,
    callbackNote: extractCallbackNote(call.extractedDataJson)
  };
}

function presentEndReason(status: string, subStatus: string | null, endReason: string | null | undefined): string {
  if (subStatus === "callback-requested") return "Callback requested";
  // A "completed" status only means the candidate took part. endReason says
  // whether the agent actually finished or the call stopped partway.
  if (status === "completed") {
    switch (endReason) {
      case "stop":
      case "disconnected": return "Partial — ended midway";
      case "timeout": return "Call time limit reached";
      case "silence-timeout": return "Candidate went silent";
      case "voicemail": return "Voicemail";
    }
  }
  switch (status) {
    case "completed": return "Completed all questions";
    case "silence-timeout": return "Candidate went silent";
    case "timeout": return "Call time limit reached";
    case "no-answer": return "No answer";
    case "busy": return "Line busy";
    case "failed": return "Call failed";
    case "disconnected": return "Call dropped";
    default: return presentCallStatus(status);
  }
}

function extractCallbackNote(data: unknown): string | null {
  if (data && typeof data === "object" && "callbackNote" in data) {
    // The LLM extraction output is untrusted JSON; only accept a string here so
    // a model returning an object/array can't be String()-coerced into noise.
    const v = (data as Record<string, unknown>).callbackNote;
    return typeof v === "string" ? v : null;
  }
  return null;
}

export interface BatchLiveCounts {
  processedItems: number;
  successCount: number;
  failedCount: number;
  // Total airtime across all calls in the batch, summed server-side.
  totalDurationSeconds: number;
}

// `liveCounts` (computed from the batch's Call records) overrides the stored
// columns, which the worker does not currently maintain.
export function mapBatch(batch: BatchEntity, agentName?: string, liveCounts?: BatchLiveCounts) {
  return {
    id: batch.id,
    name: batch.name,
    agentName: agentName ?? "--",
    telephonyProvider: batch.telephonyProvider as "plivo",
    fromNumber: batch.fromNumber,
    totalItems: batch.totalItems,
    processedItems: liveCounts ? liveCounts.processedItems : batch.processedItems,
    successCount: liveCounts ? liveCounts.successCount : batch.successCount,
    failedCount: liveCounts ? liveCounts.failedCount : batch.failedCount,
    // Whole-batch airtime (0 when no live counts were computed, e.g. the
    // create/update responses that don't run a groupBy).
    totalDurationSeconds: liveCounts ? liveCounts.totalDurationSeconds : 0,
    status: titleCase(batch.status) as "Running" | "Paused" | "Completed" | "Draft",
    scheduledStartAt: batch.scheduledStartAt ? batch.scheduledStartAt.toISOString() : null,
    // ISO string — frontend formats it using the browser's locale + timezone
    // for an absolute date+time display ("23 May 2026, 10:53 PM").
    createdAt: batch.createdAt.toISOString()
  };
}
