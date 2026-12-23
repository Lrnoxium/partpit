// Android'de durum ve gezinme çubukları, o an ekranın üstünde ve altında duran yüzeyin rengine geçer.
import { native } from './native.ts'

const hex = (c: string) => { const h = c.length === 4 ? [...c.slice(1)].map(x => x + x).join('') : c.slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) }
/** Açık pencerenin arkasındaki karartma (styles.css, .dialog::backdrop) ile aynı ton. */
const dim = (c: string, dark: boolean) => '#' + hex(c).map((v, i) => Math.round(v * 0.54 + (dark ? [2, 4, 8] : [18, 27, 43])[i]! * 0.46).toString(16).padStart(2, '0')).join('')

let sent = ''
export function syncBars() {
  if (!native) return
  const root = document.documentElement, css = getComputedStyle(root), v = (n: string) => css.getPropertyValue(n).trim()
  if (!v('--canvas')) return
  const dark = root.dataset.theme === 'dark', phone = innerWidth <= 680
  const open = [...document.querySelectorAll<HTMLElement>('dialog[open]')], last = open[open.length - 1]
  const covers = (d: HTMLElement) => phone && !d.classList.contains('modal')
  const base = open.some(covers) ? v('--surface') : v('--canvas')
  const top = !last ? base : covers(last) ? v('--surface') : dim(base, dark)
  const bottom = !last ? (phone ? v('--nav') : base) : phone ? (last.classList.contains('full') ? v('--sunken') : v('--surface')) : dim(base, dark)
  if (top + bottom === sent) return
  sent = top + bottom
  native.cerceve(top, bottom, !last)
}
