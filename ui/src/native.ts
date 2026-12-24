// Android uygulamasının sunduğu köprü. Bilgisayarda yoktur.
export interface Native {
  dosyaAc(id: number, ad: string, tur: string): void
  dosyaPaylas(id: number, ad: string, tur: string): void
  adresAc(url: string): void
  /** Sunucudaki bir dosyayı telefonda seçilen yere kaydeder. */
  indir(yol: string, ad: string, tur: string): void
  /** Durum ve gezinme çubuklarının rengi. taban: pencere açık değil, bir sonraki açılış da bu renkle başlasın. */
  cerceve(ust: string, alt: string, taban: boolean): void
  /** Android'in kendi uyarıları da seçili dilde olsun. */
  dil?(kod: string): void
  /** Telefon koyu temada mı? */
  koyu(): boolean
  /** Ekran kapanmasın (kod gösterilirken). */
  ekranAcik(acik: boolean): void
  adresler(): string
}
export const native = (window as unknown as { PartpitAndroid?: Native }).PartpitAndroid

/** Telefonun yerel ağ adresleri (bilgisayar telefonu bulamazsa elle yazılır). */
export function localAddresses(): string[] {
  try { return JSON.parse(native?.adresler() ?? '[]') } catch { return [] }
}
