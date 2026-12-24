import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import en from '../../dil/en.json' with { type: 'json' }
import { CATALOG } from './catalog.ts'
import { enSpec, lang, T } from './dil.ts'

const dir = new URL('.', import.meta.url).pathname
const files = readdirSync(dir, { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f) && !f.includes('.test.'))
const holes = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort()
const ui = en.ui as Record<string, string>

test('arayüzdeki her metnin İngilizcesi var', () => {
  const keys = new Set<string>()
  for (const f of files) if (f !== 'dil.ts') for (const m of readFileSync(dir + f, 'utf8').matchAll(/(?<![\w.])(?:T|Tx|K)\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]!.replace(/\\(.)/g, '$1'))
  assert.ok(keys.size > 500)
  assert.deepEqual([...keys].filter(k => !(k in ui)), [], 'dil/en.json içinde eksik')
  assert.deepEqual(Object.keys(ui).filter(k => !keys.has(k) && k !== 'Kamu malı'), [], 'dil/en.json içinde artık kullanılmayan')
  for (const [k, v] of Object.entries(ui)) {
    const forms = v.split('||')
    for (const p of holes(forms[forms.length - 1]!)) assert.ok(holes(k).includes(p), `${k}: ${p}`)
    for (const p of holes(k)) if (p !== '{n}' && !k.startsWith('{names}')) assert.ok(forms.every(f => f.includes(p)), `${k}: ${p} eksik`)
    assert.ok(!/[ğışİĞŞ]/.test(v.replace('yedekler', '')), v)
  }
})
test('çevrilmeden kalan Türkçe metin yok', () => {
  const left: string[] = []
  for (const f of files) {
    if (/^(catalog|photos|fmt|dil|native|bars)\.ts$/.test(f)) continue
    const s = readFileSync(dir + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?<![:'"])\/\/.*$/gm, '').replace(/(?<![\w.])(?:T|Tx|K)\('(?:[^'\\]|\\.)*'/g, '').replace(/new Error\('[^']*'\)|'İlk kayıt'/g, '')
    for (const l of s.split('\n')) if (/[ğüşıöçĞÜŞİÖÇ]/.test(l)) left.push(f + ': ' + l.trim().slice(0, 140))
  }
  assert.deepEqual(left, [])
})
test('katalogun tamamı çevrili', () => {
  const left: string[] = [], dict = en.words as Record<string, string>, kinds = en.kinds as Record<string, string[]>
  for (const g of CATALOG) {
    assert.ok((en.categories as Record<string, string>)[g.base], g.base)
    for (const k of g.kinds) {
      assert.ok(kinds[k.id]?.[0], k.id)
      for (const f of k.fields) {
        if (!(f.label in dict) && !/^(USB|Flash|PSRAM|RAM|KV|BMS|Beta|Model)$/.test(f.label)) left.push(f.label)
        const seen = new Map<string, string>()
        for (const o of f.options) {
          const e = enSpec(o, f.label)
          if (/[ğışçöüĞİŞÇÖÜ]|\d,\d|'|(?<!\p{L})(yok|var|pil|kart|tek|ve|kablo|metal kasa)(?!\p{L})/iu.test(e)) left.push(`${k.id} ${f.label}: ${o} -> ${e}`)
          assert.ok(!seen.has(e), `${k.id} ${f.label}: ${o} ile ${seen.get(e)} aynı: ${e}`)
          seen.set(e, o)
        }
      }
    }
  }
  assert.deepEqual(left, [])
})
test('tekil ve çoğul', () => {
  lang.value = 'en'
  assert.equal(T('{n} dosya', { n: 1 }), '1 file')
  assert.equal(T('{n} dosya', { n: 3 }), '3 files')
  assert.equal(T('Bitti#stok'), 'Out of stock')
  lang.value = 'tr'
  assert.equal(T('{n} dosya', { n: 3 }), '3 dosya')
  assert.equal(T('Bitti#stok'), 'Bitti')
})
