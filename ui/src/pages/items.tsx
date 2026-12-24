import { useEffect, useMemo, useState } from 'preact/hooks'
import type { Item } from '../api.ts'
import { K, T, Tx, unitName } from '../dil.ts'
import { byName, date, matches, money, qty as fq, unitMoney } from '../fmt.ts'
import { kindLabel, KINDS } from '../catalog.ts'
import type { Kind } from '../catalog.ts'
import { Icon } from '../icons.tsx'
import { cart, cartCost, cartProject, cartQty, categories, catName, catOf, extraSpecs, go, href, isLow, itemHref, items, kindOf, narrow, openItem, route, saveSettings, searchWords, setCart, settings } from '../store.ts'
import { Btn, CatMark, Empty, photoUrl, Search, Segmented, StockBadge, Stepper, Tile } from '../ui.tsx'
import { itemDialog } from '../parts/itemform.tsx'

type SortKey = 'name' | 'location' | 'recordedOn' | 'qty' | 'unitPrice' | 'value'
const COLS: { key: SortKey; label: string; num?: boolean; cls: string }[] = [
  { key: 'name', label: K('Malzeme'), cls: 'c-name' },
  { key: 'location', label: K('Konum'), cls: 'c-loc' },
  { key: 'recordedOn', label: K('Kayıt tarihi'), cls: 'c-date' },
  { key: 'unitPrice', label: K('Birim fiyat'), num: true, cls: 'c-price' },
  { key: 'value', label: K('Değer'), num: true, cls: 'c-value' },
  { key: 'qty', label: K('Stok'), num: true, cls: 'c-qty' },
]
const SORTS: [string, string][] = [
  ['name:1', K('Ada göre')], ['recordedOn:-1', K('Önce yeni kaydedilenler')], ['qty:1', K('Stok: azdan çoğa')], ['qty:-1', K('Stok: çoktan aza')],
  ['value:-1', K('Değer: çoktan aza')], ['unitPrice:-1', K('Birim fiyat: çoktan aza')], ['location:1', K('Konuma göre')],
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
  const found = useMemo(() => items.value.filter(i => matches(q, i.name, i.partNo, i.location, i.supplier, i.notes, ...searchWords(i))), [q, items.value, categories.value])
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
      <header class="page-head"><h1>{T('Malzemeler')}</h1></header>
      <Empty icon="packages" title={T('Stokta henüz malzeme yok')} text={T('Direnç, sensör, kart, vida… Elindekileri adedi ve alış fiyatıyla kaydet, projede kullanınca stoktan düşsün.')}>
        <Btn kind="primary" icon="plus" onClick={() => itemDialog()}>{T('Malzeme ekle')}</Btn>
      </Empty>
    </>
  )

  return (
    <>
      <header class="page-head">
        <h1>{T('Malzemeler')}</h1>
        <Search value={q} onText={setQ} placeholder={narrow.value ? T('Malzeme ara') : T('Ad, parça no, konum veya satıcı ara')} />
        {narrow.value && <label class="btn plain only pick"><Icon name="sort" size={19} /><select aria-label={T('Sırala')} value={`${sortKey}:${dir}`} onChange={e => saveSettings({ sort: e.currentTarget.value })}>{(SORTS.some(([v]) => v === `${sortKey}:${dir}`) ? SORTS : [...SORTS, [`${sortKey}:${dir}`, T('Seçili sıra')]]).map(([v, l]) => <option key={v} value={v}>{T(l!)}</option>)}</select></label>}
        <Segmented label={T('Görünüm#liste')} value={view} onChange={v => saveSettings({ itemView: v })} options={[{ value: 'list', label: T('Liste'), icon: 'list' }, { value: 'grid', label: T('Çekmece'), icon: 'grid' }]} />
        <Btn kind="primary" icon="plus" onClick={add}>{T('Malzeme ekle')}</Btn>
      </header>

      <div class="chips" role="group" aria-label={T('Kategori süzgeci')}>
        <Chip on={filter === ''} onClick={() => setFilter('')} n={found.length}>{T('Tümü')}</Chip>
        {(counts.get('azalan') || filter === 'azalan') && <Chip warn on={filter === 'azalan'} onClick={() => setFilter('azalan')} n={counts.get('azalan') ?? 0}><Icon name="alert" size={16} />{T('Azalanlar')}</Chip>}
        {categories.value.filter(c => used.has(c.id) || filter === String(c.id)).map(c => (
          <Chip key={c.id} on={filter === String(c.id)} onClick={() => setFilter(String(c.id))} n={counts.get(String(c.id)) ?? 0}><CatMark c={c} size={22} />{catName(c)}</Chip>
        ))}
        {(used.has(null) || filter === 'yok') && <Chip on={filter === 'yok'} onClick={() => setFilter('yok')} n={counts.get('yok') ?? 0}>{T('Kategorisiz')}</Chip>}
      </div>
      {kinds.length > 0 && <div class="chips kinds-row" role="group" aria-label={T('Tür süzgeci')}>
        {kinds.map(({ kind, n }) => <Chip key={kind.id} on={type === kind.id} onClick={() => setFilter(filter, type === kind.id ? '' : kind.id)} n={n}><span class="catmark" style={{ width: '22px', height: '22px' }}><img src={photoUrl(kind.photo)} alt="" /></span>{kindLabel(kind)}</Chip>)}
      </div>}

      {shown.length === 0 ? (
        <Empty icon="search" title={T('Eşleşen malzeme yok')} text={q ? (filter ? T('“{q}” için bu süzgeçte sonuç çıkmadı.', { q }) : T('“{q}” için sonuç çıkmadı.', { q })) : T('Bu süzgeçte malzeme yok.')}>
          <Btn onClick={() => { setQ(''); setFilter('') }}>{T('Süzgeci temizle')}</Btn>
          <Btn icon="plus" onClick={add}>{T('Malzeme ekle')}</Btn>
        </Empty>
      ) : view === 'list' && narrow.value ? (
        <ul class="cards">{shown.slice(0, limit).map(i => <Card key={i.id} i={i} />)}</ul>
      ) : view === 'list' ? (
        <div class="table-wrap">
          <table class="table items">
            <thead><tr>
              {COLS.map(c => (
                <th key={c.key} class={`${c.cls}${c.num ? ' num' : ''}`} aria-sort={sortKey === c.key ? (dir === '1' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" onClick={() => sort(c.key)}>{T(c.label)}<span class="sort" aria-hidden="true"><Icon name="down" size={14} /></span></button>
                </th>
              ))}
              <th class="c-cart">{T('Sepet')}</th>
            </tr></thead>
            <tbody>{shown.slice(0, limit).map(i => <Row key={i.id} i={i} />)}</tbody>
          </table>
        </div>
      ) : (
        <ul class="drawers">{shown.slice(0, limit).map(i => <Drawer key={i.id} i={i} />)}</ul>
      )}
      {shown.length > limit && <div class="more"><Btn onClick={() => setLimit(limit + PAGE)}>{T('{n} malzeme daha göster', { n: Math.min(PAGE, shown.length - limit) })}</Btn></div>}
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
      {n > 0 ? <Stepper value={n} max={i.qty} unit={i.unit} label={T('{name} sepette', { name: i.name })} onChange={v => setCart(i, v)} />
        : <Btn small icon="basket" disabled={i.qty <= 0} title={i.qty <= 0 ? T('Stokta yok') : undefined} aria-label={T('{name} sepete ekle', { name: i.name })} onClick={() => setCart(i, Math.min(1, i.qty))}>{T('Ekle')}</Btn>}
    </span>
  )
}

function Row({ i }: { i: Item }) {
  const sub = [catName(catOf(i)), i.partNo, ...extraSpecs(i)].filter(Boolean).join(', ')
  return (
    <tr class={cartQty.value.has(i.id) ? 'picked' : ''} onClick={e => { if (!(e.target as HTMLElement).closest('a,button,input')) openItem(i.id) }}>
      <td class="c-name"><span class="name-cell"><Tile item={i} w={48} h={56} scale={1.1} /><span class="two-line"><a class="clip strong" href={itemHref(i.id)}>{i.name}</a><small class="clip">{sub}</small></span></span></td>
      <td class="c-loc">{i.location}</td>
      <td class="c-date">{date(i.recordedOn)}</td>
      <td class="c-price num">{unitMoney(i.unitPrice)}</td>
      <td class="c-value num">{money(i.qty * i.unitPrice)}</td>
      <td class="c-qty num"><StockBadge item={i} /> <b>{fq(i.qty)}</b> <span class="unit">{unitName(i.unit)}</span></td>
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
        <span class="two-line"><b>{i.name}</b><small class="clip">{[i.location, ...extraSpecs(i), catName(catOf(i))].filter(Boolean).join(', ')}</small></span>
        {n === 0 && <span class="card-qty"><b>{fq(i.qty)}</b><small>{unitName(i.unit)}</small><StockBadge item={i} /></span>}
      </a>
      {n > 0 ? <span class="card-cart"><Stepper value={n} max={i.qty} unit={i.unit} label={T('{name} sepette', { name: i.name })} onChange={v => setCart(i, v)} /><small>{T('stokta {qty} {unit}', { qty: fq(i.qty), unit: unitName(i.unit) })}</small></span>
        : <Btn kind="quiet" icon="basket" disabled={i.qty <= 0} label={i.qty <= 0 ? T('{name} stokta yok', { name: i.name }) : T('{name} sepete ekle', { name: i.name })} onClick={() => setCart(i, Math.min(1, i.qty))} />}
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
          <span class="label-foot"><small class="clip">{i.location || catName(catOf(i))}</small><span class="label-qty">{fq(i.qty)} <small>{unitName(i.unit)}</small></span></span>
        </span>
      </a>
      <div class="drawer-foot"><StockBadge item={i} /><CartControl i={i} /></div>
    </li>
  )
}

function CartBar() {
  const n = cart.value.length, p = cartProject.value
  return (
    <aside class="cartbar" aria-label={T('Sepet özeti')}>
      <Icon name="basket" size={20} />
      <span>
        {p && <>{narrow.value ? Tx('<b>{name}</b> için:', { name: p.name }) : Tx('<b>{name}</b> için malzeme topluyorsun.', { name: p.name })} </>}
        {n > 0 ? narrow.value ? T('{n} çeşit, {total}', { n, total: money(cartCost.value) }) : T('Sepette {n} çeşit malzeme var, tutarı {total}.', { n, total: money(cartCost.value) }) : T('Listeden malzeme ekle.')}
      </span>
      {n > 0 ? <a class="btn primary" href={href('sepet')}><span>{T('Sepete git')}</span></a> : <Btn kind="quiet" onClick={() => saveSettings({ cartProject: '' })}>{T('Vazgeç')}</Btn>}
    </aside>
  )
}
