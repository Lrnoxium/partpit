// Türkçe biçimler: para, miktar, tarih, dosya boyutu ve kullanıcının yazdığı sayıları anlama.

const nf = (min: number, max: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: min, maximumFractionDigits: max })
const f2 = nf(2, 2), f4 = nf(2, 4), f3 = nf(0, 3), f0 = nf(0, 0)

export const money = (n: number) => (n < 0 ? '−' : '') + '₺' + f2.format(Math.abs(n))
/** Birim fiyat: 1 liranın altındaki parçalarda kuruşun kesri de görünür (₺0,0825). */
export const unitMoney = (n: number) => '₺' + (Math.abs(n) < 1 ? f4 : f2).format(n)
export const qty = (n: number) => f3.format(n)
export const count = (n: number) => f0.format(n)
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + f3.format(Math.abs(n))

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
const MONTHS_LONG = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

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
  return `${d} ${MONTHS[m! - 1]} ${y}`
}
export const time = (s: string) => s.slice(11, 16)

/** Bugün ve dün için kelime, gerisi için tarih. */
export function day(s: string, today = isoDay()) {
  const k = s.slice(0, 10)
  if (k === today) return 'Bugün'
  if (k === addDays(today, -1)) return 'Dün'
  return date(k)
}
export function dayLong(s: string, today = isoDay()) {
  const k = s.slice(0, 10)
  const [y, m, d] = k.split('-').map(Number)
  const w = DAYS[new Date(y!, m! - 1, d).getDay()]
  const full = `${d} ${MONTHS_LONG[m! - 1]} ${y}, ${w}`
  if (k === today) return `Bugün, ${d} ${MONTHS_LONG[m! - 1]}`
  if (k === addDays(today, -1)) return `Dün, ${d} ${MONTHS_LONG[m! - 1]}`
  return full
}

/** Eşitleme saati: bugünse yalnızca saat, değilse günüyle. */
export function when(ms: number, today = isoDay()) {
  const d = new Date(ms), t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, k = isoDay(d)
  return k === today ? t : k === addDays(today, -1) ? `dün ${t}` : `${date(k)} ${t}`
}

export function size(n: number) {
  if (n < 1024) return `${n} B`
  const u = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  do { n /= 1024; i++ } while (n >= 1024 && i < u.length - 1)
  return nf(0, n < 10 ? 1 : 0).format(n) + ' ' + u[i]
}

/**
 * Yazılan sayıyı okur. "12,50" ve "12.50" aynı şeydir; "1.234" binliktir, "0.125" ondalıktır.
 * Anlaşılmayan metinde null, boş metinde undefined döner.
 */
export function parseNum(text: string): number | null | undefined {
  let s = text.replace(/[₺\s\u00a0]|TL$/gi, '')
  if (s === '') return undefined
  if (!/^[+-]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.')
  if (comma >= 0 && dot >= 0) {
    // İkisi de varsa sondaki ondalık ayracıdır.
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
    if (/,/.test(s) || (s.match(/\./g) || []).length > 1) return null
  } else if (comma >= 0) {
    if ((s.match(/,/g) || []).length > 1) return null
    s = s.replace(',', '.')
  } else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '')
  } else if ((s.match(/\./g) || []).length > 1) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Giriş kutusuna konacak düz sayı: 1234.5 -> "1234,5" */
export function plain(n: number, max = 6) {
  return String(Number(n.toFixed(max))).replace('.', ',')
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

export const byName = (a: string, b: string) => a.localeCompare(b, 'tr', { numeric: true, sensitivity: 'base' })
