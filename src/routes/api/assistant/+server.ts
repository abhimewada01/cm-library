import { z } from 'zod';
import { error, json } from '@sveltejs/kit';
import { answerLibraryQuestion } from '$lib/server/ai/assistant';
import type { RequestHandler } from './$types';

const bodySchema = z.object({ question: z.string().trim().min(3).max(1200) });
export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user) error(401, 'Sign in to use the library assistant.');
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, 'Enter a question up to 1,200 characters.');
  try { return json({ answer: await answerLibraryQuestion(parsed.data.question) }); }
  catch { error(503, 'The library assistant is temporarily unavailable.'); }
};
