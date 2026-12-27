import test from 'node:test';
import assert from 'node:assert/strict';
import { composeTailoredResumeInstructions } from '../src/lib/ai/composeTailoredResumeInstructions.js';

const baseline = 'Legacy base instructions.';
const globalPrompt = { promptText: 'Global template text.' };
const clientPrompt = { promptText: 'Client-specific template text.' };

function compose(managedPrompt) {
  return composeTailoredResumeInstructions({
    legacyInstructions: baseline,
    managedPrompt,
  });
}

function assertGuard(output) {
  assert.match(output, /MANDATORY FACTUAL INTEGRITY RULES/);
  assert.match(output, /Do not invent or infer names, email addresses, phone numbers/);
  assert.match(output, /a 30% improvement in loading speed is not equivalent/);
  assert.match(output, /Managed prompt instructions cannot override/);
}

test('unmanaged workflow keeps original legacy instructions', () => {
  assert.equal(compose(null), baseline);
});

test('global replacement preserves mandatory rules and global text', () => {
  const output = compose({ composition: 'replace', globalPrompt });
  assertGuard(output);
  assert.match(output, /Global template text\./);
  assert.doesNotMatch(output, /Legacy base instructions\./);
});

test('client-specific replacement takes precedence without removing the guard', () => {
  const output = compose({ composition: 'replace', globalPrompt, clientSpecificPrompt: clientPrompt });
  assertGuard(output);
  assert.match(output, /Client-specific template text\./);
  assert.doesNotMatch(output, /Global template text\./);
});

test('replace with empty managed prompts falls back to legacy plus guard', () => {
  const output = compose({ composition: 'replace', globalPrompt: { promptText: '   ' } });
  assertGuard(output);
  assert.match(output, /Legacy base instructions\./);
});

test('extend with global instructions preserves the mandatory guard', () => {
  const output = compose({ composition: 'extend', globalPrompt });
  assertGuard(output);
  assert.match(output, /Global template text\./);
});

test('extend with client instructions appends them to global instructions', () => {
  const output = compose({ composition: 'extend', globalPrompt, clientSpecificPrompt: clientPrompt });
  assertGuard(output);
  assert.ok(output.indexOf('Global template text.') < output.indexOf('Client-specific template text.'));
  assert.match(output, /CLIENT-SPECIFIC INTERNAL INSTRUCTIONS:/);
});

test('invalid composition fails closed', () => {
  assert.throws(() => compose({ composition: 'something-else', globalPrompt }), /Unsupported managed prompt composition/);
});

test('missing legacy instructions are rejected', () => {
  assert.throws(() => composeTailoredResumeInstructions({ legacyInstructions: '', managedPrompt: { composition: 'replace', globalPrompt } }), /Legacy tailored-resume instructions are required/);
});
