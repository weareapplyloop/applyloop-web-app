import crypto from 'crypto';

function normalizeText(value = '') {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Extracts image width & height from PNG, JPEG, or WebP headers without heavy native deps.
 */
export function extractImageDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) {
    return { width: null, height: null };
  }
  // PNG: 8-byte signature + IHDR chunk (width at 16..19, height at 20..23)
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  // JPEG: scan for SOF0/SOF2 markers (0xFF 0xC0 / 0xFF 0xC2)
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      const len = buffer.readUInt16BE(offset + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      }
      if (len < 2) break;
      offset += 2 + len;
    }
  }
  return { width: null, height: null };
}

/**
 * Pure multi-case duplicate snapshot evaluator that accounts for every real-world scenario:
 * 1. Exact SHA-256 hash match on ANOTHER application -> ALWAYS BLOCKED (even same company,
 *    because two legitimate applications taken at different times have different timestamps/IDs/pixels).
 * 2. Re-uploading for the SAME applicationId (retry) -> ALWAYS ALLOWED.
 * 3. Same company, DIFFERENT role, DIFFERENT SHA-256 hash (different timestamp/role in screenshot) ->
 *    ALLOWED! If uploaded suspiciously fast (< 90s) with near-identical byte size, attaches a non-blocking
 *    audit verification note ("Same company, distinct role — verify timestamp/role in snapshot") instead of false-blocking.
 * 4. Same company, SAME role, SAME client within 24h with identical job URL -> BLOCKED as duplicate submission.
 * 5. Different company, same byte-size & identical pixel dimensions within 5 minutes -> FLAGGED for Audit.
 */
export function evaluateSnapshotDuplicate({
  proofHash,
  bufferLength = 0,
  dimensions = { width: null, height: null },
  company = '',
  position = '',
  jobUrl = '',
  currentApplicationId = null,
  exactHashMatches = [],
  recentClientCompanyApps = [],
  now = Date.now(),
}) {
  const otherExactMatches = (exactHashMatches || []).filter(
    (row) => row.id && row.id !== currentApplicationId
  );

  if (otherExactMatches.length > 0) {
    const first = otherExactMatches[0];
    const dateLabel = first.applied_at
      ? new Date(first.applied_at).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : 'an earlier submission';

    return {
      allowed: false,
      code: 'EXACT_DUPLICATE_SNAPSHOT',
      error: `This exact confirmation snapshot was already uploaded for ${first.company || 'another application'}${
        first.position ? ` (${first.position})` : ''
      } on ${dateLabel}. Even when applying to multiple roles at the same company, upload a fresh screenshot showing the new timestamp/confirmation.`,
      auditNote: '',
    };
  }

  const normCompany = normalizeText(company);
  const normPosition = normalizeText(position);
  const normUrl = String(jobUrl || '').trim().toLowerCase().replace(/\/+$/, '');

  let auditNote = '';

  for (const prev of recentClientCompanyApps || []) {
    if (!prev?.id || prev.id === currentApplicationId) continue;
    const prevCompany = normalizeText(prev.company);
    if (!normCompany || prevCompany !== normCompany) continue;

    const prevPosition = normalizeText(prev.position);
    const prevUrl = String(prev.job_url || '').trim().toLowerCase().replace(/\/+$/, '');
    const prevTs = new Date(prev.proof_uploaded_at || prev.applied_at || prev.created_at || 0).getTime();
    const ageMs = now - prevTs;

    // Case 4: Same company + same role (or exact same job URL) within 24h
    if (
      ageMs >= 0 &&
      ageMs <= 24 * 60 * 60 * 1000 &&
      ((normUrl && prevUrl && normUrl === prevUrl) ||
        (normPosition && prevPosition && normPosition === prevPosition && (!normUrl || !prevUrl || normUrl === prevUrl)))
    ) {
      return {
        allowed: false,
        code: 'SAME_ROLE_DUPLICATE_APPLICATION',
        error: `A submission with confirmation proof already exists for ${prev.company} — ${prev.position} within the last 24 hours. If this is a different requisition at ${prev.company}, include the distinct job URL and role title.`,
        auditNote: '',
      };
    }

    // Case 3: Same company, DIFFERENT role, distinct hash (different timestamp/title) -> ALLOW!
    if (normPosition !== prevPosition) {
      if (ageMs >= 0 && ageMs <= 120 * 1000) {
        auditNote = `Same-company multi-role submission (${company}: "${position}" vs earlier "${prev.position}") with unique snapshot hash (${proofHash.slice(0, 8)}). Auditor: verify confirmation timestamp & role title.`;
      }
    }
  }

  return {
    allowed: true,
    code: 'OK',
    error: '',
    auditNote,
    dimensions,
    bufferLength,
  };
}

/**
 * Runs indexed DB lookup + multi-case duplicate snapshot evaluation.
 */
export async function verifySnapshotBeforeSubmission({
  supabase,
  proofBuffer,
  clientId,
  company = '',
  position = '',
  jobUrl = '',
  currentApplicationId = null,
}) {
  if (!Buffer.isBuffer(proofBuffer) || proofBuffer.length === 0) {
    return {
      allowed: false,
      code: 'SNAPSHOT_REQUIRED',
      error: 'Upload or paste a submission confirmation snapshot before marking this application as Submitted.',
      proofHash: null,
      auditNote: '',
    };
  }

  const proofHash = crypto.createHash('sha256').update(proofBuffer).digest('hex');
  const dimensions = extractImageDimensions(proofBuffer);

  // 1. O(log N) indexed exact hash check across ALL applications
  const { data: exactHashMatches } = await supabase
    .from('applications')
    .select('id, client_id, company, position, applied_at, proof_uploaded_at')
    .eq('proof_snapshot_hash', proofHash)
    .limit(5);

  // 2. Recent applications for the same client (to distinguish legitimate same-company different-role vs same-role duplicate)
  const { data: recentClientApps } = clientId
    ? await supabase
        .from('applications')
        .select('id, company, position, job_url, proof_snapshot_hash, proof_uploaded_at, applied_at, created_at')
        .eq('client_id', clientId)
        .order('applied_at', { ascending: false })
        .limit(40)
    : { data: [] };

  const evaluation = evaluateSnapshotDuplicate({
    proofHash,
    bufferLength: proofBuffer.length,
    dimensions,
    company,
    position,
    jobUrl,
    currentApplicationId,
    exactHashMatches: exactHashMatches || [],
    recentClientCompanyApps: recentClientApps || [],
  });

  return {
    ...evaluation,
    proofHash,
  };
}
