import { GoogleGenAI } from '@google/genai';

export interface JsonResult {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export function getApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getApiKey() || 'MISSING_KEY_PLACEHOLDER',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Sliding-window rate limiter per client IP to prevent accidental abuse or quota spikes.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const rateBuckets = new Map<string, number[]>();

function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? (v[0] || '') : (v || '');
    }
  }
  return '';
}

function getClientKey(
  headers: Record<string, string | string[] | undefined>,
  fallbackIp?: string
): string {
  const fwd = getHeaderValue(headers, 'x-forwarded-for');
  if (fwd) {
    return fwd.split(',')[0].trim().slice(0, 80) || 'unknown';
  }
  const realIp = getHeaderValue(headers, 'x-real-ip').trim();
  if (realIp) return realIp.slice(0, 80);
  return (fallbackIp || 'local').slice(0, 80);
}

function checkRateLimit(
  clientKey: string,
  maxRequests: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  // Periodic cleanup to keep memory bounded
  if (rateBuckets.size > 500) {
    for (const [k, hits] of rateBuckets.entries()) {
      const fresh = hits.filter((ts) => ts > cutoff);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }

  const hits = (rateBuckets.get(clientKey) || []).filter((ts) => ts > cutoff);
  if (hits.length >= maxRequests) {
    const oldest = hits[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateBuckets.set(clientKey, hits);
    return { allowed: false, retryAfterSec };
  }
  hits.push(now);
  rateBuckets.set(clientKey, hits);
  return { allowed: true, retryAfterSec: 0 };
}

function parseHostname(rawUrlOrHost: string): string {
  const trimmed = rawUrlOrHost.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return new URL(trimmed).hostname.toLowerCase();
    }
    return new URL(`https://${trimmed}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function verifySafeRequest(
  headers: Record<string, string | string[] | undefined>,
  fallbackIp?: string,
  options?: { bucket?: string; maxRequests?: number; errorLabel?: string }
): { ok: true } | JsonResult {
  // 1. Custom header check blocks simple cross-site POST CSRF requests.
  const requestedWith = getHeaderValue(headers, 'x-requested-with').trim();
  if (requestedWith !== 'SmartRecap') {
    return {
      status: 403,
      body: { error: 'Request rejected: missing SmartRecap client header.' },
    };
  }

  // 2. Strict same-origin verification when Origin header is present.
  const origin = getHeaderValue(headers, 'origin').trim();
  if (origin) {
    const originHost = parseHostname(origin);
    if (!originHost) {
      return {
        status: 403,
        body: { error: 'Request rejected: invalid Origin header.' },
      };
    }

    const allowedHosts = new Set<string>();
    const forwardedHost = getHeaderValue(headers, 'x-forwarded-host').split(',')[0].trim();
    const host = getHeaderValue(headers, 'host').trim();
    if (forwardedHost) allowedHosts.add(parseHostname(forwardedHost));
    if (host) allowedHosts.add(parseHostname(host));
    if (process.env.APP_URL) allowedHosts.add(parseHostname(process.env.APP_URL));
    if (process.env.ALLOWED_ORIGINS) {
      for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
        const parsed = parseHostname(entry);
        if (parsed) allowedHosts.add(parsed);
      }
    }
    allowedHosts.delete('');

    if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
      return {
        status: 403,
        body: { error: 'Request rejected: cross-origin requests are not allowed.' },
      };
    }
  }

  // 3. Sliding-window per-IP rate limiting.
  const bucket = options?.bucket || 'ai';
  const maxRequests = options?.maxRequests || RATE_LIMIT_MAX_REQUESTS;
  const label = options?.errorLabel || 'AI';
  const clientKey = `${bucket}:${getClientKey(headers, fallbackIp)}`;
  const limit = checkRateLimit(clientKey, maxRequests);
  if (!limit.allowed) {
    return {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfterSec) },
      body: {
        error: `Too many ${label} requests. Please wait ${limit.retryAfterSec} seconds and try again.`,
      },
    };
  }

  return { ok: true };
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('api key not valid') ||
    lower.includes('403')
  ) {
    return {
      status: 502,
      message:
        'AI analysis is temporarily unavailable due to a service authorization error. Please try again later or enter notes manually.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Gemini AI rate limit or quota exceeded. Wait a moment and retry, or check billing on your Gemini API key.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: 'The requested Gemini AI model endpoint was not found. Please retry shortly.',
    };
  }
  if (lower.includes('timeout') || lower.includes('deadline')) {
    return {
      status: 504,
      message: 'Gemini AI request timed out. Please retry with shorter meeting notes or transcript.',
    };
  }
  return {
    status: 500,
    message: `Gemini AI processing failed: ${raw.slice(0, 240)}`,
  };
}

function parseJsonResponse<T>(rawText: string | undefined): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error('Gemini returned an empty response.');
  }
  const cleaned = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

export function getHealthPayload(): JsonResult {
  const dbConfigured = Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME']
  );
  return {
    status: 200,
    body: {
      ok: true,
      aiConfigured: Boolean(getApiKey()),
      dbConfigured,
      summaryModel: 'gemini-helium',
      storage: dbConfigured ? 'PostgreSQL (Cloud SQL)' : 'Database not configured',
    },
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const WEEKDAY_LOOKUP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};
const MONTH_LOOKUP: Record<string, { index: number; name: string }> = {
  jan: { index: 0, name: 'January' },
  january: { index: 0, name: 'January' },
  feb: { index: 1, name: 'February' },
  february: { index: 1, name: 'February' },
  mar: { index: 2, name: 'March' },
  march: { index: 2, name: 'March' },
  apr: { index: 3, name: 'April' },
  april: { index: 3, name: 'April' },
  may: { index: 4, name: 'May' },
  jun: { index: 5, name: 'June' },
  june: { index: 5, name: 'June' },
  jul: { index: 6, name: 'July' },
  july: { index: 6, name: 'July' },
  aug: { index: 7, name: 'August' },
  august: { index: 7, name: 'August' },
  sep: { index: 8, name: 'September' },
  sept: { index: 8, name: 'September' },
  september: { index: 8, name: 'September' },
  oct: { index: 9, name: 'October' },
  october: { index: 9, name: 'October' },
  nov: { index: 10, name: 'November' },
  november: { index: 10, name: 'November' },
  dec: { index: 11, name: 'December' },
  december: { index: 11, name: 'December' },
};

const VALID_DECISION_STATUSES = new Set(['Confirmed', 'Proposed', 'Needs Confirmation']);
const VALID_ACTION_PRIORITIES = new Set(['Not specified', 'Low', 'Medium', 'High']);

function detectWeekdayDateMismatches(text: string): Array<{
  stated: string;
  dateLabel: string;
  actualWeekday: string;
  flag: string;
}> {
  const results: Array<{ stated: string; dateLabel: string; actualWeekday: string; flag: string }> = [];
  const seen = new Set<string>();

  const checkMatch = (
    statedRaw: string,
    weekdayRaw: string,
    dayRaw: string,
    monthRaw: string,
    yearRaw: string,
    monthFirst: boolean
  ) => {
    const weekdayIdx = WEEKDAY_LOOKUP[weekdayRaw.toLowerCase()];
    const monthInfo = MONTH_LOOKUP[monthRaw.toLowerCase()];
    const day = Number(dayRaw);
    const year = Number(yearRaw);
    if (weekdayIdx === undefined || !monthInfo || !Number.isInteger(day) || !Number.isInteger(year)) {
      return;
    }
    const utcDate = new Date(Date.UTC(year, monthInfo.index, day));
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== monthInfo.index ||
      utcDate.getUTCDate() !== day
    ) {
      return;
    }
    const actualIdx = utcDate.getUTCDay();
    if (actualIdx === weekdayIdx) return;

    const stated = statedRaw.replace(/\s+/g, ' ').trim();
    const actualWeekday = WEEKDAYS[actualIdx];
    const dateLabel = monthFirst
      ? `${monthInfo.name} ${day}, ${year}`
      : `${day} ${monthInfo.name} ${year}`;
    const key = `${dateLabel}|${actualWeekday}`;
    if (seen.has(key)) return;
    seen.add(key);

    results.push({
      stated,
      dateLabel,
      actualWeekday,
      flag: `Date/weekday mismatch: transcript states "${stated}", but ${dateLabel} is actually a ${actualWeekday}. Confirm whether the intended date or weekday applies.`,
    });
  };

  // Match "Friday, 2 January 2027" or "Monday 5th Jan 2027"
  const dmyPattern =
    /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sun|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat),?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec),?\s+(\d{4})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = dmyPattern.exec(text)) !== null) {
    checkMatch(m[0], m[1], m[2], m[3], m[4], false);
  }

  // Match "Friday, January 2, 2027" or "Monday Jan 5th 2027"
  const mdyPattern =
    /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sun|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat),?\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi;
  while ((m = mdyPattern.exec(text)) !== null) {
    checkMatch(m[0], m[1], m[3], m[2], m[4], true);
  }

  return results;
}

function normalizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function normalizeSummaryResponse(
  raw: Record<string, unknown>,
  transcript: string
): Record<string, unknown> {
  const executiveSummary =
    typeof raw.executiveSummary === 'string' && raw.executiveSummary.trim()
      ? raw.executiveSummary.trim()
      : 'Not specified';
  const detailedSummary =
    typeof raw.detailedSummary === 'string' && raw.detailedSummary.trim()
      ? raw.detailedSummary.trim()
      : 'Not specified';
  const keyDiscussionPoints = normalizeStringArray(raw.keyDiscussionPoints);

  const decisions = Array.isArray(raw.decisions)
    ? raw.decisions
        .map((d) => {
          const rec = (d || {}) as Record<string, unknown>;
          const text = typeof rec.text === 'string' ? rec.text.trim() : '';
          if (!text) return null;
          const rawStatus = typeof rec.status === 'string' ? rec.status.trim() : 'Needs Confirmation';
          const status = VALID_DECISION_STATUSES.has(rawStatus) ? rawStatus : 'Needs Confirmation';
          const rationale =
            typeof rec.rationale === 'string' && rec.rationale.trim()
              ? rec.rationale.trim()
              : 'Not specified';
          return { text, status, rationale };
        })
        .filter((d): d is { text: string; status: string; rationale: string } => d !== null)
    : [];

  const actionItems = Array.isArray(raw.actionItems)
    ? raw.actionItems
        .map((t) => {
          const rec = (t || {}) as Record<string, unknown>;
          const description = typeof rec.description === 'string' ? rec.description.trim() : '';
          if (!description) return null;
          const assignee =
            typeof rec.assignee === 'string' && rec.assignee.trim()
              ? rec.assignee.trim()
              : 'Not specified';
          const deadline =
            typeof rec.deadline === 'string' && rec.deadline.trim()
              ? rec.deadline.trim()
              : 'Not specified';
          const rawPriority = typeof rec.priority === 'string' ? rec.priority.trim() : 'Not specified';
          const priority = VALID_ACTION_PRIORITIES.has(rawPriority)
            ? rawPriority
            : 'Not specified';
          const evidenceQuote =
            typeof rec.evidenceQuote === 'string' ? rec.evidenceQuote.trim() : '';
          return { description, assignee, deadline, priority, evidenceQuote };
        })
        .filter(
          (
            t
          ): t is {
            description: string;
            assignee: string;
            deadline: string;
            priority: string;
            evidenceQuote: string;
          } => t !== null
        )
    : [];

  const unresolvedQuestions = normalizeStringArray(raw.unresolvedQuestions);
  const risksAndBlockers = normalizeStringArray(raw.risksAndBlockers);
  const importantFollowUps = normalizeStringArray(raw.importantFollowUps);

  // Deterministically flag any calendar weekday/date mismatches present in the source transcript
  // without silently altering the stated date.
  const mismatches = detectWeekdayDateMismatches(transcript);
  for (const mm of mismatches) {
    const lowerDate = mm.dateLabel.toLowerCase();
    const lowerActual = mm.actualWeekday.toLowerCase();
    const alreadyFlagged = unresolvedQuestions.some((q) => {
      const lq = q.toLowerCase();
      return (lq.includes(lowerDate) || lq.includes(mm.stated.toLowerCase())) &&
        (lq.includes('mismatch') || lq.includes('inconsistent') || lq.includes(lowerActual));
    });
    if (!alreadyFlagged) {
      unresolvedQuestions.push(mm.flag);
    }
  }

  return {
    executiveSummary,
    detailedSummary,
    keyDiscussionPoints,
    decisions,
    actionItems,
    unresolvedQuestions,
    risksAndBlockers,
    importantFollowUps,
  };
}

export async function runSummarize(bodyInput: unknown): Promise<JsonResult> {
  if (!getApiKey()) {
    return {
      status: 503,
      body: {
        error:
          'Automated AI analysis is currently unavailable. You can still enter structured notes manually and save your meeting.',
      },
    };
  }

  const body = (bodyInput || {}) as {
    title?: unknown;
    dateTime?: unknown;
    participants?: unknown;
    category?: unknown;
    description?: unknown;
    transcript?: unknown;
    consentAccepted?: unknown;
  };

  if (body.consentAccepted !== true) {
    return {
      status: 400,
      body: {
        error: 'Explicit user consent is required before sending meeting notes to Gemini AI.',
      },
    };
  }

  const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
  if (transcript.length < 10) {
    return {
      status: 400,
      body: {
        error: 'Please provide meeting notes or transcript with at least 10 characters before analyzing.',
      },
    };
  }
  if (transcript.length > 120000) {
    return {
      status: 400,
      body: {
        error: 'Meeting text exceeds the 120,000-character limit. Please shorten or split it.',
      },
    };
  }

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : 'Untitled Meeting';
  const dateTime = typeof body.dateTime === 'string' ? body.dateTime.trim().slice(0, 64) : 'Not specified';
  const category = typeof body.category === 'string' ? body.category.trim().slice(0, 40) : 'Not specified';
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '';
  const participants = Array.isArray(body.participants)
    ? body.participants
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .slice(0, 50)
        .map((p) => p.trim().slice(0, 120))
    : [];

  const systemInstruction = `You are SmartRecap, a careful meeting memory analyst. Extract accurate, complete, structured meeting records strictly from the supplied meeting notes/transcript and metadata.

STRICT GROUNDING & CLASSIFICATION RULES:
1. Use ONLY information explicitly stated in the provided text and meeting context. Capture all distinct topics, commitments, questions, risks, and dates—do not omit substantive details.
2. NEVER fabricate decisions, names, deadlines, priorities, numbers, risks, or commitments.
3. If any required piece of information (owner, deadline, priority, summary detail) is absent from the source text, write "Not specified".
4. DECISION CLASSIFICATION: Reserve "decisions" strictly for substantive product, policy, scope, architecture, budget, approval/rejection, or direction choices. Do NOT classify agreed testing activities, operational steps, or execution plans (such as testing a batch of transcripts) as product decisions—record those in actionItems or keyDiscussionPoints instead. Mark every real decision status as "Confirmed", "Proposed", or "Needs Confirmation".
5. EXPLICIT TASK ASSIGNMENT: If someone explicitly assigns a task to a named person in the transcript, record that person directly as the assignee. Do NOT invent an unresolved question asking whether the assignee formally or verbally accepted the task. Only set assignee to "Not specified" when no owner is named or ownership is genuinely ambiguous.
6. PRIORITY — NEVER INVENT: Set actionItems[].priority to "Not specified" unless the source text explicitly states a priority or urgency level (Low, Medium, or High). NEVER infer, estimate, or default to "Medium" or "High".
7. NO FOLLOW-UP DUPLICATION: Do NOT repeat an action item as a second standalone task inside importantFollowUps. importantFollowUps is only for distinct next meetings, check-ins, or items to revisit. If an unowned or open action item warrants checking in later, mention it strictly as a review checkpoint—never as a duplicate task.
8. DATE & WEEKDAY ACCURACY: Preserve stated dates and weekdays verbatim from the transcript. Never silently rewrite either the date or weekday. Whenever a weekday/date pair contradicts the real calendar (for example, "Friday, 2 January 2027" when 2 January 2027 is actually a Saturday), keep the stated date and explicitly flag the weekday mismatch in unresolvedQuestions instead of treating both as verified.
9. Explicitly list genuine open questions or unresolved ambiguities in unresolvedQuestions. Do NOT include invented procedural doubts about explicitly assigned tasks.
10. Output clean, accurate professional prose matching the exact JSON schema.`;

  const prompt = [
    `Meeting Title: ${title}`,
    `Date & Time: ${dateTime}`,
    `Category: ${category}`,
    `Participants Listed: ${participants.length > 0 ? participants.join(', ') : 'Not specified'}`,
    description ? `Optional Context: ${description}` : '',
    '',
    'MEETING NOTES / TRANSCRIPT:',
    transcript,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const interaction = await getAiClient().interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            executiveSummary: {
              type: 'string',
              description: '2-4 concise sentences summarizing what occurred. Write "Not specified" if notes lack substance.',
            },
            detailedSummary: {
              type: 'string',
              description: 'Complete structured narrative summary grounded strictly in the source text, covering every topic, agreed plan, and outcome.',
            },
            keyDiscussionPoints: {
              type: 'array',
              items: { type: 'string' },
              description: 'Main discussion topics and agreed execution/testing activities covered in the source text.',
            },
            decisions: {
              type: 'array',
              description: 'Substantive choices only (product, scope, policy, architecture, budget, direction). Exclude routine testing plans or operational tasks.',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  status: {
                    type: 'string',
                    enum: ['Confirmed', 'Proposed', 'Needs Confirmation'],
                  },
                  rationale: {
                    type: 'string',
                    description: 'Evidence or reason from the source text, or "Not specified".',
                  },
                },
                required: ['text', 'status', 'rationale'],
              },
            },
            actionItems: {
              type: 'array',
              description: 'Concrete assigned or unowned tasks and agreed execution/testing activities from the source text.',
              items: {
                type: 'object',
                properties: {
                  description: { type: 'string' },
                  assignee: {
                    type: 'string',
                    description: 'Named person explicitly assigned or volunteered in the source text (no verbal re-acceptance required), otherwise "Not specified".',
                  },
                  deadline: {
                    type: 'string',
                    description: 'Exact stated date/weekday phrase verbatim (if weekday contradicts the calendar, keep it and flag the mismatch in unresolvedQuestions), ISO YYYY-MM-DD only when unambiguously stated without mismatch, or "Not specified".',
                  },
                  priority: {
                    type: 'string',
                    enum: ['Not specified', 'Low', 'Medium', 'High'],
                    description: 'Use "Not specified" unless the source text explicitly states a priority/urgency level.',
                  },
                  evidenceQuote: {
                    type: 'string',
                    description: 'Short verbatim quote supporting the task, owner, or deadline.',
                  },
                },
                required: ['description', 'assignee', 'deadline', 'priority', 'evidenceQuote'],
              },
            },
            unresolvedQuestions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Genuine open questions, unowned ambiguities, and any weekday/date calendar mismatches. Do NOT ask whether an explicitly assigned task was verbally accepted.',
            },
            risksAndBlockers: {
              type: 'array',
              items: { type: 'string' },
              description: 'Explicitly mentioned risks, constraints, dependencies, or delays.',
            },
            importantFollowUps: {
              type: 'array',
              items: { type: 'string' },
              description: 'Distinct future meetings, check-ins, or items to revisit. Do NOT duplicate an existing actionItem as a second standalone task.',
            },
          },
          required: [
            'executiveSummary',
            'detailedSummary',
            'keyDiscussionPoints',
            'decisions',
            'actionItems',
            'unresolvedQuestions',
            'risksAndBlockers',
            'importantFollowUps',
          ],
        },
      },
    });

    const parsed = parseJsonResponse<Record<string, unknown>>(interaction.output_text);
    const normalized = normalizeSummaryResponse(parsed, transcript);
    return {
      status: 200,
      body: {
        ...normalized,
        generatedAt: new Date().toISOString(),
        model: 'gemini-helium',
      },
    };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export async function runMemorySearch(bodyInput: unknown): Promise<JsonResult> {
  if (!getApiKey()) {
    return {
      status: 503,
      body: {
        error:
          'Ask SmartRecap AI answers are currently unavailable. You can still use keyword search across your saved meetings.',
      },
    };
  }

  const body = (bodyInput || {}) as {
    question?: unknown;
    meetings?: unknown;
    consentAccepted?: unknown;
  };

  if (body.consentAccepted !== true) {
    return {
      status: 400,
      body: {
        error: 'Explicit user consent is required before sending meeting records to Gemini AI.',
      },
    };
  }

  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (question.length < 2 || question.length > 600) {
    return { status: 400, body: { error: 'Please enter a clear question (2–600 characters).' } };
  }

  const rawMeetings = Array.isArray(body.meetings) ? body.meetings.slice(0, 80) : [];
  if (rawMeetings.length === 0) {
    return {
      status: 200,
      body: {
        answer: 'No saved meeting records were provided to search yet. Save a meeting first to query your meeting memory.',
        found: false,
        references: [],
      },
    };
  }

  const sanitizedContext = rawMeetings.map((m) => {
    const rec = (m || {}) as Record<string, unknown>;
    return {
      id: String(rec.id || '').slice(0, 128),
      title: String(rec.title || 'Untitled').slice(0, 200),
      dateTime: String(rec.dateTime || 'Not specified').slice(0, 64),
      participants: Array.isArray(rec.participants) ? rec.participants.slice(0, 20).map(String) : [],
      executiveSummary: String(rec.executiveSummary || '').slice(0, 1000),
      decisions: Array.isArray(rec.decisions) ? rec.decisions.slice(0, 25) : [],
      actionItems: Array.isArray(rec.actionItems) ? rec.actionItems.slice(0, 30) : [],
      unresolvedQuestions: Array.isArray(rec.unresolvedQuestions)
        ? rec.unresolvedQuestions.slice(0, 15).map(String)
        : [],
      risksAndBlockers: Array.isArray(rec.risksAndBlockers)
        ? rec.risksAndBlockers.slice(0, 15).map(String)
        : [],
      transcriptExcerpt: String(rec.transcript || '').slice(0, 2500),
    };
  });

  const systemInstruction = `You are Ask SmartRecap, a careful meeting memory assistant. Answer the user's question ONLY using the provided saved meeting records.

STRICT RULES:
1. Never invent, extrapolate, or assume historical meeting facts not explicitly present in the provided records.
2. Always cite the exact meetingTitle and meetingDate in references for every supporting meeting.
3. If the answer is unavailable or cannot be verified from the saved meetings, set found to false and clearly state that the information was not found in saved meetings.
4. Distinguish confirmed decisions from proposed/tentative items and note any ambiguous information.`;

  try {
    const interaction = await getAiClient().interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: `USER QUESTION:\n${question}\n\nMEETING RECORDS (JSON):\n${JSON.stringify(sanitizedContext)}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
            found: { type: 'boolean' },
            references: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  meetingId: { type: 'string' },
                  meetingTitle: { type: 'string' },
                  meetingDate: { type: 'string' },
                  excerpt: { type: 'string' },
                },
                required: ['meetingId', 'meetingTitle', 'meetingDate', 'excerpt'],
              },
            },
          },
          required: ['answer', 'found', 'references'],
        },
      },
    });

    const parsed = parseJsonResponse<Record<string, unknown>>(interaction.output_text);
    return { status: 200, body: parsed };
  } catch (err) {
    const mapped = mapGeminiError(err);
    return { status: mapped.status, body: { error: mapped.message } };
  }
}

export interface NodeApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

export interface NodeApiResponse {
  status: (code: number) => NodeApiResponse;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

export async function handleProtectedVercelPost(
  req: NodeApiRequest,
  res: NodeApiResponse,
  runner: (body: unknown) => Promise<JsonResult>
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  const guard = verifySafeRequest(req.headers, req.socket?.remoteAddress);
  if (!('ok' in guard)) {
    if (guard.headers && typeof res.setHeader === 'function') {
      for (const [k, v] of Object.entries(guard.headers)) res.setHeader(k, v);
    }
    res.status(guard.status).json(guard.body);
    return;
  }
  const result = await runner(req.body);
  if (result.headers && typeof res.setHeader === 'function') {
    for (const [k, v] of Object.entries(result.headers)) res.setHeader(k, v);
  }
  res.status(result.status).json(result.body);
}
