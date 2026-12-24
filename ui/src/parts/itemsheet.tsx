import { useEffect, useState } from 'preact/hooks'
import { get } from '../api.ts'
import type { Item, Movement } from '../api.ts'
import { kindLabel } from '../catalog.ts'
import { specLabel, specValue, T, Tx, unitName } from '../dil.ts'
import { date, money, qty as fq, unitMoney } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { cartQty, catName, catOf, closeItem, filesByItem, go, href, kindOf, openURL, projectById, removeItem, setCart, state, upload, usesByItem } from '../store.ts'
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
    [T('Kayıt tarihi'), date(item.recordedOn)],
    [T('Birim fiyat'), unitMoney(item.unitPrice)],
    [T('Stok değeri'), money(item.qty * item.unitPrice)],
    [T('Konum'), item.location],
    [T('Parça no'), item.partNo],
    [T('Satıcı'), item.supplier],
    [T('Kritik stok'), item.minQty ? `${fq(item.minQty)} ${unitName(item.unit)}` : ''],
    [T('Ürün linki'), item.link && <button type="button" class="link" onClick={() => openURL(item.link)}>{new URL(item.link).hostname.replace(/^www\./, '')} <Icon name="external" size={14} /></button>],
  ]

  return (
    <Dialog title={item.name} variant="sheet" width={480} light onClose={closeItem} head={
      <Menu label={T('Malzeme işlemleri')} items={[
        { label: T('Düzenle'), icon: 'pencil', run: () => itemDialog(item) },
        { label: T('Sayımı düzelt'), icon: 'count', run: () => countDialog(item) },
        { label: T('Hareketleri'), icon: 'history', run: () => go('hareketler', null, { malzeme: String(item.id) }) },
        { label: T('Sil'), icon: 'trash', danger: true, run: async () => { if (await confirmDelete(item)) { closeItem(); removeItem(item) } } },
      ]} />
    }>
      <div class="sheet-top">
        {item.photoId
          ? <button type="button" class="photo-large" aria-label={T('Fotoğrafı büyüt')} onClick={() => openDialog(done => <Dialog title={item.name} variant="full" light onClose={done}><div class="preview"><ZoomImage src={fileUrl({ id: item.photoId! })} alt={item.name} /></div></Dialog>)}><img src={fileUrl({ id: item.photoId })} alt="" /></button>
          : <Tile item={item} w={440} h={184} scale={3.4} whole />}
        <div class="stock-now">
          <p><b>{fq(item.qty)}</b> {unitName(item.unit)} <StockBadge item={item} /></p>
          <small>{catName(catOf(item)) || T('Kategorisiz')}</small>
        </div>
        <div class="row">
          {inCart > 0
            ? <span class="in-cart"><Stepper value={inCart} max={item.qty} unit={item.unit} label={T('{name} sepette', { name: item.name })} onChange={n => setCart(item, n)} /> <a href={href('sepet')}>{T('sepette')}</a></span>
            : <Btn kind="primary" icon="basket" disabled={item.qty <= 0} onClick={() => setCart(item, Math.min(1, item.qty))}>{T('Sepete ekle')}</Btn>}
          <Btn icon="plus" onClick={() => stockDialog(item)}>{T('Stok ekle')}</Btn>
          <Btn icon="pencil" label={T('Düzenle')} onClick={() => itemDialog(item)} />
        </div>
      </div>

      {(kind || item.specs.length > 0) && <dl class="facts specs">
        {kind && <div><dt>{T('Tür')}</dt><dd>{kindLabel(kind)}</dd></div>}
        {item.specs.map(([k, v]) => <div key={k}><dt>{specLabel(k)}</dt><dd>{specValue(v, k)}</dd></div>)}
        {item.specs.length === 0 && <div class="all"><button type="button" class="link" onClick={() => itemDialog(item)}>{T('Özelliklerini ekle')}</button></div>}
      </dl>}
      <dl class="facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {item.notes && <p class="note">{item.notes}</p>}

      <section>
        <header class="sub"><h3>{T('Dosyalar')}</h3><FileButton small kind="quiet" icon="plus" onFiles={f => upload(f, { itemId: item.id })}>{T('Dosya ekle')}</FileButton></header>
        {files.length ? <FileRows files={files} context="item" /> : <p class="hint">{T('Datasheet, pin şeması ya da örnek kod ekleyebilirsin.')}</p>}
      </section>

      {uses.length > 0 && <section>
        <header class="sub"><h3>{T('Kullanıldığı projeler')}</h3></header>
        <ul class="plain">{uses.map(u => { const p = projectById.value.get(u.projectId); return p && <li key={u.projectId}><a href={href('projeler', p.id)}>{p.name}</a><span>{fq(u.qty)} {unitName(item.unit)}</span></li> })}</ul>
      </section>}

      <section>
        <header class="sub"><h3>{T('Geçmiş')}</h3></header>
        {moves && (moves.length ? <MovementList list={all ? moves : moves.slice(0, 6)} /> : <p class="hint">{T('Henüz stok hareketi yok.')}</p>)}
        {moves && moves.length > 6 && !all && <button type="button" class="link" onClick={() => setAll(true)}>{T('{n} hareket daha göster', { n: moves.length - 6 })}</button>}
      </section>
    </Dialog>
  )
}

export function confirmDelete(item: Item) {
  return ask({
    title: T('Malzeme silinsin mi?'),
    text: item.qty > 0
      ? Tx('<b>{name}</b> stok listesinden kalkacak, eldeki {qty} {unit} de sayılmayacak. Projelerdeki geçmiş kayıtları kalır.', { name: item.name, qty: fq(item.qty), unit: unitName(item.unit) })
      : Tx('<b>{name}</b> stok listesinden kalkacak. Projelerdeki geçmiş kayıtları kalır.', { name: item.name }),
    action: T('Malzemeyi sil'), danger: true,
  })
}
