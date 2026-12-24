// Dile göre biçimler: para, miktar, tarih, dosya boyutu ve kullanıcının yazdığı sayıları anlama.
import { signal } from '@preact/signals'
import { lang, T } from './dil.ts'

/** Fiyatların önündeki simge. Yalnızca gösterimdir, tutarlar çevrilmez. */
export const currency = signal('₺')
export const CURRENCIES = ['₺', '$', '€', '£', '₹', '¥']
/** İlk açılışta cihazın bölgesine göre önerilen para birimi. */
export function deviceCurrency(tag = globalThis.navigator?.language ?? '') {
  if (/^tr|-TR$/i.test(tag)) return '₺'
  if (/-GB$/.test(tag)) return '£'
  if (/-IN$|^hi/.test(tag)) return '₹'
  if (/^(ja|zh)/.test(tag)) return '¥'
  return /^(de(?!-CH)|fr(?!-C[AH])|it(?!-CH)|es-ES|es$|nl|pt-PT|el|fi|et|lv|lt|sk|sl|hr|mt|ga)|-(IE|AT|BE|LU|CY)$/.test(tag) ? '€' : '$'
}

const cache = new Map<string, Intl.NumberFormat>()
function nf(min: number, max: number) {
  const tag = lang.value === 'en' ? 'en-US' : 'tr-TR', key = tag + min + max
  if (!cache.has(key)) cache.set(key, new Intl.NumberFormat(tag, { minimumFractionDigits: min, maximumFractionDigits: max }))
  return cache.get(key)!
}

export const money = (n: number) => (n < 0 ? '−' : '') + currency.value + nf(2, 2).format(Math.abs(n))
/** Birim fiyat: 1 liranın altındaki parçalarda kuruşun kesri de görünür (₺0,0825). */
export const unitMoney = (n: number) => currency.value + nf(2, Math.abs(n) < 1 ? 4 : 2).format(n)
export const qty = (n: number) => nf(0, 3).format(n)
export const count = (n: number) => nf(0, 0).format(n)
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + nf(0, 3).format(Math.abs(n))

const MONTHS_LONG = {
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}
const DAYS = {
  tr: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
}
const month = (m: number) => MONTHS_LONG[lang.value][m - 1]!

export const isoDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return isoDay(new Date(y!, m! - 1, d! + n))
}

/** "2026-12-23" ya da tam zaman damgası -> "23 Ara 2026" */
export function date(s: string) {
  if (!s) return ''
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return `${d} ${month(m!).slice(0, 3)} ${y}`
}
export const time = (s: string) => s.slice(11, 16)

/** Bugün ve dün için kelime, gerisi için tarih. */
export function day(s: string, today = isoDay()) {
  const k = s.slice(0, 10)
  if (k === today) return T('Bugün')
  if (k === addDays(today, -1)) return T('Dün')
  return date(k)
}
export function dayLong(s: string, today = isoDay()) {
  const k = s.slice(0, 10)
  const [y, m, d] = k.split('-').map(Number)
  const short = `${d} ${month(m!)}`, w = DAYS[lang.value][new Date(y!, m! - 1, d).getDay()]
  if (k === today) return `${T('Bugün')}, ${short}`
  if (k === addDays(today, -1)) return `${T('Dün')}, ${short}`
  return lang.value === 'en' ? `${w}, ${short} ${y}` : `${short} ${y}, ${w}`
}

/** Eşitleme saati: bugünse yalnızca saat, değilse günüyle. */
export function when(ms: number, today = isoDay()) {
  const d = new Date(ms), t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, k = isoDay(d)
  return k === today ? t : k === addDays(today, -1) ? T('dün {time}', { time: t }) : `${date(k)} ${t}`
}

export function size(n: number) {
  if (n < 1024) return `${n} B`
  const u = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  do { n /= 1024; i++ } while (n >= 1024 && i < u.length - 1)
  return nf(0, n < 10 ? 1 : 0).format(n) + ' ' + u[i]
}

/**
 * Yazılan sayıyı okur. "12,50" ve "12.50" iki dilde de aynı şeydir. Tek ayraç ve ardından üç hane varsa dile bakılır:
 * Türkçede "1.234" binliktir, İngilizcede "1,234". "0.125" her zaman ondalıktır.
 * Anlaşılmayan metinde null, boş metinde undefined döner.
 */
export function parseNum(text: string): number | null | undefined {
  let s = text.replace(/[₺$€£₹¥\s\u00a0]|TL$/gi, '')
  if (s === '') return undefined
  if (!/^[+-]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null
  const n1 = (c: string) => s.split(c).length - 1
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.')
  if (comma >= 0 && dot >= 0) {
    // İkisi de varsa sondaki ondalık ayracıdır.
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
    if (n1(',') || n1('.') > 1) return null
  } else {
    const group = lang.value === 'en' ? ',' : '.', used = comma >= 0 ? ',' : '.'
    if (used === group && /^[+-]?[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '')
    else if (n1(used) > 1) return null
    else s = s.replace(',', '.')
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Giriş kutusuna konacak düz sayı: 1234.5 -> "1234,5" */
export function plain(n: number, max = 6) {
  const s = String(Number(n.toFixed(max)))
  return lang.value === 'en' ? s : s.replace('.', ',')
}

const FOLD: Record<string, string> = { ı: 'i', İ: 'i', I: 'i', ş: 's', ğ: 'g', ç: 'c', ö: 'o', ü: 'u', â: 'a', î: 'i', û: 'u', µ: 'u', μ: 'u', Ω: 'ohm', ω: 'ohm' }
/** Aramada "SENSOR", "sensör" ve "Sensör" aynı sayılsın. */
export function fold(s: string) {
  return s.replace(/[ıİIΩ]/g, c => FOLD[c]!).toLocaleLowerCase('tr').normalize('NFC').replace(/[ışğçöüâîûµμω]/g, c => FOLD[c]!)
}
export function matches(query: string, ...fields: (string | undefined)[]) {
  const q = fold(query).split(/\s+/).filter(Boolean)
  if (!q.length) return true
  const hay = fold(fields.filter(Boolean).join(' \u0001 '))
  return q.every(t => hay.includes(t))
}

export const byName = (a: string, b: string) => a.localeCompare(b, lang.value, { numeric: true, sensitivity: 'base' })
