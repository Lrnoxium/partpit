// Arayüz dili. Kaynak dil Türkçedir: metnin kendisi anahtardır, karşılığı dil/en.json dosyasındadır.
// Kayıtlarda duran hazır metinler (birim, kategori, tür ve özellik adları) hep Türkçe saklanır, gösterilirken çevrilir;
// böylece dili değiştirmek ya da iki cihazı farklı dilde kullanmak kayıtları bozmaz.
import { signal } from '@preact/signals'
import { h } from 'preact'
import type { ComponentChildren } from 'preact'
import en from '../../dil/en.json' with { type: 'json' }

export type Lang = 'tr' | 'en'
export const LANGS: { value: Lang; label: string }[] = [{ value: 'tr', label: 'Türkçe' }, { value: 'en', label: 'English' }]
type Dict = Record<string, string>
const EN = en as unknown as { ui: Dict; units: Dict; categories: Dict; folders: Dict; notes: Dict; words: Dict; counts: Dict; kinds: Record<string, string[]> }

export const deviceLang = (): Lang => (/^tr\b/i.test(globalThis.navigator?.language ?? 'tr') ? 'tr' : 'en')
export const lang = signal<Lang>(deviceLang())
const on = () => lang.value === 'en'

type Params = Record<string, string | number>
/** Çeviride "1 file||{n} files" iki biçimdir: ilki n = 1 içindir. */
function pick(key: string, n: unknown): string {
  // "Bitti#stok": aynı Türkçe metin başka yerde başka anlamdaysa diyezden sonrası onu ayırır, ekranda görünmez.
  if (!on()) return key.replace(/#\p{L}+$/u, '')
  const [one, many] = (EN.ui[key] ?? key).split('||')
  return many !== undefined && String(n) !== '1' ? many : one!
}
const fill = (s: string, p: Params) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m))

/** Metni seçili dilde verir: T('{n} dosya', { n: 3 }) */
export const T = (key: string, p: Params = {}) => fill(pick(key, p.n), p)

/** Çevrilecek metni işaretler; dosya yüklenirken değil, gösterilirken T ile çevrilen sabitler için. */
export const K = (key: string) => key

/** İçinde kalın yazı ya da bağlantı olan metin: Tx('<b>{ad}</b> silinecek.', { ad }) */
export function Tx(key: string, p: Record<string, ComponentChildren> = {}): ComponentChildren {
  const parts = (s: string): ComponentChildren[] => s.split(/(<b>.*?<\/b>|\{\w+\})/).filter(Boolean).map(x => {
    if (x.startsWith('<b>')) return h('b', null, parts(x.slice(3, -4)))
    const k = /^\{(\w+)\}$/.exec(x)?.[1]
    return k && k in p ? p[k] : x
  })
  return parts(pick(key, p.n))
}

// ------------------------------------------------------------------ kayıtlarda duran hazır metinler

const named = (d: Dict) => (s: string) => (on() ? d[s] ?? s : s)
export const unitName = named(EN.units)
/** Formda "pcs" yazan birimi kayıttaki hâline ("adet") çevirir. */
export const unitKey = (s: string) => (on() ? Object.keys(EN.units).find(k => EN.units[k] === s.trim()) ?? s : s)
export const groupName = named(EN.categories)
export const folderName = named(EN.folders)
/** Uygulamanın kendi yazdığı hareket notu ("İlk kayıt"); kullanıcının notuna dokunmaz. */
export const noteText = named(EN.notes)
/** Hazır kategorinin dil ne olursa olsun İngilizcesi; aramada kullanılır. */
export const enGroup = (s: string) => EN.categories[s]

export const enKind = (id: string) => EN.kinds[id]
const COMMA = /(?<![\d,])(\d+),(\d+)(?![\d,])/g
/** Katalogdaki özellik değerinin İngilizcesi: "4S (14,8 V)" -> "4S (14.8 V)", "Kırmızı" -> "Red" */
export function enSpec(v: string, label = ''): string {
  const own = EN.words[`${label}: ${v}`] ?? EN.words[v]
  if (own !== undefined) return own
  const par = /^(.+?) \((.+)\)$/.exec(v)
  if (par) return `${enSpec(par[1]!, label)} (${enSpec(par[2]!)})`
  const num = /^([\d.,/]+) (\D+)$/.exec(v)
  if (num && EN.counts[num[2]!] !== undefined) return num[1]!.replace(COMMA, '$1.$2') + EN.counts[num[2]!]
  return v.replace(/^%(\d+(?:,\d+)?)$/, '$1%').replace(COMMA, '$1.$2')
}
export const specLabel = (l: string) => (on() ? EN.words[l] ?? l : l)
export const specValue = (v: string, label = '') => (on() ? enSpec(v, label) : v)
