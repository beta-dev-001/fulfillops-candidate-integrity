import {test} from 'node:test';
import assert from 'node:assert/strict';
import {escapeHtml,money,requestOptions,dateLabel} from '../src/client.js';
test('escapes user-supplied HTML markup',()=>assert.equal(escapeHtml('<img src=x onerror="x">'), '&lt;img src=x onerror=&quot;x&quot;&gt;'));
test('formats cents without losing precision',()=>assert.equal(money(1299),'$12.99'));
test('constructs API authorization and idempotency headers',()=>assert.deepEqual(requestOptions('example','POST',{a:1},'k'),{method:'POST',headers:{authorization:'Bearer example','content-type':'application/json','idempotency-key':'k'},body:'{"a":1}'}));
test('empty date renders placeholder',()=>assert.equal(dateLabel(null),'—'));
