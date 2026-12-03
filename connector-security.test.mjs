import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { createConnectorSecretVault, createNeonSessionVerifier, decodeConnectorEncryptionKey, readBearerToken } from './connector-security.mjs';

const issuer = 'https://auth.darkfinmo.example';
const now = () => Date.parse('2026-12-03T12:00:00.000Z');
const pair = generateKeyPairSync('ed25519');
const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'neon-test-key', use: 'sig', alg: 'EdDSA' };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function makeToken(claims = {}, header = { alg: 'EdDSA', typ: 'JWT', kid: jwk.kid }, privateKey = pair.privateKey) {
  const body = { iss: issuer, sub: '123e4567-e89b-42d3-a456-426614174000', iat: Math.floor(now() / 1000) - 10, exp: Math.floor(now() / 1000) + 60, ...claims };
  const input = encode(header) + '.' + encode(body);
  return input + '.' + sign(null, Buffer.from(input), privateKey).toString('base64url');
}
function verifier(fetchImpl, expectedAudiences = []) {
  return createNeonSessionVerifier({ jwksUrl: issuer + '/.well-known/jwks.json', issuer, expectedAudiences, fetchImpl: fetchImpl || (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })), now });
}

test('Bearer parser rejects missing, malformed and oversized authorization headers', () => {
  assert.equal(readBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(readBearerToken('bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(readBearerToken('Basic abc'), null);
  assert.equal(readBearerToken('abc.def.ghi'), null);
  assert.equal(readBearerToken('Bearer abc\nInjected: yes'), null);
  assert.equal(readBearerToken('Bearer ' + 'a'.repeat(17000)), null);
});

test('Neon verifier verifies Ed25519 signatures and caches the JWKS', async () => {
  let fetches = 0;
  const verify = verifier(async () => { fetches += 1; return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }); });
  assert.deepEqual(await verify(makeToken()), { userId: '123e4567-e89b-42d3-a456-426614174000', issuer, expiresAt: Math.floor(now() / 1000) + 60 });
  await verify(makeToken({ sub: '123e4567-e89b-42d3-a456-426614174001' }));
  assert.equal(fetches, 1);
});

test('Neon verifier rejects invalid issuer, expiration, activation time, audience and algorithm', async () => {
  const verify = verifier();
  await assert.rejects(verify(makeToken({ iss: 'https://bad.example' })), /issuer/);
  await assert.rejects(verify(makeToken({ exp: Math.floor(now() / 1000) })), /Expired/);
  await assert.rejects(verify(makeToken({ nbf: Math.floor(now() / 1000) + 120 })), /not active/);
  await assert.rejects(verify(makeToken({ aud: 'https://other.example' })), /audience/);
  const pathAud = verifier(undefined, [issuer + '/neondb/auth']);
  await pathAud(makeToken({ aud: issuer + '/neondb/auth' }));
  await assert.rejects(verify(makeToken({}, { alg: 'HS256', typ: 'JWT', kid: jwk.kid })), /algorithm/);
  await assert.rejects(verify(makeToken({}, { alg: 'EdDSA', typ: 'JWT', kid: jwk.kid, jku: 'https://attacker.example/jwks' })), /Unsupported token header/);
  await assert.rejects(verify(makeToken({ sub: 'not-a-uuid' })), /subject/);
});

test('Neon verifier rejects bad signatures, unknown kids and non-HTTPS JWKS', async () => {
  const other = generateKeyPairSync('ed25519');
  await assert.rejects(verifier()(makeToken({}, { alg: 'EdDSA', kid: jwk.kid }, other.privateKey)), /signature/);
  await assert.rejects(verifier()(makeToken({}, { alg: 'EdDSA', kid: 'missing' })), /Untrusted/);
  assert.throws(() => createNeonSessionVerifier({ jwksUrl: 'http://localhost/jwks', issuer }), /HTTPS/);
});

test('Neon verifier fails closed for unavailable or ambiguous JWKS', async () => {
  await assert.rejects(verifier(async () => new Response('unavailable', { status: 503 }))(makeToken()), (error) => /unavailable/.test(error.message) && error.statusCode === 503);
  await assert.rejects(verifier(async () => new Response(JSON.stringify({ keys: [jwk, jwk] }), { status: 200 }))(makeToken()), /Duplicate/);
});

test('connector encryption key must be base64-encoded and exactly 32 bytes', () => {
  const key = Buffer.alloc(32, 7);
  assert.deepEqual(decodeConnectorEncryptionKey(key.toString('base64')), key);
  assert.throws(() => decodeConnectorEncryptionKey('AQ=='), /32 bytes/);
  assert.throws(() => decodeConnectorEncryptionKey('@@@'), /base64/);
});

test('AES-256-GCM vault binds ciphertext to owner/resource and supports key rotation', () => {
  const context = { ownerId: '123e4567-e89b-42d3-a456-426614174000', connectorId: 'render', resourceId: 'workspace-456' };
  const oldVault = createConnectorSecretVault({ key: Buffer.alloc(32, 9), keyVersion: 'v1' });
  const secret = 'render-read-only-test-key';
  const oldRecord = oldVault.seal(secret, context);
  const rotatedVault = createConnectorSecretVault({
    keys: { v1: Buffer.alloc(32, 9), v2: Buffer.alloc(32, 10) },
    activeKeyVersion: 'v2',
    now: () => new Date('2026-12-03T12:00:00.000Z'),
  });
  const newRecord = rotatedVault.seal('github-installation-private-material', {
    ownerId: '123e4567-e89b-42d3-a456-426614174000', connectorId: 'github', resourceId: 'installation-789',
  });
  assert.equal(rotatedVault.open(oldRecord, context), secret);
  assert.equal(newRecord.algorithm, 'aes-256-gcm');
  assert.equal(newRecord.keyVersion, 'v2');
  assert.equal(newRecord.createdAt, '2026-12-03T12:00:00.000Z');
  assert.equal(JSON.stringify(newRecord).includes('github-installation-private-material'), false);
  assert.throws(() => rotatedVault.open(oldRecord, { ...context, ownerId: 'another-user' }), /authentication failed/);
  assert.throws(() => rotatedVault.open(oldRecord, { ...context, resourceId: 'another-workspace' }), /authentication failed/);
});

test('AES-256-GCM vault rejects tampered ciphertext, wrong keys, missing context and oversize input', () => {
  const context = { ownerId: 'owner-a', connectorId: 'render', resourceId: 'workspace-a' };
  const vault = createConnectorSecretVault({ key: Buffer.alloc(32, 1), keyVersion: 'k1' });
  const record = vault.seal('secret-value', context);
  assert.throws(() => vault.open({ ...record, ciphertext: Buffer.from('changed').toString('base64') }, context), /authentication failed/);
  assert.throws(() => createConnectorSecretVault({ key: Buffer.alloc(32, 2), keyVersion: 'k1' }).open(record, context), /authentication failed/);
  assert.throws(() => createConnectorSecretVault({ key: Buffer.alloc(32, 1), keyVersion: 'k2' }).open(record, context), /Unknown vault key version/);
  assert.throws(() => vault.seal('secret-value'), /context are required/);
  assert.throws(() => vault.seal('s'.repeat(8193), context), /too large/);
  assert.throws(() => createConnectorSecretVault({ key: Buffer.alloc(31) }), /32 bytes/);
});
