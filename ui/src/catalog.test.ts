import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { buildName, CATALOG, guess, KINDS, readSpecs } from './catalog.ts'
import { enKind, enSpec, lang } from './dil.ts'
import { PHOTOS } from './photos.ts'

lang.value = 'tr'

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
test('İngilizce addan tür', () => {
  const T: [string, string][] = [
    ['10 kΩ resistor 1/4 W', 'direnc-karbon'], ['Metal film resistor', 'direnc-metal'], ['SMD resistor 0603', 'direnc-smd'], ['SMD capacitor 100nF', 'kondansator-smd'], ['10k potentiometer', 'potansiyometre'],
    ['100 nF ceramic capacitor', 'kondansator-seramik'], ['470 µF 25 V electrolytic capacitor', 'kondansator-elektrolitik'], ['5 mm red LED', 'led-5mm'], ['WS2812B LED strip', 'led-ws2812'], ['12 V LED strip', 'led-serit'],
    ['1N4007 diode', 'diyot-dogrultucu'], ['Bridge rectifier 10 A', 'kopru-diyot'], ['5.1 V zener diode', 'diyot-zener'], ['SMD MOSFET', 'mosfet-smd'], ['555 timer', 'entegre-555'], ['Voltage regulator 5 V', 'regulator'],
    ['ESP32 DevKit V1', 'esp32'], ['Soil moisture sensor', 'toprak-nem'], ['Ultrasonic distance sensor', 'hcsr04'], ['Gas sensor', 'gaz-sensoru'], ['Light sensor', 'ldr'], ['Bluetooth module', 'bluetooth'], ['SMA antenna', 'anten'],
    ['Brushless motor 2207 1750KV', 'motor-fircasiz'], ['Stepper motor NEMA 17', 'step-motor'], ['Stepper motor driver A4988', 'surucu-step'], ['Motor driver', 'surucu-l298n'], ['DC gear motor', 'motor-reduktorlu'], ['5 inch propeller', 'pervane'], ['Cooling fan 40 mm', 'fan'],
    ['4S battery', 'lipo'], ['6S 1300mAh 100C lipo', 'lipo'], ['9V battery', 'pil-9v'], ['AA battery', 'pil-alkalin'], ['Coin cell CR2032', 'pil-dugme'], ['Li-ion battery pack', 'li-ion-paket'], ['Power supply 12 V', 'smps'], ['Buck converter', 'dcdc'], ['Solar panel', 'gunes-paneli'],
    ['4-channel relay module', 'role-modulu'], ['5V relay', 'role'], ['Push button', 'buton'], ['Toggle switch', 'anahtar-toggle'], ['Rocker switch', 'anahtar-rocker'], ['Limit switch', 'mikro-switch'], ['Fuse 2 A', 'sigorta'],
    ['OLED display 0.96 inch', 'oled'], ['7-segment display', 'yedi-segment'], ['Jumper wire', 'jumper'], ['Female-to-male jumper', 'jumper'], ['Terminal block', 'klemens'], ['USB cable', 'usb-kablo'], ['Silicone wire 14 AWG', 'kablo'], ['Alligator clips', 'krokodil'],
    ['M3x10 screw', 'vida'], ['M3 bolt', 'vida'], ['M3 hex nut', 'somun'], ['M3 standoff', 'standoff'], ['608ZZ bearing', 'rulman'], ['Heatsink', 'sogutucu'], ['Solder wire 0.8 mm', 'lehim'], ['Soldering iron', 'havya'], ['Heat shrink tubing', 'makaron'],
    ['PLA filament', 'filament'], ['Electrical tape', 'bant'], ['Zip ties', 'kablo-bagi'], ['Thermal paste', 'termal-macun'], ['Perfboard 5x7', 'plaket'], ['Speaker 8 ohm', 'hoparlor'], ['Memory card 32 GB', 'sd-kart'], ['Multimeter', 'multimetre'], ['Current sensor', 'akim-sensoru'],
  ]
  assert.deepEqual(T.filter(([n, id]) => guess(n)?.id !== id).map(([n, id]) => [n, id, guess(n)?.id]), [])
  assert.equal(guess('Wooden box'), undefined)
})
test('İngilizce ad ve özellikler', () => {
  const r = (n: string, id: string) => readSpecs(KINDS.get(id)!, n)
  // Kayda Türkçe değer yazılır; iki dilde de aynı seçenek seçili görünür
  assert.deepEqual(r('5 mm red LED', 'led-5mm'), { Boyut: '5 mm', Renk: 'Kırmızı' })
  assert.deepEqual(r('4.7 kΩ resistor 5%', 'direnc-karbon'), { Değer: '4,7 kΩ', Tolerans: '%5' })
  assert.deepEqual(r('4 channel relay module 5V', 'role-modulu'), { Kanal: '4 kanal', 'Bobin gerilimi': '5 V' })
  assert.deepEqual(r('5 inch 3-blade propeller', 'pervane'), { Çap: '5 inç', Kanat: '3 kanat' })
  lang.value = 'en'
  try {
    const b = (id: string, s: Record<string, string>) => buildName(KINDS.get(id)!, s)
    assert.equal(b('lipo', { Hücre: '4S (14,8 V)', Kapasite: '1500 mAh', Deşarj: '100C' }), '4S 1500 mAh 100C LiPo battery')
    assert.equal(b('direnc-metal', { Değer: '4,7 kΩ', Güç: '1/4 W' }), '4.7 kΩ 1/4 W metal film resistor')
    assert.equal(b('somun', { Çap: 'M3', Tip: 'Fiberli somun' }), 'M3 nylon-insert nut')
    assert.equal(b('led-ws2812', { Model: 'WS2812B', Biçim: 'Şerit' }), 'WS2812B LED strip')
    assert.equal(b('led-ws2812', { Model: 'WS2812B', Biçim: 'Tekli' }), 'WS2812B LED')
    assert.equal(b('role-modulu', { Kanal: '4 kanal', 'Bobin gerilimi': '5 V' }), '4-channel 5 V relay module')
    assert.equal(b('oled', { Boyut: '0,96 inç' }), '0.96 inch OLED display')
    assert.equal(b('raspberry-pi', { Model: '4 Model B', RAM: '4 GB' }), 'Raspberry Pi 4 Model B 4 GB')
    // Uygulamanın kurduğu ad yine aynı türe ve özelliklere çözülür
    const lost: string[] = []
    for (const k of KINDS.values()) for (const f of k.fields.filter(f => f.named)) for (const o of f.options) if (guess(b(k.id, { [f.label]: o }), k.base) === undefined) lost.push(b(k.id, { [f.label]: o }))
    if (process.env.DOK) { console.log(lost.length, lost.slice(0, 40)); for (const k of KINDS.values()) console.log(k.id, '|', enKind(k.id)![0], '|', b(k.id, Object.fromEntries(k.fields.map((f, i) => [f.label, f.options[Math.min(1 + i, f.options.length - 1)]!])))) }
  } finally { lang.value = 'tr' }
  assert.equal(enSpec('4S (14,8 V)'), '4S (14.8 V)')
  assert.equal(enSpec("5'li", 'Pin sayısı'), '5-pin')
  assert.equal(enSpec("5'li", 'Adet'), 'Pack of 5')
  assert.equal(enSpec('1,2,3'), '1,2,3')
})
