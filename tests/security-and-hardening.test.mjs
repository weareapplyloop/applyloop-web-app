import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptProviderApiKey,
  encryptProviderApiKey,
  validateProviderBaseUrl,
} from '../src/lib/security/providerSecurity.js';

test('encryptProviderApiKey & decryptProviderApiKey round-trip securely and stay backward-compatible with plaintext', () => {
  const secret = 'sk-test-applyloop-secret-key-987654321';
  const encrypted = encryptProviderApiKey(secret);
  assert.ok(encrypted.startsWith('enc:v1:'));
  assert.notEqual(encrypted, secret);
  assert.equal(decryptProviderApiKey(encrypted), secret);

  // Double-encrypting an already-encrypted value is idempotent
  assert.equal(encryptProviderApiKey(encrypted), encrypted);

  // Legacy plaintext rows decrypt cleanly
  assert.equal(decryptProviderApiKey('sk-legacy-plaintext'), 'sk-legacy-plaintext');
  assert.equal(decryptProviderApiKey(''), '');
});

test('validateProviderBaseUrl blocks SSRF to cloud metadata & RFC1918 networks while allowing safe HTTPS and dev Ollama', () => {
  // Cloud metadata & private networks MUST be blocked
  assert.equal(
    validateProviderBaseUrl('http://169.254.169.254/latest/meta-data', { providerKey: 'custom' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('https://169.254.169.254/latest/meta-data', { providerKey: 'custom' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('https://10.0.0.1/v1', { providerKey: 'custom' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('https://192.168.1.10/v1', { providerKey: 'custom' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('https://172.16.0.5/v1', { providerKey: 'custom' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('http://127.0.0.1:8080/v1', { providerKey: 'custom' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('https://user:pass@api.openai.com/v1', { providerKey: 'openai' }).ok,
    false
  );
  assert.equal(
    validateProviderBaseUrl('http://api.openai.com/v1', { providerKey: 'openai' }).ok,
    false
  );

  // Valid external HTTPS endpoints pass
  assert.equal(
    validateProviderBaseUrl('https://api.openai.com/v1', { providerKey: 'openai' }).ok,
    true
  );
  assert.equal(
    validateProviderBaseUrl('https://router.huggingface.co/v1', { providerKey: 'huggingface' }).ok,
    true
  );

  // Local Ollama on port 11434 passes in local non-Vercel dev
  const prevVercel = process.env.VERCEL;
  delete process.env.VERCEL;
  assert.equal(
    validateProviderBaseUrl('http://127.0.0.1:11434/v1', { providerKey: 'local_ollama' }).ok,
    true
  );
  if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
});
