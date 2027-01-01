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
 * Extracts capture timestamp from screenshot filenames (macOS, Windows, mobile) or
 * embedded PNG tIME / JPEG EXIF DateTimeOriginal metadata.
 * Returns { timestampMs, signature, source } or { timestampMs: null, signature: '', source: '' }.
 */
export function extractSnapshotTimestamp(fileName = '', buffer = null) {
  const name = String(fileName || '').trim();

  // Pattern 1: macOS "Screenshot 2026-12-23 at 6.06.04 PM.png" or "at 18.06.04"
  const macMatch = name.match(
    /(\d{4})[-_.](\d{2})[-_.](\d{2})(?:\s+at\s+|\s+|[_T-])(\d{1,2})[.:-](\d{2})[.:-](\d{2})(?:\s*(AM|PM))?/i
  );
  if (macMatch) {
    const [, y, mo, d, rawH, mi, s, ampm] = macMatch;
    let h = Number(rawH);
    if (ampm) {
      const upper = ampm.toUpperCase();
      if (upper === 'PM' && h < 12) h += 12;
      if (upper === 'AM' && h === 12) h = 0;
    }
    const iso = `${y}-${mo}-${d}T${String(h).padStart(2, '0')}:${mi}:${s}`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) {
      return { timestampMs: ms, signature: iso, source: 'filename' };
    }
  }

  // Pattern 2: Windows / Chrome "Screenshot 2026-12-23 180604.png" or "20261223_180604"
  const compactMatch = name.match(
    /(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})[\s_-]+(\d{2})(\d{2})(\d{2})/
  );
  if (compactMatch) {
    const [, y, mo, d, h, mi, s] = compactMatch;
    const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) {
      return { timestampMs: ms, signature: iso, source: 'filename' };
    }
  }

  // Pattern 3: PNG tIME chunk (7 bytes: uint16 year, uint8 month, day, hour, min, sec UTC)
  if (Buffer.isBuffer(buffer) && buffer.length > 32 && buffer[0] === 0x89 && buffer[1] === 0x50) {
    let offset = 8;
    while (offset + 12 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      if (type === 'tIME' && length === 7 && offset + 15 <= buffer.length) {
        const y = buffer.readUInt16BE(offset + 8);
        const mo = buffer[offset + 10];
        const d = buffer[offset + 11];
        const h = buffer[offset + 12];
        const mi = buffer[offset + 13];
        const s = buffer[offset + 14];
        const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:${String(s).padStart(2, '0')}Z`;
        const ms = Date.parse(iso);
        if (!Number.isNaN(ms)) {
          return { timestampMs: ms, signature: iso, source: 'png_time' };
        }
      }
      if (type === 'IEND' || length > buffer.length) break;
      offset += 12 + length;
    }
  }

  // Pattern 4: JPEG EXIF DateTime ASCII string "YYYY:MM:DD HH:MM:SS" inside header (first 64KB)
  if (Buffer.isBuffer(buffer) && buffer.length > 32 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    const headerAscii = buffer.subarray(0, Math.min(buffer.length, 65536)).toString('latin1');
    const exifMatch = headerAscii.match(/(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
    if (exifMatch) {
      const [, y, mo, d, h, mi, s] = exifMatch;
      const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
      const ms = Date.parse(iso);
      if (!Number.isNaN(ms)) {
        return { timestampMs: ms, signature: iso, source: 'exif' };
      }
    }
  }

  return { timestampMs: null, signature: '', source: '' };
}

/**
 * Pure multi-case duplicate & reused snapshot evaluator covering every real-world scenario:
 * 1. Exact SHA-256 hash match on ANOTHER application -> BLOCKED + FLAGGED (critical).
 * 2. Reused screenshot capture timestamp / identical original filename on another application ->
 *    BLOCKED + FLAGGED (critical) — catches re-cropped or re-compressed copies of the same screenshot!
 * 3. Same company, SAME role (or identical job URL) within 24h -> BLOCKED + FLAGGED (high).
 * 4. Stale screenshot timestamp (> 24h older than submission time) -> FLAGGED (high) for Audit/Operations!
 * 5. Same company, DIFFERENT role, distinct hash & fresh timestamp -> ALLOWED (with audit note if < 120s).
 */
export function evaluateSnapshotDuplicate({
  proofHash,
  fileName = '',
  snapshotTimestamp = { timestampMs: null, signature: '', source: '' },
  bufferLength = 0,
  dimensions = { width: null, height: null },
  company = '',
  position = '',
  jobUrl = '',
  currentApplicationId = null,
  exactHashMatches = [],
  recentClientCompanyApps = [],
  recentPlatformSnapshots = [],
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
      flaggedForReuse: true,
      flagSeverity: 'critical',
      code: 'EXACT_DUPLICATE_SNAPSHOT',
      error: `This exact confirmation snapshot was already uploaded for ${first.company || 'another application'}${
        first.position ? ` (${first.position})` : ''
      } on ${dateLabel}. Upload a fresh screenshot showing the new timestamp/confirmation.`,
      auditNote: `Blocked exact duplicate snapshot (${String(proofHash || '').slice(0, 10)}) previously used for ${first.company || 'another application'}.`,
    };
  }

  // Case 2: Reused screenshot timestamp / original filename across applications (catches re-saved/re-cropped copies)
  const normFileName = String(fileName || '').trim().toLowerCase();
  const isGenericFileName =
    !normFileName ||
    /^(confirmation|snapshot|screenshot|image|paste|clipboard|file|proof)(\.[a-z0-9]+)?$/i.test(normFileName);

  const allPriorSnapshots = [...(recentClientCompanyApps || []), ...(recentPlatformSnapshots || [])];
  const seenPriorIds = new Set();

  for (const prev of allPriorSnapshots) {
    if (!prev?.id || prev.id === currentApplicationId || seenPriorIds.has(prev.id)) continue;
    seenPriorIds.add(prev.id);

    const prevName = String(prev.proof_snapshot_name || '').trim();
    const prevTsInfo = extractSnapshotTimestamp(prevName, null);

    // Identical extracted capture timestamp signature (e.g., 2026-12-23T18:06:04)
    if (
      snapshotTimestamp?.signature &&
      prevTsInfo?.signature &&
      snapshotTimestamp.signature === prevTsInfo.signature
    ) {
      return {
        allowed: false,
        flaggedForReuse: true,
        flagSeverity: 'critical',
        code: 'REUSED_SNAPSHOT_TIMESTAMP',
        error: `Reused snapshot detected: the screenshot timestamp (${snapshotTimestamp.signature.replace('T', ' ')}) matches an earlier submission for ${prev.company || 'another application'}${
          prev.position ? ` (${prev.position})` : ''
        }. Upload a new confirmation screenshot with a fresh timestamp.`,
        auditNote: `Blocked snapshot with reused capture timestamp (${snapshotTimestamp.signature}) matching ${prev.company || 'another application'}.`,
      };
    }

    // Identical non-generic filename (e.g. "Screenshot 2026-12-23 180604.png")
    if (!isGenericFileName && prevName && prevName.toLowerCase() === normFileName) {
      return {
        allowed: false,
        flaggedForReuse: true,
        flagSeverity: 'critical',
        code: 'REUSED_SNAPSHOT_FILENAME',
        error: `Reused snapshot filename detected: "${fileName}" was already uploaded for ${prev.company || 'another application'}. Upload a fresh confirmation screenshot.`,
        auditNote: `Blocked snapshot with reused filename "${fileName}" matching ${prev.company || 'another application'}.`,
      };
    }
  }

  const normCompany = normalizeText(company);
  const normPosition = normalizeText(position);
  const normUrl = String(jobUrl || '').trim().toLowerCase().replace(/\/+$/, '');

  let auditNote = '';
  let flaggedForReuse = false;
  let flagSeverity = null;
  let code = 'OK';

  // Case 3: Same company + same role (or exact same job URL) within 24h
  for (const prev of recentClientCompanyApps || []) {
    if (!prev?.id || prev.id === currentApplicationId) continue;
    const prevCompany = normalizeText(prev.company);
    if (!normCompany || prevCompany !== normCompany) continue;

    const prevPosition = normalizeText(prev.position);
    const prevUrl = String(prev.job_url || '').trim().toLowerCase().replace(/\/+$/, '');
    const prevTs = new Date(prev.proof_uploaded_at || prev.applied_at || prev.created_at || 0).getTime();
    const ageMs = now - prevTs;

    if (
      ageMs >= 0 &&
      ageMs <= 24 * 60 * 60 * 1000 &&
      ((normUrl && prevUrl && normUrl === prevUrl) ||
        (normPosition && prevPosition && normPosition === prevPosition && (!normUrl || !prevUrl || normUrl === prevUrl)))
    ) {
      return {
        allowed: false,
        flaggedForReuse: true,
        flagSeverity: 'high',
        code: 'SAME_ROLE_DUPLICATE_APPLICATION',
        error: `A submission with confirmation proof already exists for ${prev.company} — ${prev.position} within the last 24 hours. If this is a different requisition at ${prev.company}, include the distinct job URL and role title.`,
        auditNote: `Blocked duplicate submission for ${prev.company} — ${prev.position} within 24h.`,
      };
    }

    // Case 5: Same company, DIFFERENT role, distinct hash -> ALLOW, flag if suspiciously rapid (< 120s)
    if (normPosition !== prevPosition && ageMs >= 0 && ageMs <= 120 * 1000) {
      flaggedForReuse = true;
      flagSeverity = 'medium';
      code = 'SUSPICIOUS_SNAPSHOT_SIMILARITY';
      auditNote = `Same-company multi-role submission (${company}: "${position}" vs earlier "${prev.position}" ${Math.round(ageMs / 1000)}s ago) with unique snapshot hash (${String(proofHash || '').slice(0, 8)}). Auditor: verify confirmation timestamp & role title.`;
    }
  }

  // Case 4: Stale screenshot timestamp (> 24h older than submission time) -> Flag for Audit & Operations!
  if (snapshotTimestamp?.timestampMs) {
    const screenshotAgeHours = Math.round((now - snapshotTimestamp.timestampMs) / (1000 * 60 * 60));
    if (screenshotAgeHours >= 24) {
      flaggedForReuse = true;
      flagSeverity = screenshotAgeHours >= 72 ? 'critical' : 'high';
      code = 'STALE_SNAPSHOT_TIMESTAMP';
      const staleMsg = `Stale confirmation snapshot flagged: screenshot timestamp (${snapshotTimestamp.signature.replace('T', ' ')}) is ${screenshotAgeHours}h older than submission time. Verify this snapshot was not reused from an older application.`;
      auditNote = auditNote ? `${auditNote} | ${staleMsg}` : staleMsg;
    }
  }

  return {
    allowed: true,
    flaggedForReuse,
    flagSeverity,
    code,
    error: '',
    auditNote,
    dimensions,
    bufferLength,
    snapshotTimestamp,
  };
}

/**
 * Runs indexed DB lookup + multi-case duplicate & timestamp reuse evaluation,
 * and automatically logs a staff-only escalation flag whenever reuse/tampering is detected.
 */
export async function verifySnapshotBeforeSubmission({
  supabase,
  proofBuffer,
  fileName = '',
  clientId,
  actorUserId = null,
  company = '',
  position = '',
  jobUrl = '',
  currentApplicationId = null,
}) {
  if (!Buffer.isBuffer(proofBuffer) || proofBuffer.length === 0) {
    return {
      allowed: false,
      flaggedForReuse: false,
      code: 'SNAPSHOT_REQUIRED',
      error: 'Upload or paste a submission confirmation snapshot before marking this application as Submitted / Done.',
      proofHash: null,
      auditNote: '',
    };
  }

  const proofHash = crypto.createHash('sha256').update(proofBuffer).digest('hex');
  const dimensions = extractImageDimensions(proofBuffer);
  const snapshotTimestamp = extractSnapshotTimestamp(fileName, proofBuffer);

  // 1. O(log N) indexed exact hash check across ALL applications
  const { data: exactHashMatches } = await supabase
    .from('applications')
    .select('id, client_id, company, position, applied_at, proof_uploaded_at, proof_snapshot_name')
    .eq('proof_snapshot_hash', proofHash)
    .limit(5);

  // 2. Recent applications for the same client
  const { data: recentClientApps } = clientId
    ? await supabase
        .from('applications')
        .select('id, company, position, job_url, applied_at, proof_uploaded_at, proof_snapshot_hash, proof_snapshot_name, created_at')
        .eq('client_id', clientId)
        .not('proof_snapshot_hash', 'is', null)
        .order('created_at', { ascending: false })
        .limit(40)
    : { data: [] };

  // 3. Recent platform snapshots by this applicant (to catch cross-client snapshot reuse by timestamp/filename)
  const { data: recentPlatformSnapshots } = actorUserId
    ? await supabase
        .from('applications')
        .select('id, company, position, proof_snapshot_name, proof_uploaded_at, applied_at')
        .eq('created_by', actorUserId)
        .not('proof_snapshot_name', 'is', null)
        .order('created_at', { ascending: false })
        .limit(40)
    : { data: [] };

  const evaluation = evaluateSnapshotDuplicate({
    proofHash,
    fileName,
    snapshotTimestamp,
    bufferLength: proofBuffer.length,
    dimensions,
    company,
    position,
    jobUrl,
    currentApplicationId,
    exactHashMatches: exactHashMatches || [],
    recentClientCompanyApps: recentClientApps || [],
    recentPlatformSnapshots: recentPlatformSnapshots || [],
  });

  // Auto-flag to staff (Operations, Audit, Chief Applicant, Owner) — invisible to Clients
  if (evaluation.flaggedForReuse && supabase && actorUserId) {
    try {
      await supabase.from('chief_applicant_escalations').insert({
        chief_user_id: actorUserId,
        client_id: clientId || null,
        title: `[Snapshot Reuse Flag · ${evaluation.code}] ${company || 'Application'}${position ? ` — ${position}` : ''}`,
        description: evaluation.auditNote || evaluation.error || 'Potential snapshot reuse detected.',
        severity: evaluation.flagSeverity === 'critical' ? 'critical' : 'high',
        status: 'open',
      });
    } catch {
      // non-blocking telemetry
    }
  }

  return {
    ...evaluation,
    proofHash,
  };
}
