import { useEffect, useRef, useState } from 'preact/hooks'
import { del, put } from '../api.ts'
import type { ID, StoredFile } from '../api.ts'
import { folderName, T, Tx } from '../dil.ts'
import { byName, date, size } from '../fmt.ts'
import { fileIcon, Icon } from '../icons.tsx'
import { native } from '../native.ts'
import { act, download, folders, href, items, linkPeers, narrow, onPhone, openFile, projectById, projects, revealFile, shareFile, wantFile } from '../store.ts'
import { ask, Btn, Dialog, Field, fileUrl, ItemLink, itemName, Menu, openDialog, Text, thumbUrl } from '../ui.tsx'

// Android'in tarayıcı bileşeni PDF gösteremez; telefonda PDF başka uygulamada açılır.
const canPreview = (f: StoredFile) => /^(image\/(?!heic)|video\/|audio\/|text\/|application\/pdf)/.test(f.mime) && !(onPhone.value && f.mime === 'application/pdf')

export function openOrPreview(f: StoredFile) {
  if (f.missing) { if (linkPeers.value.length) wantFile(f); else openFile(f) }
  else if (canPreview(f)) openDialog(close => <Preview file={f} close={close} />)
  else openFile(f)
}
const save = (f: StoredFile) => download(fileUrl(f) + '?indir=1', f.name, f.mime)
const editDialog = (f: StoredFile) => openDialog(close => <FileForm file={f} close={close} />)
async function remove(f: StoredFile) {
  const both = linkPeers.value.length > 0
  const text = onPhone.value
    ? both ? Tx('<b>{name}</b> telefondan ve bağlı bilgisayardan silinecek. Bilgisayarda Geri Dönüşüm Kutusu’na taşınır.', { name: f.name }) : Tx('<b>{name}</b> silinecek. Bu işlem geri alınamaz.', { name: f.name })
    : <>{Tx('<b>{name}</b> uygulamadan kaldırılacak ve Geri Dönüşüm Kutusu’na taşınacak.', { name: f.name })}{both && ' ' + T('Bağlı telefondan da silinir.')}</>
  if (await ask({ title: T('Dosya silinsin mi?'), text, action: T('Dosyayı sil'), danger: true }))
    act(() => del(`/files/${f.id}`), T('{name} silindi.', { name: f.name }))
}

export function FileThumb({ file, big }: { file: StoredFile; big?: boolean }) {
  return (
    <span class={`file-thumb${big ? ' big' : ''}`}>
      {file.hasThumb ? <img src={thumbUrl(file.id)} alt="" loading="lazy" /> : <Icon name={fileIcon(file.name)} size={big ? 34 : 22} stroke={1.5} />}
    </span>
  )
}

/** İçeriği bu cihazda olmayan dosya için ne yazılacağı. */
const absent = (f: StoredFile) => !linkPeers.value.length ? T('Veri klasöründe bulunamadı')
  : f.wanted ? T('İstendi, bağlanınca inecek') : onPhone.value ? T('Bilgisayarda. İndirmek için dokun.') : T('Telefonda, bağlanınca gelecek')

/** Dosya satırları; proje ve malzeme sayfalarında da kullanılır. */
export function FileRows({ files, context }: { files: StoredFile[]; context?: 'project' | 'item' }) {
  return (
    <ul class="file-rows">
      {files.map(f => {
        const p = f.projectId ? projectById.value.get(f.projectId) : undefined
        const folder = folders.value.find(x => x.id === f.folderId)
        return (
          <li key={f.id} class={f.missing ? 'missing' : ''}>
            <button type="button" class="file-main" onClick={() => openOrPreview(f)}>
              <FileThumb file={f} />
              <span class="two-line">
                <b class="clip">{f.name}</b>
                <small class="clip">{f.missing ? `${size(f.size)}. ${absent(f)}` : [size(f.size), folder && folderName(folder.name), narrow.value && context !== 'project' && p?.name, narrow.value && context !== 'item' && f.itemId && itemName(f.itemId), f.note].filter(Boolean).join(', ')}</small>
              </span>
            </button>
            {narrow.value ? null : <>
            {context !== 'project' && <span class="file-link">{p && <a href={href('projeler', p.id)}><Icon name="project" size={15} /><span class="clip">{p.name}</span></a>}</span>}
            {context !== 'item' && <span class="file-link">{f.itemId && <ItemLink id={f.itemId}><Icon name="packages" size={15} /><span class="clip">{itemName(f.itemId)}</span></ItemLink>}</span>}
            <span class="file-date">{date(f.createdAt)}</span>
            <Btn small kind="quiet" onClick={() => openFile(f)} disabled={f.missing} title={T('Windows’taki varsayılan programla aç')}>{T('Aç')}</Btn>
            </>}
            <Menu label={T('{name} için işlemler', { name: f.name })} items={[
              f.missing && linkPeers.value.length > 0 && { label: onPhone.value ? T('Telefona indir') : T('Telefondan iste'), icon: 'cloud', run: () => wantFile(f) },
              !f.missing && onPhone.value && { label: T('Başka uygulamada aç'), icon: 'external', run: () => openFile(f) },
              !f.missing && !!native && { label: T('Paylaş'), icon: 'share', run: () => shareFile(f) },
              !f.missing && !onPhone.value && { label: T('Klasöründe göster'), icon: 'folderOpen', run: () => revealFile(f) },
              !f.missing && { label: onPhone.value ? T('Telefona kaydet') : T('Kopyasını indir'), icon: 'download', run: () => save(f) },
              { label: T('Adını veya yerini değiştir'), icon: 'pencil', run: () => editDialog(f) },
              { label: T('Sil'), icon: 'trash', danger: true, run: () => remove(f) },
            ]} />
          </li>
        )
      })}
    </ul>
  )
}

function FileForm({ file, close }: { file: StoredFile; close: () => void }) {
  const dot = file.name.lastIndexOf('.')
  const ext = dot > 0 ? file.name.slice(dot) : ''
  const [name, setName] = useState(ext ? file.name.slice(0, dot) : file.name)
  const [folderId, setFolder] = useState<ID | null>(file.folderId)
  const [projectId, setProject] = useState<ID | null>(file.projectId)
  const [itemId, setItem] = useState<ID | null>(file.itemId)
  const [note, setNote] = useState(file.note)
  const submit = async () => {
    if (!name.trim()) return
    if (await act(() => put(`/files/${file.id}`, { name: name.trim() + ext, folderId, projectId, itemId, note }), T('Dosya güncellendi.'))) close()
  }
  const num = (e: Event) => Number((e.currentTarget as HTMLSelectElement).value) || null
  return (
    <Dialog title={T('Dosyayı düzenle')} width={520} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="file-form">{T('Kaydet')}</Btn></>}>
      <form id="file-form" class="form" onSubmit={e => { e.preventDefault(); submit() }}>
        <div class="form-grid">
          <Field label={ext ? T('Ad (uzantısı {ext})', { ext }) : T('Ad')} class="wide">{id => <Text id={id} data-autofocus value={name} onText={setName} maxLength={110} />}</Field>
          <Field label={T('Klasör')}>{id => <select id={id} value={folderId ?? ''} onChange={e => setFolder(num(e))}><option value="">{T('Klasörsüz')}</option>{folders.value.map(f => <option key={f.id} value={f.id}>{folderName(f.name)}</option>)}</select>}</Field>
          <Field label={T('Proje')}>{id => <select id={id} value={projectId ?? ''} onChange={e => setProject(num(e))}><option value="">{T('Projeye bağlı değil')}</option>{projects.value.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
          <Field label={T('Malzeme')} class="wide">{id => <select id={id} value={itemId ?? ''} onChange={e => setItem(num(e))}><option value="">{T('Malzemeye bağlı değil')}</option>{[...items.value].sort((a, b) => byName(a.name, b.name)).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select>}</Field>
          <Field label={T('Not')} class="wide">{id => <Text id={id} value={note} onText={setNote} />}</Field>
        </div>
      </form>
    </Dialog>
  )
}

/** Yakınlaştırılabilen görsel: telefonda iki parmak ve çift dokunma, bilgisayarda tekerlek ve çift tık. */
export function ZoomImage({ src, alt }: { src: string; alt: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current!, im = el.querySelector('img')!
    let s = 1, x = 0, y = 0, moved = 0, last = 0
    const pts = new Map<number, { x: number; y: number }>()
    const draw = () => {
      const mx = Math.max(0, (im.offsetWidth * s - el.clientWidth) / 2), my = Math.max(0, (im.offsetHeight * s - el.clientHeight) / 2)
      x = Math.min(mx, Math.max(-mx, x))
      y = Math.min(my, Math.max(-my, y))
      im.style.transform = s === 1 ? '' : `translate(${x}px, ${y}px) scale(${s})`
      el.classList.toggle('in', s > 1)
    }
    const zoom = (k: number, cx: number, cy: number) => {
      const r = el.getBoundingClientRect(), n = Math.min(12, Math.max(1, s * k)), f = n / s
      const dx = cx - r.left - r.width / 2, dy = cy - r.top - r.height / 2
      x = dx - (dx - x) * f
      y = dy - (dy - y) * f
      s = n
      draw()
    }
    const mid = () => { const [a, b] = [...pts.values()]; return { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2, d: Math.hypot(a!.x - b!.x, a!.y - b!.y) } }
    const down = (e: PointerEvent) => { if (!pts.size) moved = 0; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId) }
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId)
      if (!p) return
      const before = pts.size === 2 ? mid() : null
      const dx = e.clientX - p.x, dy = e.clientY - p.y
      moved += Math.abs(dx) + Math.abs(dy)
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (before) { const now = mid(); x += now.x - before.x; y += now.y - before.y; zoom(now.d / (before.d || 1), now.x, now.y) }
      else if (pts.size === 1 && s > 1) { x += dx; y += dy; draw() }
    }
    const up = (e: PointerEvent) => {
      const single = pts.size === 1
      pts.delete(e.pointerId)
      if (e.type !== 'pointerup' || !single || moved > 12) return
      if (e.timeStamp - last < 320) { last = 0; if (s > 1) { s = 1; x = y = 0; draw() } else zoom(3, e.clientX, e.clientY) } else last = e.timeStamp
    }
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY) }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
  }, [])
  return <div class="zoom" ref={box}><img src={src} alt={alt} draggable={false} /></div>
}

function Preview({ file, close }: { file: StoredFile; close: () => void }) {
  const url = fileUrl(file)
  const [text, setText] = useState<string | null>(null)
  const isText = file.mime.startsWith('text/')
  useEffect(() => {
    if (!isText) return
    const LIMIT = 400_000
    fetch(url, { headers: { Range: `bytes=0-${LIMIT - 1}` } }).then(r => r.arrayBuffer()).then(b => {
      let t: string
      try { t = new TextDecoder('utf-8', { fatal: file.size <= LIMIT }).decode(b) } catch { t = new TextDecoder('windows-1254').decode(b) }
      setText(t + (file.size > LIMIT ? '\n\n' + T('… Dosyanın devamı için varsayılan programla aç.') : ''))
    }).catch(() => setText(T('Dosya okunamadı.')))
  }, [])
  return (
    <Dialog title={file.name} variant="full" light onClose={close} head={<span class="preview-actions">
      {onPhone.value ? <>
        <Btn kind="quiet" icon="share" label={T('Paylaş')} onClick={() => shareFile(file)} />
        <Btn kind="quiet" icon="external" label={T('Başka uygulamada aç')} onClick={() => openFile(file)} />
      </> : <>
        <Btn small onClick={() => openFile(file)}>{T('Varsayılan programla aç')}</Btn>
        <Btn small icon="folderOpen" label={T('Klasöründe göster')} onClick={() => revealFile(file)} />
        <Btn small icon="download" label={T('Kopyasını indir')} onClick={() => save(file)} />
      </>}
    </span>}>
      <div class="preview">
        {file.mime.startsWith('image/') && <ZoomImage src={url} alt={file.name} />}
        {file.mime === 'application/pdf' && <iframe src={url} title={file.name} />}
        {file.mime.startsWith('video/') && <video src={url} controls />}
        {file.mime.startsWith('audio/') && <audio src={url} controls />}
        {isText && (text === null ? <p class="hint">{T('Açılıyor…')}</p> : <pre tabIndex={0}>{text}</pre>)}
      </div>
    </Dialog>
  )
}
