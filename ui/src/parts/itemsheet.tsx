import { useEffect, useState } from 'preact/hooks'
import { get } from '../api.ts'
import type { Item, Movement } from '../api.ts'
import { date, money, qty as fq, unitMoney } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { cartQty, catOf, closeItem, filesByItem, go, href, kindOf, openURL, projectById, removeItem, setCart, state, upload, usesByItem } from '../store.ts'
import { ask, Btn, Dialog, FileButton, fileUrl, Menu, openDialog, Stepper, StockBadge, Tile } from '../ui.tsx'
import { FileRows, ZoomImage } from './files.tsx'
import { itemDialog } from './itemform.tsx'
import { MovementList } from './movements.tsx'
import { countDialog, stockDialog } from './stockform.tsx'

/** Sağdan açılan ayrıntı sayfası; adresi olduğu için her yerden bağlantı verilebilir. */
export function ItemSheet({ item }: { item: Item }) {
  const [moves, setMoves] = useState<Movement[] | null>(null)
  const [all, setAll] = useState(false)
  const snapshot = state.value
  useEffect(() => {
    let live = true
    get<Movement[]>(`/movements?item=${item.id}`).then(m => live && setMoves(m)).catch(() => live && setMoves([]))
    return () => { live = false }
  }, [item.id, snapshot])
  const files = filesByItem.value.get(item.id) ?? []
  const uses = usesByItem.value.get(item.id) ?? []
  const kind = kindOf(item)
  const inCart = cartQty.value.get(item.id) ?? 0
  const facts: [string, preact.ComponentChildren][] = [
    ['Kayıt tarihi', date(item.recordedOn)],
    ['Birim fiyat', unitMoney(item.unitPrice)],
    ['Stok değeri', money(item.qty * item.unitPrice)],
    ['Konum', item.location],
    ['Parça no', item.partNo],
    ['Satıcı', item.supplier],
    ['Kritik stok', item.minQty ? `${fq(item.minQty)} ${item.unit}` : ''],
    ['Ürün linki', item.link && <button type="button" class="link" onClick={() => openURL(item.link)}>{new URL(item.link).hostname.replace(/^www\./, '')} <Icon name="external" size={14} /></button>],
  ]

  return (
    <Dialog title={item.name} variant="sheet" width={480} light onClose={closeItem} head={
      <Menu label="Malzeme işlemleri" items={[
        { label: 'Düzenle', icon: 'pencil', run: () => itemDialog(item) },
        { label: 'Sayımı düzelt', icon: 'count', run: () => countDialog(item) },
        { label: 'Hareketleri', icon: 'history', run: () => go('hareketler', null, { malzeme: String(item.id) }) },
        { label: 'Sil', icon: 'trash', danger: true, run: async () => { if (await confirmDelete(item)) { closeItem(); removeItem(item) } } },
      ]} />
    }>
      <div class="sheet-top">
        {item.photoId
          ? <button type="button" class="photo-large" aria-label="Fotoğrafı büyüt" onClick={() => openDialog(done => <Dialog title={item.name} variant="full" light onClose={done}><div class="preview"><ZoomImage src={fileUrl({ id: item.photoId! })} alt={item.name} /></div></Dialog>)}><img src={fileUrl({ id: item.photoId })} alt="" /></button>
          : <Tile item={item} w={440} h={184} scale={3.4} whole />}
        <div class="stock-now">
          <p><b>{fq(item.qty)}</b> {item.unit} <StockBadge item={item} /></p>
          <small>{catOf(item)?.name ?? 'Kategorisiz'}</small>
        </div>
        <div class="row">
          {inCart > 0
            ? <span class="in-cart"><Stepper value={inCart} max={item.qty} unit={item.unit} label={`${item.name} sepette`} onChange={n => setCart(item, n)} /> <a href={href('sepet')}>sepette</a></span>
            : <Btn kind="primary" icon="basket" disabled={item.qty <= 0} onClick={() => setCart(item, Math.min(1, item.qty))}>Sepete ekle</Btn>}
          <Btn icon="plus" onClick={() => stockDialog(item)}>Stok ekle</Btn>
          <Btn icon="pencil" label="Düzenle" onClick={() => itemDialog(item)} />
        </div>
      </div>

      {(kind || item.specs.length > 0) && <dl class="facts specs">
        {kind && <div><dt>Tür</dt><dd>{kind.label}</dd></div>}
        {item.specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {item.specs.length === 0 && <div class="all"><button type="button" class="link" onClick={() => itemDialog(item)}>Özelliklerini ekle</button></div>}
      </dl>}
      <dl class="facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {item.notes && <p class="note">{item.notes}</p>}

      <section>
        <header class="sub"><h3>Dosyalar</h3><FileButton small kind="quiet" icon="plus" onFiles={f => upload(f, { itemId: item.id })}>Dosya ekle</FileButton></header>
        {files.length ? <FileRows files={files} context="item" /> : <p class="hint">Datasheet, pin şeması ya da örnek kod ekleyebilirsin.</p>}
      </section>

      {uses.length > 0 && <section>
        <header class="sub"><h3>Kullanıldığı projeler</h3></header>
        <ul class="plain">{uses.map(u => { const p = projectById.value.get(u.projectId); return p && <li key={u.projectId}><a href={href('projeler', p.id)}>{p.name}</a><span>{fq(u.qty)} {item.unit}</span></li> })}</ul>
      </section>}

      <section>
        <header class="sub"><h3>Geçmiş</h3></header>
        {moves && (moves.length ? <MovementList list={all ? moves : moves.slice(0, 6)} /> : <p class="hint">Henüz stok hareketi yok.</p>)}
        {moves && moves.length > 6 && !all && <button type="button" class="link" onClick={() => setAll(true)}>{moves.length - 6} hareket daha göster</button>}
      </section>
    </Dialog>
  )
}

export function confirmDelete(item: Item) {
  return ask({
    title: 'Malzeme silinsin mi?',
    text: <><b>{item.name}</b> stok listesinden kalkacak{item.qty > 0 ? `, eldeki ${fq(item.qty)} ${item.unit} de sayılmayacak` : ''}. Projelerdeki geçmiş kayıtları kalır.</>,
    action: 'Malzemeyi sil', danger: true,
  })
}
