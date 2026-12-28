import assert from 'node:assert/strict';
import test from 'node:test';
import { redactSecrets, redactSecretsWithReport } from '../../src/config/redaction.ts';

test('AC-P1C-04: redactSecrets scrubs common API keys, bearer tokens, and private keys', () => {
  const sample = [
    'nvidia=nvapi-AbCdEf123456_xyz',
    'openrouter=sk-or-v1-AbCdEf123456_xyz',
    'hf=hf_AbCdEf1234567890',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
  ].join('\n');

  const redacted = redactSecrets(sample);
  assert.equal(redacted.includes('AbCdEf123456'), false);
  assert.equal(redacted.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.equal(redacted.includes('MIIEpAIBAAKCAQEA'), false);
  assert.ok(redacted.includes('[REDACTED_NVIDIA_KEY]'));
  assert.ok(redacted.includes('[REDACTED_OPENROUTER_KEY]'));
  assert.ok(redacted.includes('[REDACTED_HF_TOKEN]'));
  assert.ok(redacted.includes('Bearer [REDACTED_TOKEN]'));
  assert.ok(redacted.includes('[REDACTED_PRIVATE_KEY]'));
});

test('AC-P1C-04: redactSecrets preserves normal code, URLs, and git SHAs untouched', () => {
  const cleanCode = [
    'const apiKey = getNvidiaApiKey();',
    'const url = "https://integrate.api.nvidia.com/v1/models";',
    'commit 11bd002ff7f7cb',
  ].join('\n');

  assert.equal(redactSecrets(cleanCode), cleanCode);
});

test('Phase 5 regression: documents pattern-based redaction limitations (case-variants and custom formats)', () => {
  const uppercaseVariant = 'NVAPI-FakeTestKey12345';
  const customFormat = 'custom_secret_token_999';

  const resUpper = redactSecretsWithReport(uppercaseVariant);
  assert.equal(resUpper.redactedCount, 0);
  assert.equal(resUpper.text, uppercaseVariant);

  const resCustom = redactSecretsWithReport(customFormat);
  assert.equal(resCustom.redactedCount, 0);
  assert.equal(resCustom.text, customFormat);
});

test('Review CRITICAL C3 regression: redactPrivateKeyBlocks handles repeated unclosed headers without ReDoS', () => {
  const repeatedUnclosed = '-----BEGIN PRIVATE KEY-----\n'.repeat(2000);
  const res = redactSecretsWithReport(repeatedUnclosed);
  assert.equal(res.redactedCount, 0);
  assert.equal(res.text, repeatedUnclosed);

  const mixed = `${repeatedUnclosed}-----BEGIN EC PRIVATE KEY-----\nSECRET_BODY\n-----END EC PRIVATE KEY-----`;
  const resMixed = redactSecretsWithReport(mixed);
  assert.equal(resMixed.redactedCount, 1);
  assert.equal(resMixed.text.includes('SECRET_BODY'), false);
  assert.ok(resMixed.text.endsWith('[REDACTED_PRIVATE_KEY]'));
});
