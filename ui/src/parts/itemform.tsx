import { useMemo, useRef, useState } from 'preact/hooks'
import { del, post, put } from '../api.ts'
import type { ID, Item, ItemInput } from '../api.ts'
import { fold, isoDay, money, parseNum, plain, qty as fq } from '../fmt.ts'
import { buildName, groupOf, guess, KINDS, readSpecs } from '../catalog.ts'
import type { Kind, Specs } from '../catalog.ts'
import { Icon, Symbol } from '../icons.tsx'
import type { Photo } from '../photos.ts'
import { catById, categories, items, kindOf, known, narrow, onPhone, openItem, savePhoto, toast, errText, refresh } from '../store.ts'
import { ask, Btn, Dialog, Field, FileButton, fileUrl, openDialog, photoUrl, Suggest, Text } from '../ui.tsx'
import { KindBox } from './kindbox.tsx'
import { stockDialog } from './stockform.tsx'

const UNITS = ['adet', 'metre', 'cm', 'gram', 'ml', 'paket', 'set', 'makara']

type Preset = { categoryId?: ID; name?: string; link?: string }
export const itemDialog = (item?: Item, preset?: Preset) => openDialog(close => <ItemForm item={item} preset={preset} close={close} />)

function blank(item: Item | undefined, preset: Preset = {}) {
  // Türü seçilmemiş eski malzemede tür ve özellikler addan önerilir; kaydedince yerleşir.
  const base = (id: ID | null | undefined) => (id ? catById.value.get(id)?.base : '')
  const kind = item ? kindOf(item) : preset.name ? guess(preset.name, base(preset.categoryId)) : undefined
  const all = item?.specs ?? [], own = new Set(kind?.fields.map(x => x.label))
  return {
    type: kind?.id ?? '',
    specs: { ...(kind && !item?.type ? readSpecs(kind, item?.name ?? preset.name ?? '') : {}), ...Object.fromEntries(all.filter(([l]) => own.has(l))) } as Record<string, string>,
    extra: all.filter(([l]) => !own.has(l)) as Specs,
    name: item?.name ?? preset.name ?? '', categoryId: item ? item.categoryId : preset.categoryId ?? catFor(kind?.base), partNo: item?.partNo ?? '', qty: item ? plain(item.qty) : '', unit: item?.unit ?? 'adet',
    price: item ? plain(item.unitPrice, 4) : '', total: item ? plain(item.qty * item.unitPrice, 2) : '', minQty: item?.minQty ? plain(item.minQty) : '',
    location: item?.location ?? '', supplier: item?.supplier ?? '', link: item?.link ?? preset.link ?? '', notes: item?.notes ?? '', recordedOn: item?.recordedOn ?? isoDay(),
  }
}
type Form = ReturnType<typeof blank>
const catFor = (base: string | undefined) => (base ? categories.value.find(c => c.base === base)?.id ?? null : null)

function ItemForm({ item, preset, close }: { item?: Item; preset?: Preset; close: () => void }) {
  const [f, setF] = useState<Form>(() => blank(item, preset))
  const start = useRef(JSON.stringify(f))
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({})
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | 'removed' | null>(null)
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0)
  // Son elle yazılan alan kazanır: birim fiyat yazılırsa toplam, toplam yazılırsa birim fiyat hesaplanır.
  const lead = useRef<'price' | 'total'>('price')
  const nameRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Kullanıcının kendi seçimi addan yapılan tahmini, kendi yazdığı ad da özelliklerden kurulan adı durdurur.
  const chosen = useRef({ kind: !!item, category: !!item || !!preset?.categoryId })
  const autoName = useRef('')

  /** Ad, kategori, tür ve özellik birbirini tamamlar. */
  function link(old: Form, p: Partial<Form>): Form {
    const n = { ...old, ...p }
    const baseOf = (id: ID | null) => (id ? catById.value.get(id)?.base ?? '' : '')
    const fit = (kind: Kind | undefined) => {
      n.type = kind?.id ?? ''
      n.specs = kind ? readSpecs(kind, n.name) : {}
      if (!chosen.current.category) n.categoryId = catFor(kind?.base)
    }
    if ('name' in p) {
      autoName.current = ''
      if (!chosen.current.kind) fit(guess(n.name, chosen.current.category ? baseOf(n.categoryId) : ''))
      return n
    }
    const named = !!n.name.trim() && n.name !== autoName.current
    if ('categoryId' in p) {
      const kind = KINDS.get(n.type), base = baseOf(n.categoryId)
      if (kind && base && kind.base !== base) { chosen.current.kind = false; n.type = ''; n.specs = {} }
      if (!chosen.current.kind && named) fit(guess(n.name, base))
    }
    if ('type' in p && p.type !== old.type) {
      const kind = KINDS.get(n.type)
      const keep = Object.entries(old.specs).filter(([l]) => kind?.fields.some(x => x.label === l))
      n.specs = { ...(kind && named ? readSpecs(kind, n.name) : {}), ...Object.fromEntries(keep) }
      if (n.categoryId === null) n.categoryId = catFor(kind?.base)
    }
    if (!named) {
      const kind = KINDS.get(n.type)
      n.name = autoName.current = kind ? buildName(kind, n.specs) : ''
    }
    return n
  }

  const set = (p: Partial<Form>) => {
    setF(old => {
      const n = 'name' in p || 'categoryId' in p || 'type' in p || 'specs' in p ? link(old, p) : { ...old, ...p }
      const q = parseNum(n.qty)
      if ('price' in p) lead.current = 'price'
      if ('total' in p) lead.current = 'total'
      if ('qty' in p || 'price' in p || 'total' in p) {
        if (lead.current === 'price') {
          const u = parseNum(n.price)
          n.total = q && u != null ? plain(q * u, 2) : u == null ? '' : n.total
        } else {
          const t = parseNum(n.total)
          n.price = q && t != null ? plain(t / q, 4) : n.price
        }
      }
      return n
    })
    setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in p) && !(k === 'name' && ('type' in p || 'specs' in p)))))
  }

  const twin = useMemo(() => {
    const k = fold(f.name.trim())
    return !item && k.length > 1 ? items.value.find(i => fold(i.name) === k) : undefined
  }, [f.name, item])

  function read(): ItemInput | null {
    const e: typeof errors = {}
    const num = (k: 'qty' | 'price' | 'minQty', what: string) => {
      const n = parseNum(f[k])
      if (n === null || (n ?? 0) < 0) e[k] = `${what} anlaşılamadı. Örnek: 12 ya da 12,5`
      return n ?? 0
    }
    if (!f.name.trim()) e.name = 'Malzemenin adını yaz.'
    const qty = num('qty', 'Miktar')
    if (parseNum(f.qty) === undefined) e.qty = 'Kaç tane olduğunu yaz. Henüz yoksa 0 yaz.'
    let unitPrice = num('price', 'Fiyat')
    const minQty = num('minQty', 'Kritik stok')
    if (f.unit.trim() === 'adet' && !e.qty && !Number.isInteger(qty)) e.qty = 'Adet tam sayı olmalı.'
    if (!f.recordedOn) e.recordedOn = 'Kayıt tarihini seç.'
    // Toplam elle yazıldıysa yuvarlanmamış birim fiyatı sakla
    const total = parseNum(f.total)
    if (lead.current === 'total' && total != null && qty > 0) unitPrice = total / qty
    if (item && f.price === plain(item.unitPrice, 4) && lead.current === 'price') unitPrice = item.unitPrice
    setErrors(e)
    if (Object.keys(e).length) return null
    const kind = KINDS.get(f.type)
    const specs = [...(kind?.fields ?? []).map((x): [string, string] => [x.label, f.specs[x.label] ?? '']), ...f.extra].filter(([l, v]) => l.trim() && v.trim())
    return { type: f.type, specs, name: f.name, categoryId: f.categoryId, partNo: f.partNo, qty, unit: f.unit, minQty, unitPrice, location: f.location, supplier: f.supplier, link: f.link, notes: f.notes, recordedOn: f.recordedOn }
  }

  async function save(again: boolean) {
    const input = read()
    if (!input || busy) return
    setBusy(true)
    try {
      const saved = item ? await put<Item>(`/items/${item.id}`, input) : await post<Item>('/items', input)
      try {
        if (photo === 'removed') await del(`/items/${saved.id}/photo`)
        else if (photo) await savePhoto(saved.id, photo.blob)
      } catch (e) { toast(`Malzeme kaydedildi ama fotoğraf eklenemedi. ${errText(e)}`, { tone: 'error' }) }
      await refresh()
      toast(item ? `${saved.name} güncellendi.` : `${saved.name} kaydedildi.`)
      if (!again) return close()
      // Aynı alışverişten sıradakini girmek kolay olsun: kategori, elle seçilen tür, konum, satıcı ve tarih kalır.
      const next: Form = { ...blank(undefined, { categoryId: input.categoryId ?? undefined }), type: chosen.current.kind ? f.type : '', unit: f.unit, location: f.location, supplier: f.supplier, recordedOn: f.recordedOn }
      autoName.current = next.name = KINDS.has(next.type) ? buildName(KINDS.get(next.type)!, {}) : ''
      chosen.current.kind = !!next.type
      start.current = JSON.stringify(next)
      lead.current = 'price'
      setF(next)
      setRound(n => n + 1)
      setPhoto(null)
      if (narrow.value) formRef.current?.closest('.dialog-body')?.scrollTo(0, 0)
      else { nameRef.current?.focus(); requestAnimationFrame(() => nameRef.current?.select()) }
    } catch (e) {
      toast(errText(e), { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const dirty = () => JSON.stringify(f) !== start.current || photo !== null
  async function leave() {
    if (!dirty() || (await ask({ title: 'Kaydetmeden çık?', text: 'Yazdıkların kaydedilmeyecek.', action: 'Kaydetmeden çık', danger: true }))) close()
  }
  const pick = (b: Blob | undefined | null) => { if (b?.type.startsWith('image/')) setPhoto({ blob: b, url: URL.createObjectURL(b) }) }
  const shown = photo && photo !== 'removed' ? photo.url : photo !== 'removed' && item?.photoId ? fileUrl({ id: item.photoId }) : null
  const cat = categories.value.find(c => c.id === f.categoryId)
  const q = parseNum(f.qty), u = parseNum(f.price)

  return (
    <Dialog title={item ? 'Malzemeyi düzenle' : 'Malzeme ekle'} width={720} onClose={leave} footer={<>
      {(item || !narrow.value) && <Btn onClick={leave}>Vazgeç</Btn>}
      {!item && <Btn disabled={busy} onClick={() => save(true)}>Kaydet, yenisini ekle</Btn>}
      <Btn kind="primary" type="submit" form="item-form" disabled={busy}>Kaydet</Btn>
    </>}>
      <form ref={formRef} id="item-form" class="form item-form" noValidate onSubmit={e => { e.preventDefault(); save(false) }}
        onPaste={e => { const im = [...(e.clipboardData?.files ?? [])].find(x => x.type.startsWith('image/')); if (im) { e.preventDefault(); pick(im) } }}>
        <div class="form-main">
          <PhotoBox url={shown} general={KINDS.get(f.type)?.photo ?? groupOf(cat?.base)?.photo} symbol={cat?.icon ?? 'box'} onPick={pick} onRemove={() => setPhoto(item?.photoId ? 'removed' : null)} />
          <div class="form-grid">
            <Field label="Malzemenin adı" error={errors.name} class="wide" hint={twin && <>Bu adda bir malzeme zaten var, stokta {fq(twin.qty)} {twin.unit}. <button type="button" class="link" onClick={() => { close(); openItem(twin.id); stockDialog(twin) }}>Ona stok ekle</button></>}>
              {id => <Text id={id} ref={nameRef} data-autofocus={!narrow.value || undefined} value={f.name} onText={name => set({ name })} placeholder="Örneğin 10 kΩ direnç 1/4 W" maxLength={160} aria-invalid={!!errors.name} />}
            </Field>
            <Field label="Kategori">
              {id => <select id={id} value={f.categoryId ?? ''} onChange={e => { chosen.current.category = !!e.currentTarget.value; set({ categoryId: Number(e.currentTarget.value) || null }) }}>
                <option value="">Kategorisiz</option>
                {categories.value.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>}
            </Field>
            <Field label="Parça no veya model">{id => <Text id={id} value={f.partNo} onText={partNo => set({ partNo })} placeholder="1N4007, SG90…" />}</Field>
          </div>
        </div>

        <KindBox key={round} category={cat} type={f.type} specs={f.specs} extra={f.extra}
          onCategory={id => { chosen.current.category = true; set({ categoryId: id }) }}
          onKind={id => { chosen.current.kind = !!id; set({ type: id }) }}
          onSpecs={specs => set({ specs })} onExtra={extra => set({ extra })} />

        <fieldset class="priced">
          <legend>Miktar ve alış fiyatı</legend>
          <Field label="Miktar" error={errors.qty}>{id => <Text id={id} inputMode="decimal" class="num" value={f.qty} onText={qty => set({ qty })} aria-invalid={!!errors.qty} />}</Field>
          <Field label="Birim">{id => <Suggest id={id} value={f.unit} onText={unit => set({ unit })} options={[...new Set([...UNITS, ...known('unit')])]} />}</Field>
          <Field label="Birim fiyat (₺)" error={errors.price}>{id => <Text id={id} inputMode="decimal" class="num" value={f.price} onText={price => set({ price })} aria-invalid={!!errors.price} />}</Field>
          <Field label="Toplam ödenen (₺)">{id => <Text id={id} inputMode="decimal" class="num" value={f.total} onText={total => set({ total })} />}</Field>
          <p class="hint span">{q && u ? `${fq(q)} ${f.unit} için ${money(lead.current === 'total' ? parseNum(f.total) ?? 0 : q * u)}. ` : ''}Birim fiyatı ya da toplam tutarı yaz, diğeri hesaplanır.</p>
        </fieldset>

        <div class="form-grid three">
          <Field label="Kayıt tarihi" error={errors.recordedOn}>{id => <input id={id} type="date" value={f.recordedOn} max="2099-12-31" onInput={e => set({ recordedOn: e.currentTarget.value })} />}</Field>
          <Field label="Konum">{id => <Suggest id={id} value={f.location} onText={location => set({ location })} options={known('location')} placeholder="Kutu 2, çekmece B4…" />}</Field>
          <Field label="Kritik stok" error={errors.minQty} hint="Bu miktara inince “Azalanlar”da görünür.">{id => <Text id={id} inputMode="decimal" class="num" value={f.minQty} onText={minQty => set({ minQty })} />}</Field>
          <Field label="Satıcı">{id => <Suggest id={id} value={f.supplier} onText={supplier => set({ supplier })} options={known('supplier')} />}</Field>
          <Field label="Ürün linki" class="two">{id => <Text id={id} value={f.link} onText={link => set({ link })} placeholder="https://" />}</Field>
          <Field label="Not" class="wide">{id => <textarea id={id} rows={2} value={f.notes} onInput={e => set({ notes: e.currentTarget.value })} />}</Field>
        </div>
      </form>
    </Dialog>
  )
}

function PhotoBox({ url, general, symbol, onPick, onRemove }: { url: string | null; general: Photo | undefined; symbol: string; onPick: (b: Blob | undefined) => void; onRemove: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div class="photobox" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); e.stopPropagation(); onPick(e.dataTransfer?.files[0]) }}>
      <input ref={ref} type="file" accept="image/*" hidden onChange={e => { onPick(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />
      <button type="button" class="photo-pick" onClick={() => ref.current!.click()} aria-label={url ? 'Fotoğrafı değiştir' : 'Fotoğraf seç'}>
        {url ? <img src={url} alt="" /> : general ? <><img class="general" src={photoUrl(general)} alt="" /><span class="own"><Icon name="photoPlus" size={16} /> Kendi fotoğrafın</span></> : <><Symbol name={symbol} size={44} stroke={1.2} /><span><Icon name="photoPlus" size={16} /> Fotoğraf</span></>}
      </button>
      {onPhone.value && <div class="photo-from">
        <FileButton icon="camera" accept="image/*" capture multiple={false} onFiles={f => onPick(f[0])}>Fotoğraf çek</FileButton>
        <FileButton icon="photo" accept="image/*" multiple={false} onFiles={f => onPick(f[0])}>Galeriden seç</FileButton>
      </div>}
      {url ? <button type="button" class="link" onClick={onRemove}>Fotoğrafı kaldır</button> : !onPhone.value && <p class="hint">Seç, sürükle ya da Ctrl+V ile yapıştır.</p>}
    </div>
  )
}
