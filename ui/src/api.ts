import { T } from './dil.ts'

export type ID = number

export interface Item {
  id: ID; name: string; categoryId: ID | null; partNo: string; qty: number; unit: string; minQty: number; unitPrice: number
  location: string; supplier: string; link: string; notes: string; photoId: ID | null; recordedOn: string
  type: string; specs: [string, string][]; createdAt: string; updatedAt: string; deleted: boolean
}
export type ItemInput = Pick<Item, 'name' | 'categoryId' | 'partNo' | 'qty' | 'unit' | 'minQty' | 'unitPrice' | 'location' | 'supplier' | 'link' | 'notes' | 'recordedOn' | 'type' | 'specs'>
export interface Category { id: ID; name: string; icon: string; position: number; /** hazır kategorinin ilk adı; kullanıcınınkilerde boş */ base: string }
export type Status = 'planned' | 'active' | 'paused' | 'done'
export interface Project {
  id: ID; name: string; description: string; notes: string; status: Status; startedOn: string; finishedOn: string; createdAt: string; updatedAt: string
}
export interface Use { projectId: ID; itemId: ID; qty: number; cost: number; lastAt: string }
export interface CartLine { itemId: ID; qty: number }
export interface Folder { id: ID; name: string; position: number }
export interface StoredFile {
  id: ID; name: string; size: number; mime: string; kind: 'file' | 'photo'; folderId: ID | null; projectId: ID | null; itemId: ID | null
  note: string; createdAt: string; hasThumb: boolean; missing: boolean; wanted: boolean
}
export type Kind = 'in' | 'spend' | 'return' | 'adjust'
export interface Movement {
  id: ID; batch: string; itemId: ID; itemName: string; unit: string; projectId: ID | null; projectName: string; kind: Kind
  qty: number; unitPrice: number; note: string; at: string
}
export interface State {
  items: Item[]; categories: Category[]; projects: Project[]; uses: Use[]; cart: CartLine[]; folders: Folder[]; files: StoredFile[]
  recent: Movement[]; settings: Record<string, string>; info: { version: string; dataDir: string; lastBackup: string; platform: string }
}
export interface LinkPeer { id: string; name: string; addr: string; lastSync: number; online: boolean; error: string; clamped: string[] }
export interface LinkStatus {
  role: 'pc' | 'phone'; name: string; port: number; error: string; code: string; codeUntil: number; addresses: string[]
  peers: LinkPeer[]; busy: boolean; progress: { done: number; total: number; name: string } | null
}
export interface SpendResult { batch: string; projectId: ID; project: string; lines: number; cost: number }

export class ApiError extends Error {}

export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      headers: body === undefined || body instanceof Blob ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(T('Uygulamayla bağlantı koptu. Partpit’i kapatıp yeniden aç.'))
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(data?.error ?? T('İşlem tamamlanamadı ({status}).', { status: res.status }))
  return data as T
}

export const get = <T>(p: string) => call<T>('GET', p)
export const post = <T = unknown>(p: string, b: unknown = {}) => call<T>('POST', p, b)
export const put = <T = unknown>(p: string, b: unknown) => call<T>('PUT', p, b)
export const del = <T = unknown>(p: string) => call<T>('DELETE', p)

/** Dosyayı ilerleme bilgisiyle gönderir. Sıra önemli: önce meta, sonra dosya, sonra küçük resim. */
export function send(path: string, file: Blob, name: string, meta: object, thumb: Blob | null, onProgress?: (ratio: number) => void) {
  return new Promise<StoredFile>((resolve, reject) => {
    const form = new FormData()
    form.append('meta', JSON.stringify({ name, ...meta }))
    form.append('file', file, name)
    if (thumb) form.append('thumb', thumb, 'kucuk.webp')
    const x = new XMLHttpRequest()
    x.open('POST', '/api' + path)
    x.responseType = 'json'
    x.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total)
    x.onerror = () => reject(new ApiError(T('“{name}” yüklenemedi.', { name })))
    x.onload = () => (x.status < 300 ? resolve(x.response) : reject(new ApiError(x.response?.error ?? T('“{name}” yüklenemedi.', { name }))))
    x.send(form)
  })
}
