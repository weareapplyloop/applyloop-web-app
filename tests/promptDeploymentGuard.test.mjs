import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import {
  validateGeneratedResumeFacts,
} from '../src/lib/ai/validateGeneratedResumeFacts.js';

const file = new URL(
  '../src/pages/api/prompt-engineer/prompts/[versionId]/deploy.js',
  import.meta.url
);

const original = readFileSync(file, 'utf8');

const imports = original.match(
  /^import\s*\{[^}]*\}\s*from\s*'[^']+';/gm
);

assert.equal(
  imports?.length,
  3,
  'Unexpected handler import structure'
);

assert.match(
  original,
  /await\s+import\(\s*['"][^'"]*validateGeneratedResumeFacts['"]\s*\)/
);

const executable = original
  .replace(
    /^import\s*\{[^}]*\}\s*from\s*'[^']+';\s*/gm,
    ''
  )
  .replace(
    'export default async function handler',
    'async function handler'
  )
  .replace(
    /await\s+import\(\s*['"][^'"]*validateGeneratedResumeFacts['"]\s*\)/,
    '({ validateGeneratedResumeFacts: injectedValidator })'
  );

assert.match(executable, /async function handler/);
assert.doesNotMatch(executable, /^import\s/m);

const source =
  'Alex Morgan\nEmail: alex@example.com\nExperience: 2020';

async function runScenario({
  versionStatus = 'approved',
  reviewStatus = 'accepted',
  resume = source,
  generated = source,
} = {}) {
  const rpcCalls = [];

  const version = {
    id: 'version-1',
    template_id: 'template-1',
    version_number: 1,
    status: versionStatus,
  };

  const testRun =
    reviewStatus === null
      ? null
      : {
          review_status: reviewStatus,
          test_input: {
            sourceResumeText: resume,
          },
          generated_resume_text: generated,
        };

  const supabase = {
    from(table) {
      const query = {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() {
          return {
            data:
              table === 'ai_prompt_versions'
                ? version
                : testRun,
            error: null,
          };
        },
      };

      return query;
    },

    async rpc(name, args) {
      rpcCalls.push({ name, args });
      return {
        data: { id: 'mock-deployment' },
        error: null,
      };
    },
  };

  class PortalApiError extends Error {
    constructor(statusCode, message) {
      super(message);
      this.statusCode = statusCode;
    }
  }

  const handler = vm.runInNewContext(
    executable + '\nhandler;',
    {
      PortalApiError,
      requirePromptEngineer: async () => ({
        supabase,
        profile: { id: 'test-user' },
      }),
      DEFAULT_TAILORED_RESUME_MODEL_ID: 'mock-model',
      isSupportedTailoredResumeModel: () => true,
      injectedValidator: validateGeneratedResumeFacts,
      console,
    }
  );

  const res = {
    code: 200,
    setHeader() {},
    status(value) {
      this.code = value;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };

  await handler(
    {
      method: 'POST',
      query: { versionId: 'version-1' },
      body: { modelId: 'mock-model' },
    },
    res
  );

  return { res, rpcCalls };
}

const scenarios = [
  {
    name: 'Blocks unapproved prompt',
    input: { versionStatus: 'testing' },
    expectedStatus: 409,
  },
  {
    name: 'Blocks missing test evidence',
    input: { reviewStatus: null },
    expectedStatus: 409,
  },
  {
    name: 'Blocks pending test',
    input: { reviewStatus: 'pending' },
    expectedStatus: 409,
  },
  {
    name: 'Blocks missing source resume',
    input: { resume: '' },
    expectedStatus: 422,
  },
  {
    name: 'Blocks invented email',
    input: {
      generated:
        'Alex Morgan\nEmail: invented@example.com',
    },
    expectedStatus: 422,
  },
  {
    name: 'Allows valid accepted evidence',
    input: {},
    expectedStatus: 200,
  },
];

for (const scenario of scenarios) {
  test(scenario.name, async () => {
    const { res, rpcCalls } =
      await runScenario(scenario.input);

    assert.equal(
      res.code,
      scenario.expectedStatus
    );

    assert.equal(
      rpcCalls.length,
      scenario.expectedStatus === 200 ? 1 : 0
    );

    if (scenario.expectedStatus === 200) {
      assert.equal(
        rpcCalls[0].name,
        'deploy_ai_prompt_version'
      );
    }
  });
}
