import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSafeImageUrl, isHostAllowed, isPrivateAddress, UnsafeUrlError } from '../src/server/urlSafety.ts';

const publicResolver = async () => [{ address: '93.184.216.34' }];
const privateResolver = async () => [{ address: '10.0.0.5' }];

test('izinli alan adları ve alt alan adları kabul edilir', () => {
  assert.ok(isHostAllowed('cdn1.bim.com.tr'));
  assert.ok(isHostAllowed('aktuel-urunler.com'));
  assert.ok(isHostAllowed('images.ceptesok.com'));
  assert.ok(!isHostAllowed('evilbim.com.tr'));
  assert.ok(!isHostAllowed('bim.com.tr.evil.com'));
});

test('özel ve ayrılmış IP adresleri tespit edilir', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700::1111']) {
    assert.ok(!isPrivateAddress(ip), ip);
  }
});

test('metadata adresi ve IP literal reddedilir', async () => {
  await assert.rejects(assertSafeImageUrl('http://169.254.169.254/latest/meta-data/', publicResolver), UnsafeUrlError);
  await assert.rejects(assertSafeImageUrl('http://[::1]/x.png', publicResolver), UnsafeUrlError);
});

test('izinsiz alan adı, protokol ve kimlik bilgisi reddedilir', async () => {
  await assert.rejects(assertSafeImageUrl('https://example.com/a.jpg', publicResolver), UnsafeUrlError);
  await assert.rejects(assertSafeImageUrl('file:///etc/passwd', publicResolver), UnsafeUrlError);
  await assert.rejects(assertSafeImageUrl('https://user:pw@cdn1.bim.com.tr/a.jpg', publicResolver), UnsafeUrlError);
});

test('izinli alan adı iç ağ IP adresine çözülürse reddedilir (DNS rebinding)', async () => {
  await assert.rejects(assertSafeImageUrl('https://cdn1.bim.com.tr/a.jpg', privateResolver), UnsafeUrlError);
});

test('geçerli broşür adresi kabul edilir', async () => {
  const url = await assertSafeImageUrl('https://cdn1.bim.com.tr/uploads/afisler/x.jpg', publicResolver);
  assert.equal(url.hostname, 'cdn1.bim.com.tr');
});
