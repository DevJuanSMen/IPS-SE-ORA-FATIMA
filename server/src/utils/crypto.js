/**
 * Symmetric encryption for secrets stored at rest (GHL OAuth tokens).
 *
 * AES-256-GCM. The key comes from TOKEN_ENC_KEY, which must be 32 bytes provided as
 * base64 or hex (generate one with: `openssl rand -base64 32`). Ciphertext is stored
 * as "iv:authTag:data", all base64.
 */

const crypto = require('crypto');

const ALGO = 'aes-256-gcm';
const IV_LEN = 12; // GCM standard nonce length

let cachedKey = null;

function getKey() {
  if (cachedKey) return cachedKey;
  const raw = process.env.TOKEN_ENC_KEY;
  if (!raw) {
    throw new Error(
      'TOKEN_ENC_KEY is not set. Generate one with `openssl rand -base64 32` and add it to the environment.'
    );
  }
  // Accept base64 or hex.
  let key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENC_KEY must decode to exactly 32 bytes (256 bits).');
  }
  cachedKey = key;
  return cachedKey;
}

/** Encrypt a UTF-8 string. Returns null for null/undefined input. */
function encrypt(plaintext) {
  if (plaintext == null) return null;
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

/** Decrypt a value produced by encrypt(). Returns null for null/undefined input. */
function decrypt(payload) {
  if (payload == null) return null;
  const parts = String(payload).split(':');
  if (parts.length !== 3) throw new Error('Invalid ciphertext format');
  const [iv, tag, data] = parts.map((p) => Buffer.from(p, 'base64'));
  const decipher = crypto.createDecipheriv(ALGO, getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** True when a usable TOKEN_ENC_KEY is configured (for health checks / guards). */
function isConfigured() {
  try {
    getKey();
    return true;
  } catch {
    return false;
  }
}

module.exports = { encrypt, decrypt, isConfigured };
