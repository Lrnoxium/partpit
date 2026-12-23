// Görünüm: açık/koyu tema ve ana renk. Pencere çerçevesi de aynı renge geçer.
import { effect } from '@preact/signals'
import { put } from './api.ts'
import { native } from './native.ts'
import { syncBars } from './bars.ts'
import { onPhone, settings, state } from './store.ts'

export type Theme = 'system' | 'light' | 'dark'
export const ACCENTS: { id: string; label: string; swatch: string }[] = [
  { id: 'mavi', label: 'Mavi', swatch: '#2156c9' },
  { id: 'turkuaz', label: 'Turkuaz', swatch: '#00757c' },
  { id: 'yesil', label: 'Yeşil', swatch: '#1b7443' },
  { id: 'mor', label: 'Mor', swatch: '#6a3fc4' },
  { id: 'bordo', label: 'Bordo', swatch: '#a32349' },
  { id: 'antrasit', label: 'Antrasit', swatch: '#3d4a60' },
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

export function startTheme() {
  effect(apply)
  prefersDark.addEventListener('change', apply)
  addEventListener('resize', syncBars)
  ;(window as unknown as { temaDegisti: () => void }).temaDegisti = apply // Android: sistem teması değişti
}
