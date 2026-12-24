import { batch, computed, effect, signal } from '@preact/signals'
import { ApiError, del, get, post, put, send } from './api.ts'
import type { CartLine, Category, ID, Item, LinkStatus, SpendResult, State, Status, StoredFile, Use } from './api.ts'
import { groupOf, guess, KINDS, short } from './catalog.ts'
import type { Kind } from './catalog.ts'
import { enGroup, enKind, enSpec, groupName, K, specValue, T } from './dil.ts'
import { byName, fold } from './fmt.ts'
import { native } from './native.ts'
import { makeThumb, shrinkPhoto } from './image.ts'
import type { Photo } from './photos.ts'

// ------------------------------------------------------------------ durum

export const state = signal<State | null>(null)
export const bootError = signal('')

const EMPTY: State = { items: [], categories: [], projects: [], uses: [], cart: [], folders: [], files: [], recent: [], settings: {}, info: { version: '', dataDir: '', lastBackup: '', platform: 'windows' } }
const s = () => state.value ?? EMPTY

export const allItems = computed(() => new Map(s().items.map(i => [i.id, i])))
export const items = computed(() => s().items.filter(i => !i.deleted))
export const categories = computed(() => s().categories)
export const catById = computed(() => new Map(s().categories.map(c => [c.id, c])))
export const projects = computed(() => s().projects)
export const projectById = computed(() => new Map(s().projects.map(p => [p.id, p])))
export const folders = computed(() => s().folders)
export const files = computed(() => s().files.filter(f => f.kind === 'file'))
export const recent = computed(() => s().recent)
export const settings = computed(() => s().settings)
export const info = computed(() => s().info)
export const onPhone = computed(() => s().info.platform === 'android')
export const cart = signal<CartLine[]>([])
export const cartQty = computed(() => new Map(cart.value.map(l => [l.itemId, l.qty])))
export const cartCost = computed(() => cart.value.reduce((t, l) => t + l.qty * (allItems.value.get(l.itemId)?.unitPrice ?? 0), 0))

export const usesByProject = computed(() => group(s().uses, u => u.projectId))
export const usesByItem = computed(() => group(s().uses, u => u.itemId))
export const filesByProject = computed(() => group(files.value.filter(f => f.projectId), f => f.projectId!))
export const filesByItem = computed(() => group(files.value.filter(f => f.itemId), f => f.itemId!))
export const lowItems = computed(() => items.value.filter(isLow).sort((a, b) => a.qty / (a.minQty || 1) - b.qty / (b.minQty || 1)))

function group<T>(list: T[], key: (t: T) => ID) {
  const m = new Map<ID, T[]>()
  for (const t of list) m.set(key(t), [...(m.get(key(t)) ?? []), t])
  return m
}

export const isLow = (i: Item) => (i.minQty > 0 ? i.qty <= i.minQty : false)
/** Kullanıcı adını değiştirmediyse hazır kategorinin seçili dildeki adı. */
export const catName = (c: Category | undefined) => (!c ? '' : c.name === c.base ? groupName(c.name) : c.name)
export const catOf = (i: Item): Category | undefined => (i.categoryId ? catById.value.get(i.categoryId) : undefined)
const kinds = new WeakMap<Item, { base: string; kind: Kind | undefined }>()
/** Seçilmiş tür; seçilmemişse addan (olmazsa parça numarasından) anlaşılan tür. */
export function kindOf(i: Item): Kind | undefined {
  const base = catOf(i)?.base ?? '', old = kinds.get(i)
  if (old?.base === base) return old.kind
  const kind = KINDS.get(i.type) ?? guess(i.name, base) ?? guess(i.partNo, base)
  kinds.set(i, { base, kind })
  return kind
}
/** Kendi fotoğrafı olmayan malzemede gösterilecek genel fotoğraf. */
export const photoOf = (i: Item): Photo | undefined => kindOf(i)?.photo ?? groupOf(catOf(i)?.base)?.photo
/** Adında geçmeyen özellikler: liste satırında ek bilgi olarak görünür. */
export const extraSpecs = (i: Item) => i.specs.filter(([, v]) => ![short(v), short(enSpec(v))].some(x => fold(i.name).includes(fold(x)))).map(([l, v]) => short(specValue(v, l))).filter(Boolean)
/** Aramada iki dilde de bakılan sözcükler: kategori, tür ve özellikler. */
export function searchWords(i: Item) {
  const c = catOf(i), k = kindOf(i)
  return [c?.name, c && enGroup(c.name), k?.label, k && enKind(k.id)?.[0], ...i.specs.flatMap(([l, v]) => [v, enSpec(v, l)])]
}
export const costOf = (uses: Use[] | undefined) => (uses ?? []).reduce((t, u) => t + u.cost, 0)
export const STATUS: Record<Status, string> = { active: K('Devam ediyor'), planned: K('Planlanıyor'), paused: K('Beklemede'), done: K('Bitti') }
export const STATUS_ORDER: Status[] = ['active', 'planned', 'paused', 'done']

/** Önceden yazılmış değerler: form önerileri için. */
export const known = (key: 'location' | 'supplier' | 'unit') =>
  [...new Set(items.value.map(i => i[key]).filter(Boolean))].sort((a, b) => byName(a, b))

let seq = 0
export async function refresh() {
  const n = ++seq
  const next = await get<State>('/state')
  if (n !== seq) return // daha yeni bir istek yolda
  batch(() => {
    state.value = next
    if (!cartBusy) cart.value = next.cart
  })
}

// ------------------------------------------------------------------ gezinme

export type Page = 'ozet' | 'malzemeler' | 'sepet' | 'projeler' | 'dosyalar' | 'hareketler' | 'ayarlar'
export interface Route { page: Page; id: ID | null; query: URLSearchParams }
const PAGES: Page[] = ['ozet', 'malzemeler', 'sepet', 'projeler', 'dosyalar', 'hareketler', 'ayarlar']

function parse(): Route {
  const [path = '', q = ''] = location.hash.replace(/^#\/?/, '').split('?')
  const [page, id] = path.split('/')
  return { page: PAGES.includes(page as Page) ? (page as Page) : 'ozet', id: Number(id) || null, query: new URLSearchParams(q) }
}
export const route = signal<Route>(parse())
addEventListener('hashchange', () => { route.value = parse() })
export const href = (page: Page, id?: ID | null, query?: Record<string, string>) =>
  `#/${page}${id ? '/' + id : ''}${query && Object.keys(query).length ? '?' + new URLSearchParams(query) : ''}`
export const go = (page: Page, id?: ID | null, query?: Record<string, string>) => { location.hash = href(page, id, query) }

/** Malzeme ayrıntısı bulunulan sayfanın üstünde açılır (?m=12); kapanınca aynı yere dönülür. */
function withItem(id: ID | null) {
  const { page, id: pid, query } = route.value
  const q = new URLSearchParams(query)
  if (id) q.set('m', String(id)); else q.delete('m')
  return href(page, pid, Object.fromEntries(q))
}
export const itemHref = (id: ID) => withItem(id)
export const openItem = (id: ID) => { location.hash = withItem(id) }
export const closeItem = () => { location.hash = withItem(null) }
export const shownItem = computed(() => allItems.value.get(Number(route.value.query.get('m'))))

/** Telefonun geri tuşu için gezilen sayfalar. Özet başlangıçtır: orada geri tuşu uygulamadan çıkar. */
let trail: string[] = []
effect(() => {
  const { page, id, query } = route.value
  const q = new URLSearchParams(query)
  q.delete('m')
  const at = href(page, id, Object.fromEntries(q)), n = trail.length
  if (page === 'ozet') trail = [at]
  else if (at === trail[n - 2]) trail = trail.slice(0, -1)
  else if (at !== trail[n - 1]) trail = [...trail.slice(-20), at]
})
/** Alt menüden geçiş yeni bir başlangıçtır; geri tuşu eski sayfalarda dolaştırmaz. */
export const resetTrail = () => { trail = [href('ozet')] }
export function goBack() {
  if (trail.length > 1) location.hash = trail[trail.length - 2]!
  else if (route.value.page !== 'ozet') go('ozet')
  else return false
  return true
}

// ------------------------------------------------------------------ bildirimler

export interface Toast { id: number; text: string; tone: 'ok' | 'error'; action?: { label: string; run: () => void } }
export const toasts = signal<Toast[]>([])
let toastId = 0
export function toast(text: string, opt: Partial<Pick<Toast, 'tone' | 'action'>> = {}) {
  const t: Toast = { id: ++toastId, text, tone: 'ok', ...opt }
  // Telefonda tek bildirim yeter; okunmamış hata varsa o da kalır.
  toasts.value = [...(narrow.value ? toasts.value.filter(x => x.tone === 'error').slice(-1) : toasts.value.slice(-2)), t]
  setTimeout(() => dismiss(t.id), t.tone === 'error' ? 9000 : t.action ? 12000 : 4500)
}
export const dismiss = (id: number) => { toasts.value = toasts.value.filter(t => t.id !== id) }
export const errText = (e: unknown) => (e instanceof ApiError ? e.message : T('Beklenmeyen bir hata oldu: {message}', { message: (e as Error)?.message ?? e }))

/** İşlemi yapar, listeleri tazeler, hata olursa bildirir. Başarılıysa sonucu döner. */
export async function act<T>(fn: () => Promise<T>, ok?: string | ((r: T) => void)): Promise<T | undefined> {
  try {
    const r = await fn()
    await refresh()
    if (typeof ok === 'string') toast(ok)
    else ok?.(r)
    return r ?? (true as T)
  } catch (e) {
    toast(errText(e), { tone: 'error' })
    refresh().catch(() => {})
    return undefined
  }
}

// ------------------------------------------------------------------ sepet

let cartBusy = 0
let cartQueue: Promise<unknown> = Promise.resolve()

/** Sepet miktarı ekranda hemen değişir, arkadan sırayla kaydedilir. */
export function setCart(item: Item, n: number) {
  n = Math.round(Math.min(Math.max(n, 0), item.qty) * 1000) / 1000
  const old = cart.value.find(l => l.itemId === item.id)
  if ((old?.qty ?? 0) === n) return
  cart.value = n === 0 ? cart.value.filter(l => l.itemId !== item.id)
    : old ? cart.value.map(l => (l.itemId === item.id ? { ...l, qty: n } : l)) : [...cart.value, { itemId: item.id, qty: n }]
  cartBusy++
  cartQueue = cartQueue
    .then(() => put(`/cart/${item.id}`, { qty: n }))
    .catch(e => toast(errText(e), { tone: 'error' }))
    .finally(() => { if (--cartBusy === 0) refresh().catch(() => {}) })
}
export async function clearCart() {
  const before = cart.value
  await cartQueue
  await act(() => del('/cart'), () => toast(T('Sepet boşaltıldı.'), {
    action: { label: T('Geri al'), run: () => { for (const l of before) { const i = allItems.value.get(l.itemId); if (i) setCart(i, l.qty) } } },
  }))
}

export async function spend(target: { projectId?: ID; newProject?: string }, note: string) {
  await cartQueue
  return act(() => post<SpendResult>('/spend', { ...target, note }), r => {
    go('projeler', r.projectId)
    toast(T('{n} çeşit malzeme “{project}” projesinde harcandı.', { n: r.lines, project: r.project }), {
      action: { label: T('Geri al'), run: () => act(() => post(`/spend/${r.batch}/undo`), () => { go('sepet'); toast(T('Harcama geri alındı, malzemeler sepette.')) }) },
    })
    saveSettings({ cartProject: '' })
  })
}

export const cartProject = computed(() => projectById.value.get(Number(settings.value.cartProject)))

// ------------------------------------------------------------------ malzeme işlemleri

export async function removeItem(i: Item) {
  await act(() => del(`/items/${i.id}`), () => toast(T('{name} silindi.', { name: i.name }), {
    action: { label: T('Geri al'), run: () => act(() => post(`/items/${i.id}/restore`), T('{name} geri geldi.', { name: i.name })) },
  }))
}

export async function savePhoto(itemId: ID, blob: Blob) {
  const photo = await shrinkPhoto(blob)
  await send(`/items/${itemId}/photo`, photo.full, photo.name, {}, photo.thumb)
}

// ------------------------------------------------------------------ dosyalar

export interface Upload { id: number; name: string; ratio: number; error?: string }
export const uploads = signal<Upload[]>([])
let uploadId = 0

export async function upload(list: File[], meta: { folderId?: ID | null; projectId?: ID | null; itemId?: ID | null }) {
  if (!list.length) return
  const rows = list.map(f => ({ id: ++uploadId, name: f.name, ratio: 0 }) as Upload)
  uploads.value = [...uploads.value.filter(u => !u.error), ...rows]
  const patch = (id: number, p: Partial<Upload>) => { uploads.value = uploads.value.map(u => (u.id === id ? { ...u, ...p } : u)) }
  let done = 0
  for (const [n, f] of list.entries()) {
    const row = rows[n]!
    try {
      const thumb = f.type.startsWith('image/') ? await makeThumb(f) : null
      await send('/files', f, f.name, meta, thumb, r => patch(row.id, { ratio: r }))
      uploads.value = uploads.value.filter(u => u.id !== row.id)
      done++
    } catch (e) {
      patch(row.id, { error: errText(e) })
    }
  }
  await refresh().catch(() => {})
  if (done) toast(list.length === 1 ? T('{name} kaydedildi.', { name: list[0]!.name }) : T('{n} dosya kaydedildi.', { n: done }))
}

export async function openFile(f: StoredFile) {
  if (native) { native.dosyaAc(f.id, f.name, f.mime); return }
  const r = await act(() => post<{ opened: string }>(`/files/${f.id}/open`))
  if (r?.opened === 'folder') toast(T('Çalıştırılabilir dosyalar buradan başlatılmaz, klasöründe gösterildi.'))
}
export const revealFile = (f: StoredFile) => act(() => post(`/files/${f.id}/reveal`))
export const shareFile = (f: StoredFile) => native?.dosyaPaylas(f.id, f.name, f.mime)
/** Sunucudaki dosyayı kaydeder: bilgisayarda indirir, telefonda nereye kaydedileceğini sorar. */
export function download(path: string, name: string, mime: string) {
  if (native) { native.indir(path, name, mime); return }
  const a = document.createElement('a')
  a.href = path
  a.download = name
  a.click()
}
export const openURL = (url: string) => (native ? native.adresAc(url) : act(() => post('/open-url', { url })))
export const wantFile = (f: StoredFile) => act(() => post(`/files/${f.id}/want`), T('Dosya bilgisayardan istendi. Bağlıysa birazdan iner.'))

// ------------------------------------------------------------------ ayarlar

export async function saveSettings(kv: Record<string, string>) {
  if (state.value) state.value = { ...state.value, settings: { ...state.value.settings, ...kv } }
  await put('/settings', kv).catch(e => toast(errText(e), { tone: 'error' }))
}

// ------------------------------------------------------------------ telefon-bilgisayar eşitlemesi

export const link = signal<LinkStatus | null>(null)
export const linkPeers = computed(() => link.value?.peers ?? [])
/** look: kullanıcı eşitleme ekranında bekliyor, uzaktaki telefon ağda yeniden aransın. */
export const refreshLink = (look = false) => get<LinkStatus>(look ? '/link?look=1' : '/link').then(l => {
  const told = (x: LinkStatus | null) => new Set(x?.peers.flatMap(p => p.clamped) ?? [])
  const old = told(link.value), short = [...told(l)].filter(n => !old.has(n))
  link.value = l
  if (short.length) toast(T('{names} iki cihazda da harcanmış, stok yetmediği için 0 oldu. Elindekini sayıp düzelt.', { names: short.join(', ') }), { tone: 'error' })
}).catch(() => {})

/** Uygulama açık kaldığı sürece açık duran bağlantı: eşitlemeyle gelen değişiklikleri haber verir. */
export function keepAlive() {
  let timer = 0, linkTimer = 0
  const es = new EventSource('/api/live')
  es.onmessage = e => {
    if (e.data === 'degisti') { clearTimeout(timer); timer = window.setTimeout(() => refresh().catch(() => {}), 120) }
    if (e.data === 'baglanti') { clearTimeout(linkTimer); linkTimer = window.setTimeout(() => refreshLink(), 60) }
  }
  // Telefon arka plandan dönünce bağlantı kopmuş olabilir: yeniden bağlanınca kaçırılan değişiklikler okunur.
  let opened = false
  es.onopen = () => { if (opened) refresh().catch(() => {}); opened = true; refreshLink() }
}

/** Dar ekran: telefon düzeni. */
const mq = matchMedia('(max-width: 680px)')
export const narrow = signal(mq.matches)
mq.addEventListener('change', () => { narrow.value = mq.matches })
