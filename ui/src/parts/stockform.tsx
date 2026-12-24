import { useRef, useState } from 'preact/hooks'
import { post } from '../api.ts'
import type { Item, Project, Use } from '../api.ts'
import { T, Tx, unitName } from '../dil.ts'
import { currency, isoDay, money, parseNum, plain, qty as fq, signed, unitMoney } from '../fmt.ts'
import { act } from '../store.ts'
import { Btn, Dialog, Field, openDialog, Text } from '../ui.tsx'

export const stockDialog = (item: Item) => openDialog(close => <StockForm item={item} close={close} />)
export const countDialog = (item: Item) => openDialog(close => <CountForm item={item} close={close} />)
export const returnDialog = (project: Project, item: Item, use: Use) => openDialog(close => <ReturnForm project={project} item={item} use={use} close={close} />)

function useBusy() {
  const [busy, setBusy] = useState(false)
  return [busy, async (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await fn() } finally { setBusy(false) } }] as const
}

/** Yeni alış: miktar ve fiyat girilir, birim fiyat ağırlıklı ortalamaya çekilir. */
function StockForm({ item, close }: { item: Item; close: () => void }) {
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState(plain(item.unitPrice, 4))
  const [total, setTotal] = useState('')
  const [day, setDay] = useState(isoDay())
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, run] = useBusy()
  const lead = useRef<'price' | 'total'>('price')
  const q = parseNum(qty), u = parseNum(price), t = parseNum(total)
  const each = lead.current === 'total' && q && t != null ? t / q : u ?? 0

  const change = (k: 'qty' | 'price' | 'total', v: string) => {
    setErr('')
    const nq = k === 'qty' ? v : qty
    if (k === 'qty') setQty(v)
    if (k === 'price') { setPrice(v); lead.current = 'price' }
    if (k === 'total') { setTotal(v); lead.current = 'total' }
    const n = parseNum(nq)
    if (lead.current === 'price') { const p = parseNum(k === 'price' ? v : price); if (k !== 'total') setTotal(n && p != null ? plain(n * p, 2) : '') }
    else { const tt = parseNum(k === 'total' ? v : total); if (n && tt != null) setPrice(plain(tt / n, 4)) }
  }
  const submit = () => {
    if (!q || q < 0) return setErr(T('Eklenecek miktarı yaz.'))
    if (item.unit === 'adet' && !Number.isInteger(q)) return setErr(T('Adet tam sayı olmalı.'))
    if (u === null || (u ?? 0) < 0) return setErr(T('Fiyat anlaşılamadı. Örnek: 12,50'))
    run(async () => { if (await act(() => post(`/items/${item.id}/stock`, { qty: q, unitPrice: each, day, note }), T('{name}: {qty} {unit} eklendi.', { name: item.name, qty: fq(q), unit: unitName(item.unit) }))) close() })
  }
  const after = q && q > 0 ? (item.qty * item.unitPrice + q * each) / (item.qty + q) : item.unitPrice

  return (
    <Dialog title={T('Stok ekle')} width={520} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="stock-form" disabled={busy}>{T('Stok ekle')}</Btn></>}>
      <form id="stock-form" class="form" noValidate onSubmit={e => { e.preventDefault(); submit() }}>
        <p class="prose">{Tx('<b>{name}</b>, şu an stokta {qty} {unit}.', { name: item.name, qty: fq(item.qty), unit: unitName(item.unit) })}</p>
        <div class="form-grid three">
          <Field label={T('Miktar ({unit})', { unit: unitName(item.unit) })} error={err}>{id => <Text id={id} data-autofocus inputMode="decimal" class="num" value={qty} onText={v => change('qty', v)} />}</Field>
          <Field label={T('Birim fiyat ({currency})', { currency: currency.value })}>{id => <Text id={id} inputMode="decimal" class="num" value={price} onText={v => change('price', v)} />}</Field>
          <Field label={T('Toplam ödenen ({currency})', { currency: currency.value })}>{id => <Text id={id} inputMode="decimal" class="num" value={total} onText={v => change('total', v)} />}</Field>
          <Field label={T('Alış tarihi')}>{id => <input id={id} type="date" value={day} max="2099-12-31" onInput={e => setDay(e.currentTarget.value)} />}</Field>
          <Field label={T('Not')} class="two">{id => <Text id={id} value={note} onText={setNote} placeholder={T('Sipariş no, satıcı…')} />}</Field>
        </div>
        {!!q && q > 0 && <p class="hint">{Math.abs(after - item.unitPrice) > 0.00005 ? T('Yeni stok {qty} {unit}, ortalama birim fiyat {price}.', { qty: fq(item.qty + q), unit: unitName(item.unit), price: unitMoney(after) }) : T('Yeni stok {qty} {unit}.', { qty: fq(item.qty + q), unit: unitName(item.unit) })}</p>}
      </form>
    </Dialog>
  )
}

function CountForm({ item, close }: { item: Item; close: () => void }) {
  const [qty, setQty] = useState(plain(item.qty))
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, run] = useBusy()
  const n = parseNum(qty)
  const diff = n == null ? 0 : n - item.qty
  const submit = () => {
    if (n == null || n < 0) return setErr(T('Saydığın miktarı yaz.'))
    if (item.unit === 'adet' && !Number.isInteger(n)) return setErr(T('Adet tam sayı olmalı.'))
    run(async () => { if (await act(() => post(`/items/${item.id}/count`, { qty: n, note }), T('{name} stoğu {qty} {unit} oldu.', { name: item.name, qty: fq(n), unit: unitName(item.unit) }))) close() })
  }
  return (
    <Dialog title={T('Sayımı düzelt')} width={460} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="count-form" disabled={busy}>{T('Stoğu düzelt')}</Btn></>}>
      <form id="count-form" class="form" noValidate onSubmit={e => { e.preventDefault(); submit() }}>
        <p class="prose">{Tx('<b>{name}</b> kaydı {qty} {unit} gösteriyor. Elindeki gerçek miktarı yaz.', { name: item.name, qty: fq(item.qty), unit: unitName(item.unit) })}</p>
        <div class="form-grid">
          <Field label={T('Gerçek miktar ({unit})', { unit: unitName(item.unit) })} error={err} hint={diff ? T('Fark: {diff}', { diff: signed(diff) }) : undefined}>
            {id => <Text id={id} data-autofocus inputMode="decimal" class="num" value={qty} onText={v => { setErr(''); setQty(v) }} />}
          </Field>
          <Field label={T('Neden')}>{id => <Text id={id} value={note} onText={setNote} placeholder={T('Bozuldu, kayboldu…')} />}</Field>
        </div>
      </form>
    </Dialog>
  )
}

function ReturnForm({ project, item, use, close }: { project: Project; item: Item; use: Use; close: () => void }) {
  const [qty, setQty] = useState(plain(use.qty))
  const [err, setErr] = useState('')
  const [busy, run] = useBusy()
  const n = parseNum(qty)
  const submit = () => {
    if (!n || n < 0) return setErr(T('İade edilecek miktarı yaz.'))
    if (n > use.qty) return setErr(T('Bu projede {qty} {unit} kullanılmış.', { qty: fq(use.qty), unit: unitName(item.unit) }))
    if (item.unit === 'adet' && !Number.isInteger(n)) return setErr(T('Adet tam sayı olmalı.'))
    run(async () => { if (await act(() => post(`/projects/${project.id}/return`, { itemId: item.id, qty: n }), T('{qty} {unit} {name} stoğa döndü.', { qty: fq(n), unit: unitName(item.unit), name: item.name }))) close() })
  }
  return (
    <Dialog title={T('Stoğa iade et')} width={440} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="return-form" disabled={busy}>{T('Stoğa iade et')}</Btn></>}>
      <form id="return-form" class="form" noValidate onSubmit={e => { e.preventDefault(); submit() }}>
        <p class="prose">{Tx('{project} projesinde {qty} {unit} <b>{name}</b> harcanmış, tutarı {total}.', { project: project.name, qty: fq(use.qty), unit: unitName(item.unit), name: item.name, total: money(use.cost) })}</p>
        <Field label={T('Geri gelen miktar ({unit})', { unit: unitName(item.unit) })} error={err}>
          {id => <Text id={id} data-autofocus inputMode="decimal" class="num narrow" value={qty} onText={v => { setErr(''); setQty(v) }} />}
        </Field>
      </form>
    </Dialog>
  )
}
