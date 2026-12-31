import crypto from 'crypto';

const ENC_PREFIX = 'enc:v1:';

function getEncryptionKeyBuffer() {
  const rawSecret =
    process.env.LLM_KEY_ENCRYPTION_SECRET ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'applyloop-local-dev-key-change-in-prod';
  return crypto.createHash('sha256').update(String(rawSecret)).digest();
}

export function encryptProviderApiKey(plainKey) {
  const raw = String(plainKey || '').trim();
  if (!raw) return null;
  if (raw.startsWith(ENC_PREFIX)) return raw;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptProviderApiKey(storedValue) {
  const raw = String(storedValue || '').trim();
  if (!raw) return '';
  if (!raw.startsWith(ENC_PREFIX)) {
    // Backward-compatible fallback for legacy plaintext rows
    return raw;
  }
  try {
    const parts = raw.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 3) return '';
    const [ivB64, tagB64, dataB64] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKeyBuffer(),
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

function parseIpv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

function isPrivateOrMetadataIp(hostname) {
  const clean = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');

  if (
    clean === 'localhost' ||
    clean === 'metadata.google.internal' ||
    clean.endsWith('.internal') ||
    clean.endsWith('.local')
  ) {
    return true;
  }

  const v4 = parseIpv4(clean);
  if (v4) {
    const [a, b] = v4;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // Cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    return false;
  }

  if (clean.includes(':')) {
    if (
      clean === '::1' ||
      clean === '::' ||
      clean.startsWith('fe80:') ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('::ffff:127.') ||
      clean.startsWith('::ffff:10.') ||
      clean.startsWith('::ffff:169.254.') ||
      clean.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Validates provider base URLs to prevent SSRF attacks against cloud metadata endpoints
 * (169.254.169.254) and internal RFC1918 networks.
 * Local loopback is ONLY permitted for `local_ollama` when running outside Vercel/cloud
 * (or matching an explicitly configured `OLLAMA_BASE_URL` env var).
 */
export function validateProviderBaseUrl(baseUrl, { providerKey = '' } = {}) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return { ok: true, url: '' };

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: 'Base URL must be a valid http(s) URL.' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: 'Only http:// and https:// base URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Base URL must not embed credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalOllama = providerKey === 'local_ollama';
  const configuredOllamaOrigin = process.env.OLLAMA_BASE_URL
    ? new URL(process.env.OLLAMA_BASE_URL).origin
    : null;

  if (isLocalOllama) {
    const isLocalLoopback =
      (host === '127.0.0.1' || host === 'localhost') &&
      (!parsed.port || parsed.port === '11434');
    if (isLocalLoopback && !process.env.VERCEL) {
      return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
    }
    if (configuredOllamaOrigin && parsed.origin === configuredOllamaOrigin) {
      return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
    }
    if (isPrivateOrMetadataIp(host)) {
      return {
        ok: false,
        error: 'Blocked internal/private network address for Ollama. Use HTTPS or configure OLLAMA_BASE_URL.',
      };
    }
    return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'External LLM provider URLs must use https://.' };
  }

  if (isPrivateOrMetadataIp(host)) {
    return {
      ok: false,
      error: 'Blocked private, loopback, or cloud metadata host in provider Base URL (SSRF protection).',
    };
  }

  return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
}
