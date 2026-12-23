import { useEffect, useRef, useState } from 'preact/hooks'
import type { Category, ID } from '../api.ts'
import { CATALOG, groupOf, KINDS } from '../catalog.ts'
import type { SpecField, Specs } from '../catalog.ts'
import type { ComponentChildren } from 'preact'
import { categories } from '../store.ts'
import { Btn, CatMark, photoUrl, Text } from '../ui.tsx'

/** Kategori -> tür -> özellikler: her adım fotoğraflı seçilir, seçilince tek satıra iner. */
export function KindBox({ category, type, specs, extra, onCategory, onKind, onSpecs, onExtra }: {
  category: Category | undefined; type: string; specs: Record<string, string>; extra: Specs
  onCategory: (id: ID) => void; onKind: (id: string) => void; onSpecs: (s: Record<string, string>) => void; onExtra: (e: Specs) => void
}) {
  const kind = KINDS.get(type), group = groupOf(category?.base)
  const [open, setOpen] = useState(false)
  const lastRow = useRef<HTMLDivElement>(null), rows = useRef(extra.length)
  useEffect(() => { if (extra.length > rows.current) lastRow.current?.querySelector('input')?.focus(); rows.current = extra.length }, [extra.length])
  const pick = (id: string) => { setOpen(false); onKind(id) }

  return (
    <fieldset class="kinds">
      <legend>{kind || group || category ? 'Tür ve özellikler' : 'Kategori ve tür'}</legend>
      {kind && !open ? (
        <div class="kind-on">
          <img src={photoUrl(kind.photo)} alt="" />
          <span class="two-line"><b>{kind.label}</b><small>{kind.base}</small></span>
          <Btn small onClick={() => setOpen(true)}>Değiştir</Btn>
        </div>
      ) : group ? (
        <Tiles key={group.base} label="Fotoğraflı türler">{group.kinds.map(k => (
          <label key={k.id} class="kind"><input type="radio" name="kind" checked={type === k.id} onClick={() => type === k.id && setOpen(false)} onChange={() => pick(k.id)} /><img src={photoUrl(k.photo)} alt="" loading="lazy" /><span>{k.label}</span></label>
        ))}</Tiles>
      ) : category || open ? (
        <select aria-label="Tür" value={type} onChange={e => pick(e.currentTarget.value)}>
          <option value="">Tür seçilmedi</option>
          {CATALOG.map(g => <optgroup key={g.base} label={g.base}>{g.kinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</optgroup>)}
        </select>
      ) : (
        <Tiles key="kategori" label="Fotoğraflı kategoriler">{categories.value.map(c => (
          <label key={c.id} class="kind"><input type="radio" name="kind-cat" checked={false} onChange={() => onCategory(c.id)} /><CatMark c={c} size={64} /><span>{c.name}</span></label>
        ))}</Tiles>
      )}

      {(kind || extra.length > 0) && <div class="spec-grid">
        {kind?.fields.map(x => <Spec key={kind.id + x.label} field={x} value={specs[x.label] ?? ''} onValue={v => onSpecs({ ...specs, [x.label]: v })} />)}
        {extra.map(([l, v], i) => (
          <div key={i} class="spec-own" ref={i === extra.length - 1 ? lastRow : undefined}>
            <Text value={l} aria-label="Özelliğin adı" placeholder="Özellik" maxLength={60} onText={t => onExtra(extra.map((e, j) => (j === i ? [t, v] : e)))} />
            <Text value={v} aria-label={`${l || 'Özellik'} değeri`} placeholder="Değeri" maxLength={200} onText={t => onExtra(extra.map((e, j) => (j === i ? [l, t] : e)))} />
            <Btn kind="quiet" icon="x" label="Bu özelliği kaldır" onClick={() => onExtra(extra.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>}
      {(kind || category) && <button type="button" class="link add-spec" onClick={() => onExtra([...extra, ['', '']])}>Başka özellik ekle</button>}
    </fieldset>
  )
}

function Tiles({ label, children }: { label: string; children: ComponentChildren }) {
  return <div class="kind-tiles" role="radiogroup" aria-label={label}>{children}</div>
}

const OWN = '\u0000'
/** Hazır değerlerden seçilir; listede yoksa elle yazılır. */
function Spec({ field, value, onValue }: { field: SpecField; value: string; onValue: (v: string) => void }) {
  const [own, setOwn] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const typing = own || (!!value && !field.options.includes(value))
  useEffect(() => { if (own && document.activeElement !== ref.current) { ref.current?.focus(); ref.current?.select() } }, [own])
  return (
    <label class="spec">
      <span>{field.label}</span>
      {typing ? (
        <span class="spec-text"><Text ref={ref} value={value} maxLength={200} onText={v => { setOwn(true); onValue(v) }} /><Btn kind="quiet" icon="x" label={`${field.label}: listeden seç`} onClick={() => { setOwn(false); onValue('') }} /></span>
      ) : (
        <select value={value} class={value ? '' : 'unset'} onChange={e => { const v = e.currentTarget.value; if (v === OWN) setOwn(true); else onValue(v) }}>
          <option value="">Seç</option>
          {field.options.map(o => <option key={o} value={o}>{o}</option>)}
          <option value={OWN}>Başka değer yaz…</option>
        </select>
      )}
    </label>
  )
}
