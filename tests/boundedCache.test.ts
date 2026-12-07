import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoundedCache } from '../src/utils/boundedCache.ts';

test('maxEntries aşılınca en eski kayıt silinir', () => {
  const c = new BoundedCache<string, number>({ maxEntries: 2 });
  c.set('a', 1).set('b', 2).set('c', 3);
  assert.equal(c.size, 2);
  assert.equal(c.get('a'), undefined);
  assert.equal(c.get('c'), 3);
});

test('get işlemi kaydı en yeni konuma taşır (LRU)', () => {
  const c = new BoundedCache<string, number>({ maxEntries: 2 });
  c.set('a', 1).set('b', 2);
  c.get('a');
  c.set('c', 3);
  assert.equal(c.get('b'), undefined);
  assert.equal(c.get('a'), 1);
});

test('süresi dolan kayıt okunurken silinir', () => {
  let now = 1000;
  const c = new BoundedCache<string, { expiresAt: number }>({
    maxEntries: 10,
    getExpiresAt: (v) => v.expiresAt,
    now: () => now,
  });
  c.set('a', { expiresAt: 1500 });
  assert.ok(c.get('a'));
  now = 2000;
  assert.equal(c.get('a'), undefined);
  assert.equal(c.size, 0);
});

test('sweepExpired süresi dolanları toplu temizler', () => {
  let now = 0;
  const c = new BoundedCache<number, { expiresAt: number }>({
    maxEntries: 1000,
    getExpiresAt: (v) => v.expiresAt,
    now: () => now,
  });
  for (let i = 0; i < 10; i++) c.set(i, { expiresAt: i < 5 ? 10 : 100 });
  now = 50;
  c.sweepExpired();
  assert.equal(c.size, 5);
  assert.deepEqual([...c.entries()].map(([k]) => k), [5, 6, 7, 8, 9]);
});
