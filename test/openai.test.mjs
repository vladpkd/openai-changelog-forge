import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHANGELOG_SCHEMA,
  ApiError,
  extractText,
  extractRefusal,
  generateChangelog,
} from '../src/openai.mjs';

const OK_PAYLOAD = {
  id: 'resp_1',
  model: 'gpt-4.1-mini',
  output: [
    {
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'output_text',
          text: JSON.stringify({
            summary: 'A small release.',
            sections: [{ title: 'Added', items: ['Add streaming endpoint.'] }],
          }),
        },
      ],
    },
  ],
  usage: { input_tokens: 120, output_tokens: 40 },
};

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('extractText reads structured output parts', () => {
  assert.equal(extractText(OK_PAYLOAD), JSON.stringify(JSON.parse(extractText(OK_PAYLOAD))));
  assert.ok(extractText(OK_PAYLOAD).includes('A small release.'));
  assert.equal(extractText({}), '');
});

test('extractRefusal surfaces a refusal', () => {
  const payload = { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] };
  assert.equal(extractRefusal(payload), 'no');
  assert.equal(extractRefusal(OK_PAYLOAD), null);
});

test('schema is closed and fully required (strict-mode compatible)', () => {
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false, `${path} must be closed`);
      assert.deepEqual(
        [...(node.required ?? [])].sort(),
        Object.keys(node.properties ?? {}).sort(),
        `${path} must require every property`,
      );
      for (const [key, child] of Object.entries(node.properties ?? {})) walk(child, `${path}.${key}`);
    }
    if (node.type === 'array') walk(node.items, `${path}[]`);
  };

  walk(CHANGELOG_SCHEMA, '$');
});

test('generateChangelog sends a strict json_schema request', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return jsonResponse(OK_PAYLOAD);
  };

  const result = await generateChangelog('- feat: add streaming endpoint', {
    model: 'gpt-4.1-mini',
    version: '1.4.0',
    apiKey: 'sk-test',
    fetchImpl,
  });

  assert.equal(captured.url, 'https://api.openai.com/v1/responses');
  assert.equal(captured.init.headers.authorization, 'Bearer sk-test');
  assert.equal(captured.body.text.format.type, 'json_schema');
  assert.equal(captured.body.text.format.strict, true);
  assert.deepEqual(captured.body.text.format.schema, CHANGELOG_SCHEMA);
  assert.match(captured.body.input[1].content, /1\.4\.0/);

  assert.equal(result.changelog.sections[0].title, 'Added');
  assert.deepEqual(result.usage, { inputTokens: 120, outputTokens: 40 });
});

test('generateChangelog retries on 429 then succeeds', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return jsonResponse({ error: 'rate limited' }, 429, { 'retry-after': '0' });
    return jsonResponse(OK_PAYLOAD);
  };

  const result = await generateChangelog('x', { model: 'm', apiKey: 'k', fetchImpl });
  assert.equal(calls, 2);
  assert.equal(result.changelog.summary, 'A small release.');
});

test('generateChangelog fails fast on 401', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return jsonResponse({ error: { message: 'bad key' } }, 401);
  };

  await assert.rejects(
    () => generateChangelog('x', { model: 'm', apiKey: 'k', fetchImpl }),
    (error) => error instanceof ApiError && error.status === 401,
  );
  assert.equal(calls, 1);
});

test('generateChangelog requires an API key', async () => {
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    await assert.rejects(() => generateChangelog('x', { model: 'm', apiKey: '' }), ApiError);
  } finally {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous;
  }
});
