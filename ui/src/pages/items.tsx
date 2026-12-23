import { useEffect, useMemo, useState } from 'preact/hooks'
import type { Item } from '../api.ts'
import { byName, date, matches, money, qty as fq, unitMoney } from '../fmt.ts'
import { KINDS } from '../catalog.ts'
import type { Kind } from '../catalog.ts'
import { Icon } from '../icons.tsx'
import { cart, cartCost, cartProject, cartQty, categories, catOf, extraSpecs, go, href, isLow, itemHref, items, kindOf, narrow, openItem, route, saveSettings, setCart, settings } from '../store.ts'
import { Btn, CatMark, Empty, photoUrl, Search, Segmented, StockBadge, Stepper, Tile } from '../ui.tsx'
import { itemDialog } from '../parts/itemform.tsx'

type SortKey = 'name' | 'location' | 'recordedOn' | 'qty' | 'unitPrice' | 'value'
const COLS: { key: SortKey; label: string; num?: boolean; cls: string }[] = [
  { key: 'name', label: 'Malzeme', cls: 'c-name' },
  { key: 'location', label: 'Konum', cls: 'c-loc' },
  { key: 'recordedOn', label: 'Kayıt tarihi', cls: 'c-date' },
  { key: 'unitPrice', label: 'Birim fiyat', num: true, cls: 'c-price' },
  { key: 'value', label: 'Değer', num: true, cls: 'c-value' },
  { key: 'qty', label: 'Stok', num: true, cls: 'c-qty' },
]
const SORTS: [string, string][] = [
  ['name:1', 'Ada göre'], ['recordedOn:-1', 'Önce yeni kaydedilenler'], ['qty:1', 'Stok: azdan çoğa'], ['qty:-1', 'Stok: çoktan aza'],
  ['value:-1', 'Değer: çoktan aza'], ['unitPrice:-1', 'Birim fiyat: çoktan aza'], ['location:1', 'Konuma göre'],
]
const PAGE = 150

export function ItemsPage() {
  const r = route.value
  const [q, setQ] = useState('')
  const type = r.query.get('tur') ?? ''
  const filter = r.query.get('kategori') ?? '' // '', 'azalan', 'yok' ya da kategori numarası
  const [sortKey, dir] = (settings.value.sort || 'name:1').split(':') as [SortKey, string]
  const view = settings.value.itemView === 'grid' ? 'grid' : 'list'
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => setLimit(PAGE), [q, filter, type, settings.value.sort])

  const setFilter = (v: string, tur?: string) => go('malzemeler', null, v ? { kategori: v, ...(tur ? { tur } : {}) } : undefined)
  const found = useMemo(() => items.value.filter(i => matches(q, i.name, i.partNo, i.location, i.supplier, i.notes, catOf(i)?.name, kindOf(i)?.label, ...i.specs.map(([, v]) => v))), [q, items.value, categories.value])
  const shown = useMemo(() => {
    const list = found.filter(i => filter === '' ? true : filter === 'azalan' ? isLow(i) || i.qty <= 0 : filter === 'yok' ? !i.categoryId : i.categoryId === Number(filter) && (!type || kindOf(i)?.id === type))
    const val = (i: Item) => (sortKey === 'value' ? i.qty * i.unitPrice : sortKey === 'qty' ? i.qty : i.unitPrice)
    const cmp = (a: Item, b: Item) => {
      if (sortKey === 'name') return byName(a.name, b.name)
      if (sortKey === 'location') return !a.location !== !b.location ? (a.location ? -1 : 1) * Number(dir) : byName(a.location, b.location) || byName(a.name, b.name)
      if (sortKey === 'recordedOn') return a.recordedOn < b.recordedOn ? -1 : a.recordedOn > b.recordedOn ? 1 : a.id - b.id
      return val(a) - val(b) || byName(a.name, b.name)
    }
    return list.sort((a, b) => cmp(a, b) * Number(dir))
  }, [found, filter, type, sortKey, dir])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of found) {
      const k = i.categoryId ? String(i.categoryId) : 'yok'
      m.set(k, (m.get(k) ?? 0) + 1)
      if (isLow(i) || i.qty <= 0) m.set('azalan', (m.get('azalan') ?? 0) + 1)
    }
    return m
  }, [found])
  // Kategori seçiliyken içindeki türler (en az iki tür varsa) ikinci sırada süzgeç olur.
  const kinds = useMemo(() => {
    if (!Number(filter)) return []
    const m = new Map<string, { kind: Kind; n: number }>()
    for (const i of found) { const kind = i.categoryId === Number(filter) ? kindOf(i) : undefined; if (kind) m.set(kind.id, { kind, n: (m.get(kind.id)?.n ?? 0) + 1 }) }
    const order = [...KINDS.keys()]
    return m.size > 1 || (type && m.size) ? [...m.values()].sort((a, b) => order.indexOf(a.kind.id) - order.indexOf(b.kind.id)) : []
  }, [found, filter, type])
  const used = useMemo(() => new Set(items.value.map(i => i.categoryId)), [items.value])

  const sort = (k: SortKey) => saveSettings({ sort: `${k}:${sortKey === k ? -Number(dir) : k === 'name' || k === 'location' ? 1 : -1}` })
  const add = () => itemDialog(undefined, Number(filter) ? { categoryId: Number(filter) } : undefined)

  if (!items.value.length) return (
    <>
      <header class="page-head"><h1>Malzemeler</h1></header>
      <Empty icon="packages" title="Stokta henüz malzeme yok" text="Direnç, sensör, kart, vida… Elindekileri adedi ve alış fiyatıyla kaydet, projede kullanınca stoktan düşsün.">
        <Btn kind="primary" icon="plus" onClick={() => itemDialog()}>Malzeme ekle</Btn>
      </Empty>
    </>
  )

  return (
    <>
      <header class="page-head">
        <h1>Malzemeler</h1>
        <Search value={q} onText={setQ} placeholder={narrow.value ? 'Malzeme ara' : 'Ad, parça no, konum veya satıcı ara'} />
        {narrow.value && <label class="btn plain only pick"><Icon name="sort" size={19} /><select aria-label="Sırala" value={`${sortKey}:${dir}`} onChange={e => saveSettings({ sort: e.currentTarget.value })}>{(SORTS.some(([v]) => v === `${sortKey}:${dir}`) ? SORTS : [...SORTS, [`${sortKey}:${dir}`, 'Seçili sıra']]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
        <Segmented label="Görünüm" value={view} onChange={v => saveSettings({ itemView: v })} options={[{ value: 'list', label: 'Liste', icon: 'list' }, { value: 'grid', label: 'Çekmece', icon: 'grid' }]} />
        <Btn kind="primary" icon="plus" onClick={add}>Malzeme ekle</Btn>
      </header>

      <div class="chips" role="group" aria-label="Kategori süzgeci">
        <Chip on={filter === ''} onClick={() => setFilter('')} n={found.length}>Tümü</Chip>
        {(counts.get('azalan') || filter === 'azalan') && <Chip warn on={filter === 'azalan'} onClick={() => setFilter('azalan')} n={counts.get('azalan') ?? 0}><Icon name="alert" size={16} />Azalanlar</Chip>}
        {categories.value.filter(c => used.has(c.id) || filter === String(c.id)).map(c => (
          <Chip key={c.id} on={filter === String(c.id)} onClick={() => setFilter(String(c.id))} n={counts.get(String(c.id)) ?? 0}><CatMark c={c} size={22} />{c.name}</Chip>
        ))}
        {(used.has(null) || filter === 'yok') && <Chip on={filter === 'yok'} onClick={() => setFilter('yok')} n={counts.get('yok') ?? 0}>Kategorisiz</Chip>}
      </div>
      {kinds.length > 0 && <div class="chips kinds-row" role="group" aria-label="Tür süzgeci">
        {kinds.map(({ kind, n }) => <Chip key={kind.id} on={type === kind.id} onClick={() => setFilter(filter, type === kind.id ? '' : kind.id)} n={n}><span class="catmark" style={{ width: '22px', height: '22px' }}><img src={photoUrl(kind.photo)} alt="" /></span>{kind.label}</Chip>)}
      </div>}

      {shown.length === 0 ? (
        <Empty icon="search" title="Eşleşen malzeme yok" text={q ? <>“{q}” için {filter ? 'bu süzgeçte ' : ''}sonuç çıkmadı.</> : 'Bu süzgeçte malzeme yok.'}>
          <Btn onClick={() => { setQ(''); setFilter('') }}>Süzgeci temizle</Btn>
          <Btn icon="plus" onClick={add}>Malzeme ekle</Btn>
        </Empty>
      ) : view === 'list' && narrow.value ? (
        <ul class="cards">{shown.slice(0, limit).map(i => <Card key={i.id} i={i} />)}</ul>
      ) : view === 'list' ? (
        <div class="table-wrap">
          <table class="table items">
            <thead><tr>
              {COLS.map(c => (
                <th key={c.key} class={`${c.cls}${c.num ? ' num' : ''}`} aria-sort={sortKey === c.key ? (dir === '1' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" onClick={() => sort(c.key)}>{c.label}<span class="sort" aria-hidden="true"><Icon name="down" size={14} /></span></button>
                </th>
              ))}
              <th class="c-cart">Sepet</th>
            </tr></thead>
            <tbody>{shown.slice(0, limit).map(i => <Row key={i.id} i={i} />)}</tbody>
          </table>
        </div>
      ) : (
        <ul class="drawers">{shown.slice(0, limit).map(i => <Drawer key={i.id} i={i} />)}</ul>
      )}
      {shown.length > limit && <div class="more"><Btn onClick={() => setLimit(limit + PAGE)}>{Math.min(PAGE, shown.length - limit)} malzeme daha göster</Btn></div>}
      {(cart.value.length > 0 || cartProject.value) && <CartBar />}
    </>
  )
}

function Chip({ on, onClick, n, warn, children }: { on: boolean; onClick: () => void; n: number; warn?: boolean; children: preact.ComponentChildren }) {
  return <button type="button" class={`chip${warn ? ' warn' : ''}`} aria-pressed={on} onClick={onClick}>{children}<small>{n}</small></button>
}

function CartControl({ i }: { i: Item }) {
  const n = cartQty.value.get(i.id) ?? 0
  return (
    <span onClick={e => e.stopPropagation()}>
      {n > 0 ? <Stepper value={n} max={i.qty} unit={i.unit} label={`${i.name} sepette`} onChange={v => setCart(i, v)} />
        : <Btn small icon="basket" disabled={i.qty <= 0} title={i.qty <= 0 ? 'Stokta yok' : undefined} aria-label={`${i.name} sepete ekle`} onClick={() => setCart(i, Math.min(1, i.qty))}>Ekle</Btn>}
    </span>
  )
}

function Row({ i }: { i: Item }) {
  const sub = [catOf(i)?.name, i.partNo, ...extraSpecs(i)].filter(Boolean).join(', ')
  return (
    <tr class={cartQty.value.has(i.id) ? 'picked' : ''} onClick={e => { if (!(e.target as HTMLElement).closest('a,button,input')) openItem(i.id) }}>
      <td class="c-name"><span class="name-cell"><Tile item={i} w={48} h={56} scale={1.1} /><span class="two-line"><a class="clip strong" href={itemHref(i.id)}>{i.name}</a><small class="clip">{sub}</small></span></span></td>
      <td class="c-loc">{i.location}</td>
      <td class="c-date">{date(i.recordedOn)}</td>
      <td class="c-price num">{unitMoney(i.unitPrice)}</td>
      <td class="c-value num">{money(i.qty * i.unitPrice)}</td>
      <td class="c-qty num"><StockBadge item={i} /> <b>{fq(i.qty)}</b> <span class="unit">{i.unit}</span></td>
      <td class="c-cart"><CartControl i={i} /></td>
    </tr>
  )
}

/** Telefonda liste satırı: sağda stok ve tek dokunuşla sepet. */
function Card({ i }: { i: Item }) {
  const n = cartQty.value.get(i.id) ?? 0
  return (
    <li class={n > 0 ? 'picked' : ''}>
      <a href={itemHref(i.id)}>
        <Tile item={i} w={54} h={68} scale={1.25} />
        <span class="two-line"><b>{i.name}</b><small class="clip">{[i.location, ...extraSpecs(i), catOf(i)?.name].filter(Boolean).join(', ')}</small></span>
        {n === 0 && <span class="card-qty"><b>{fq(i.qty)}</b><small>{i.unit}</small><StockBadge item={i} /></span>}
      </a>
      {n > 0 ? <span class="card-cart"><Stepper value={n} max={i.qty} unit={i.unit} label={`${i.name} sepette`} onChange={v => setCart(i, v)} /><small>stokta {fq(i.qty)} {i.unit}</small></span>
        : <Btn kind="quiet" icon="basket" disabled={i.qty <= 0} label={i.qty <= 0 ? `${i.name} stokta yok` : `${i.name} sepete ekle`} onClick={() => setCart(i, Math.min(1, i.qty))} />}
    </li>
  )
}

/** Çekmece görünümü: parça kutusundaki etiketli gözler gibi. */
function Drawer({ i }: { i: Item }) {
  return (
    <li class={`drawer${cartQty.value.has(i.id) ? ' picked' : ''}`}>
      <a href={itemHref(i.id)}>
        <Tile item={i} w={240} h={128} scale={2.5} />
        <span class="label">
          <b>{i.name}</b>
          <span class="label-foot"><small class="clip">{i.location || catOf(i)?.name || ''}</small><span class="label-qty">{fq(i.qty)} <small>{i.unit}</small></span></span>
        </span>
      </a>
      <div class="drawer-foot"><StockBadge item={i} /><CartControl i={i} /></div>
    </li>
  )
}

function CartBar() {
  const n = cart.value.length, p = cartProject.value
  return (
    <aside class="cartbar" aria-label="Sepet özeti">
      <Icon name="basket" size={20} />
      <span>
        {p && (narrow.value ? <><b>{p.name}</b> için: </> : <><b>{p.name}</b> için malzeme topluyorsun. </>)}
        {n > 0 ? narrow.value ? <>{n} çeşit, {money(cartCost.value)}</> : <>Sepette {n} çeşit malzeme var, tutarı {money(cartCost.value)}.</> : 'Listeden malzeme ekle.'}
      </span>
      {n > 0 ? <a class="btn primary" href={href('sepet')}><span>Sepete git</span></a> : <Btn kind="quiet" onClick={() => saveSettings({ cartProject: '' })}>Vazgeç</Btn>}
    </aside>
  )
}
