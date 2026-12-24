// Telefon-bilgisayar eşitlemesi: kod telefonda gösterilir, bilgisayara yazılır.
import { useEffect, useState } from 'preact/hooks'
import { call, del, post } from '../api.ts'
import type { LinkPeer, LinkStatus } from '../api.ts'
import { T, Tx } from '../dil.ts'
import { when } from '../fmt.ts'
import { Icon } from '../icons.tsx'
import { localAddresses, native } from '../native.ts'
import { act, errText, href, link, linkPeers, onPhone, refresh, refreshLink, toast } from '../store.ts'
import { ask, Btn, Field, Text } from '../ui.tsx'

export function LinkSection() {
  const s = link.value
  const [adding, setAdding] = useState(false)
  // Telefon, bilgisayarın gittiğini kendiliğinden öğrenemez: bu ekran açıkken ara ara sorulur.
  useEffect(() => { refreshLink(true); const t = setInterval(() => refreshLink(true), 5000); return () => clearInterval(t) }, [])
  if (!s) return null
  const first = s.peers.length === 0
  return (
    <section class="block pad">
      <h2>{onPhone.value ? T('Bilgisayarla eşitle') : T('Telefonla eşitle')}</h2>
      {s.peers.map(p => <Peer key={p.id} p={p} s={s} />)}
      {onPhone.value ? <ShowCode s={s} first={first} />
        : first || adding ? <EnterCode first={first} done={() => setAdding(false)} />
        : <Btn small kind="quiet" icon="plus" onClick={() => setAdding(true)}>{T('Başka telefon bağla')}</Btn>}
    </section>
  )
}

function Peer({ p, s }: { p: LinkPeer; s: LinkStatus }) {
  const phone = s.role === 'phone', prog = s.progress
  const busy = s.busy && p.online
  const status = busy ? (prog ? T('Eşitleniyor, {done}/{total} dosya', { done: prog.done, total: prog.total }) : T('Eşitleniyor'))
    : p.error ? p.error
    : p.online ? (p.lastSync ? T('Bağlı, son eşitleme {time}', { time: when(p.lastSync) }) : T('Bağlı'))
    : p.lastSync ? T('Şu an uzakta, son eşitleme {time}', { time: when(p.lastSync) }) : T('Şu an uzakta')
  const remove = async () => {
    const v = await ask({
      title: T('Bağlantı kaldırılsın mı?'), action: T('Bağlantıyı kaldır'), danger: true,
      text: Tx('<b>{name}</b> ile eşitleme durur. Kayıtlar iki cihazda da olduğu gibi kalır.', { name: p.name }),
    })
    if (v) { await act(() => del(`/link/peers/${encodeURIComponent(p.id)}`), T('Bağlantı kaldırıldı.')); refreshLink() }
  }
  return <>
    <div class="link-peer">
      <span class={`link-badge${p.online ? ' on' : ''}`}><Icon name={phone ? 'screen' : 'phone'} size={22} /></span>
      <span class="two-line">
        <b class="clip">{p.name}</b>
        <small role="status">{status}</small>
        {busy && prog && <progress value={prog.done} max={prog.total} aria-label={T('Dosyalar taşınıyor')} />}
      </span>
      {!phone && <Btn small icon="sync" disabled={s.busy} onClick={sync}>{T('Şimdi eşitle')}</Btn>}
      <Btn small kind="quiet" icon="unlink" label={T('Bağlantıyı kaldır')} onClick={remove} />
    </div>
    {!p.online && !p.error && <p class="hint">{phone ? T('Bilgisayarda Partpit açık ve iki cihaz aynı Wi-Fi’de olunca kendiliğinden eşitlenir.') : T('Telefonda Partpit açık ve iki cihaz aynı Wi-Fi’de olunca kendiliğinden eşitlenir.')}</p>}
    {p.clamped.length > 0 && <p class="notice"><Icon name="alert" size={18} /><span>{Tx('Bu malzemeler iki cihazda da harcanmış ama stok yetmemiş, 0’a çekildi: <b>{names}</b>. Elindekini sayıp düzelt.', { names: p.clamped.join(', ') })}</span></p>}
  </>
}

async function sync() {
  try {
    await post('/link/sync')
    await refresh()
    toast(T('Telefonla eşitlendi.'))
  } catch (e) { toast(errText(e), { tone: 'error' }) }
  refreshLink()
}

// ------------------------------------------------------------------ telefon: kodu göster

function ShowCode({ s, first }: { s: LinkStatus; first: boolean }) {
  const [busy, setBusy] = useState(false)
  // Ekrandan çıkınca telefon ağa kapanır.
  useEffect(() => () => { if (link.value?.code) call('DELETE', '/link/code').then(() => refreshLink()).catch(() => {}) }, [])
  useEffect(() => { native?.ekranAcik(!!s.code); return () => native?.ekranAcik(false) }, [!!s.code])
  const show = async () => {
    setBusy(true)
    try { link.value = await post<LinkStatus>('/link/code') } catch (e) { toast(errText(e), { tone: 'error' }) }
    setBusy(false)
  }
  if (!s.code) return first ? <>
    <p class="prose">{T('Bilgisayarındaki Partpit’i bağla, malzemeler, projeler ve dosyalar iki cihazda da aynı olsun. Aynı Wi-Fi’deyken kendiliğinden eşitlenirler, internet gerekmez.')}</p>
    <div class="row link-start"><Btn kind="primary" icon="screen" disabled={busy} onClick={show}>{T('Bilgisayara bağla')}</Btn></div>
  </> : <Btn small kind="quiet" icon="plus" disabled={busy} onClick={show}>{T('Başka bilgisayar bağla')}</Btn>
  const addr = [...new Set([...localAddresses(), ...s.addresses])]
  return <>
    <ol class="link-steps">
      <li><span>{Tx('Bilgisayarda <b>Partpit</b>’i aç. İki cihazda da aynı sürüm olmalı.')}</span></li>
      <li><span>{Tx('<b>Ayarlar</b> sayfasında <b>Telefonla eşitle</b> bölümünü bul.')}</span></li>
      <li><span>{T('Bu kodu oraya yaz:')}</span></li>
    </ol>
    <p class="link-code" aria-label={`Kod: ${s.code.split('').join(' ')}`}><span>{s.code.slice(0, 4)}</span><span>{s.code.slice(4)}</span></p>
    <p class="hint">{T('Kod {time} saatine kadar geçerli.', { time: when(s.codeUntil) })} {addr.length > 0 ? <>{T('Bilgisayar telefonu bulamazsa bu adresi de yaz:')} <b class="path">{addr.join(T(' ya da '))}</b></> : T('Telefon şu an bir Wi-Fi ağına bağlı görünmüyor.')}</p>
    <div class="row link-start"><Btn onClick={async () => { await call('DELETE', '/link/code').catch(() => {}); refreshLink() }}>{T('Vazgeç')}</Btn></div>
  </>
}

// ------------------------------------------------------------------ bilgisayar: kodu yaz

/** Yazarken ABCD-EFGH biçimine sokar. */
const pretty = (t: string) => { const c = t.toLocaleUpperCase('en').replace(/[^A-Z0-9]/g, '').slice(0, 8); return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c }

function EnterCode({ first, done }: { first: boolean; done: () => void }) {
  const [code, setCode] = useState('')
  const [addr, setAddr] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (busy) return
    if (code.length < 9) return setErr(T('Telefonda görünen 8 karakterli kodu yaz.'))
    setBusy(true)
    setErr('')
    try {
      const p = await post<{ name: string }>('/link/pair', { code, addr })
      toast(T('{name} bağlandı, kayıtlar eşitleniyor.', { name: p.name }))
      done()
    } catch (e) { setErr(errText(e)) }
    setBusy(false)
    refreshLink()
  }
  return (
    <form noValidate onSubmit={e => { e.preventDefault(); submit() }}>
      {first && <p class="prose">{T('Kayıtların telefonda da olsun. İki cihaz aynı Wi-Fi’deyken kendiliğinden eşitlenir, internet gerekmez.')}</p>}
      <ol class="link-steps">
        <li><span>{Tx('Telefona <b>Partpit</b>’i kur ve aç.')}</span></li>
        <li><span>{Tx('Özet ekranının sağ üstünden <b>Ayarlar</b>’a gir, <b>Bilgisayara bağla</b>’ya dokun.')}</span></li>
        <li><span>{T('Telefonda çıkan kodu buraya yaz.')}</span></li>
      </ol>
      <div class="link-form">
        <Field label={T('Telefondaki kod')}>{id => <Text id={id} class="code" value={code} onText={v => { setErr(''); setCode(pretty(v)) }} placeholder="ABCD-EFGH" aria-invalid={!!err} />}</Field>
        <Btn kind="primary" type="submit" disabled={busy}>{busy ? T('Telefon aranıyor…') : T('Bağla')}</Btn>
        {!first && <Btn onClick={done}>{T('Vazgeç')}</Btn>}
      </div>
      {err && <p class="field-error" role="alert">{err}</p>}
      <details class="link-more"><summary>{T('Telefon bulunamıyorsa adresini yaz')}</summary>
        <Field label={T('Telefonda yazan adres')}>{id => <Text id={id} value={addr} onText={setAddr} placeholder="192.168.1.34" />}</Field>
      </details>
    </form>
  )
}

/** Telefonda Özet başlığının altındaki satır. */
export function LinkLine() {
  const p = linkPeers.value[0]
  if (!p) return null
  const s = link.value!
  return <a class="link-line" href={href('ayarlar')}><Icon name="sync" size={15} />{s.busy ? T('Bilgisayarla eşitleniyor') : p.lastSync ? T('Bilgisayarla eşitlendi, {time}', { time: when(p.lastSync) }) : T('Bilgisayar bekleniyor')}</a>
}
