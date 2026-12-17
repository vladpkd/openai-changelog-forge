export class ApiError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/**
 * JSON Schema for Structured Outputs.
 * Every object is closed (additionalProperties: false) and lists all keys in
 * `required`, which is what OpenAI's `strict: true` mode demands.
 */
export const CHANGELOG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'sections'],
  properties: {
    summary: {
      type: 'string',
      description: 'One short paragraph describing the release as a whole.',
    },
    sections: {
      type: 'array',
      description: 'Grouped changelog sections, most important first.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'items'],
        properties: {
          title: {
            type: 'string',
            description: 'Short section title such as Added, Fixed, Performance.',
          },
          items: {
            type: 'array',
            description: 'User-facing changelog entries, one sentence each.',
            items: { type: 'string' },
          },
        },
      },
    },
  },
};

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const RETRYABLE = new Set([408, 409, 429, 500, 502, 503, 504]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Pull the concatenated text out of a Responses API payload. */
export function extractText(response) {
  if (typeof response?.output_text === 'string' && response.output_text) {
    return response.output_text;
  }

  const parts = [];
  for (const item of response?.output ?? []) {
    if (item?.type !== 'message') continue;
    for (const content of item.content ?? []) {
      if (content?.type === 'output_text' && typeof content.text === 'string') {
        parts.push(content.text);
      }
    }
  }
  return parts.join('');
}

/** Read the model's refusal, if any, so we fail with a real reason. */
export function extractRefusal(response) {
  for (const item of response?.output ?? []) {
    for (const content of item?.content ?? []) {
      if (content?.type === 'refusal' && content.refusal) return content.refusal;
    }
  }
  return null;
}

export async function generateChangelog(
  rawText,
  { model, version, apiKey, baseUrl = process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL, fetchImpl = fetch } = {},
) {
  const key = apiKey || process.env.OPENAI_API_KEY;
  if (!key) {
    throw new ApiError('OPENAI_API_KEY is not set. Use --demo for offline output.');
  }

  const { SYSTEM_PROMPT, buildUserPrompt } = await import('./prompt.mjs');

  const body = {
    model,
    input: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(rawText, { version }) },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: 'changelog',
        strict: true,
        schema: CHANGELOG_SCHEMA,
      },
    },
  };

  let lastError = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));

    let res;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/responses`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      lastError = new ApiError(`Network error: ${cause.message}`);
      continue;
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      lastError = new ApiError(
        `OpenAI request failed with ${res.status}${text ? `: ${text.slice(0, 500)}` : ''}`,
        { status: res.status, body: text },
      );
      if (!RETRYABLE.has(res.status)) throw lastError;

      const retryAfter = Number(res.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) await sleep(retryAfter * 1000);
      continue;
    }

    const response = await res.json();
    const refusal = extractRefusal(response);
    if (refusal) throw new ApiError(`Model refused: ${refusal}`);

    const text = extractText(response);
    if (!text) throw new ApiError('Model returned no text output.');

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError(`Model output was not valid JSON: ${text.slice(0, 300)}`);
    }

    return {
      changelog: parsed,
      usage: response.usage
        ? {
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens,
          }
        : null,
      model: response.model || model,
    };
  }

  throw lastError ?? new ApiError('OpenAI request failed after retries.');
}
