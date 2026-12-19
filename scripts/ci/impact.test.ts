import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groups, select} from './impact.ts';

const selected = (paths: string[]) => groups.filter(group => select(paths)[group]);
test('documentation only skips all product checks', () => {
  assert.deepEqual(selected(['README.md', 'docs/operations.md']), []);
});
test('API changes run API and smoke', () => {
  assert.deepEqual(selected(['apps/api/src/router.ts']), ['api', 'smoke']);
});
test('worker changes run worker and smoke', () => {
  assert.deepEqual(selected(['apps/worker/src/queue.ts']), ['worker', 'smoke']);
});
test('dashboard changes run dashboard and smoke', () => {
  assert.deepEqual(selected(['apps/dashboard/src/client.js']), ['dashboard', 'smoke']);
});
test('shared domain changes run every dependent check', () => {
  assert.deepEqual(selected(['packages/domain/src/inventory.ts']), [...groups]);
});
test('storage schema changes run every dependent check', () => {
  assert.deepEqual(selected(['packages/storage/migrations/001-core.sql']), [...groups]);
});
test('application changes run every dependent check', () => {
  assert.deepEqual(selected(['packages/application/src/orders.ts']), [...groups]);
});
test('workflow, lockfile and unknown files select all checks', () => {
  for (const path of ['.github/workflows/ci.yml', 'package-lock.json', 'new-tool.json']) {
    assert.deepEqual(selected([path]), [...groups]);
  }
});
test('mixed changes take the union of impacted checks', () => {
  assert.deepEqual(selected(['docs/api.md', 'apps/api/src/router.ts',
    'apps/worker/src/queue.ts']), ['api', 'worker', 'smoke']);
});
