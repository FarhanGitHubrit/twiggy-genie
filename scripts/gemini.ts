import { GoogleGenAI } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY?.trim();
const model = process.env.GEMINI_MODEL?.trim();
if (!apiKey) {
  console.log('SKIPPED - GEMINI_API_KEY is unset');
} else if (!model) {
  console.error('Set GEMINI_MODEL before testing');
  process.exitCode = 1;
} else {
  try {
    const client = new GoogleGenAI({ apiKey });
    const result = await client.models.generateContent({ model, contents: 'Reply with OK' });
    if (!result.text?.trim()) throw new Error();
    console.log('Connected - received text from Gemini');
  } catch {
    console.error('Gemini connectivity check failed');
    process.exitCode = 1;
  }
}
