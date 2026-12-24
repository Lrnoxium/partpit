import type { Kind, Movement } from '../api.ts'
import { K, noteText, T, unitName } from '../dil.ts'
import { date, day, money, signed, time, unitMoney } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import type { IconName } from '../icons.tsx'
import { href, projectById } from '../store.ts'
import { ItemLink } from '../ui.tsx'

export const KIND: Record<Kind, { label: string; icon: IconName }> = {
  in: { label: K('Giriş'), icon: 'stockIn' },
  spend: { label: K('Harcama'), icon: 'stockOut' },
  return: { label: K('İade'), icon: 'undo' },
  adjust: { label: K('Sayım'), icon: 'count' },
}

/** Miktarı değişmeyen "sayım" kaydı, elle yapılmış bir fiyat düzeltmesidir. */
export const isPriceFix = (m: Movement) => m.kind === 'adjust' && m.qty === 0

export function KindTag({ m }: { m: Movement }) {
  return <span class={`move-kind ${m.kind}`}><Icon name={KIND[m.kind].icon} size={16} />{isPriceFix(m) ? T('Fiyat') : T(KIND[m.kind].label)}</span>
}

export function ProjectLink({ m }: { m: Movement }) {
  const p = m.projectId ? projectById.value.get(m.projectId) : undefined
  return p ? <a href={href('projeler', p.id)}>{p.name}</a> : <span>{m.projectName}</span>
}

/** Kısa liste: özet sayfası, malzeme ayrıntısı ve telefonda hareketler. */
export function MovementList({ list, showItem, clock }: { list: Movement[]; showItem?: boolean; clock?: boolean }) {
  return (
    <ul class="moves">
      {list.map(m => {
        const label = isPriceFix(m) ? T('Fiyat düzeltmesi') : T(KIND[m.kind].label)
        const parts: preact.ComponentChildren[] = []
        if (showItem) parts.push(m.projectName ? <ProjectLink m={m} /> : label)
        else if (m.kind === 'in' || isPriceFix(m)) parts.push(T('Birim fiyat {price}', { price: unitMoney(m.unitPrice) }))
        else if (m.projectName) parts.push(label)
        if (m.note && m.note !== 'İlk kayıt' && m.note !== KIND[m.kind].label) parts.push(noteText(m.note))
        return (
          <li key={m.id}>
            <span class={`move-icon ${m.kind}`} title={label}><Icon name={KIND[m.kind].icon} size={17} /></span>
            <span class="two-line">
              {showItem ? <ItemLink class="clip strong" id={m.itemId} name={m.itemName} /> : <span class="clip strong">{m.projectName ? <ProjectLink m={m} /> : label}</span>}
              <small class="clip">{parts.map((p, i) => <span key={i}>{i > 0 && ', '}{p}</span>)}</small>
            </span>
            <span class="move-qty">{isPriceFix(m) ? <b>{unitMoney(m.unitPrice)}</b> : <><b>{signed(m.qty)}</b> {unitName(m.unit)}</>}<small title={`${date(m.at)} ${time(m.at)}, ${money(Math.abs(m.qty * m.unitPrice))}`}>{clock ? time(m.at) : day(m.at)}</small></span>
          </li>
        )
      })}
    </ul>
  )
}
