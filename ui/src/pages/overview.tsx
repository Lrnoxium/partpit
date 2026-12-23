import { useMemo } from 'preact/hooks'
import type { Item } from '../api.ts'
import { count, date, money, qty as fq } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { catById, categories, costOf, files, go, href, items, lowItems, narrow, onPhone, projects, recent, usesByProject } from '../store.ts'
import { Btn, CatMark, Empty, ItemLink, Tile } from '../ui.tsx'
import { itemDialog } from '../parts/itemform.tsx'
import { LinkLine } from '../parts/link.tsx'
import { MovementList } from '../parts/movements.tsx'
import { stockDialog } from '../parts/stockform.tsx'
import { projectDialog } from './projects.tsx'

const TOP = 8

export function OverviewPage() {
  const list = items.value
  const value = list.reduce((t, i) => t + i.qty * i.unitPrice, 0)
  const pieces = list.filter(i => i.unit === 'adet').reduce((t, i) => t + i.qty, 0)
  const low = useMemo(() => {
    const ids = new Set(lowItems.value.map(i => i.id))
    return [...list.filter(i => i.qty <= 0 && !ids.has(i.id)), ...lowItems.value].sort((a, b) => a.qty / (a.minQty || 1) - b.qty / (b.minQty || 1))
  }, [list, lowItems.value])
  const open = projects.value.filter(p => p.status === 'active')

  const bars = useMemo(() => {
    const m = new Map<number | null, { value: number; n: number }>()
    for (const i of list) { const k = i.categoryId; const o = m.get(k) ?? { value: 0, n: 0 }; o.value += i.qty * i.unitPrice; o.n++; m.set(k, o) }
    return [...m].map(([id, o]) => ({ id, name: id ? catById.value.get(id)?.name ?? '' : 'Kategorisiz', c: id ? catById.value.get(id) : undefined, ...o })).filter(b => b.value > 0).sort((a, b) => b.value - a.value)
  }, [list, categories.value])
  const shownBars = bars.slice(0, TOP), rest = bars.slice(TOP)
  const max = bars[0]?.value ?? 1

  const corner = <><Btn kind="quiet" icon="history" label="Hareketler" onClick={() => go('hareketler')} /><Btn kind="quiet" icon="settings" label="Ayarlar" onClick={() => go('ayarlar')} /></>
  if (!list.length && !projects.value.length && !files.value.length) return <>{narrow.value && <header class="page-head"><h1>Partpit</h1><span class="grow" />{corner}</header>}<Welcome /></>

  return (
    <>
      {narrow.value ? <>
        <header class="page-head"><h1>Partpit</h1><span class="grow" />{corner}</header>
        <LinkLine />
      </> : <header class="page-head"><h1>Özet</h1><span class="grow" /><Btn icon="plus" onClick={() => projectDialog()}>Proje aç</Btn><Btn kind="primary" icon="plus" onClick={() => itemDialog()}>Malzeme ekle</Btn></header>}

      <dl class="strip hero-strip">
        <div class="hero"><dt>Stok değeri</dt><dd>{money(value)}</dd></div>
        <a href={href('malzemeler')}><dt>Malzeme çeşidi</dt><dd>{count(list.length)}</dd></a>
        <div><dt>Toplam parça</dt><dd>{fq(pieces)}</dd></div>
        <a href={href('malzemeler', null, { kategori: 'azalan' })} class={low.length ? 'alarm' : ''}><dt>{low.length > 0 && <Icon name="alert" size={15} />}Azalan</dt><dd>{count(low.length)}</dd></a>
        <a href={href('projeler')}><dt>Devam eden proje</dt><dd>{count(open.length)}</dd></a>
      </dl>
      {narrow.value && <div class="pair"><Btn kind="primary" icon="plus" onClick={() => itemDialog()}>Malzeme ekle</Btn><Btn icon="plus" onClick={() => projectDialog()}>Proje aç</Btn></div>}

      <div class="cols">
        <div>
        <section class="block s-value">
          <header class="sub"><h2>Kategorilere göre stok değeri</h2></header>
          {bars.length === 0 ? <p class="hint pad">Malzemelere alış fiyatı yazdıkça burada dağılım görünür.</p> : (
            <ul class="bars">
              {shownBars.map(b => (
                <li key={b.id ?? 0}>
                  <a href={href('malzemeler', null, { kategori: b.id ? String(b.id) : 'yok' })} title={`${b.name}: ${money(b.value)}, ${b.n} çeşit, stok değerinin %${Math.round((b.value / value) * 100)} kadarı`}>
                    <CatMark c={b.c} size={26} />
                    <span class="bar-name clip">{b.name}</span>
                    <span class="bar"><i style={{ width: `${Math.max(0.6, (b.value / max) * 100)}%` }} /></span>
                    <span class="bar-value">{money(b.value)}</span>
                  </a>
                </li>
              ))}
              {rest.length > 0 && <li class="bars-rest">Diğer {rest.length} kategori: {money(rest.reduce((t, b) => t + b.value, 0))}</li>}
            </ul>
          )}
        </section>

        <section class="block s-open">
          <header class="sub"><h2>Devam eden projeler</h2>{projects.value.length > open.slice(0, 4).length && <a href={href('projeler')}>Tüm projeler</a>}</header>
          {open.length === 0 ? <p class="hint pad">Devam eden proje yok. <button type="button" class="link" onClick={() => projectDialog()}>Proje aç</button></p> : (
            <ul class="open-projects">{open.slice(0, 4).map(p => {
              const u = usesByProject.value.get(p.id)
              return <li key={p.id}><a href={href('projeler', p.id)}><span class="two-line"><b class="clip">{p.name}</b><small class="clip">{u ? `${u.length} çeşit malzeme` : 'Malzeme harcanmadı'}, başlangıç {date(p.startedOn)}</small></span><b>{money(costOf(u))}</b></a></li>
            })}</ul>
          )}
        </section>
        </div>

        <div>
        <section class="block s-low">
          <header class="sub"><h2>Azalan malzemeler</h2>{low.length > 5 && <a href={href('malzemeler', null, { kategori: 'azalan' })}>Tümü ({low.length})</a>}</header>
          {low.length === 0 ? <p class="hint pad">Kritik stoğun altına inen malzeme yok.</p> : <ul class="low">{low.slice(0, 5).map(i => <Low key={i.id} i={i} />)}</ul>}
        </section>

        <section class="block s-log">
          <header class="sub"><h2>Son hareketler</h2><a href={href('hareketler')}>Tümü</a></header>
          {recent.value.length === 0 ? <p class="hint pad">Henüz stok hareketi yok.</p> : <MovementList list={recent.value.slice(0, 6)} showItem />}
        </section>
        </div>
      </div>
    </>
  )
}

function Low({ i }: { i: Item }) {
  return (
    <li>
      <Tile item={i} w={48} h={52} scale={1.1} />
      <span class="two-line"><ItemLink class="clip strong" id={i.id} /><small class="clip">{i.minQty ? `Kritik stok ${fq(i.minQty)} ${i.unit}` : 'Stokta kalmadı'}</small></span>
      <span class={`left ${i.qty <= 0 ? 'out' : 'low'}`}><b>{fq(i.qty)}</b> {i.unit}</span>
      {narrow.value ? <Btn kind="quiet" icon="plus" label={`${i.name} için stok ekle`} onClick={() => stockDialog(i)} /> : <Btn small kind="quiet" icon="plus" onClick={() => stockDialog(i)}>Stok ekle</Btn>}
    </li>
  )
}

/** İlk açılış: üç adımda ne yapılacağı. */
function Welcome() {
  return (
    <Empty icon="packages" title="Atölyeni kaydetmeye başla" text={onPhone.value ? 'Elindeki malzemeleri, projelerini ve dosyalarını tek yerde tut. Kayıtların bilgisayardaysa bağla, hepsi buraya gelsin.' : 'Elindeki malzemeleri, projelerini ve dosyalarını tek yerde tut. Her şey bu bilgisayarda kalır.'}>
      <ol class="steps">
        <li><b>Malzemelerini kaydet</b><span>Adını, adedini, alış fiyatını ve yerini yaz.</span></li>
        <li><b>Projede harca</b><span>Kullanacaklarını sepete topla, “Harca” de. Stoktan kendisi düşer.</span></li>
        <li><b>Dosyalarını ekle</b><span>Şema, kod ve modelleri projenin yanında sakla.</span></li>
      </ol>
      <Btn kind="primary" icon="plus" onClick={() => itemDialog()}>İlk malzemeni ekle</Btn>
      {onPhone.value ? <Btn icon="screen" onClick={() => go('ayarlar')}>Bilgisayara bağla</Btn> : <Btn icon="plus" onClick={() => projectDialog()}>Proje aç</Btn>}
    </Empty>
  )
}

