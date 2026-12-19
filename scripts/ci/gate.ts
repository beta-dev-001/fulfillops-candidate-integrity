import assert from 'node:assert/strict';
import {groups} from './impact.ts';

type Result = {result?: string; outputs?: Record<string, string>};
export function verifyGate(needs: Record<string, Result>) {
  assert.equal(needs.plan?.result, 'success', 'Planning must succeed');
  for (const name of groups) {
    const selected = needs.plan.outputs?.[name];
    const result = needs[name]?.result;
    assert.ok(selected === 'true' || selected === 'false',
      'Missing or invalid selection for ' + name);
    const ok = result === 'success' ||
      (selected === 'false' && result === 'skipped');
    assert.ok(ok, name + ': selected=' + selected + ', result=' + result);
    console.log(name + ': selected=' + selected + ', result=' + result);
  }
}

if (import.meta.main) {
  assert.ok(process.env.CI_RESULTS, 'CI_RESULTS is required');
  verifyGate(JSON.parse(process.env.CI_RESULTS));
  console.log('CI gate passed');
}
