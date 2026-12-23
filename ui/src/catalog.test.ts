import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { buildName, CATALOG, guess, KINDS, readSpecs } from './catalog.ts'
import { PHOTOS } from './photos.ts'

test('katalog bütün', () => {
  assert.equal(CATALOG.length, 17)
  assert.equal(KINDS.size, CATALOG.reduce((n, g) => n + g.kinds.length, 0), 'aynı kimlik iki kez')
  const used = new Set<string>()
  for (const g of CATALOG) for (const p of [g.photo, ...g.kinds.map(k => k.photo)]) { used.add(p); assert.ok(p in PHOTOS, p); assert.ok(existsSync(new URL(`../foto/${p}.webp`, import.meta.url)), p) }
  assert.deepEqual(Object.keys(PHOTOS).filter(p => !used.has(p)), [], 'kullanılmayan fotoğraf')
  assert.equal(readdirSync(new URL('../foto', import.meta.url)).filter(f => f.endsWith('.webp')).length, Object.keys(PHOTOS).length)
  for (const k of KINDS.values()) {
    assert.ok(k.fields.length >= 1 && k.fields.some(f => f.named), k.id)
    assert.equal(new Set(k.fields.map(f => f.label)).size, k.fields.length, k.id + ' alan adı yineleniyor')
    for (const f of k.fields) { assert.ok(f.label && f.options.length > 1, k.id + f.label); assert.equal(new Set(f.options).size, f.options.length, k.id + ' ' + f.label) }
  }
  console.log(KINDS.size, 'tür')
})
test('addan tür', () => {
  const T: [string, string | undefined, string | undefined][] = [
    ['10 kΩ direnç 1/4 W', 'Direnç', 'direnc-karbon'], ['10 kΩ potansiyometre', 'Direnç', 'potansiyometre'], ['100 nF seramik kondansatör', 'Kondansatör', 'kondansator-seramik'],
    ['470 µF 25 V elektrolitik kondansatör', 'Kondansatör', 'kondansator-elektrolitik'], ['5 mm kırmızı LED', 'Diyot ve LED', 'led-5mm'], ['1N4007 diyot', 'Diyot ve LED', 'diyot-dogrultucu'],
    ['5,1 V zener diyot', 'Diyot ve LED', 'diyot-zener'], ['WS2812B şerit LED', 'Diyot ve LED', 'led-ws2812'], ['IRFZ44N MOSFET', 'Transistör ve MOSFET', 'mosfet'], ['BC547 transistör', 'Transistör ve MOSFET', 'transistor-bjt'],
    ['NE555 zamanlayıcı', 'Entegre', 'entegre-555'], ['ESP32 DevKit V1', 'Kart ve mikrodenetleyici', 'esp32'], ['Arduino Nano klon', 'Kart ve mikrodenetleyici', 'arduino-nano'], ['Arduino Uno R3', 'Kart ve mikrodenetleyici', 'arduino-uno'],
    ['Raspberry Pi Pico W', undefined, 'pi-pico'], ['HC-SR04 mesafe sensörü', 'Sensör', 'hcsr04'], ['DHT22 nem ve sıcaklık sensörü', 'Sensör', 'dht'], ['nRF24L01+ kablosuz modül', 'Kablosuz modül', 'nrf24'],
    ['SG90 mikro servo', 'Motor ve sürücü', 'servo'], ['L298N motor sürücü', 'Motor ve sürücü', 'surucu-l298n'], ['28BYJ-48 step motor', 'Motor ve sürücü', 'step-28byj'], ['A4988 step motor sürücü', 'Motor ve sürücü', 'surucu-step'],
    ['18650 pil 2600 mAh', 'Güç ve pil', 'li-ion'], ['4s pil', 'Güç ve pil', 'lipo'], ['6S 1300mAh 100C lipo', undefined, 'lipo'], ['LM2596 ayarlı regülatör', 'Güç ve pil', 'dcdc'], ['TP4056 şarj modülü', 'Güç ve pil', 'sarj-modulu'],
    ['6S2P Li-ion', undefined, 'li-ion-paket'], ['5 V tek kanal röle', 'Anahtar ve röle', 'role-modulu'], ['0,96 inç OLED ekran', 'Ekran', 'oled'], ['Dişi-erkek jumper kablo 20 cm', 'Konnektör ve kablo', 'jumper'],
    ['0,8 mm lehim teli', 'Sarf malzemesi', 'lehim'], ['M3x10 vida', 'Mekanik ve vida', 'vida'], ['Lehim pastası', undefined, 'lehim'], ['Ahşap kutu', undefined, undefined], ['Toprak nem sensörü', 'Sensör', 'toprak-nem'],
    ['XT60 konnektör', undefined, 'guc-konnektor'], ['Step motor NEMA 17', undefined, 'step-motor'], ['PLA filament', undefined, 'filament'], ['Kablo bağı', 'Sarf malzemesi', 'kablo-bagi'], ['2207 1750KV motor', undefined, 'motor-fircasiz'],
    ['SMD direnç 0603 10k', 'Direnç', 'direnc-smd'], ['LM2596 ayarlı regülatör', undefined, 'dcdc'], ['4S 5000 mAh Li-ion', undefined, 'li-ion-paket'], ['HC-12', undefined, 'rf-433'], ['SMA anten 5.8 GHz', 'Kablosuz modül', 'anten'],
    ['Metal film direnç', undefined, 'direnc-metal'], ['9V pil', undefined, 'pil-9v'], ['AA pil', undefined, 'pil-alkalin'], ['3S 2200 mah', 'Güç ve pil', 'lipo'], ['Pervane 5 inç', undefined, 'pervane'], ['Akustik panel', undefined, undefined],
    ['4S 1500 mAh LiPo XT60', undefined, 'lipo'], ['1S BMS', undefined, 'bms'], ['1S LiPo 450 mAh', undefined, 'lipo-tek'], ['İç lastik', undefined, undefined], ['BMS 6S 20A', undefined, 'bms'], ['RadioMaster RP1 alıcı', undefined, 'rc-alici'], ['SpeedyBee F405 V4', undefined, 'ucus-kontrol'], ['Arduino', undefined, 'arduino-uno'],
  ]
  for (const [n, b, id] of T) assert.equal(guess(n, b)?.id, id, n)
})
test('addan özellik', () => {
  const r = (n: string, id: string) => readSpecs(KINDS.get(id)!, n)
  assert.deepEqual(r('4S 1500mAh 100C LiPo XT60', 'lipo'), { Hücre: '4S (14,8 V)', Kapasite: '1500 mAh', Deşarj: '100C', Konnektör: 'XT60' })
  assert.deepEqual(r('6s pil', 'lipo'), { Hücre: '6S (22,2 V)' })
  assert.deepEqual(r('10 kΩ direnç 1/4 W', 'direnc-karbon'), { Değer: '10 kΩ', Güç: '1/4 W' })
  assert.deepEqual(r('4.7kΩ direnç %5', 'direnc-karbon'), { Değer: '4,7 kΩ', Tolerans: '%5' })
  assert.deepEqual(r('470 µF 25 V elektrolitik', 'kondansator-elektrolitik'), { Değer: '470 µF', Gerilim: '25 V' })
  assert.deepEqual(r('18650 pil 2600 mAh', 'li-ion'), { Boy: '18650', Kapasite: '2600 mAh' })
  assert.deepEqual(r('M3x10 vida', 'vida'), { Ölçü: 'M3x10' })
})
test('özellikten ad', () => {
  const b = (id: string, s: Record<string, string>) => buildName(KINDS.get(id)!, s)
  assert.equal(b('lipo', { Hücre: '4S (14,8 V)', Kapasite: '1500 mAh', Deşarj: '100C', Konnektör: 'XT60' }), '4S 1500 mAh 100C LiPo pil')
  assert.equal(b('direnc-metal', { Değer: '10 kΩ', Güç: '1/4 W', Tolerans: '%1' }), '10 kΩ 1/4 W metal film direnç')
  assert.equal(b('esp32', { Model: 'ESP32-CAM' }), 'ESP32-CAM')
  assert.equal(b('raspberry-pi', { Model: '4 Model B', RAM: '4 GB' }), 'Raspberry Pi 4 Model B 4 GB')
  assert.equal(b('somun', { Çap: 'M3', Tip: 'Fiberli somun' }), 'M3 fiberli somun')
  assert.equal(b('led-5mm', { Boyut: '5 mm', Renk: 'Kırmızı' }), '5 mm kırmızı LED')
  assert.equal(b('role', {}), 'Röle')
  if (process.env.DOK) for (const k of KINDS.values()) console.log(k.base, '|', k.label, '|', buildName(k, Object.fromEntries(k.fields.map((f, i) => [f.label, f.options[Math.min(1 + i, f.options.length - 1)]!]))))
})
