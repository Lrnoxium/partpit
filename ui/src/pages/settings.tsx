import { useState } from 'preact/hooks'
import { call, del, post, put } from '../api.ts'
import type { Category } from '../api.ts'
import { lang, LANGS, T, Tx } from '../dil.ts'
import { CURRENCIES, currency, date, isoDay } from '../fmt.ts'
import { Symbol, SYMBOLS } from '../icons.tsx'
import { act, categories, catName, download, href, info, items, narrow, onPhone, openURL, saveSettings, settings, toast } from '../store.ts'
import { LinkSection } from '../parts/link.tsx'
import { kindLabel, KINDS } from '../catalog.ts'
import { PHOTOS } from '../photos.ts'
import type { Photo } from '../photos.ts'
import { ACCENTS, themeOf } from '../theme.ts'
import { ask, Btn, CatMark, Dialog, Field, FileButton, Menu, openDialog, Segmented, Text } from '../ui.tsx'

export function SettingsPage() {
  const theme = themeOf(), accent = settings.value.accent || 'mavi'
  const restore = async (f: File | undefined) => {
    if (!f) return
    if (!(await ask({ title: T('Yedekten geri yüklensin mi?'), text: <>{Tx('<b>{name}</b> içindeki kayıtlar ve dosyalar şu ankilerin yerine geçecek.', { name: f.name })} {onPhone.value ? T('Şu ankileri saklamak istersen önce “Yedek indir” ile kaydet.') : T('Şu anki veriler silinmez, veri klasöründeki “yedekler” bölümüne taşınır.')}</>, action: T('Geri yükle') }))) return
    act(() => call<{ unpaired: boolean }>('POST', '/restore', f), r => toast(!r.unpaired ? T('Yedek geri yüklendi.') : onPhone.value ? T('Yedek geri yüklendi. Bilgisayar bağlantısı kaldırıldı, istersen yeniden bağla.') : T('Yedek geri yüklendi. Telefon bağlantısı kaldırıldı, istersen yeniden bağla.')))
  }
  return (
    <>
      {narrow.value && <a class="back" href={href('ozet')}>{T('Özet')}</a>}
      <header class="page-head"><h1>{T('Ayarlar')}</h1></header>
      <div class="settings">
        <LinkSection />
        <section class="block pad">
          <h2>{T('Görünüm')}</h2>
          <div class="setting"><span>{T('Dil (Language)')}</span><Segmented label={T('Dil (Language)')} value={lang.value} onChange={v => saveSettings({ lang: v })} options={LANGS} /></div>
          <div class="setting"><span>{T('Para birimi')}<small>{T('Yalnızca simge değişir, yazdığın fiyatlar çevrilmez. Her cihazda ayrıca seçilir.')}</small></span><select aria-label={T('Para birimi')} value={currency.value} onChange={e => saveSettings({ currency: e.currentTarget.value })}>{CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
          <div class="setting"><span>{T('Tema')}</span><Segmented label={T('Tema')} value={theme} onChange={v => saveSettings({ theme: v })} options={[{ value: 'system', label: onPhone.value ? T('Telefona uy') : T('Windows’a uy'), icon: onPhone.value ? 'phone' : 'screen' }, { value: 'light', label: T('Açık'), icon: 'sun' }, { value: 'dark', label: T('Koyu'), icon: 'moon' }]} /></div>
          <div class="setting"><span>{T('Renk')}</span>
            <div class="swatches" role="radiogroup" aria-label={T('Ana renk')}>
              {ACCENTS.map(a => <label key={a.id} title={T(a.label)}><input type="radio" name="accent" checked={accent === a.id} onChange={() => saveSettings({ accent: a.id })} aria-label={T(a.label)} /><i style={{ background: a.swatch }} /></label>)}
            </div>
          </div>
        </section>

        <section class="block pad">
          <h2>{T('Yedek ve dışa aktarma')}</h2>
          <div class="setting"><span>{T('Tam yedek')}<small>{T('Bütün kayıtlar ve dosyalar tek zip olur.')} {onPhone.value ? T('İstediğin yere kaydet. Uygulamayı kaldırırsan telefondaki kayıtlar silinir, bu yüzden bilgisayara bağla ya da arada yedek al.') : T('USB belleğe ya da buluta koyabilirsin.')}</small></span><Btn icon="download" onClick={() => download('/api/backup', T('Partpit yedek {date}.zip', { date: isoDay() }), 'application/zip')}>{T('Yedek indir')}</Btn></div>
          <div class="setting"><span>{T('Yedekten geri yükle')}<small>{onPhone.value ? T('Yeni telefona geçerken de bunu kullan.') : T('Yeni bilgisayara geçerken de bunu kullan.')}</small></span><FileButton icon="dbIn" multiple={false} accept=".zip,application/zip" onFiles={f => restore(f[0])}>{T('Yedek seç')}</FileButton></div>
          <div class="setting"><span>{T('Excel dosyası')}<small>{T('Stok listesi, projeler ve hareketler ayrı sayfalarda.')}</small></span><Btn icon="excel" onClick={() => download('/api/export.xlsx', T('Partpit stok listesi {date}.xlsx', { date: isoDay() }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}>{T('Excel’e aktar')}</Btn></div>
          {!onPhone.value && <div class="setting"><span>{T('Veri klasörü')}<small class="path">{info.value.dataDir}</small><small>{info.value.lastBackup ? T('Son otomatik yedek: {date}. Son 14 gün saklanır.', { date: date(info.value.lastBackup) }) : T('Kayıtlar günde bir kez kendiliğinden yedeklenir.')}</small></span><Btn icon="folderOpen" onClick={() => act(() => post('/open-data-dir'))}>{T('Klasörü aç')}</Btn></div>}
        </section>

        <section class="block pad">
          <header class="sub flush"><h2>{T('Kategoriler')}</h2><Btn small icon="plus" onClick={() => categoryDialog()}>{T('Kategori ekle')}</Btn></header>
          <ul class="cats">
            {categories.value.map(c => {
              const n = items.value.filter(i => i.categoryId === c.id).length
              return (
                <li key={c.id}>
                  <CatMark c={c} size={32} /><span class="clip">{catName(c)}</span><small>{n ? T('{n} malzeme', { n }) : ''}</small>
                  <Menu label={T('{name} için işlemler', { name: catName(c) })} items={[
                    { label: T('Düzenle'), icon: 'pencil', run: () => categoryDialog(c) },
                    { label: T('Sil'), icon: 'trash', danger: true, run: async () => {
                      if (!n || (await ask({ title: T('Kategori silinsin mi?'), text: T('“{name}” içindeki {n} malzeme silinmez, kategorisiz kalır.', { name: catName(c), n }), action: T('Kategoriyi sil'), danger: true }))) act(() => del(`/categories/${c.id}`), T('“{name}” kategorisi silindi.', { name: catName(c) }))
                    } },
                  ]} />
                </li>
              )
            })}
          </ul>
        </section>
        <PhotoCredits />
        <p class="hint">Partpit {info.value.version}. {onPhone.value ? T('Kayıtların yalnızca bu telefonda ve bağladığın bilgisayarda durur, internete gönderilmez.') : T('Kayıtların yalnızca bu bilgisayarda ve bağladığın telefonda durur, internete gönderilmez.')} {T('Açık kaynaktır:')} <button type="button" class="link" onClick={() => openURL('https://github.com/Lrnoxium/partpit')}>{T('kaynak kodu ve lisanslar')}</button></p>
      </div>
    </>
  )
}

const licenceUrl = (l: string) => {
  const m = /^CC (BY(?:-SA)?) ([\d.]+)( DE)?$/.exec(l)
  return m ? `https://creativecommons.org/licenses/${m[1]!.toLowerCase()}/${m[2]}/${m[3] ? 'de/' : ''}` : l === 'CC0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : ''
}
/** Genel fotoğrafların sahipleri ve lisansları. */
function PhotoCredits() {
  const [open, setOpen] = useState(false)
  const used = new Map<Photo, string>()
  for (const k of KINDS.values()) if (!used.has(k.photo)) used.set(k.photo, kindLabel(k))
  return (
    <section class="block pad">
      <h2>{T('Genel fotoğrafların kaynağı')}</h2>
      <p class="hint">{T('Kendi fotoğrafını eklemediğin malzemelerde Wikimedia Commons’taki gerçek fotoğraflar görünür. Hepsi kırpılıp küçültüldü; CC BY-SA olanların bu hâlleri de aynı lisansla kullanılabilir.')}</p>
      <details class="credits" onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>{T('{n} fotoğrafın sahibi ve lisansı', { n: used.size })}</summary>
        {open && <ul>{[...used].map(([p, label]) => {
          const [page, title, author, licence] = PHOTOS[p], l = licenceUrl(licence)
          return <li key={p}><b>{label}</b> <button type="button" class="link" onClick={() => openURL(`https://commons.wikimedia.org/?curid=${page}`)}>{title}</button> <small>{author}, {l ? <button type="button" class="link" onClick={() => openURL(l)}>{licence}</button> : T(licence)}</small></li>
        })}</ul>}
      </details>
    </section>
  )
}

const categoryDialog = (c?: Category) => openDialog(close => <CategoryForm category={c} close={close} />)
function CategoryForm({ category, close }: { category?: Category; close: () => void }) {
  const [name, setName] = useState(category ? catName(category) : '')
  const [icon, setIcon] = useState(category?.icon ?? 'box')
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!name.trim()) return setErr(T('Kategoriye bir ad ver.'))
    // Hazır kategorinin adına dokunulmadıysa kayıttaki hâli kalır, öteki dilde de çevrilebilsin.
    const own = category && name.trim() === catName(category) ? category.name : name
    if (await act(() => (category ? put(`/categories/${category.id}`, { name: own, icon }) : post('/categories', { name, icon })), category ? T('Kategori güncellendi.') : T('Kategori eklendi.'))) close()
  }
  return (
    <Dialog title={category ? T('Kategoriyi düzenle') : T('Kategori ekle')} width={520} onClose={close} footer={<><Btn onClick={close}>{T('Vazgeç')}</Btn><Btn kind="primary" type="submit" form="cat-form">{category ? T('Kaydet') : T('Kategori ekle')}</Btn></>}>
      <form id="cat-form" class="form" onSubmit={e => { e.preventDefault(); submit() }}>
        <Field label={T('Kategorinin adı')} error={err}>{id => <Text id={id} data-autofocus value={name} maxLength={60} onText={v => { setErr(''); setName(v) }} />}</Field>
        {category?.base ? <p class="hint">{T('Bu hazır kategoride simge yerine fotoğraf görünür. Adını değiştirsen de türleri ve özellikleri kalır.')}</p> : <fieldset class="symbols"><legend>{T('Simge')}</legend>
          {Object.entries(SYMBOLS).map(([k, s]) => <label key={k} title={T(s.label)}><input type="radio" name="icon" checked={icon === k} onChange={() => setIcon(k)} aria-label={T(s.label)} /><Symbol name={k} size={24} /></label>)}
        </fieldset>}
      </form>
    </Dialog>
  )
}
