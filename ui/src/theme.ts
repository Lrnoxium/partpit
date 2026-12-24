// Görünüm: dil, para birimi, açık/koyu tema ve ana renk. Pencere çerçevesi de aynı renge geçer.
import { effect } from '@preact/signals'
import { put } from './api.ts'
import { deviceLang, K, lang } from './dil.ts'
import type { Lang } from './dil.ts'
import { currency, deviceCurrency } from './fmt.ts'
import { native } from './native.ts'
import { syncBars } from './bars.ts'
import { items, onPhone, projects, saveSettings, settings, state } from './store.ts'

export type Theme = 'system' | 'light' | 'dark'
export const ACCENTS: { id: string; label: string; swatch: string }[] = [
  { id: 'mavi', label: K('Mavi'), swatch: '#2156c9' },
  { id: 'turkuaz', label: K('Turkuaz'), swatch: '#00757c' },
  { id: 'yesil', label: K('Yeşil'), swatch: '#1b7443' },
  { id: 'mor', label: K('Mor'), swatch: '#6a3fc4' },
  { id: 'bordo', label: K('Bordo'), swatch: '#a32349' },
  { id: 'antrasit', label: K('Antrasit'), swatch: '#3d4a60' },
]

const prefersDark = matchMedia('(prefers-color-scheme: dark)')
const systemDark = () => (native ? native.koyu() : prefersDark.matches)
let sent = ''

/** Seçilmemişse telefonda telefonun temasına uyar, bilgisayarda açık temadır. */
export const themeOf = () => (settings.value.theme || (onPhone.value ? 'system' : 'light')) as Theme

function apply() {
  if (!state.value) return
  const theme = themeOf(), dark = theme === 'dark' || (theme === 'system' && systemDark())
  const root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.accent = settings.value.accent || 'mavi'
  if (native) { syncBars(); return }
  const css = getComputedStyle(root)
  const frame = JSON.stringify({ dark, caption: css.getPropertyValue('--nav').trim(), back: css.getPropertyValue('--canvas').trim() })
  if (frame !== sent) {
    sent = frame
    put('/frame', JSON.parse(frame)).catch(() => {})
  }
}

function applyLocale() {
  const s = settings.value
  if (s.lang) lang.value = s.lang === 'en' ? 'en' : 'tr'
  currency.value = s.currency || '₺'
  document.documentElement.lang = lang.value
  native?.dil?.(lang.value)
}

/** İlk açılışta dil ve para birimi cihaza göre seçilir. Dil seçeneğinden önce kullanılmaya başlanmış kayıtlar Türkçe kalır. */
export async function firstLocale() {
  if (settings.value.lang) return
  const used = items.value.length > 0 || projects.value.length > 0 || ['theme', 'accent', 'sort', 'itemView'].some(k => k in settings.value)
  const l: Lang = used ? 'tr' : deviceLang(), c = deviceCurrency()
  await saveSettings({ lang: l, ...(used || c === '₺' ? {} : { currency: c }) })
}

export function startTheme() {
  effect(applyLocale)
  effect(apply)
  prefersDark.addEventListener('change', apply)
  addEventListener('resize', syncBars)
  ;(window as unknown as { temaDegisti: () => void }).temaDegisti = apply // Android: sistem teması değişti
}
