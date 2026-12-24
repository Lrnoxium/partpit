// Ortak parçalar: düğme, pencere, alan, adım düğmesi, bildirim, boş durum.
import { signal } from '@preact/signals'
import type { ComponentChildren, JSX, Ref, VNode } from 'preact'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Category, Item, StoredFile } from './api.ts'
import { T } from './dil.ts'
import { syncBars } from './bars.ts'
import { groupOf } from './catalog.ts'
import { Icon, Symbol, WiredSymbol } from './icons.tsx'
import type { IconName } from './icons.tsx'
import { fold, parseNum, plain } from './fmt.ts'
import { PHOTOS } from './photos.ts'
import type { Photo } from './photos.ts'
import { allItems, catOf, dismiss, itemHref, narrow, photoOf, state, toasts, uploads } from './store.ts'

// ------------------------------------------------------------------ düğme

type BtnProps = {
  icon?: IconName; kind?: 'primary' | 'plain' | 'quiet' | 'danger'; small?: boolean; label?: string; children?: ComponentChildren
} & Omit<JSX.IntrinsicElements['button'], 'icon' | 'label' | 'children'>

/** children yoksa yalnızca simge gösterir; o zaman label hem ipucu hem erişilebilir addır. */
export function Btn({ icon, kind = 'plain', small, label, children, type = 'button', ...rest }: BtnProps) {
  return (
    <button {...rest} type={type} class={`btn ${kind}${small ? ' small' : ''}${children ? '' : ' only'} ${(rest.class as string) ?? ''}`} aria-label={children ? (rest['aria-label'] as string) : label} title={children ? (rest.title as string) : label}>
      {icon && <Icon name={icon} size={small ? 16 : 18} />}
      {children && <span>{children}</span>}
    </button>
  )
}

// ------------------------------------------------------------------ pencereler

type Render = (close: () => void) => VNode
const dialogs = signal<{ id: number; render: Render }[]>([])
let dialogId = 0
export function openDialog(render: Render) {
  const id = ++dialogId
  dialogs.value = [...dialogs.value, { id, render }]
}
export function Dialogs() {
  return <>{dialogs.value.map(d => <DialogHost key={d.id} render={d.render} close={() => { dialogs.value = dialogs.value.filter(x => x.id !== d.id) }} />)}</>
}
const DialogHost = ({ render, close }: { render: Render; close: () => void }) => render(close)

export function Dialog({ title, onClose, children, footer, width = 560, variant = 'modal', light, head }: {
  title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren; width?: number
  variant?: 'modal' | 'sheet' | 'full'; light?: boolean; head?: ComponentChildren
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    const auto = d.querySelector<HTMLElement>('[data-autofocus]')
    auto?.focus()
    if (auto instanceof HTMLInputElement) auto.select()
    syncBars()
    return () => { requestAnimationFrame(syncBars) }
  }, [])
  return (
    <dialog ref={ref} class={`dialog ${variant}`} style={{ '--w': `${width}px` } as Record<string, string>} aria-labelledby={id}
      onCancel={e => { if (e.target === ref.current) { e.preventDefault(); onClose() } }} onClose={e => { if (e.target === ref.current) onClose() }}
      onMouseDown={e => { if (light && e.target === ref.current) onClose() }}>
      <div class="dialog-in">
        <header class="dialog-head">
          <h2 id={id}>{title}</h2>
          {head}
          <Btn icon="x" kind="quiet" label={T('Kapat')} onClick={onClose} />
        </header>
        <div class="dialog-body">{children}</div>
        {footer && <footer class="dialog-foot">{footer}</footer>}
      </div>
    </dialog>
  )
}

/** Onay sorusu. check verilirse kutunun durumunu da döndürür. */
export function ask(o: { title: string; text?: ComponentChildren; action: string; danger?: boolean; checks?: { key: string; label: string; on?: boolean }[] }) {
  return new Promise<Record<string, boolean> | null>(resolve => {
    openDialog(close => <Ask {...o} done={v => { close(); resolve(v) }} />)
  })
}
function Ask({ title, text, action, danger, checks = [], done }: Parameters<typeof ask>[0] & { done: (v: Record<string, boolean> | null) => void }) {
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(checks.map(c => [c.key, !!c.on])))
  return (
    <Dialog title={title} width={460} onClose={() => done(null)} footer={<>
      <Btn onClick={() => done(null)}>{T('Vazgeç')}</Btn>
      <Btn kind={danger ? 'danger' : 'primary'} data-autofocus onClick={() => done(on)}>{action}</Btn>
    </>}>
      {text && <p class="prose">{text}</p>}
      {checks.map(c => (
        <label class="check" key={c.key}>
          <input type="checkbox" checked={on[c.key]} onChange={e => setOn({ ...on, [c.key]: e.currentTarget.checked })} />
          <span>{c.label}</span>
        </label>
      ))}
    </Dialog>
  )
}

// ------------------------------------------------------------------ form alanları

export function Field({ label, hint, error, children, class: cls = '' }: { label: string; hint?: ComponentChildren; error?: string; children: (id: string) => ComponentChildren; class?: string }) {
  const id = useId()
  return (
    <div class={`field ${cls}`}>
      <label for={id}>{label}</label>
      {children(id)}
      {error ? <p class="field-error" role="alert">{error}</p> : hint ? <p class="hint">{hint}</p> : null}
    </div>
  )
}

type TextProps = {
  value: string; onText: (v: string) => void; id?: string; class?: string; placeholder?: string; maxLength?: number; inputMode?: 'decimal' | 'text'
  list?: string; ref?: Ref<HTMLInputElement>; 'data-autofocus'?: boolean; 'aria-invalid'?: boolean
}
export function Text({ value, onText, ...rest }: TextProps) {
  return <input type="text" autocomplete="off" spellcheck={false} {...(rest as object)} value={value} onInput={e => onText(e.currentTarget.value)} />
}

/** Öneri listeli metin kutusu (konum, satıcı, birim). Telefonda öneriler kutunun altında düğme olur. */
export function Suggest({ options, ...rest }: TextProps & { options: string[] }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  if (narrow.value) {
    const { value, onText } = rest, q = fold(value.trim()), all = !q || options.includes(value)
    const list = options.filter(o => o !== value && (all || fold(o).includes(q))).slice(0, 12)
    return (
      <div onFocusIn={() => setOpen(true)} onFocusOut={() => setOpen(false)}>
        <Text {...rest} />
        {open && list.length > 0 && <div class="suggest" onMouseDown={e => e.preventDefault()}>{list.map(o => <button key={o} type="button" tabIndex={-1} onClick={() => onText(o)}>{o}</button>)}</div>}
      </div>
    )
  }
  return <>
    <Text {...rest} list={id} />
    <datalist id={id}>{options.map(o => <option key={o} value={o} />)}</datalist>
  </>
}

/** Sayaç: kutuya yazılabilir, okla ya da düğmeyle artar. */
export function Stepper({ value, max, unit, onChange, label, big }: { value: number; max: number; unit: string; onChange: (n: number) => void; label: string; big?: boolean }) {
  const [text, setText] = useState(plain(value, 3))
  const [focus, setFocus] = useState(false)
  useEffect(() => { if (!focus) setText(plain(value, 3)) }, [value, focus])
  const commit = () => {
    const n = parseNum(text)
    const whole = unit === 'adet'
    const v = n == null || n < 0 ? value : Math.min(whole ? Math.round(n) : n, max)
    onChange(v)
    setText(plain(v, 3))
  }
  return (
    <div class={`stepper${big ? ' big' : ''}`} role="group" aria-label={label}>
      <button type="button" aria-label={T('Azalt')} onClick={() => onChange(Math.max(0, value - 1))}><Icon name={value <= 1 ? 'x' : 'minus'} size={15} stroke={2.2} /></button>
      <input type="text" inputMode="decimal" aria-label={T('{label} miktarı', { label })} value={text} onFocus={e => { setFocus(true); e.currentTarget.select() }} onInput={e => setText(e.currentTarget.value)}
        onBlur={() => { setFocus(false); commit() }}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
          if (e.key === 'ArrowUp') { e.preventDefault(); const v = Math.min(max, value + 1); onChange(v); setText(plain(v, 3)) }
          if (e.key === 'ArrowDown') { e.preventDefault(); const v = Math.max(0, value - 1); onChange(v); setText(plain(v, 3)) }
        }} />
      <button type="button" aria-label={T('Artır')} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Icon name="plus" size={15} stroke={2.2} /></button>
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="segmented" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={16} />}{o.label}
        </button>
      ))}
    </div>
  )
}

export function Search({ value, onText, placeholder }: { value: string; onText: (v: string) => void; placeholder: string }) {
  return (
    <div class="search">
      <Icon name="search" size={17} />
      <input type="text" data-search aria-label={placeholder} placeholder={placeholder} autocomplete="off" spellcheck={false} value={value} onInput={e => onText(e.currentTarget.value)}
        enterkeyhint="search"
        onKeyDown={e => { if (e.key === 'Escape' && value) { e.preventDefault(); onText('') } if (e.key === 'Enter' && narrow.value) e.currentTarget.blur() }} />
      {value && <button type="button" aria-label={T('Aramayı temizle')} onClick={() => onText('')}><Icon name="x" size={15} /></button>}
    </div>
  )
}

// ------------------------------------------------------------------ açılır menü

export function Menu({ label, items }: { label: string; items: ({ label: string; icon: IconName; run: () => void; danger?: boolean } | false | null | undefined)[] }) {
  const id = useId()
  const pop = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const place = () => {
    const b = btn.current!.getBoundingClientRect(), p = pop.current!
    const h = p.offsetHeight, w = p.offsetWidth
    p.style.left = `${Math.max(8, Math.min(b.right - w, innerWidth - w - 8))}px`
    p.style.top = `${b.bottom + h + 12 > innerHeight ? Math.max(8, b.top - h - 4) : b.bottom + 4}px`
  }
  return (
    <span class="menu-wrap" onClick={e => e.stopPropagation()}>
      <button ref={btn} type="button" class="btn quiet only" aria-label={label} title={label} popovertarget={id}><Icon name="dots" /></button>
      <div ref={pop} id={id} popover="auto" class="menu" onToggle={e => { if ((e as unknown as ToggleEvent).newState === 'open') { place(); pop.current!.querySelector('button')?.focus() } }}
        onKeyDown={e => {
          const all = [...pop.current!.querySelectorAll('button')], i = all.indexOf(document.activeElement as HTMLButtonElement)
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus() }
        }}>
        {items.filter(i => !!i).map(i => (
          <button key={i.label} type="button" class={i.danger ? 'danger' : ''} onClick={() => { pop.current!.hidePopover(); i.run() }}><Icon name={i.icon} size={17} />{i.label}</button>
        ))}
      </div>
    </span>
  )
}

// ------------------------------------------------------------------ malzeme görseli

export const fileUrl = (f: Pick<StoredFile, 'id'>) => `/api/files/${f.id}/content`
export const thumbUrl = (id: number) => `/api/files/${id}/thumb`

// Tarayıcı fotoğrafları bir hafta saklar; bir fotoğraf değişirse sondaki sayı artırılır.
export const photoUrl = (p: Photo) => `/foto/${p}.webp?1`
const WHITE = '#ffffff'

/** Genel fotoğraf; büyük kutuda kırpılmaz, çevresi kendi rengiyle dolar. */
export function GeneralPhoto({ photo, whole }: { photo: Photo; whole?: boolean }) {
  const edge = PHOTOS[photo][4], src = photoUrl(photo)
  if (!whole) return <img src={src} alt="" loading="lazy" decoding="async" />
  return <span class="whole" style={{ background: edge }}><img src={src} alt="" /></span>
}

/** Kategorinin fotoğrafı; kullanıcının kendi kategorisinde seçtiği simge. */
export function CatMark({ c, size = 24 }: { c: Pick<Category, 'base' | 'icon'> | undefined; size?: number }) {
  const g = groupOf(c?.base)
  return g ? <span class="catmark" style={{ width: `${size}px`, height: `${size}px` }}><img src={photoUrl(g.photo)} alt="" loading="lazy" /></span> : <Symbol name={c?.icon ?? 'box'} size={Math.min(size, 24)} />
}

export function Tile({ item, w = 44, h = 44, scale = 1, whole }: { item: Item | undefined; w?: number; h?: number; scale?: number; whole?: boolean }) {
  const box = { width: `${w}px`, height: `${h}px` }
  if (item?.photoId) return <span class="tile photo" style={box}><img src={thumbUrl(item.photoId)} alt="" loading="lazy" /></span>
  const general = item && photoOf(item)
  if (general) return <span class={`tile photo${PHOTOS[general][4] === WHITE ? ' white' : ''}`} style={box}><GeneralPhoto photo={general} whole={whole} />{whole && <small class="tile-tag">{T('Genel fotoğraf')}</small>}</span>
  return <span class="tile" style={box}><WiredSymbol name={(item && catOf(item)?.icon) ?? 'box'} w={w} h={h} scale={scale} /></span>
}

export function StockBadge({ item }: { item: Item }) {
  if (item.qty <= 0) return <span class="badge out">{T('Bitti#stok')}</span>
  if (item.minQty > 0 && item.qty <= item.minQty) return <span class="badge low">{T('Azaldı')}</span>
  return null
}

// ------------------------------------------------------------------ boş durum ve bildirimler

export function Empty({ icon, title, text, children }: { icon: IconName; title: string; text?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <Icon name={icon} size={30} stroke={1.4} />
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children && <div class="row">{children}</div>}
    </div>
  )
}

export function Toasts() {
  const ref = useRef<HTMLDivElement>(null)
  const under = useRef(0)
  const show = toasts.value.length > 0 || uploads.value.length > 0
  useLayoutEffect(() => {
    // Bildirimler açık bir pencerenin de üstünde görünsün diye en üst katmanda durur;
    // sonradan pencere açıldıysa yeniden en üste alınır.
    const el = ref.current!, open = el.matches(':popover-open'), n = document.querySelectorAll('dialog[open]').length
    if (open && (!show || n > under.current)) el.hidePopover()
    if (show && !el.matches(':popover-open')) el.showPopover()
    under.current = n
  })
  return (
    <div class="toasts" popover="manual" ref={ref}>
      {uploads.value.length > 0 && (
        <div class="toast upload" role="status">
          <div>
            {uploads.value.map(u => (
              <div key={u.id} class={`up${u.error ? ' error' : ''}`}>
                <span class="clip">{u.error ?? u.name}</span>
                {u.error ? <button type="button" aria-label={T('Kapat')} onClick={() => { uploads.value = uploads.value.filter(x => x.id !== u.id) }}><Icon name="x" size={15} /></button>
                  : <progress value={u.ratio} max={1} aria-label={T('{name} yükleniyor', { name: u.name })} />}
              </div>
            ))}
          </div>
        </div>
      )}
      {toasts.value.map(t => (
        <div key={t.id} class={`toast ${t.tone}`} role={t.tone === 'error' ? 'alert' : 'status'}>
          <Icon name={t.tone === 'error' ? 'alert' : 'check'} size={18} />
          <span>{t.text}</span>
          {t.action && <button type="button" class="act" onClick={() => { dismiss(t.id); t.action!.run() }}>{t.action.label}</button>}
          <button type="button" class="close" aria-label={T('Kapat')} onClick={() => dismiss(t.id)}><Icon name="x" size={15} /></button>
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ sürükle bırak

/** Üstüne dosya bırakılabilen alan. Klasör bırakılırsa ne yapılacağını söyler. */
export function DropZone({ onFiles, text, children, class: cls = '' }: { onFiles: (f: File[]) => void; text: string; children: ComponentChildren; class?: string }) {
  const [over, setOver] = useState(0)
  const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  return (
    <div class={`dropzone ${cls}${over > 0 ? ' over' : ''}`}
      onDragEnter={e => { if (has(e)) { e.preventDefault(); setOver(n => n + 1) } }}
      onDragLeave={e => { if (has(e)) setOver(n => Math.max(0, n - 1)) }}
      onDragOver={e => { if (has(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy' } }}
      onDrop={e => {
        e.preventDefault()
        setOver(0)
        const list = [...(e.dataTransfer?.items ?? [])].filter(i => i.kind === 'file')
        const dirs = list.filter(i => i.webkitGetAsEntry?.()?.isDirectory).length
        const files = list.filter(i => !i.webkitGetAsEntry?.()?.isDirectory).map(i => i.getAsFile()).filter(f => !!f)
        if (dirs) ask({ title: T('Klasör doğrudan eklenemiyor'), text: T('Klasöre Dosya Gezgini’nde sağ tıkla, sıkıştırılmış (zip) klasöre dönüştür ve zip dosyasını buraya bırak.'), action: T('Anladım') })
        onFiles(files)
      }}>
      {children}
      {over > 0 && <div class="drop-hint"><Icon name="upload" size={26} /><span>{text}</span></div>}
    </div>
  )
}

export function FileButton({ onFiles, children, kind = 'plain', small, accept, multiple = true, icon = 'upload', capture }: {
  onFiles: (f: File[]) => void; children: ComponentChildren; kind?: BtnProps['kind']; small?: boolean; accept?: string; multiple?: boolean; icon?: IconName; capture?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  return <>
    <input ref={ref} type="file" hidden multiple={multiple} accept={accept} capture={capture ? 'environment' : undefined} onChange={e => { onFiles([...(e.currentTarget.files ?? [])]); e.currentTarget.value = '' }} />
    <Btn icon={icon} kind={kind} small={small} onClick={() => ref.current!.click()}>{children}</Btn>
  </>
}

export const ready = () => state.value !== null

/** Malzeme adı; silinmemişse ayrıntısını açan bağlantı. */
export function ItemLink({ id, name, class: cls = '', children }: { id: number; name?: string; class?: string; children?: ComponentChildren }) {
  const i = allItems.value.get(id)
  const text = children ?? name ?? i?.name ?? T('Silinmiş malzeme')
  return i && !i.deleted ? <a class={cls} href={itemHref(id)}>{text}</a> : <span class={cls}>{text}</span>
}
export const itemName = (id: number) => allItems.value.get(id)?.name ?? T('Silinmiş malzeme')
