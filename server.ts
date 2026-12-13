import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

type Tone = 'Formal' | 'Casual';

interface RewritePayload {
  email?: unknown;
  tone?: unknown;
}

interface RewriteResult {
  subject: string;
  body: string;
  improvements: string[];
}

const MAX_EMAIL_CHARS = 4000;
const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function buildSystemInstruction(tone: Tone): string {
  return `You are an expert email editor. Rewrite the user's email draft into the target tone.

Target Tone: ${tone}

Hard Rules:
1. Preserve ALL core information: facts, names, dates, action items, requests.
2. Maintain the original intent and message.
3. Do NOT use cliché openers like 'I hope this message finds you well.'
4. Formal: complete sentences, professional vocabulary, standard email structure (salutation, body, closing).
5. Casual: contractions, everyday words, friendly and direct.

Return ONLY valid JSON with keys: 'subject' (string), 'body' (string), 'improvements' (array of short strings).`;
}

function parseAndValidateResult(rawText: string | undefined): RewriteResult {
  if (!rawText || !rawText.trim()) {
    throw new Error('Empty model response');
  }

  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  const parsed: unknown = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Response is not a JSON object');
  }

  const record = parsed as Record<string, unknown>;
  if (typeof record.body !== 'string' || record.body.trim().length === 0) {
    throw new Error('Missing or invalid body field');
  }

  const subject = typeof record.subject === 'string' ? record.subject.trim() : '';
  const improvements = Array.isArray(record.improvements)
    ? record.improvements.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  return {
    subject,
    body: record.body.trim(),
    improvements,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateRewrite(email: string, tone: Tone): Promise<RewriteResult> {
  const systemInstruction = buildSystemInstruction(tone);
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      subject: {
        type: Type.STRING,
        description: 'Suggested email subject line matching the target tone.',
      },
      body: {
        type: Type.STRING,
        description: 'The rewritten email body preserving line breaks.',
      },
      improvements: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Short bullet points describing what changed.',
      },
    },
    required: ['subject', 'body', 'improvements'],
  };

  const callModel = async (modelName: string): Promise<RewriteResult> => {
    const isGemini4 = modelName.startsWith('gemini-4');
    const response = await ai.models.generateContent({
      model: modelName,
      contents: email,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
        ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      },
    });
    return parseAndValidateResult(response.text);
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await callModel('gemini-4-hydrogen');
    } catch (primaryError) {
      lastError = primaryError;
      const status = (primaryError as { status?: number })?.status;
      const message = primaryError instanceof Error ? primaryError.message : String(primaryError);
      const isModelError = status === 404 || /not found|unsupported model/i.test(message);

      if (isModelError) {
        return await callModel('gemini-2.5-flash');
      }

      const isTransient = status === 429 || status === 503 || status === 500 || /rate|timeout|unavailable|fetch/i.test(message);
      if (isTransient && attempt === 0) {
        await sleep(600);
        continue;
      }

      throw primaryError;
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/rewrite', async (req, res) => {
    try {
      const payload = (req.body ?? {}) as RewritePayload;
      const email = typeof payload.email === 'string' ? payload.email.slice(0, MAX_EMAIL_CHARS) : '';
      const tone: Tone = payload.tone === 'Casual' ? 'Casual' : 'Formal';

      if (!email.trim()) {
        res.status(400).json({ error: 'Please paste an email first.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: "Couldn't rewrite right now. Please try again." });
        return;
      }

      const result = await generateRewrite(email, tone);
      res.status(200).json(result);
    } catch (error) {
      console.error('Rewrite error:', error instanceof Error ? error.message : 'Unknown error');
      res.status(500).json({ error: "Couldn't rewrite right now. Please try again." });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
