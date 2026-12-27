import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseProjectId = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    firebaseProjectId = typeof raw.projectId === 'string' ? raw.projectId : '';
  } catch {
    firebaseProjectId = '';
  }
}

const getApiKey = (): string => (process.env.GEMINI_API_KEY || '').trim();

const ai = new GoogleGenAI({
  apiKey: getApiKey() || 'MISSING_KEY_PLACEHOLDER',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Audio transcription requires v1beta for gemini-3.5-transcribe
const audioAi = new GoogleGenAI({
  apiKey: getApiKey() || 'MISSING_KEY_PLACEHOLDER',
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Lightweight Firebase ID token verification using Google's public x509 certificates.
let cachedCerts: Record<string, string> = {};
let certsExpireAt = 0;

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpireAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch authentication verification keys.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpireAt = now + Math.max(60, maxAgeSec - 60) * 1000;
  return cachedCerts;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

interface VerifiedAuthUser {
  uid: string;
  email?: string;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedAuthUser> {
  if (!firebaseProjectId) {
    throw new Error('Authentication project is not configured.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid authentication token format.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }

  const certs = await getGoogleCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Authentication signing key not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = base64UrlDecode(signatureB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Authentication token signature invalid.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseProjectId}`;
  if (payload.iss !== expectedIssuer || payload.aud !== firebaseProjectId) {
    throw new Error('Authentication token issuer or audience mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Authentication token subject invalid.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token expired. Please sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 120) {
    throw new Error('Authentication token issue time invalid.');
  }
  return { uid: payload.sub, email: payload.email };
}

type AuthedRequest = express.Request & { authUser?: VerifiedAuthUser };

async function requireAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in first.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unauthorized';
    res.status(401).json({ error: message });
  }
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
        'Gemini AI rejected the request due to an invalid or unauthorized API key. Please check Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Gemini AI rate limit or quota exceeded. Wait a moment and retry, or check billing in Settings > Secrets.',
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
      message: 'Gemini AI request timed out. Please retry with a shorter transcript or audio clip.',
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

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/m4a',
  'audio/x-m4a',
  'audio/flac',
]);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    const aiConfigured = Boolean(getApiKey());
    res.json({
      ok: true,
      aiConfigured,
      summaryModel: 'gemini-helium',
      transcriptionModel: 'gemini-3.5-transcribe',
      storage: 'Firebase Firestore',
      authConfigured: Boolean(firebaseProjectId),
    });
  });

  app.post('/api/ai/summarize', requireAuth, async (req: AuthedRequest, res) => {
    if (!getApiKey()) {
      res.status(503).json({
        error:
          'Gemini AI is not configured on this server. Add GEMINI_API_KEY in Settings > Secrets to generate meeting notes.',
      });
      return;
    }

    const body = (req.body || {}) as {
      title?: unknown;
      dateTime?: unknown;
      participants?: unknown;
      category?: unknown;
      description?: unknown;
      transcript?: unknown;
      consentAccepted?: unknown;
    };

    if (body.consentAccepted !== true) {
      res.status(400).json({
        error: 'Explicit user consent is required before sending a transcript to Gemini AI.',
      });
      return;
    }

    const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
    if (transcript.length < 10) {
      res.status(400).json({
        error: 'Please provide a transcript with at least 10 characters before generating notes.',
      });
      return;
    }
    if (transcript.length > 120000) {
      res.status(400).json({
        error: 'Transcript exceeds the 120,000-character limit. Please shorten or split it.',
      });
      return;
    }

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : 'Untitled Meeting';
    const dateTime = typeof body.dateTime === 'string' ? body.dateTime.trim().slice(0, 64) : 'Not specified';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 40) : 'Not specified';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '';
    const participants = Array.isArray(body.participants)
      ? body.participants
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .slice(0, 50)
          .map((p) => p.trim().slice(0, 120))
      : [];

    const systemInstruction = `You are SmartRecap, a careful meeting memory analyst. Extract accurate, structured meeting records strictly from the supplied transcript and metadata.

STRICT GROUNDING RULES:
1. Use ONLY information explicitly stated in the provided transcript and meeting context.
2. NEVER fabricate decisions, names, deadlines, numbers, risks, or commitments.
3. If any required piece of information (owner, deadline, summary detail) is absent from the transcript, write "Not specified".
4. Distinguish clearly between Confirmed decisions and Suggestion / tentative proposals. Mark every decision status as either "Confirmed", "Proposed", or "Needs Confirmation".
5. Do NOT claim a person accepted an action item unless the transcript explicitly supports it. If acceptance is unclear, state that in evidenceQuote or set assignee to "Not specified".
6. Explicitly note ambiguity or uncertainty in unresolvedQuestions.
7. Output clean, concise professional prose matching the exact JSON schema.`;

    const prompt = [
      `Meeting Title: ${title}`,
      `Date & Time: ${dateTime}`,
      `Category: ${category}`,
      `Participants Listed: ${participants.length > 0 ? participants.join(', ') : 'Not specified'}`,
      description ? `Optional Context: ${description}` : '',
      '',
      'TRANSCRIPT:',
      transcript,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const interaction = await ai.interactions.create({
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
                description: '2-4 concise sentences summarizing what occurred. Write "Not specified" if transcript lacks substance.',
              },
              detailedSummary: {
                type: 'string',
                description: 'Structured narrative summary grounded strictly in the transcript.',
              },
              keyDiscussionPoints: {
                type: 'array',
                items: { type: 'string' },
                description: 'Bullet-worthy discussion topics covered in the transcript.',
              },
              decisions: {
                type: 'array',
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
                      description: 'Evidence or reason from the transcript, or "Not specified".',
                    },
                  },
                  required: ['text', 'status', 'rationale'],
                },
              },
              actionItems: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    description: { type: 'string' },
                    assignee: {
                      type: 'string',
                      description: 'Person responsible if supported by transcript, otherwise "Not specified".',
                    },
                    deadline: {
                      type: 'string',
                      description: 'ISO date YYYY-MM-DD if exact date is stated, exact phrase if stated, or "Not specified".',
                    },
                    priority: {
                      type: 'string',
                      enum: ['Low', 'Medium', 'High'],
                    },
                    evidenceQuote: {
                      type: 'string',
                      description: 'Short verbatim quote or note proving commitment/uncertainty.',
                    },
                  },
                  required: ['description', 'assignee', 'deadline', 'priority', 'evidenceQuote'],
                },
              },
              unresolvedQuestions: {
                type: 'array',
                items: { type: 'string' },
              },
              risksAndBlockers: {
                type: 'array',
                items: { type: 'string' },
              },
              importantFollowUps: {
                type: 'array',
                items: { type: 'string' },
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

      const parsed = parseJsonResponse<{
        executiveSummary: string;
        detailedSummary: string;
        keyDiscussionPoints: string[];
        decisions: Array<{ text: string; status: string; rationale: string }>;
        actionItems: Array<{
          description: string;
          assignee: string;
          deadline: string;
          priority: string;
          evidenceQuote: string;
        }>;
        unresolvedQuestions: string[];
        risksAndBlockers: string[];
        importantFollowUps: string[];
      }>(interaction.output_text);

      res.json({
        ...parsed,
        generatedAt: new Date().toISOString(),
        model: 'gemini-helium',
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/transcribe', requireAuth, async (req: AuthedRequest, res) => {
    if (!getApiKey()) {
      res.status(503).json({
        error:
          'Gemini AI is not configured on this server. Add GEMINI_API_KEY in Settings > Secrets to transcribe audio.',
      });
      return;
    }

    const body = (req.body || {}) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      consentAccepted?: unknown;
    };

    if (body.consentAccepted !== true) {
      res.status(400).json({
        error: 'Explicit user consent is required before sending audio to Gemini AI for transcription.',
      });
      return;
    }

    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const normalizedMime = rawMime.split(';')[0].trim();

    if (!audioBase64 || audioBase64.length < 32) {
      res.status(400).json({ error: 'Audio data is empty or invalid.' });
      return;
    }
    if (audioBase64.length > 18 * 1024 * 1024) {
      res.status(400).json({
        error: 'Audio file is too large (max ~13 MB binary). Please upload a smaller clip or paste a transcript.',
      });
      return;
    }
    if (!ALLOWED_AUDIO_MIME_TYPES.has(rawMime) && !ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
      res.status(400).json({
        error: `Unsupported audio format (${rawMime || 'unknown'}). Use MP3, WAV, WebM, M4A, OGG, or FLAC.`,
      });
      return;
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: normalizedMime === 'audio/m4a' || normalizedMime === 'audio/x-m4a' ? 'audio/mp4' : normalizedMime,
          },
          {
            type: 'text',
            text: 'Transcribe this meeting audio verbatim. Separate distinct speakers clearly when audible (e.g., Speaker 1, Speaker 2). Do not invent or summarize anything.',
          },
        ],
        store: false,
      });

      const transcript = (interaction.output_text || '').trim();
      if (!transcript) {
        res.status(422).json({
          error: 'No speech could be detected in the audio. Please verify microphone input or try another recording.',
        });
        return;
      }

      res.json({ transcript, model: 'gemini-3.5-transcribe' });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/memory-search', requireAuth, async (req: AuthedRequest, res) => {
    if (!getApiKey()) {
      res.status(503).json({
        error:
          'Gemini AI is not configured on this server. Add GEMINI_API_KEY in Settings > Secrets to use AI Memory Search.',
      });
      return;
    }

    const body = (req.body || {}) as {
      question?: unknown;
      meetings?: unknown;
      consentAccepted?: unknown;
    };

    if (body.consentAccepted !== true) {
      res.status(400).json({
        error: 'Explicit user consent is required before sending meeting records to Gemini AI.',
      });
      return;
    }

    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (question.length < 2 || question.length > 600) {
      res.status(400).json({ error: 'Please enter a clear question (2–600 characters).' });
      return;
    }

    const rawMeetings = Array.isArray(body.meetings) ? body.meetings.slice(0, 80) : [];
    if (rawMeetings.length === 0) {
      res.json({
        answer: 'No saved meeting records were provided to search yet. Save a meeting first to query your meeting memory.',
        found: false,
        references: [],
      });
      return;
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

    const systemInstruction = `You are SmartRecap Memory Search. Answer the user's question ONLY using the provided meeting records.

STRICT RULES:
1. Never invent, extrapolate, or assume facts not explicitly present in the provided records.
2. Always cite the exact meetingTitle and meetingDate in references when answering.
3. If the answer cannot be verified from the records, set found to false and clearly state that the information is not found in the stored meeting records.
4. Distinguish confirmed decisions from proposed/tentative items.`;

    try {
      const interaction = await ai.interactions.create({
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

      const parsed = parseJsonResponse<{
        answer: string;
        found: boolean;
        references: Array<{
          meetingId: string;
          meetingTitle: string;
          meetingDate: string;
          excerpt: string;
        }>;
      }>(interaction.output_text);

      res.json(parsed);
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Frontend Vite middlewares (dev) or static build (production)
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SmartRecap server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartRecap server:', err);
  process.exit(1);
});
