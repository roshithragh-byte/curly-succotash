import assert from 'node:assert/strict';
import test from 'node:test';
import { FALLBACK_CHAT_MODELS, isChatModel } from '../../src/server.ts';

test('isChatModel keeps chat models and filters non-chat utility patterns', () => {
  assert.equal(isChatModel('nvidia/nemotron-3.5-lightning-30b-a3b'), true);
  assert.equal(isChatModel('google/gemma-3-12b-it'), true);

  assert.equal(isChatModel('nvidia/nv-embedqa-e5-v5'), false);
  assert.equal(isChatModel('nvidia/llama-3.2-nv-retriever-qa'), false);
  assert.equal(isChatModel('nvidia/nemo-guardrails-safety'), false);
  assert.equal(isChatModel('nvidia/pii-detector-v1'), false);
});

test('FALLBACK_CHAT_MODELS contains non-empty baseline model IDs', () => {
  assert.ok(FALLBACK_CHAT_MODELS.length > 0);
  assert.ok(FALLBACK_CHAT_MODELS.includes('nvidia/nemotron-3.5-lightning-30b-a3b'));
});
