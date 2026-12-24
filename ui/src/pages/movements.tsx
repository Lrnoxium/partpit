import { useEffect, useMemo, useState } from 'preact/hooks'
import { get } from '../api.ts'
import type { Kind, Movement } from '../api.ts'
import { K, noteText, T, Tx, unitName } from '../dil.ts'
import { addDays, dayLong, isoDay, matches, money, signed, time, unitMoney } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { allItems, errText, go, href, narrow, projectById, projects, route, state, toast } from '../store.ts'
import { Btn, Empty, ItemLink, Search } from '../ui.tsx'
import { isPriceFix, KIND, KindTag, MovementList, ProjectLink } from '../parts/movements.tsx'

const RANGES = [['30', K('Son 30 gün')], ['ay', K('Bu ay')], ['yil', K('Bu yıl')], ['', K('Tüm zamanlar')]] as const
const from = (r: string) => (r === '30' ? addDays(isoDay(), -29) : r === 'ay' ? isoDay().slice(0, 8) + '01' : r === 'yil' ? isoDay().slice(0, 5) + '01-01' : '')

export function MovementsPage() {
  const query = route.value.query
  const itemId = Number(query.get('malzeme')) || 0, projectId = Number(query.get('proje')) || 0
  const [range, setRange] = useState<string>(itemId || projectId ? '' : '30')
  const [kind, setKind] = useState<'' | Kind>('')
  const [q, setQ] = useState('')
  const [list, setList] = useState<Movement[] | null>(null)
  const [limit, setLimit] = useState(300)
  const snapshot = state.value

  useEffect(() => { if (itemId || projectId) setRange('') }, [itemId, projectId])
  useEffect(() => {
    let live = true
    const p = new URLSearchParams({ from: from(range), kind })
    if (itemId) p.set('item', String(itemId))
    if (projectId) p.set('project', String(projectId))
    get<Movement[]>('/movements?' + p).then(m => live && setList(m)).catch(e => { if (live) { setList([]); toast(errText(e), { tone: 'error' }) } })
    return () => { live = false }
  }, [range, kind, itemId, projectId, snapshot])

  const shown = useMemo(() => (list ?? []).filter(m => matches(q, m.itemName, m.projectName, m.note)), [list, q])
  const sum = useMemo(() => {
    const t = { bought: 0, spent: 0 }
    for (const m of shown) {
      if (m.kind === 'in') t.bought += m.qty * m.unitPrice
      if (m.kind === 'spend' || m.kind === 'return') t.spent -= m.qty * m.unitPrice
    }
    return t
  }, [shown])
  const days = useMemo(() => {
    const out: { day: string; rows: Movement[] }[] = []
    for (const m of shown.slice(0, limit)) {
      const d = m.at.slice(0, 10)
      if (out[out.length - 1]?.day === d) out[out.length - 1]!.rows.push(m)
      else out.push({ day: d, rows: [m] })
    }
    return out
  }, [shown, limit])

  const only = itemId ? allItems.value.get(itemId)?.name : undefined
  return (
    <>
      {narrow.value && <a class="back" href={href('ozet')}>{T('Özet')}</a>}
      <header class="page-head">
        <h1>{T('Hareketler')}</h1>
        <Search value={q} onText={setQ} placeholder={narrow.value ? T('Hareketlerde ara') : T('Malzeme, proje veya not ara')} />
      </header>
      <div class="filters">
        <select aria-label={T('Tarih aralığı')} value={range} onChange={e => setRange(e.currentTarget.value)}>{RANGES.map(([v, l]) => <option key={v} value={v}>{T(l)}</option>)}</select>
        <select aria-label={T('İşlem türü')} value={kind} onChange={e => setKind(e.currentTarget.value as Kind)}>
          <option value="">{T('Tüm işlemler')}</option>
          {(Object.keys(KIND) as Kind[]).map(k => <option key={k} value={k}>{T(KIND[k].label)}</option>)}
        </select>
        <select aria-label={T('Proje')} value={projectId || ''} onChange={e => { const v = e.currentTarget.value; go('hareketler', null, v ? { proje: v } : undefined) }}>
          <option value="">{T('Tüm projeler')}</option>
          {projects.value.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {only && <button type="button" class="chip" aria-pressed="true" onClick={() => go('hareketler')}>{only}<Icon name="x" size={14} /></button>}
        <span class="grow" />
        {shown.length > 0 && <p class="sums"><span>{Tx('Alınan <b>{total}</b>', { total: money(sum.bought) })}</span><i /><span>{Tx('Projelerde harcanan <b>{total}</b>', { total: money(sum.spent) })}</span></p>}
      </div>
      {list && shown.length === 0 && (
        <Empty icon="history" title={q || kind || range || itemId || projectId ? T('Bu süzgeçte hareket yok') : T('Henüz stok hareketi yok')} text={T('Malzeme eklediğinde, projede harcadığında ya da iade ettiğinde burada tarihiyle görünür.')}>
          {(q || kind || range || itemId || projectId) ? <Btn onClick={() => { setQ(''); setKind(''); setRange(''); go('hareketler') }}>{T('Tüm hareketleri göster')}</Btn> : null}
        </Empty>
      )}
      {shown.length > 0 && narrow.value && days.map(d => (
        <section class="block" key={d.day}><header class="sub"><h2>{dayLong(d.day)}</h2></header><MovementList list={d.rows} showItem clock /></section>
      ))}
      {shown.length > 0 && !narrow.value && (
        <div class="table-wrap">
          <table class="table log">
            <thead><tr><th>{T('Saat')}</th><th>{T('İşlem')}</th><th class="c-name">{T('Malzeme')}</th><th class="num">{T('Miktar')}</th><th class="num">{T('Birim fiyat')}</th><th class="num">{T('Tutar')}</th><th>{T('Proje')}</th><th>{T('Not')}</th></tr></thead>
            {days.map(d => (
              <tbody key={d.day}>
                <tr class="day"><th colSpan={8} scope="rowgroup">{dayLong(d.day)}</th></tr>
                {d.rows.map(m => (
                  <tr key={m.id}>
                    <td class="muted">{time(m.at)}</td>
                    <td><KindTag m={m} /></td>
                    <td class="c-name"><ItemLink class="strong" id={m.itemId} name={m.itemName} /></td>
                    <td class="num">{isPriceFix(m) ? '' : <><b>{signed(m.qty)}</b> <span class="unit">{unitName(m.unit)}</span></>}</td>
                    <td class="num">{unitMoney(m.unitPrice)}</td>
                    <td class="num">{isPriceFix(m) ? '' : money(Math.abs(m.qty * m.unitPrice))}</td>
                    <td>{m.projectId && projectById.value.has(m.projectId) || m.projectName ? <ProjectLink m={m} /> : ''}</td>
                    <td class="muted">{noteText(m.note)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {shown.length > limit && <div class="more"><Btn onClick={() => setLimit(limit + 300)}>{T('Daha eskileri göster')}</Btn></div>}
    </>
  )
}
