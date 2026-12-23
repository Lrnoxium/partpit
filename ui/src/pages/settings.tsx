import { useState } from 'preact/hooks'
import { call, del, post, put } from '../api.ts'
import type { Category } from '../api.ts'
import { date, isoDay } from '../fmt.ts'
import { Symbol, SYMBOLS } from '../icons.tsx'
import { act, categories, download, href, info, items, narrow, onPhone, openURL, saveSettings, settings, toast } from '../store.ts'
import { LinkSection } from '../parts/link.tsx'
import { KINDS } from '../catalog.ts'
import { PHOTOS } from '../photos.ts'
import type { Photo } from '../photos.ts'
import { ACCENTS, themeOf } from '../theme.ts'
import { ask, Btn, CatMark, Dialog, Field, FileButton, Menu, openDialog, Segmented, Text } from '../ui.tsx'

export function SettingsPage() {
  const theme = themeOf(), accent = settings.value.accent || 'mavi'
  const restore = async (f: File | undefined) => {
    if (!f) return
    if (!(await ask({ title: 'Yedekten geri yüklensin mi?', text: <><b>{f.name}</b> içindeki kayıtlar ve dosyalar şu ankilerin yerine geçecek. {onPhone.value ? 'Şu ankileri saklamak istersen önce “Yedek indir” ile kaydet.' : 'Şu anki veriler silinmez, veri klasöründeki “yedekler” bölümüne taşınır.'}</>, action: 'Geri yükle' }))) return
    act(() => call<{ unpaired: boolean }>('POST', '/restore', f), r => toast(r.unpaired ? `Yedek geri yüklendi. ${onPhone.value ? 'Bilgisayar' : 'Telefon'} bağlantısı kaldırıldı, istersen yeniden bağla.` : 'Yedek geri yüklendi.'))
  }
  return (
    <>
      {narrow.value && <a class="back" href={href('ozet')}>Özet</a>}
      <header class="page-head"><h1>Ayarlar</h1></header>
      <div class="settings">
        <LinkSection />
        <section class="block pad">
          <h2>Görünüm</h2>
          <div class="setting"><span>Tema</span><Segmented label="Tema" value={theme} onChange={v => saveSettings({ theme: v })} options={[{ value: 'system', label: onPhone.value ? 'Telefona uy' : 'Windows’a uy', icon: onPhone.value ? 'phone' : 'screen' }, { value: 'light', label: 'Açık', icon: 'sun' }, { value: 'dark', label: 'Koyu', icon: 'moon' }]} /></div>
          <div class="setting"><span>Renk</span>
            <div class="swatches" role="radiogroup" aria-label="Ana renk">
              {ACCENTS.map(a => <label key={a.id} title={a.label}><input type="radio" name="accent" checked={accent === a.id} onChange={() => saveSettings({ accent: a.id })} aria-label={a.label} /><i style={{ background: a.swatch }} /></label>)}
            </div>
          </div>
        </section>

        <section class="block pad">
          <h2>Yedek ve dışa aktarma</h2>
          <div class="setting"><span>Tam yedek<small>Bütün kayıtlar ve dosyalar tek zip olur. {onPhone.value ? 'İstediğin yere kaydet. Uygulamayı kaldırırsan telefondaki kayıtlar silinir, bu yüzden bilgisayara bağla ya da arada yedek al.' : 'USB belleğe ya da buluta koyabilirsin.'}</small></span><Btn icon="download" onClick={() => download('/api/backup', `Partpit yedek ${isoDay()}.zip`, 'application/zip')}>Yedek indir</Btn></div>
          <div class="setting"><span>Yedekten geri yükle<small>{onPhone.value ? 'Yeni telefona geçerken de bunu kullan.' : 'Yeni bilgisayara geçerken de bunu kullan.'}</small></span><FileButton icon="dbIn" multiple={false} accept=".zip,application/zip" onFiles={f => restore(f[0])}>Yedek seç</FileButton></div>
          <div class="setting"><span>Excel dosyası<small>Stok listesi, projeler ve hareketler ayrı sayfalarda.</small></span><Btn icon="excel" onClick={() => download('/api/export.xlsx', `Partpit stok listesi ${isoDay()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}>Excel’e aktar</Btn></div>
          {!onPhone.value && <div class="setting"><span>Veri klasörü<small class="path">{info.value.dataDir}</small><small>{info.value.lastBackup ? `Son otomatik yedek: ${date(info.value.lastBackup)}. Son 14 gün saklanır.` : 'Kayıtlar günde bir kez kendiliğinden yedeklenir.'}</small></span><Btn icon="folderOpen" onClick={() => act(() => post('/open-data-dir'))}>Klasörü aç</Btn></div>}
        </section>

        <section class="block pad">
          <header class="sub flush"><h2>Kategoriler</h2><Btn small icon="plus" onClick={() => categoryDialog()}>Kategori ekle</Btn></header>
          <ul class="cats">
            {categories.value.map(c => {
              const n = items.value.filter(i => i.categoryId === c.id).length
              return (
                <li key={c.id}>
                  <CatMark c={c} size={32} /><span class="clip">{c.name}</span><small>{n ? `${n} malzeme` : ''}</small>
                  <Menu label={`${c.name} için işlemler`} items={[
                    { label: 'Düzenle', icon: 'pencil', run: () => categoryDialog(c) },
                    { label: 'Sil', icon: 'trash', danger: true, run: async () => {
                      if (!n || (await ask({ title: 'Kategori silinsin mi?', text: `“${c.name}” içindeki ${n} malzeme silinmez, kategorisiz kalır.`, action: 'Kategoriyi sil', danger: true }))) act(() => del(`/categories/${c.id}`), `“${c.name}” kategorisi silindi.`)
                    } },
                  ]} />
                </li>
              )
            })}
          </ul>
        </section>
        <PhotoCredits />
        <p class="hint">Partpit {info.value.version}. {onPhone.value ? 'Kayıtların yalnızca bu telefonda ve bağladığın bilgisayarda durur, internete gönderilmez.' : 'Kayıtların yalnızca bu bilgisayarda ve bağladığın telefonda durur, internete gönderilmez.'} Açık kaynaktır: <button type="button" class="link" onClick={() => openURL('https://github.com/Lrnoxium/partpit')}>kaynak kodu ve lisanslar</button></p>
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
  for (const k of KINDS.values()) if (!used.has(k.photo)) used.set(k.photo, k.label)
  return (
    <section class="block pad">
      <h2>Genel fotoğrafların kaynağı</h2>
      <p class="hint">Kendi fotoğrafını eklemediğin malzemelerde Wikimedia Commons’taki gerçek fotoğraflar görünür. Hepsi kırpılıp küçültüldü; CC BY-SA olanların bu hâlleri de aynı lisansla kullanılabilir.</p>
      <details class="credits" onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>{used.size} fotoğrafın sahibi ve lisansı</summary>
        {open && <ul>{[...used].map(([p, label]) => {
          const [page, title, author, licence] = PHOTOS[p], l = licenceUrl(licence)
          return <li key={p}><b>{label}</b> <button type="button" class="link" onClick={() => openURL(`https://commons.wikimedia.org/?curid=${page}`)}>{title}</button> <small>{author}, {l ? <button type="button" class="link" onClick={() => openURL(l)}>{licence}</button> : licence}</small></li>
        })}</ul>}
      </details>
    </section>
  )
}

const categoryDialog = (c?: Category) => openDialog(close => <CategoryForm category={c} close={close} />)
function CategoryForm({ category, close }: { category?: Category; close: () => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? 'box')
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!name.trim()) return setErr('Kategoriye bir ad ver.')
    if (await act(() => (category ? put(`/categories/${category.id}`, { name, icon }) : post('/categories', { name, icon })), category ? 'Kategori güncellendi.' : 'Kategori eklendi.')) close()
  }
  return (
    <Dialog title={category ? 'Kategoriyi düzenle' : 'Kategori ekle'} width={520} onClose={close} footer={<><Btn onClick={close}>Vazgeç</Btn><Btn kind="primary" type="submit" form="cat-form">{category ? 'Kaydet' : 'Kategori ekle'}</Btn></>}>
      <form id="cat-form" class="form" onSubmit={e => { e.preventDefault(); submit() }}>
        <Field label="Kategorinin adı" error={err}>{id => <Text id={id} data-autofocus value={name} maxLength={60} onText={v => { setErr(''); setName(v) }} />}</Field>
        {category?.base ? <p class="hint">Bu hazır kategoride simge yerine fotoğraf görünür. Adını değiştirsen de türleri ve özellikleri kalır.</p> : <fieldset class="symbols"><legend>Simge</legend>
          {Object.entries(SYMBOLS).map(([k, s]) => <label key={k} title={s.label}><input type="radio" name="icon" checked={icon === k} onChange={() => setIcon(k)} aria-label={s.label} /><Symbol name={k} size={24} /></label>)}
        </fieldset>}
      </form>
    </Dialog>
  )
}
