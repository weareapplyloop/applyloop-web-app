export function decodeProof(raw, mime, ErrorType) {
  if (!raw) return null;
  const match = /^data:(image\/[\w.+-]+);base64,/i.exec(String(raw));
  const type = String(match?.[1] || mime || 'image/png').toLowerCase().replace('image/jpg','image/jpeg');
  const buffer = Buffer.from(String(raw).slice(match?.[0].length || 0), 'base64');
  const valid = {
    'image/png': buffer.subarray(0,8).toString('hex') === '89504e470d0a1a0a',
    'image/jpeg': buffer.subarray(0,3).toString('hex') === 'ffd8ff',
    'image/webp': buffer.toString('ascii',0,4) === 'RIFF' && buffer.toString('ascii',8,12) === 'WEBP',
  };
  if (valid[type] !== true || buffer.length > 8 * 1024 * 1024) {
    throw new ErrorType(400, 'Attach a PNG, JPEG or WebP screenshot up to 8 MB.');
  }
  return { buffer, mime: type };
}
