import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, currency, day, dayLong, deviceCurrency, fold, matches, money, parseNum, plain, qty, signed, size, unitMoney } from './fmt.ts'
import { lang } from './dil.ts'

lang.value = 'tr'

test('sayı okuma', () => {
  for (const [s, n] of [['12,50', 12.5], ['12.50', 12.5], ['1.234', 1234], ['0.125', 0.125], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['₺ 45', 45],
    ['1.234.567', 1234567], ['10', 10], ['0,0825', 0.0825], ['250 TL', 250], ['12.5', 12.5], ['1234.567', 1234.567], ['.5', 0.5], [',5', 0.5]] as const)
    assert.equal(parseNum(s), n, s)
  for (const s of ['abc', '1,2,3', '--5', '1.2.3', ',', '12a']) assert.equal(parseNum(s), null, s)
  assert.equal(parseNum('  '), undefined)
})
test('biçimler', () => {
  assert.equal(money(12480.5), '₺12.480,50')
  assert.equal(money(-3), '−₺3,00')
  assert.equal(unitMoney(0.0825), '₺0,0825')
  assert.equal(unitMoney(0.5), '₺0,50')
  assert.equal(unitMoney(180), '₺180,00')
  assert.equal(qty(1247), '1.247')
  assert.equal(qty(0.3), '0,3')
  assert.equal(signed(-12), '−12')
  assert.equal(plain(1234.5), '1234,5')
  assert.equal(plain(0.1 + 0.2), '0,3')
  assert.equal(size(900), '900 B'); assert.equal(size(1536), '1,5 KB'); assert.equal(size(25 * 1024 * 1024), '25 MB')
})
test('tarih', () => {
  assert.equal(day('2026-12-23T10:00:00+03:00', '2026-12-23'), 'Bugün')
  assert.equal(day('2026-12-22', '2026-12-23'), 'Dün')
  assert.equal(day('2026-02-01', '2026-12-23'), '1 Şub 2026')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(dayLong('2026-12-20', '2026-12-23'), '20 Aralık 2026, Pazar')
})
test('Türkçe arama', () => {
  assert.equal(fold('IŞIK SENSÖRÜ İğne'), 'isik sensoru igne')
  assert.ok(matches('isik sens', 'Işık sensörü'))
  assert.ok(matches('DİRENÇ 10K', '10k direnç'))
  assert.ok(matches('470uf', 'Kondansatör 470µF'))
  assert.ok(!matches('motor', 'Direnç'))
})
test('İngilizce biçimler', () => {
  lang.value = 'en'
  currency.value = '$'
  try {
    for (const [s, n] of [['12.50', 12.5], ['12,50', 12.5], ['1,234', 1234], ['1.234', 1.234], ['0,125', 0.125], ['1,234.56', 1234.56], ['1.234,56', 1234.56], ['$ 45', 45], ['1,234,567', 1234567], ['.5', 0.5]] as const)
      assert.equal(parseNum(s), n, s)
    for (const s of ['1.2.3', '12a', ',']) assert.equal(parseNum(s), null, s)
    // Kutuya konan sayı aynen geri okunur
    for (const n of [1234.5, 0.0825, 12, 1.234, 100000]) assert.equal(parseNum(plain(n)), n)
    assert.equal(money(12480.5), '$12,480.50')
    assert.equal(unitMoney(0.0825), '$0.0825')
    assert.equal(qty(1247.5), '1,247.5')
    assert.equal(size(1536), '1.5 KB')
    assert.equal(day('2026-12-23', '2026-12-23'), 'Today')
    assert.equal(day('2026-02-01', '2026-12-23'), '1 Feb 2026')
    assert.equal(dayLong('2026-12-20', '2026-12-23'), 'Sunday, 20 December 2026')
  } finally { lang.value = 'tr'; currency.value = '₺' }
  for (const n of [1234.5, 0.0825, 12, 1.234, 100000]) assert.equal(parseNum(plain(n)), n)
})
test('cihazın para birimi', () => {
  for (const [t, c] of [['tr-TR', '₺'], ['en-US', '$'], ['en-GB', '£'], ['de-DE', '€'], ['de-CH', '$'], ['en-TR', '₺'], ['en-IN', '₹'], ['ja-JP', '¥'], ['', '$']] as const) assert.equal(deviceCurrency(t), c, t)
})
