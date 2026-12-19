import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groups} from './impact.ts';
import {verifyGate} from './gate.ts';

function scenario(selected: string[]) {
  return {
    plan: {result: 'success', outputs: Object.fromEntries(
      groups.map(name => [name, String(selected.includes(name))]))},
    ...Object.fromEntries(groups.map(name => [name, {
      result: selected.includes(name) ? 'success' : 'skipped'
    }]))
  };
}
test('docs-only skip is valid', () => assert.doesNotThrow(() => verifyGate(scenario([]))));
test('API and smoke required and successful', () => {
  assert.doesNotThrow(() => verifyGate(scenario(['api', 'smoke'])));
});
test('selected checks must never be skipped', () => {
  const state = scenario(['api', 'smoke']);
  state.api.result = 'skipped';
  assert.throws(() => verifyGate(state), /api: selected=true, result=skipped/);
});
test('failures and cancellations block gate', () => {
  for (const result of ['failure', 'cancelled']) {
    const state = scenario(['api', 'smoke']);
    state.api.result = result;
    assert.throws(() => verifyGate(state), /api: selected=true/);
  }
});
test('plan failures or missing output block gate', () => {
  const state = scenario(['api']);
  delete state.plan.outputs.api;
  assert.throws(() => verifyGate(state), /Missing or invalid/);
  state.plan.result = 'failure';
  assert.throws(() => verifyGate(state), /Planning must succeed/);
});
