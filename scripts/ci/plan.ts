import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {groups, select} from './impact.ts';

const base = process.env.BASE_SHA;
const isPR = process.env.GITHUB_EVENT_NAME === 'pull_request';
if (isPR && !/^[0-9a-f]{40}$/.test(base ?? '')) {
  throw new Error('A valid pull request base SHA is required');
}
const paths = isPR
  ? execFileSync('git', ['diff', '--name-only', '--no-renames', '-z',
      base!, 'HEAD'], {encoding: 'utf8'}).split('\0').filter(Boolean)
  : ['package.json']; // Full verification for push and manual runs.

const plan = select(paths);
console.log('Changed paths:', JSON.stringify(paths));
console.log('Selected checks:', JSON.stringify(plan));
const output = groups.map(name => name + '=' + plan[name]).join('\n') + '\n';
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
