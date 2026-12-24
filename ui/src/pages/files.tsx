import { useMemo, useState } from 'preact/hooks'
import { del, post, put } from '../api.ts'
import type { Folder, ID } from '../api.ts'
import { folderName, T } from '../dil.ts'
import { matches, size } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { act, files, folders, go, narrow, onPhone, projectById, route, upload } from '../store.ts'
import { ask, Btn, Dialog, DropZone, Empty, Field, FileButton, itemName, Menu, openDialog, Search, Text } from '../ui.tsx'
import { FileRows } from '../parts/files.tsx'

export function FilesPage() {
  const [q, setQ] = useState('')
  const sel = route.value.query.get('klasor') ?? '' // '', 'yok' ya da klasör numarası
  const folder = folders.value.find(f => String(f.id) === sel)
  const pick = (v: string) => go('dosyalar', null, v ? { klasor: v } : undefined)
  const all = files.value
  const n = useMemo(() => { const m = new Map<ID | null, number>(); for (const f of all) m.set(f.folderId, (m.get(f.folderId) ?? 0) + 1); return m }, [all])
  const list = useMemo(() => all.filter(f => (sel === '' || (sel === 'yok' ? !f.folderId : f.folderId === Number(sel)))
    && matches(q, f.name, f.note, f.projectId ? projectById.value.get(f.projectId)?.name : '', f.itemId ? itemName(f.itemId) : '')), [all, sel, q])
  const add = (fs: File[]) => upload(fs, { folderId: folder?.id ?? null })
  const total = list.reduce((t, f) => t + f.size, 0)

  return (
    <DropZone class="page-drop" text={folder ? T('Dosyaları “{name}” klasörüne bırak', { name: folderName(folder.name) }) : T('Dosyaları buraya bırak')} onFiles={add}>
      <header class="page-head">
        <h1>{T('Dosyalar')}</h1>
        {all.length > 0 && <Search value={q} onText={setQ} placeholder={narrow.value ? T('Dosya ara') : T('Dosya, proje veya malzeme ara')} />}
        <span class="grow" />
        <FileButton kind="primary" onFiles={add}>{T('Dosya ekle')}</FileButton>
      </header>
      <div class="files">
        {narrow.value ? <>
          <div class="chips" role="group" aria-label={T('Klasörler')}>
            <FolderChip on={sel === ''} n={all.length} onClick={() => pick('')}>{T('Tümü')}</FolderChip>
            {folders.value.map(f => <FolderChip key={f.id} on={sel === String(f.id)} n={n.get(f.id) ?? 0} onClick={() => pick(String(f.id))}>{folderName(f.name)}</FolderChip>)}
            {!!n.get(null) && folders.value.length > 0 && <FolderChip on={sel === 'yok'} n={n.get(null)!} onClick={() => pick('yok')}>{T('Klasörsüz')}</FolderChip>}
            <button type="button" class="chip" onClick={() => folderDialog()}><Icon name="folderPlus" size={17} />{T('Klasör aç')}</button>
          </div>
          {folder && <div class="folder-bar"><h2 class="clip">{folderName(folder.name)}</h2><FolderMenu f={folder} n={n.get(folder.id) ?? 0} leave={() => pick('')} /></div>}
        </> : <nav class="folders" aria-label={T('Klasörler')}>
          <FolderRow on={sel === ''} n={all.length} onClick={() => pick('')}>{T('Tüm dosyalar')}</FolderRow>
          {folders.value.map(f => (
            <FolderRow key={f.id} on={sel === String(f.id)} n={n.get(f.id) ?? 0} onClick={() => pick(String(f.id))}
              menu={<FolderMenu f={f} n={n.get(f.id) ?? 0} leave={() => { if (sel === String(f.id)) pick('') }} />}>{folderName(f.name)}</FolderRow>
          ))}
          {!!n.get(null) && folders.value.length > 0 && <FolderRow on={sel === 'yok'} n={n.get(null)!} onClick={() => pick('yok')}>{T('Klasörsüz')}</FolderRow>}
          <Btn small kind="quiet" icon="folderPlus" onClick={() => folderDialog()}>{T('Klasör aç')}</Btn>
        </nav>}
        <section class="block grow">
          {list.length > 0 ? <>
            <FileRows files={list} />
            <p class="hint pad">{T('{n} dosya, {size}', { n: list.length, size: size(total) })}</p>
          </> : q ? <Empty icon="search" title={T('Eşleşen dosya yok')}><Btn onClick={() => setQ('')}>{T('Aramayı temizle')}</Btn></Empty> : (
            <Empty icon="folder" title={folder ? T('“{name}” klasörü boş', { name: folderName(folder.name) }) : T('Henüz dosya yok')} text={onPhone.value ? T('Şema, kod, datasheet, 3D model, fotoğraf… Telefondan seç ya da kamerayla çek.') : T('Şema, kod, datasheet, 3D model, fotoğraf… Dosyaları pencereye sürükleyip bırak ya da seç. Bu bilgisayarda saklanırlar.')}>
              <FileButton kind="primary" onFiles={add}>{T('Dosya ekle')}</FileButton>
            </Empty>
          )}
        </section>
      </div>
    </DropZone>
  )
}

function FolderChip({ on, n, onClick, children }: { on: boolean; n: number; onClick: () => void; children: string }) {
  return <button type="button" class="chip" aria-pressed={on} onClick={onClick}>{children}{n > 0 && <small>{n}</small>}</button>
}

function FolderMenu({ f, n, leave }: { f: Folder; n: number; leave: () => void }) {
  return (
    <Menu label={T('{name} klasörü için işlemler', { name: folderName(f.name) })} items={[
      { label: T('Adını değiştir'), icon: 'pencil', run: () => folderDialog(f) },
      { label: T('Klasörü sil'), icon: 'trash', danger: true, run: async () => {
        if (!n || (await ask({ title: T('Klasör silinsin mi?'), text: T('“{name}” içindeki {n} dosya silinmez, klasörsüz kalır.', { name: folderName(f.name), n }), action: T('Klasörü sil'), danger: true }))) {
          leave()
          act(() => del(`/folders/${f.id}`), T('“{name}” klasörü silindi.', { name: folderName(f.name) }))
        }
      } },
    ]} />
  )
}

function FolderRow({ on, n, onClick, menu, children }: { on: boolean; n: number; onClick: () => void; menu?: preact.ComponentChildren; children: string }) {
  return (
    <div class={`folder${on ? ' on' : ''}`}>
      <button type="button" aria-current={on ? 'true' : undefined} onClick={onClick}><Icon name={on ? 'folderOpen' : 'folder'} size={18} /><span class="clip">{children}</span><small>{n || ''}</small></button>
      {menu}
    </div>
  )
}

const folderDialog = (f?: Folder) => openDialog(close => <FolderForm folder={f} close={close} />)
function FolderForm({ folder, close }: { folder?: Folder; close: () => void }) {
  const [name, setName] = useState(folderName(folder?.name ?? ''))
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!name.trim()) return setErr(T('Klasöre bir ad ver.'))
    const r = await act(() => (folder ? put<Folder>(`/folders/${folder.id}`, { name: name.trim() === folderName(folder.name) ? folder.name : name }) : post<Folder>('/folders', { name })))
    if (r) { close(); if (!folder) go('dosyalar', null, { klasor: String(r.id) }) }
  }
  return (
    <Dialog title={folder ? T('Klasörün adını değiştir') : T('Klasör aç')} width={400} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="folder-form">{folder ? T('Kaydet') : T('Klasör aç')}</Btn></>}>
      <form id="folder-form" class="form" onSubmit={e => { e.preventDefault(); submit() }}>
        <Field label={T('Klasörün adı')} error={err}>{id => <Text id={id} data-autofocus value={name} maxLength={60} onText={v => { setErr(''); setName(v) }} />}</Field>
      </form>
    </Dialog>
  )
}
