import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkParserOutput, getRecentParserWarnings } from '../src/utils/parserHealth.ts';

test('büyük sayfadan 0 kayıt çıkınca uyarı üretilir', () => {
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(checkParserOutput('test', 'x'.repeat(30_000), 0), true);
    assert.equal(getRecentParserWarnings()[0].source, 'test');
    assert.equal(checkParserOutput('test', 'x'.repeat(30_000), 3), false);
    assert.equal(checkParserOutput('test', 'Sonuç bulunamadı ' + 'x'.repeat(30_000), 0), false);
    assert.equal(checkParserOutput('test', 'kısa', 0), false);
  } finally {
    console.warn = origWarn;
  }
});
