// Android'de başka uygulamadan "Paylaş" ile gelen dosya ve bağlantılar.
import { useState } from 'preact/hooks'
import type { ID } from '../api.ts'
import { folderName, T } from '../dil.ts'
import { fileIcon, Icon } from '../icons.tsx'
import { folders, projects, STATUS_ORDER, toast, upload } from '../store.ts'
import { Btn, Dialog, Field, openDialog } from '../ui.tsx'
import { itemDialog } from './itemform.tsx'

export interface Shared { url: string; name: string; type: string }

export const receiveShared = (list: Shared[]) => { if (list.length) openDialog(close => <SharedForm list={list} close={close} />) }

/** Paylaşılan ürün bağlantısı yeni malzeme formunu doldurur. */
export function receiveText(text: string, title: string) {
  const link = /https?:\/\/[^\s<>"]+/.exec(text)?.[0] ?? ''
  const name = (title || text.replace(link, '')).replace(/\s+/g, ' ').trim().slice(0, 160)
  if (link || name) itemDialog(undefined, { link, name })
}

function SharedForm({ list, close }: { list: Shared[]; close: () => void }) {
  const [projectId, setProject] = useState<ID | null>(null)
  const [folderId, setFolder] = useState<ID | null>(null)
  const [busy, setBusy] = useState(false)
  const num = (e: Event) => Number((e.currentTarget as HTMLSelectElement).value) || null
  const save = async () => {
    if (busy) return
    setBusy(true)
    const got: File[] = []
    for (const s of list) {
      try {
        const r = await fetch(s.url)
        if (!r.ok) throw new Error(String(r.status))
        got.push(new File([await r.blob()], s.name, { type: s.type }))
      } catch { toast(T('“{name}” okunamadı. Dosyayı paylaşan uygulamadan yeniden gönder.', { name: s.name }), { tone: 'error' }) }
    }
    close()
    upload(got, { projectId, folderId })
  }
  return (
    <Dialog title={list.length === 1 ? T('Dosyayı kaydet') : T('{n} dosyayı kaydet', { n: list.length })} width={480} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="shared-form" disabled={busy}>{T('Kaydet')}</Btn></>}>
      <form id="shared-form" class="form" onSubmit={e => { e.preventDefault(); save() }}>
        <ul class="shared">{list.map(s => <li key={s.url}><Icon name={fileIcon(s.name)} size={20} /><span class="clip">{s.name}</span></li>)}</ul>
        <Field label={T('Proje')}>{id => <select id={id} value={projectId ?? ''} onChange={e => setProject(num(e))}><option value="">{T('Projeye bağlama')}</option>{[...projects.value].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
        <Field label={T('Klasör')}>{id => <select id={id} value={folderId ?? ''} onChange={e => setFolder(num(e))}><option value="">{T('Klasörsüz')}</option>{folders.value.map(f => <option key={f.id} value={f.id}>{folderName(f.name)}</option>)}</select>}</Field>
      </form>
    </Dialog>
  )
}
