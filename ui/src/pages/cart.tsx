import { useState } from 'preact/hooks'
import type { Project } from '../api.ts'
import { byName, money, qty as fq, unitMoney } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { allItems, cart, cartCost, clearCart, go, narrow, projects, saveSettings, setCart, settings, spend, STATUS, STATUS_ORDER } from '../store.ts'
import { Btn, Empty, Field, ItemLink, Stepper, Text, Tile } from '../ui.tsx'

export function CartPage() {
  const [note, setNote] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = settings.value.cartProject ?? ''
  const none = projects.value.length === 0
  const choice = none ? 'yeni' : saved === 'yeni' || projects.value.some(p => String(p.id) === saved) ? saved : ''
  const target = projects.value.find(p => String(p.id) === choice)
  const lines = cart.value.map(l => ({ ...l, item: allItems.value.get(l.itemId) })).filter(l => l.item)

  if (!lines.length) return (
    <>
      <header class="page-head"><h1>Sepet</h1></header>
      <Empty icon="basket" title="Sepet boş" text="Projede kullanacağın malzemeleri stoktan buraya topla. “Harca” dediğinde stoktan düşer ve projeye yazılır.">
        <Btn kind="primary" icon="packages" onClick={() => go('malzemeler')}>Malzemelere git</Btn>
      </Empty>
    </>
  )

  const submit = async () => {
    if (choice === 'yeni' && !name.trim()) return setErr('Yeni projenin adını yaz.')
    if (!choice) return setErr('Önce projeyi seç.')
    setBusy(true)
    await spend(choice === 'yeni' ? { newProject: name.trim() } : { projectId: Number(choice) }, note)
    setBusy(false)
  }
  const groups = STATUS_ORDER.map(s => [s, projects.value.filter(p => p.status === s).sort((a, b) => byName(a.name, b.name))] as [Project['status'], Project[]]).filter(([, l]) => l.length)

  return (
    <>
      <header class="page-head">
        <h1>Sepet</h1>
        <span class="grow" />
        <Btn icon="plus" onClick={() => go('malzemeler')}>Malzeme ekle</Btn>
        {narrow.value ? <Btn kind="quiet" icon="trash" label="Sepeti boşalt" onClick={clearCart} /> : <Btn kind="quiet" icon="trash" onClick={clearCart}>Sepeti boşalt</Btn>}
      </header>
      <div class="cart">
        <ul class="cart-lines">
          {lines.map(({ item, qty }) => (
            <li key={item!.id}>
              <Tile item={item} w={56} h={72} scale={1.25} />
              <span class="two-line">
                <ItemLink class="clip strong" id={item!.id} />
                <small class="clip">Stokta {fq(item!.qty)} {item!.unit}, harcayınca {fq(item!.qty - qty)} kalır{item!.location ? `. Yeri: ${item!.location}` : ''}</small>
              </span>
              <Stepper big value={qty} max={item!.qty} unit={item!.unit} label={item!.name} onChange={n => setCart(item!, n)} />
              <span class="line-cost"><b>{money(qty * item!.unitPrice)}</b><small>birimi {unitMoney(item!.unitPrice)}</small></span>
            </li>
          ))}
        </ul>

        <form class="spend-form" onSubmit={e => { e.preventDefault(); submit() }}>
          <h2>Projede harca</h2>
          {!none && (
            <Field label="Proje" error={choice !== 'yeni' ? err : undefined}>
              {id => (
                <select id={id} value={choice} onChange={e => { setErr(''); saveSettings({ cartProject: e.currentTarget.value }) }}>
                  <option value="">Proje seç…</option>
                  <option value="yeni">Yeni proje aç</option>
                  {groups.map(([s, l]) => <optgroup key={s} label={STATUS[s]}>{l.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
                </select>
              )}
            </Field>
          )}
          {choice === 'yeni' && (
            <Field label="Yeni projenin adı" error={err}>{id => <Text id={id} data-autofocus value={name} onText={v => { setErr(''); setName(v) }} placeholder="Örneğin sulama otomasyonu" maxLength={120} />}</Field>
          )}
          <Field label="Not">{id => <Text id={id} value={note} onText={setNote} placeholder="İsteğe bağlı" />}</Field>
          <dl class="totals">
            <div><dt>Çeşit</dt><dd>{lines.length}</dd></div>
            <div class="grand"><dt>Malzeme tutarı</dt><dd>{money(cartCost.value)}</dd></div>
          </dl>
          <button type="submit" class="btn primary spend-btn" disabled={busy}><Icon name="stockOut" size={20} /><span>Harca</span></button>
          <p class="hint">{target ? <>Malzemeler stoktan düşer, <b>{target.name}</b> projesine yazılır.</> : 'Malzemeler stoktan düşer, seçtiğin projeye yazılır.'} Yanlış olursa geri alabilirsin.</p>
        </form>
      </div>
    </>
  )
}
