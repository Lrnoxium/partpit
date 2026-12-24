import { render } from 'preact'
import { useEffect } from 'preact/hooks'
import { K, T } from './dil.ts'
import { bootError, cart, errText, goBack, href, keepAlive, link, linkPeers, narrow, onPhone, refresh, resetTrail, route, shownItem, state, toast } from './store.ts'
import type { Page } from './store.ts'
import { firstLocale, startTheme } from './theme.ts'
import { Icon } from './icons.tsx'
import type { IconName } from './icons.tsx'
import { Btn, Dialogs, Empty, Toasts } from './ui.tsx'
import { OverviewPage } from './pages/overview.tsx'
import { ItemsPage } from './pages/items.tsx'
import { CartPage } from './pages/cart.tsx'
import { ProjectPage, ProjectsPage } from './pages/projects.tsx'
import { FilesPage } from './pages/files.tsx'
import { MovementsPage } from './pages/movements.tsx'
import { SettingsPage } from './pages/settings.tsx'
import { ItemSheet } from './parts/itemsheet.tsx'
import { receiveShared, receiveText } from './parts/shared.tsx'

const NAV: { page: Page; label: string; icon: IconName }[] = [
  { page: 'ozet', label: K('Özet'), icon: 'home' },
  { page: 'malzemeler', label: K('Malzemeler'), icon: 'packages' },
  { page: 'sepet', label: K('Sepet'), icon: 'basket' },
  { page: 'projeler', label: K('Projeler'), icon: 'project' },
  { page: 'dosyalar', label: K('Dosyalar'), icon: 'folder' },
  { page: 'hareketler', label: K('Hareketler'), icon: 'history' },
]
const SETTINGS: (typeof NAV)[number] = { page: 'ayarlar', label: K('Ayarlar'), icon: 'settings' }

function NavLink({ page, label, icon }: (typeof NAV)[number]) {
  const n = page === 'sepet' ? cart.value.length : 0
  return (
    <a href={href(page)} aria-current={route.value.page === page ? 'page' : undefined} title={T(label)}>
      <Icon name={icon} size={20} /><span>{T(label)}</span>{n > 0 && <b class="pill" aria-label={T('{n} çeşit', { n })}>{n}</b>}
    </a>
  )
}

/** Telefon düzeninde alt menü. Hareketler ve Ayarlar Özet'in başlığındadır. */
function Tabs() {
  const at = route.value.page === 'hareketler' || route.value.page === 'ayarlar' ? 'ozet' : route.value.page
  return (
    <nav class="tabs" aria-label={T('Ana menü')}>
      {NAV.slice(0, 5).map(({ page, label, icon }) => {
        const n = page === 'sepet' ? cart.value.length : 0
        return <a key={page} href={href(page)} aria-current={at === page ? 'page' : undefined} onClick={resetTrail}><i><Icon name={icon} size={23} />{n > 0 && <b class="pill" aria-label={T('{n} çeşit', { n })}>{n}</b>}</i><span>{T(label)}</span></a>
      })}
    </nav>
  )
}

/** Bilgisayarda kenar menüsünün altında bağlı telefonun durumu. */
function LinkNote() {
  if (!linkPeers.value.length) return null
  const on = linkPeers.value.some(p => p.online), text = link.value?.busy ? T('Eşitleniyor') : on ? T('Telefon bağlı') : T('Telefon uzakta')
  return <a href={href('ayarlar')} class={`linked${on ? '' : ' off'}`} title={text}><Icon name={link.value?.busy ? 'sync' : 'phone'} size={20} /><span>{text}</span></a>
}

function App() {
  const { page, id } = route.value
  useEffect(() => { document.querySelector('main')?.scrollTo(0, 0) }, [page, id])
  if (bootError.value) return <main class="lone"><Empty icon="alert" title={T('Kayıtlar okunamadı')} text={bootError.value}><Btn kind="primary" onClick={boot}>{T('Yeniden dene')}</Btn></Empty></main>
  if (!state.value) return null
  const item = shownItem.value
  return (
    <div class="shell">
      {!narrow.value && <aside class="nav">
        <a class="brand" href={href('ozet')}><img src="/icon.svg" width="34" height="34" alt="" /><span>Partpit</span></a>
        <nav aria-label={T('Ana menü')}>{NAV.map(n => <NavLink key={n.page} {...n} />)}</nav>
        <nav class="nav-foot" aria-label={T('Uygulama')}>{!onPhone.value && <LinkNote />}<NavLink {...SETTINGS} /></nav>
      </aside>}
      <main id="main" tabIndex={-1} class={`p-${page}`}>
        <div class="page">
          {page === 'ozet' && <OverviewPage />}
          {page === 'malzemeler' && <ItemsPage />}
          {page === 'sepet' && <CartPage />}
          {page === 'projeler' && (id ? <ProjectPage /> : <ProjectsPage />)}
          {page === 'dosyalar' && <FilesPage />}
          {page === 'hareketler' && <MovementsPage />}
          {page === 'ayarlar' && <SettingsPage />}
        </div>
      </main>
      {narrow.value && <Tabs />}
      {item && !item.deleted && <ItemSheet key={item.id} item={item} />}
      <Dialogs />
      <Toasts />
    </div>
  )
}

async function boot() {
  try {
    await refresh()
    bootError.value = ''
    await firstLocale()
  } catch (e) { bootError.value = errText(e) }
}

// Pencere dışına bırakılan dosya sayfayı değiştirmesin.
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', e => e.preventDefault())
// Sağ tık menüsü yalnızca yazı alanlarında ve seçili metinde anlamlı.
addEventListener('contextmenu', e => {
  const t = e.target as HTMLElement
  if (!t.closest('input,textarea,pre') && !getSelection()?.toString()) e.preventDefault()
})
addEventListener('keydown', e => {
  const typing = (e.target as HTMLElement).closest?.('input,textarea,select,dialog')
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') || (e.key === '/' && !typing)) {
    const s = document.querySelector<HTMLInputElement>('dialog[open]') ? null : document.querySelector<HTMLInputElement>('[data-search]')
    if (s) { e.preventDefault(); s.focus(); s.select() }
  }
})
// Dosyalar Windows'ta düzenlenmiş olabilir: pencereye dönünce listeyi tazele.
let last = Date.now()
addEventListener('focus', () => { if (state.value && Date.now() - last > 5000) { last = Date.now(); refresh().catch(() => {}) } })

// Klavye açılınca alt menü yer kaplamasın.
let wide = innerWidth, tall = innerHeight
addEventListener('resize', () => {
  if (innerWidth !== wide) { wide = innerWidth; tall = innerHeight }
  tall = Math.max(tall, innerHeight)
  document.documentElement.toggleAttribute('data-klavye', tall - innerHeight > 140)
})

/** Telefonun geri tuşu: önce açık menü, sonra pencere, sonra önceki sayfa. Yapacak bir şey yoksa false döner. */
function back() {
  const menu = document.querySelector<HTMLElement>('.menu:popover-open')
  if (menu) { menu.hidePopover(); return true }
  const open = document.querySelectorAll('dialog[open]'), top = open[open.length - 1]
  if (top) { top.dispatchEvent(new Event('cancel', { cancelable: true })); return true }
  return goBack()
}
// Android kabuğunun (android/) çağırdığı işlevler.
Object.assign(window, { geri: back, bildir: (text: string, error: boolean) => toast(text, { tone: error ? 'error' : 'ok' }), paylasilan: receiveShared, paylasilanMetin: receiveText })

startTheme()
boot().then(keepAlive)
render(<App />, document.getElementById('app')!)

