import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';
import { env } from '$env/dynamic/private';

export async function answerLibraryQuestion(question: string) {
  const system = 'You are KitabSetu Library Assistant. Answer clearly and briefly. Never invent live account or library data.';
  if (env.GEMINI_API_KEY) {
    try {
      const model = new ChatGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || 'gemini-2.5-flash', maxOutputTokens: 512 });
      const result = await model.invoke([{ role: 'system', content: system }, { role: 'user', content: question }]);
      return String(result.content);
    } catch { /* configured fallback is attempted below */ }
  }
  if (env.OPENROUTER_API_KEY) {
    const model = new ChatOpenAI({ apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL || 'openai/gpt-4o-mini', configuration: { baseURL: 'https://openrouter.ai/api/v1' }, maxTokens: 512 });
    const result = await model.invoke([{ role: 'system', content: system }, { role: 'user', content: question }]);
    return String(result.content);
  }
  throw new Error('AI assistant is not configured.');
}
