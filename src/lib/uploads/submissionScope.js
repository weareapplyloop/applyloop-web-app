// An attachment is never valid outside the exact client, job and draft it was selected for.
export function jobFingerprint(clientId, company, position, location, url, description) {
  return JSON.stringify([clientId, ...[company, position, location, url, description].map(value => value.trim())]);
}

export function scopedProof(attachment, fingerprint, draftId, requestId) {
  const key = JSON.stringify([fingerprint, draftId, requestId]);
  return { key, proof: attachment?.key === key ? attachment : {} };
}
