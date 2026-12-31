import test from 'node:test';
import assert from 'node:assert/strict';

import { composeTailoredResumeInstructions } from '../src/lib/ai/composeTailoredResumeInstructions.js';
import {
  PROMPT_DOMAINS,
  isSupportedTailoredResumeModel,
  resolveTailoredResumeModel,
} from '../src/lib/ai/supportedModels.js';

test('composeTailoredResumeInstructions supports 3-tier Global -> Domain -> Client composition', () => {
  const result = composeTailoredResumeInstructions({
    legacyInstructions: 'LEGACY FALLBACK RULES',
    managedPrompt: {
      composition: 'extend',
      globalPrompt: { promptText: 'GLOBAL BASE RULES' },
      domainPrompt: {
        domainLabel: 'Cybersecurity & IT',
        composition: 'extend',
        promptText: 'DOMAIN CYBER RULES',
      },
      clientSpecificPrompt: {
        composition: 'extend',
        promptText: 'CLIENT CUSTOM RULES',
      },
    },
  });

  assert.match(result, /GLOBAL BASE RULES/);
  assert.match(result, /DOMAIN CYBER RULES/);
  assert.match(result, /CLIENT CUSTOM RULES/);
  assert.ok(result.indexOf('GLOBAL BASE RULES') < result.indexOf('DOMAIN CYBER RULES'));
  assert.ok(result.indexOf('DOMAIN CYBER RULES') < result.indexOf('CLIENT CUSTOM RULES'));
});

test('composeTailoredResumeInstructions lets Domain prompt replace Global when configured', () => {
  const result = composeTailoredResumeInstructions({
    legacyInstructions: 'LEGACY FALLBACK RULES',
    managedPrompt: {
      composition: 'replace',
      globalPrompt: { promptText: 'GLOBAL BASE RULES' },
      domainPrompt: {
        domainLabel: 'Healthcare',
        composition: 'replace',
        promptText: 'DOMAIN HEALTHCARE ONLY',
      },
      clientSpecificPrompt: null,
    },
  });

  assert.doesNotMatch(result, /GLOBAL BASE RULES/);
  assert.match(result, /DOMAIN HEALTHCARE ONLY/);
});

test('supportedModels validates built-in multi-provider and custom provider:model IDs', () => {
  assert.ok(PROMPT_DOMAINS.length >= 6);
  assert.equal(isSupportedTailoredResumeModel('openai:gpt-4o-mini'), true);
  assert.equal(isSupportedTailoredResumeModel('anthropic:claude-3-7-sonnet-latest'), true);
  assert.equal(isSupportedTailoredResumeModel('gemini:gemini-2.5-flash'), true);
  assert.equal(isSupportedTailoredResumeModel('groq:llama-3.3-70b-versatile'), true);
  assert.equal(isSupportedTailoredResumeModel('custom:my-local-llama'), true);
  assert.equal(isSupportedTailoredResumeModel('openai/gpt-oss-120b'), true);

  const resolved = resolveTailoredResumeModel('anthropic:claude-3-7-sonnet-latest');
  assert.equal(resolved.provider, 'anthropic');
  assert.equal(resolved.id, 'anthropic:claude-3-7-sonnet-latest');
});
