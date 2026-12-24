import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { call, post, put } from '../api.ts'
import type { Project, Status } from '../api.ts'
import { T, Tx, unitName } from '../dil.ts'
import { byName, date, day, isoDay, matches, money, qty as fq, unitMoney } from '../fmt.ts'
import { act, allItems, costOf, errText, filesByProject, go, href, narrow, onPhone, projectById, projects, route, saveSettings, state, STATUS, STATUS_ORDER, toast, upload, usesByProject } from '../store.ts'
import { ask, Btn, Dialog, DropZone, Empty, Field, FileButton, ItemLink, Menu, openDialog, Search, Segmented, Text, Tile } from '../ui.tsx'
import { FileRows } from '../parts/files.tsx'
import { returnDialog } from '../parts/stockform.tsx'

export const projectDialog = (p?: Project) => openDialog(close => <ProjectForm project={p} close={close} />)

export function StatusTag({ status }: { status: Status }) { return <span class={`status ${status}`}>{T(STATUS[status])}</span> }

export function ProjectsPage() {
  const [q, setQ] = useState('')
  const all = projects.value
  const has = (s: string) => all.some(p => p.status === s)
  const [tab, setTab] = useState<'all' | Status>('all')
  const list = useMemo(() => all.filter(p => (tab === 'all' || p.status === tab) && matches(q, p.name, p.description, p.notes))
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || (a.updatedAt < b.updatedAt ? 1 : -1)), [all, tab, q])

  if (!all.length) return (
    <>
      <header class="page-head"><h1>{T('Projeler')}</h1></header>
      <Empty icon="project" title={T('Henüz proje yok')} text={T('Proje açınca hangi malzemeden kaç tane gittiği, kaça mal olduğu ve dosyaları bir arada durur.')}>
        <Btn kind="primary" icon="plus" onClick={() => projectDialog()}>{T('Proje aç')}</Btn>
      </Empty>
    </>
  )
  return (
    <>
      <header class="page-head">
        <h1>{T('Projeler')}</h1>
        <Search value={q} onText={setQ} placeholder={T('Proje ara')} />
        <Btn kind="primary" icon="plus" onClick={() => projectDialog()}>{T('Proje aç')}</Btn>
      </header>
      {STATUS_ORDER.filter(has).length > 1 && <Segmented label={T('Durum')} value={tab} onChange={setTab} options={[{ value: 'all' as const, label: T('Tümü') }, ...STATUS_ORDER.filter(has).map(s => ({ value: s, label: T(STATUS[s]) }))]} />}
      {list.length === 0 ? <Empty icon="search" title={T('Eşleşen proje yok')}><Btn onClick={() => { setQ(''); setTab('all') }}>{T('Süzgeci temizle')}</Btn></Empty> : (
        <ul class="projects">
          {list.map(p => {
            const uses = usesByProject.value.get(p.id) ?? [], nFiles = filesByProject.value.get(p.id)?.length ?? 0
            return (
              <li key={p.id}>
                <a class="project" href={href('projeler', p.id)}>
                  <span class="project-top"><b>{p.name}</b><StatusTag status={p.status} /></span>
                  <span class="project-desc">{p.description}</span>
                  <span class="project-tiles" aria-hidden="true">{uses.slice(0, 6).map(u => <Tile key={u.itemId} item={allItems.value.get(u.itemId)} w={40} h={40} />)}{uses.length > 6 && <span class="more-n">+{uses.length - 6}</span>}</span>
                  <span class="project-foot"><span>{uses.length ? T('{n} çeşit malzeme', { n: uses.length }) : T('Malzeme harcanmadı')}{nFiles ? ', ' + T('{n} dosya', { n: nFiles }) : ''}</span><b>{money(costOf(uses))}</b></span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

export function ProjectPage() {
  const p = projectById.value.get(route.value.id!)
  if (!p) return <Empty icon="project" title={T('Bu proje bulunamadı')} text={T('Silinmiş olabilir.')}><Btn onClick={() => go('projeler')}>{T('Projelere dön')}</Btn></Empty>
  return <ProjectView key={p.id} p={p} />
}

function ProjectView({ p }: { p: Project }) {
  const uses = usesByProject.value.get(p.id) ?? []
  const files = filesByProject.value.get(p.id) ?? []
  const save = (patch: Partial<Project>, ok: string) => act(() => put(`/projects/${p.id}`, { name: p.name, description: p.description, status: p.status, startedOn: p.startedOn, finishedOn: p.finishedOn, ...patch }), ok)
  const collect = async () => { await saveSettings({ cartProject: String(p.id) }); go('malzemeler') }
  const addFiles = (f: File[]) => upload(f, { projectId: p.id })
  const remove = async () => {
    const v = await ask({
      title: T('Proje silinsin mi?'), text: Tx('<b>{name}</b> silinecek. Stok hareketlerinin geçmişi kalır.', { name: p.name }), action: T('Projeyi sil'), danger: true,
      checks: [
        ...(uses.length ? [{ key: 'return', label: T('Harcanan {n} çeşit malzemeyi stoğa geri koy', { n: uses.length }) }] : []),
        ...(files.length ? [{ key: 'files', label: T('Projenin {n} dosyasını da sil (silmezsen Dosyalar’da kalır)', { n: files.length }) }] : []),
      ],
    })
    if (!v) return
    go('projeler')
    act(() => call('DELETE', `/projects/${p.id}?return=${v.return ? 1 : 0}&files=${v.files ? 1 : 0}`), T('{name} silindi.', { name: p.name }))
  }

  return (
    <DropZone class="page-drop" text={T('Dosyaları “{name}” projesine bırak', { name: p.name })} onFiles={addFiles}>
      <a class="back" href={href('projeler')}>{T('Projeler')}</a>
      <header class="page-head project-head">
        <h1>{p.name}</h1>
        <select class={`status-select ${p.status}`} aria-label={T('Proje durumu')} value={p.status} onChange={e => { const s = e.currentTarget.value as Status; save({ status: s }, T('Durum: {status}.', { status: T(STATUS[s]) })) }}>
          {STATUS_ORDER.map(s => <option key={s} value={s}>{T(STATUS[s])}</option>)}
        </select>
        <span class="grow" />
        <Btn kind="primary" icon="basket" onClick={collect}>{T('Malzeme topla')}</Btn>
        <Menu label={T('Proje işlemleri')} items={[
          { label: T('Düzenle'), icon: 'pencil', run: () => projectDialog(p) },
          { label: T('Hareketleri'), icon: 'history', run: () => go('hareketler', null, { proje: String(p.id) }) },
          { label: T('Sil'), icon: 'trash', danger: true, run: remove },
        ]} />
      </header>
      {p.description && <p class="lead">{p.description}</p>}

      <dl class="strip">
        <div><dt>{T('Malzeme maliyeti')}</dt><dd>{money(costOf(uses))}</dd></div>
        <div><dt>{T('Harcanan çeşit')}</dt><dd>{uses.length}</dd></div>
        <div><dt>{T('Başlangıç')}</dt><dd>{date(p.startedOn)}</dd></div>
        {p.finishedOn ? <div><dt>{T('Bitiş')}</dt><dd>{date(p.finishedOn)}</dd></div> : <div><dt>{T('Son değişiklik')}</dt><dd>{day(p.updatedAt)}</dd></div>}
      </dl>

      <section class="block">
        <header class="sub"><h2>{T('Harcanan malzemeler')}</h2></header>
        {uses.length === 0 ? <p class="hint pad">{T('Bu projede henüz malzeme harcanmadı. “Malzeme topla” ile stoktan seç, sepette “Harca” de.')}</p> : narrow.value ? (
          <ul class="cards uses-cards">{[...uses].sort((a, b) => byName(allItems.value.get(a.itemId)?.name ?? '', allItems.value.get(b.itemId)?.name ?? '')).map(u => {
            const i = allItems.value.get(u.itemId)
            return i && (
              <li key={u.itemId}>
                <Tile item={i} w={54} h={68} scale={1.25} />
                <span class="two-line"><ItemLink class="strong" id={i.id} /><small class="clip">{i.deleted ? T('Stok listesinden silinmiş') : T('Stokta {qty} {unit} kaldı', { qty: fq(i.qty), unit: unitName(i.unit) })}</small></span>
                <span class="card-qty"><b>{fq(u.qty)} <small>{unitName(i.unit)}</small></b><small>{money(u.cost)}</small></span>
                <Btn kind="quiet" icon="undo" label={T('{name} iade et', { name: i.name })} onClick={() => returnDialog(p, i, u)} />
              </li>
            )
          })}</ul>
        ) : (
          <div class="table-wrap"><table class="table uses">
            <thead><tr><th class="c-name">{T('Malzeme')}</th><th class="num">{T('Miktar')}</th><th class="num">{T('Birim fiyat')}</th><th class="num">{T('Tutar')}</th><th class="c-date">{T('Son kullanım')}</th><th><span class="sr">{T('İşlem')}</span></th></tr></thead>
            <tbody>{[...uses].sort((a, b) => byName(allItems.value.get(a.itemId)?.name ?? '', allItems.value.get(b.itemId)?.name ?? '')).map(u => {
              const i = allItems.value.get(u.itemId)
              return i && (
                <tr key={u.itemId}>
                  <td class="c-name"><span class="name-cell"><Tile item={i} w={48} h={56} scale={1.1} /><span class="two-line"><ItemLink class="clip strong" id={i.id} /><small class="clip">{i.deleted ? T('Stok listesinden silinmiş') : T('Stokta {qty} {unit} kaldı', { qty: fq(i.qty), unit: unitName(i.unit) })}</small></span></span></td>
                  <td class="num"><b>{fq(u.qty)}</b> <span class="unit">{unitName(i.unit)}</span></td>
                  <td class="num">{unitMoney(u.cost / u.qty)}</td>
                  <td class="num">{money(u.cost)}</td>
                  <td class="c-date">{day(u.lastAt)}</td>
                  <td class="num"><Btn small kind="quiet" icon="undo" onClick={() => returnDialog(p, i, u)}>{T('İade et')}</Btn></td>
                </tr>
              )
            })}</tbody>
            <tfoot><tr><td>{T('Toplam')}</td><td /><td /><td class="num"><b>{money(costOf(uses))}</b></td><td class="c-date" /><td /></tr></tfoot>
          </table></div>
        )}
      </section>

      <section class="block">
        <header class="sub"><h2>{T('Dosyalar')}</h2><FileButton small onFiles={addFiles}>{T('Dosya ekle')}</FileButton></header>
        {files.length ? <FileRows files={files} context="project" /> : <p class="hint pad">{T('Şema, kod, 3D model ya da fotoğraf.')}{!onPhone.value && ' ' + T('Dosyaları bu sayfaya sürükleyip bırakabilirsin.')}</p>}
      </section>

      <Notes p={p} />
    </DropZone>
  )
}

/** Notlar yazdıkça kaydedilir. */
function Notes({ p }: { p: Project }) {
  const [text, setText] = useState(p.notes)
  const [status, setStatus] = useState<'' | 'saving' | 'saved'>('')
  const last = useRef(p.notes)
  const timer = useRef(0)
  const latest = useRef(text)
  latest.current = text
  const flush = async () => {
    clearTimeout(timer.current)
    const t = latest.current
    if (t === last.current) return
    last.current = t
    try {
      await put(`/projects/${p.id}/notes`, { notes: t })
      if (state.value) state.value = { ...state.value, projects: state.value.projects.map(x => (x.id === p.id ? { ...x, notes: t } : x)) }
      setStatus('saved')
    } catch (e) { last.current = '\0'; toast(errText(e), { tone: 'error' }); setStatus('') }
  }
  useEffect(() => {
    const leave = () => { flush() }
    addEventListener('pagehide', leave)
    addEventListener('kapaniyor', leave) // pencere kapanırken (window_windows.go) gelir
    return () => { removeEventListener('pagehide', leave); removeEventListener('kapaniyor', leave); flush() }
  }, [])
  return (
    <section class="block">
      <header class="sub"><h2><label for="proje-not">{T('Notlar')}</label></h2><span class="hint" role="status">{status === 'saving' ? T('Kaydediliyor…') : status === 'saved' ? T('Kaydedildi') : ''}</span></header>
      <textarea id="proje-not" class="notes" rows={5} value={text} placeholder={T('Bağlantılar, ölçüler, yapılacaklar…')}
        onInput={e => { setText(e.currentTarget.value); setStatus('saving'); clearTimeout(timer.current); timer.current = window.setTimeout(flush, 700) }} onBlur={flush} />
    </section>
  )
}

function ProjectForm({ project, close }: { project?: Project; close: () => void }) {
  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [status, setStatus] = useState<Status>(project?.status ?? 'active')
  const [startedOn, setStarted] = useState(project?.startedOn ?? isoDay())
  const [finishedOn, setFinished] = useState(project?.finishedOn ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!name.trim()) return setErr(T('Projeye bir ad ver.'))
    if (busy) return
    setBusy(true)
    const input = { name, description, status, startedOn, finishedOn: status === 'done' ? finishedOn : '' }
    const r = await act(() => (project ? put<Project>(`/projects/${project.id}`, input) : post<Project>('/projects', input)), project ? T('Proje güncellendi.') : undefined)
    setBusy(false)
    if (r) { close(); if (!project) go('projeler', r.id) }
  }
  return (
    <Dialog title={project ? T('Projeyi düzenle') : T('Proje aç')} width={520} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="project-form" disabled={busy}>{project ? T('Kaydet') : T('Proje aç')}</Btn></>}>
      <form id="project-form" class="form" noValidate onSubmit={e => { e.preventDefault(); submit() }}>
        <div class="form-grid">
          <Field label={T('Projenin adı')} class="wide" error={err}>{id => <Text id={id} data-autofocus value={name} onText={v => { setErr(''); setName(v) }} maxLength={120} />}</Field>
          <Field label={T('Açıklama')} class="wide">{id => <textarea id={id} rows={3} value={description} onInput={e => setDescription(e.currentTarget.value)} />}</Field>
          <Field label={T('Durum')}>{id => <select id={id} value={status} onChange={e => setStatus(e.currentTarget.value as Status)}>{STATUS_ORDER.map(s => <option key={s} value={s}>{T(STATUS[s])}</option>)}</select>}</Field>
          <Field label={T('Başlangıç')}>{id => <input id={id} type="date" value={startedOn} max="2099-12-31" onInput={e => setStarted(e.currentTarget.value)} />}</Field>
          {status === 'done' && <Field label={T('Bitiş')}>{id => <input id={id} type="date" value={finishedOn || isoDay()} max="2099-12-31" onInput={e => setFinished(e.currentTarget.value)} />}</Field>}
        </div>
      </form>
    </Dialog>
  )
}
