import test from 'node:test';
import assert from 'node:assert/strict';

import {
  estimateFallbackTokens,
  estimateTokenCostUsd,
  normalizeUsage,
} from '../src/lib/ai/tokenTelemetry.js';

test('estimateTokenCostUsd computes accurate costs across model tiers', () => {
  const miniCost = estimateTokenCostUsd({
    model: 'gpt-4o-mini',
    promptTokens: 1_000_000,
    completionTokens: 1_000_000,
  });
  assert.equal(miniCost, 0.75);

  const claudeCost = estimateTokenCostUsd({
    model: 'claude-3-7-sonnet-latest',
    promptTokens: 100_000,
    completionTokens: 50_000,
  });
  assert.equal(claudeCost, 1.05);
});

test('normalizeUsage prefers exact provider counts and falls back cleanly when omitted', () => {
  const exact = normalizeUsage({
    promptTokens: 1200,
    completionTokens: 450,
    totalTokens: 1650,
  });
  assert.deepEqual(exact, {
    promptTokens: 1200,
    completionTokens: 450,
    totalTokens: 1650,
  });

  const fallback = normalizeUsage({
    fallbackPromptText: 'a'.repeat(400),
    fallbackCompletionText: 'b'.repeat(200),
  });
  assert.equal(fallback.promptTokens, 100);
  assert.equal(fallback.completionTokens, 50);
  assert.equal(fallback.totalTokens, 150);
  assert.equal(estimateFallbackTokens(''), 0);
});
