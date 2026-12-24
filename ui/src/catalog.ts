// Malzeme kataloğu: her hazır kategorinin türleri, tür fotoğrafı ve o türe özgü özellikler.
// Alan yazımı: "Hücre*: 1S (3,7 V)|2S (7,4 V)". Yıldızlı alanlar malzemenin adına da girer (parantez içi girmez);
// soru işaretliler yalnızca model seçilmediyse girer.
import { enKind, enSpec, lang, specValue } from './dil.ts'
import { fold } from './fmt.ts'
import type { Photo } from './photos.ts'

export interface SpecField { label: string; options: string[]; named: boolean; lone?: boolean }
export interface Kind { id: string; label: string; noun: string; photo: Photo; base: string; strong?: RegExp; weak?: RegExp; self?: string; fields: SpecField[] }
export interface Group { base: string; photo: Photo; kinds: Kind[] }
export type Specs = [string, string][]

const TOL = 'Tolerans: %0,1|%1|%2|%5|%10|%20'
const RES = 'Değer*: 0 Ω|1 Ω|10 Ω|22 Ω|47 Ω|100 Ω|150 Ω|220 Ω|330 Ω|470 Ω|680 Ω|1 kΩ|1,5 kΩ|2,2 kΩ|3,3 kΩ|4,7 kΩ|6,8 kΩ|10 kΩ|15 kΩ|22 kΩ|33 kΩ|47 kΩ|68 kΩ|100 kΩ|220 kΩ|330 kΩ|470 kΩ|1 MΩ|2,2 MΩ|4,7 MΩ|10 MΩ'
const POT = 'Değer*: 100 Ω|500 Ω|1 kΩ|2 kΩ|5 kΩ|10 kΩ|20 kΩ|50 kΩ|100 kΩ|200 kΩ|500 kΩ|1 MΩ'
const SMALLC = 'Değer*: 10 pF|15 pF|18 pF|20 pF|22 pF|27 pF|33 pF|47 pF|100 pF|220 pF|470 pF|1 nF|2,2 nF|4,7 nF|10 nF|22 nF|47 nF|100 nF|220 nF|470 nF|1 µF|2,2 µF|4,7 µF|10 µF|22 µF|47 µF|100 µF'
const IND = 'Değer*: 1 µH|2,2 µH|3,3 µH|4,7 µH|10 µH|15 µH|22 µH|33 µH|47 µH|68 µH|100 µH|220 µH|330 µH|470 µH|1 mH|4,7 mH|10 mH'
const PKG = 'Kılıf: TO-92|TO-126|TO-220|TO-220F (yalıtımlı)|TO-247|TO-3|SOT-23|SOT-223|DPAK (TO-252)|D2PAK (TO-263)|SO-8|PowerPAK / DFN 5x6'
const ICPKG = 'Kılıf: DIP-6|DIP-8|DIP-14|DIP-16|DIP-20|DIP-28|SOIC-8|SOIC-14|SOIC-16|TSSOP|QFP|QFN|SOT-23-5'
const COLOR = 'Renk*: Kırmızı|Yeşil|Mavi|Sarı|Turuncu|Beyaz|Sıcak beyaz|Pembe|Mor|UV|Kızılötesi (IR)|RGB'
const BOARD = 'USB: USB-C|Micro USB|Mini USB|USB-B|USB yok'
const HEADER = 'Pinler: Lehimli|Lehimsiz'
const LOGIC = 'Çalışma gerilimi: 1,8 V|3,3 V|5 V|3,3 - 5 V'
const BUS = 'Arayüz: I2C|SPI|UART|Analog|Dijital|OneWire|PWM'
const CELLS = '1S (3,7 V)|2S (7,4 V)|3S (11,1 V)|4S (14,8 V)|5S (18,5 V)|6S (22,2 V)|7S (25,9 V)|8S (29,6 V)|10S (37 V)|12S (44,4 V)|14S (51,8 V)'
const PLUG = 'Konnektör: XT30|XT60|XT60H|XT90|XT90-S (kıvılcımsız)|EC3|EC5|T-plug (Deans)|JST RCY|Tamiya|Bullet 3,5 mm|Bullet 4 mm|Konnektörsüz'
const AH = 'Kapasite*: 100 mAh|150 mAh|300 mAh|450 mAh|500 mAh|650 mAh|850 mAh|1000 mAh|1100 mAh|1300 mAh|1500 mAh|1550 mAh|1800 mAh|2200 mAh|2600 mAh|3000 mAh|3300 mAh|4000 mAh|5000 mAh|5200 mAh|6000 mAh|8000 mAh|10000 mAh|16000 mAh|22000 mAh'
const COILV = 'Bobin gerilimi*: 3 V|3,3 V|5 V|6 V|9 V|12 V|24 V|48 V|220 V AC'
const CONTACT = 'Kontak akımı: 1 A|2 A|3 A|5 A|7 A|10 A|15 A|16 A|20 A|30 A|40 A'
const POLES = 'Kontak düzeni: SPST|SPDT|DPST|DPDT|3PDT|4PDT'
const M = 'Çap*: M1,6|M2|M2,5|M3|M4|M5|M6|M8|M10'
const METAL = 'Malzeme: Çelik|Paslanmaz çelik|Pirinç|Alüminyum|Titanyum|Naylon'
const LEN = 'Uzunluk*: 10 cm|15 cm|20 cm|30 cm|50 cm|1 m|1,5 m|2 m|3 m|5 m|10 m'
const PITCH = 'Aralık: 1 mm|1,25 mm|1,27 mm|1,5 mm|2 mm|2,54 mm|3,5 mm|3,81 mm|3,96 mm|5 mm|5,08 mm|7,62 mm'
const PINS = 'Pin sayısı*: 2 pin|3 pin|4 pin|5 pin|6 pin|7 pin|8 pin|10 pin|12 pin|16 pin|20 pin|40 pin'
const SIZE = 'Boyut*: 0,42 inç|0,49 inç|0,66 inç|0,91 inç|0,96 inç|1,3 inç|1,54 inç|2,42 inç'

/** "4S (14,8 V)" -> "4S" */
export const short = (v: string) => v.replace(/\s*\([^()]*\)$/, '') || v

const field = (s: string): SpecField => {
  const at = s.indexOf(':'), head = s.slice(0, at)
  return { label: head.replace(/[*?]$/, ''), named: /[*?]$/.test(head), lone: head.endsWith('?'), options: s.slice(at + 1).split('|').map(o => o.trim()).filter(Boolean) }
}
const lower = (s: string, l = 'tr') => /^\p{Lu}\p{Ll}/u.test(s) && !/^(Li-|Schottky|Bluetooth|Raspberry|Arduino|Power-)/.test(s) ? s[0]!.toLocaleLowerCase(l) + s.slice(1) : s

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const rx = (s: string) => (s.trim() ? new RegExp(`(?<![a-z0-9])(?:${s.trim()})`, 'g') : undefined)
/** " ~ " öncesi ayırt edici sözcükler (model adları da eklenir), sonrası genel sözcüklerdir. */
function sieve(id: string, words: string, fields: SpecField[]) {
  // dil/en.json'daki İngilizce sözcükler de tanınır; ad hangi dilde yazılırsa yazılsın tür bulunur.
  const both = [enKind(id)?.[2] ?? '', words].map(w => w.split(' ~ ')), join = (i: number) => both.map(w => w[i]?.trim()).filter(Boolean).join('|')
  const strong = join(0), weak = join(1)
  const models = fields.filter(f => f.label === 'Model').flatMap(f => f.options).map(short).filter(m => m.length > 3 && /\d/.test(m)).map(m => esc(fold(m)).replace(/[ -]/g, '[ -]?') + '(?![0-9])')
  return { strong: rx([strong, ...models].filter(Boolean).join('|')), weak: rx(weak) }
}

/** kimlik, etiket, tanıyan sözcükler (fold edilmiş ada bakar), alanlar, seçenekler */
const k = (id: string, label: string, words: string, fields: string[], o: { photo?: Photo; noun?: string; self?: string } = {}): Omit<Kind, 'base'> =>
  ({ id, label, noun: o.noun ?? lower(label), photo: o.photo ?? (id as Photo), ...sieve(id, words, fields.map(field)), fields: fields.map(field), self: o.self })
const g = (base: string, photo: Photo, kinds: Omit<Kind, 'base'>[]): Group => ({ base, photo, kinds: kinds.map(x => ({ ...x, base })) })

export const CATALOG: Group[] = [
  g('Direnç', 'direnc-karbon', [
    k('direnc-karbon', 'Karbon film direnç', 'karbon film ~ direnc|resistor|\\d+ ?k?ohm', [RES, 'Güç*: 1/8 W|1/4 W|1/2 W|1 W|2 W', TOL]),
    k('direnc-metal', 'Metal film direnç', 'metal film', [RES, 'Güç*: 1/8 W|1/4 W|1/2 W|1 W|2 W|3 W', TOL]),
    k('direnc-smd', 'SMD direnç', 'smd|0402|0603|0805|1206|2512 ~ ', [RES, 'Kılıf*: 0201|0402|0603|0805|1206|1210|2010|2512', TOL], { noun: 'SMD direnç' }),
    k('direnc-tas', 'Taş (güç) direnci', 'tas direnc|guc direnc|tel sargi|\\d+ ?w tas', ['Değer*: 0,1 Ω|0,22 Ω|0,47 Ω|1 Ω|2,2 Ω|4,7 Ω|8 Ω|10 Ω|22 Ω|47 Ω|100 Ω|220 Ω|470 Ω|1 kΩ', 'Güç*: 5 W|10 W|15 W|20 W|25 W|50 W|100 W', TOL], { noun: 'taş direnç' }),
    k('direnc-ag', 'Direnç dizisi', 'direnc dizi|direnc ag|sip direnc|resistor network', [RES, 'Pin sayısı*: 5 pin|6 pin|8 pin|9 pin|10 pin|16 pin', 'Bağlantı: Ortak uçlu|Ayrı ayrı']),
    k('potansiyometre', 'Potansiyometre', 'pot(ansiyometre)?(?![a-z])|wh148|b10k', [POT, 'Tip: Döner|Sürgülü|Anahtarlı|Çift (stereo)', 'Eğri: Doğrusal (B)|Logaritmik (A)', 'Mil: 6 mm düz|6 mm tırtıklı|D mil']),
    k('trimpot', 'Trimpot', 'trimpot|3296|trimmer', [POT, 'Tip: Tek tur|Çok turlu (3296)|SMD', 'Ayar: Üstten|Yandan']),
  ]),
  g('Kondansatör', 'kondansator-elektrolitik', [
    k('kondansator-elektrolitik', 'Elektrolitik kondansatör', 'elektrolitik|electrolytic', ['Değer*: 0,47 µF|1 µF|2,2 µF|4,7 µF|10 µF|22 µF|33 µF|47 µF|100 µF|220 µF|330 µF|470 µF|680 µF|1000 µF|2200 µF|3300 µF|4700 µF|10000 µF', 'Gerilim*: 6,3 V|10 V|16 V|25 V|35 V|50 V|63 V|100 V|200 V|400 V|450 V', 'Tip: Radyal|Aksiyel|SMD|Low ESR|Polimer', 'Sıcaklık: 85 °C|105 °C']),
    k('kondansator-seramik', 'Seramik kondansatör', 'seramik ~ kondansator|\\d+ ?[np]f|10[1-6](?!\\d)', [SMALLC, 'Gerilim*: 16 V|25 V|50 V|63 V|100 V|1 kV|2 kV|3 kV', 'Dielektrik: NP0 / C0G|X7R|X5R|Y5V']),
    k('kondansator-smd', 'SMD kondansatör', 'smd|mlcc|0402|0603|0805|1206', [SMALLC, 'Kılıf*: 0201|0402|0603|0805|1206|1210|1812', 'Gerilim*: 6,3 V|10 V|16 V|25 V|50 V|100 V', 'Dielektrik: NP0 / C0G|X7R|X5R|Y5V'], { noun: 'SMD kondansatör' }),
    k('kondansator-film', 'Film kondansatör', 'film kond|polyester|mkt|mkp|polipropilen|x2 kond', ['Değer*: 1 nF|4,7 nF|10 nF|22 nF|47 nF|100 nF|220 nF|330 nF|470 nF|680 nF|1 µF|2,2 µF|4,7 µF', 'Gerilim*: 63 V|100 V|250 V|275 V AC|400 V|630 V', 'Tip: Polyester (MKT)|Polipropilen (MKP)|X2 güvenlik']),
    k('kondansator-tantal', 'Tantal kondansatör', 'tantal', ['Değer*: 0,1 µF|1 µF|2,2 µF|4,7 µF|10 µF|22 µF|47 µF|100 µF|220 µF', 'Gerilim*: 6,3 V|10 V|16 V|25 V|35 V|50 V', 'Kılıf: Damla (THT)|SMD A|SMD B|SMD C|SMD D']),
    k('super-kapasitor', 'Süper kapasitör', 'super kap|supercap|\\d+ ?f super', ['Değer*: 0,1 F|0,47 F|1 F|3,3 F|5 F|10 F|50 F|100 F|350 F|500 F', 'Gerilim*: 2,5 V|2,7 V|3 V|5,5 V|16 V']),
  ]),
  g('Bobin ve trafo', 'bobin-toroid', [
    k('bobin-guc', 'Güç bobini', 'guc bobin|sok bobin ~ bobin|inductor', [IND, 'Akım*: 0,5 A|1 A|2 A|3 A|5 A|8 A|10 A|15 A|20 A', 'Tip: Açık çekirdek|Kapalı (ekranlı)|SMD']),
    k('bobin-toroid', 'Toroid bobin', 'toroid', [IND, 'Akım*: 1 A|2 A|3 A|5 A|10 A', 'Dış çap: 10 mm|13 mm|20 mm|27 mm|33 mm']),
    k('bobin-aksiyel', 'Aksiyel bobin', 'aksiyel|renk kodlu bobin', [IND, 'Güç: 1/4 W|1/2 W|1 W']),
    k('ferrit', 'Ferrit', 'ferrit', ['Tip*: Klipsli|Halka|Boncuk|Çubuk|SMD boncuk', 'İç çap: 3 mm|5 mm|7 mm|9 mm|13 mm']),
    k('trafo', 'Trafo', 'trafo|transformator|transformer', ['Çıkış*: 6 V|9 V|12 V|15 V|18 V|24 V|2x9 V|2x12 V|2x15 V|2x18 V|2x24 V', 'Güç*: 1 VA|3 VA|5 VA|10 VA|20 VA|50 VA|100 VA|150 VA|300 VA', 'Giriş: 220 V|110 V', 'Tip: EI|Toroidal|Yüksek frekans|Akım trafosu']),
  ]),
  g('Diyot ve LED', 'led-5mm', [
    k('led-5mm', 'Bacaklı LED', '\\d ?mm .*led(?![a-z]) ~ led(?![a-z])', ['Boyut*: 3 mm|5 mm|8 mm|10 mm', COLOR, 'Tip: Normal|Difüz|Yüksek parlaklık|Yanıp sönen|Ortak katot|Ortak anot'], { noun: 'LED' }),
    k('led-smd', 'SMD LED', 'smd led|led smd|5050|3528|2835', ['Kılıf*: 0402|0603|0805|1206|2835|3528|5050|5730', COLOR], { noun: 'SMD LED' }),
    k('led-ws2812', 'Adreslenebilir LED (WS2812)', 'ws28\\d\\d\\w*( serit| halka)?( led)?|sk6812|neopixel|adreslenebilir|apa102', ['Model*: WS2812B|WS2811|WS2813|WS2815 (12 V)|SK6812|APA102', 'Biçim*: Şerit|Halka|Matris|Tekli|Modül', 'LED sayısı: 1|8|12|16|24|30/m|60/m|144/m|64 (8x8)|256 (16x16)', 'Koruma: IP30|IP65|IP67'], { noun: 'LED' }),
    k('led-serit', 'Şerit LED', 'serit led|led serit|strip', [COLOR, 'Gerilim*: 5 V|12 V|24 V', 'Yoğunluk: 60 LED/m|120 LED/m|240 LED/m|COB', 'Koruma: IP20 (iç mekân)|IP65|IP67'], { noun: 'şerit LED' }),
    k('led-power', 'Power LED', 'power led|guc led', ['Güç*: 1 W|3 W|5 W|10 W|20 W|50 W|100 W', COLOR, 'Gerilim: 3 V|9 V|12 V|32 V'], { noun: 'power LED' }),
    k('diyot-dogrultucu', 'Doğrultucu diyot', '1n400\\d|1n540\\d|1n4148|uf400\\d ~ diyot|diode', ['Model*: 1N4001|1N4004|1N4007|1N5404|1N5408|1N4148 (sinyal)|UF4007 (hızlı)|FR107|6A10', 'Akım: 0,2 A|1 A|3 A|6 A|10 A', 'Ters gerilim: 50 V|100 V|400 V|600 V|1000 V', 'Kılıf: DO-35|DO-41|DO-201|SMA (M7)|SOD-123'], { noun: 'diyot' }),
    k('diyot-zener', 'Zener diyot', 'zener|bzx|1n47\\d\\d', ['Zener gerilimi*: 2,4 V|2,7 V|3 V|3,3 V|3,6 V|3,9 V|4,7 V|5,1 V|5,6 V|6,2 V|6,8 V|7,5 V|8,2 V|9,1 V|10 V|12 V|15 V|18 V|24 V|33 V', 'Güç*: 0,5 W|1 W|3 W|5 W', 'Kılıf: DO-35|DO-41|SOD-123|SOT-23']),
    k('diyot-schottky', 'Schottky diyot', 'schottky|ss[1-5]4|1n58\\d\\d|sb5\\d0', ['Model*: 1N5817|1N5819|1N5822|SS14|SS24|SS34|SS54|SB560|BAT54|MBR20100', 'Akım: 0,2 A|1 A|2 A|3 A|5 A|20 A', 'Ters gerilim: 20 V|30 V|40 V|60 V|100 V'], { noun: 'Schottky diyot' }),
    k('kopru-diyot', 'Köprü diyot', 'kopru|kbpc|kbp|gbu|db107|bridge', ['Model*: DB107|KBP206|KBP307|GBU406|GBU808|KBPC2510|KBPC3510|KBPC5010', 'Akım: 1 A|2 A|3 A|4 A|8 A|25 A|35 A|50 A']),
  ]),
  g('Transistör ve MOSFET', 'mosfet', [
    k('transistor-bjt', 'BJT transistör', 'bc\\d{3}|2n(2222|3904|3906|4401)|s8050|s8550|c1815 ~ transistor', ['Model*: BC547|BC557|BC337|BC327|BC548|2N2222|2N3904|2N3906|S8050|S8550|2SC1815|MMBT3904', 'Tür: NPN|PNP', PKG], { noun: 'transistör' }),
    k('transistor-guc', 'Güç transistörü', 'guc transistor|darlington|tip\\d\\d|bd\\d{3}|2n3055|mje\\d', ['Model*: TIP31C|TIP32C|TIP41C|TIP42C|TIP120 (Darlington)|TIP122 (Darlington)|TIP127 (Darlington)|BD135|BD139|BD140|2N3055|MJE13007', 'Tür: NPN|PNP', PKG]),
    k('mosfet', 'MOSFET', 'irf\\w*|irl\\w*|igbt|2n7000|bs170 ~ mosfet', ['Model*: IRFZ44N|IRF520|IRF540N|IRF3205|IRF640|IRF840|IRF9540N|IRLZ44N|IRLB8721|IRLB3034|2N7000|BS170', 'Tür: N kanal|P kanal|IGBT', 'Lojik seviye: Evet|Hayır', PKG]),
    k('mosfet-smd', 'SMD MOSFET', 'smd|ao3400|ao3401|si230\\d|d2?pak|2n7002|bss138', ['Model*: AO3400|AO3401|SI2301|SI2302|2N7002|BSS138|IRLR7843|IRF7343|AO4407', 'Tür: N kanal|P kanal|Çift', PKG], { noun: 'SMD MOSFET' }),
    k('triyak', 'Triyak ve tristör', 'triyak|triac|tristor|bt13\\d|bta|tyn|moc30', ['Model*: BT136|BT137|BT138|BT139|BTA16|BTA41|TYN612|BT151|DB3 (diyak)', 'Tür: Triyak|Tristör (SCR)|Diyak', 'Akım: 4 A|8 A|12 A|16 A|25 A|40 A'], { noun: 'triyak' }),
  ]),
  g('Entegre', 'entegre-555', [
    k('opamp', 'Op-amp', 'op-?amp|lm(358|324|741|393|339)|tl0\\d\\d|ne5532|karsilastirici|mcp60', ['Model*: LM358|LM324|LM741|LM393 (karşılaştırıcı)|LM339 (karşılaştırıcı)|TL071|TL072|TL074|NE5532|MCP6002|OPA2134', 'Kanal: 1|2|4', ICPKG], { noun: 'op-amp' }),
    k('entegre-555', 'Zamanlayıcı (555)', '(ne|lm|tlc)?55[56](?!\\d)|zamanlayici', ['Model*: NE555|LM555|TLC555 (CMOS)|NE556 (çift)', ICPKG], { noun: 'zamanlayıcı' }),
    k('entegre-lojik', 'Lojik entegre', '74[a-z]*\\d+|cd4\\d{3}|lojik|uln2\\w*|shift reg', ['Model*: 74HC595 (shift register)|74HC165|74HC00|74HC04|74HC08|74HC14|74HC32|74HC138|74HC245|CD4017|CD4051|CD4066|ULN2003A|ULN2803A|TXS0108E', ICPKG], { noun: 'lojik entegre' }),
    k('regulator', 'Voltaj regülatörü', 'l?78\\d\\d|l?79\\d\\d|lm317|lm337|ams1117|ldo|tl431|ht73\\d* ~ regulator|voltaj', ['Model*: L7805|L7806|L7808|L7809|L7812|L7815|L7905|L7912|LM317|LM337|AMS1117-3.3|AMS1117-5.0|HT7333|MCP1700|TL431', 'Çıkış gerilimi?: 1,8 V|3,3 V|5 V|6 V|8 V|9 V|12 V|15 V|24 V|Ayarlı', 'Akım: 100 mA|250 mA|500 mA|800 mA|1 A|1,5 A|3 A', PKG], { noun: 'regülatör' }),
    k('optokuplor', 'Optokuplör', 'optokup|opto|pc817|4n(25|35)|6n13\\d|moc\\d|tlp', ['Model*: PC817|4N25|4N35|6N137|6N138|TLP281|MOC3021|MOC3041', 'Kanal: 1|2|4', ICPKG]),
    k('bellek', 'Bellek (EEPROM, flash)', 'eeprom|eprom|flash|24[cl]c?\\d|w25q|at24|sram', ['Model*: AT24C02|AT24C32|AT24C256|W25Q32|W25Q64|W25Q128|23LC1024', 'Kapasite: 2 Kbit|32 Kbit|256 Kbit|4 MB|8 MB|16 MB', 'Arayüz: I2C|SPI', ICPKG], { noun: 'bellek' }),
    k('mikrodenetleyici', 'Mikrodenetleyici çipi', 'atmega\\w*|attiny\\w*|pic1\\d\\w*|stm8\\w* ~ mikrodenetleyici|entegre', ['Model*: ATmega328P|ATmega32U4|ATmega2560|ATtiny85|ATtiny13|PIC16F877A|PIC16F628A|PIC18F4550|STM32F103C8|STM8S003', ICPKG], { noun: 'mikrodenetleyici' }),
  ]),
  g('Kart ve mikrodenetleyici', 'arduino-uno', [
    k('arduino-uno', 'Arduino Uno ve Mega', 'uno(?![a-z])|mega ?2560|leonardo ~ arduino', ['Model*: Uno R3|Uno R4 Minima|Uno R4 WiFi|Mega 2560|Leonardo|Due', 'Sürüm: Orijinal|Klon (CH340)|Klon (16U2)', BOARD], { noun: 'Arduino' }),
    k('arduino-nano', 'Arduino Nano ve Pro Mini', '(arduino )?(nano|pro mini|pro micro)', ['Model*: Nano V3|Nano Every|Nano 33 IoT|Nano ESP32|Pro Mini 5 V|Pro Mini 3,3 V|Pro Micro', 'Sürüm: Orijinal|Klon (CH340)|Klon (FT232)', BOARD, HEADER], { noun: 'Arduino' }),
    k('esp32', 'ESP32', 'esp-?32', ['Model*: DevKit V1|DevKitC V4|S2 Mini|S3 DevKitC|C3 SuperMini|C6|WROOM-32 modül|WROVER|ESP32-CAM|NodeMCU-32S|D1 Mini ESP32', 'Flash: 4 MB|8 MB|16 MB', 'PSRAM: Yok|2 MB|4 MB|8 MB', BOARD, HEADER]),
    k('esp8266', 'ESP8266', 'esp-?8266|nodemcu|wemos|d1 mini|esp-?(01|12)', ['Model*: NodeMCU V2|NodeMCU V3|Wemos D1 Mini|ESP-01|ESP-01S|ESP-12E|ESP-12F', BOARD, HEADER]),
    k('raspberry-pi', 'Raspberry Pi', 'raspberry|rpi|pi (zero|[345])', ['Model*: 5|4 Model B|3 Model B+|3 Model B|Zero 2 W|Zero W|CM4|CM5', 'RAM*: 512 MB|1 GB|2 GB|4 GB|8 GB|16 GB'], { noun: 'Raspberry Pi' }),
    k('pi-pico', 'Raspberry Pi Pico', '(raspberry )?(pi )?pico|rp2040|rp2350', ['Model*: Pico|Pico H|Pico W|Pico WH|Pico 2|Pico 2 W|RP2040 Zero', HEADER], { noun: 'Raspberry Pi' }),
    k('stm32', 'STM32 kart', 'stm32|blue ?pill|black ?pill|nucleo|st-?link', ['Model*: F103C8T6 Blue Pill|F401 Black Pill|F411 Black Pill|Nucleo-64|Nucleo-32|F4 Discovery|ST-Link V2', BOARD], { noun: 'STM32' }),
    k('ucus-kontrol', 'Uçuş kontrolcüsü', 'ucus kontrol|flight|speedybee|naze|betaflight|fc(?![a-z])|f[47]05|f722|pixhawk|matek', ['İşlemci*: F405|F411|F722|F745|H743', 'Giriş*: 1S|2-4S|2-6S|3-6S|4-6S|3-8S|4-8S', 'Montaj: 16x16 mm|20x20 mm|25,5x25,5 mm|30,5x30,5 mm', 'Jiroskop: MPU6000|BMI270|ICM42688P', 'Yazılım: Betaflight|INAV|ArduPilot|KISS']),
  ]),
  g('Sensör', 'hcsr04', [
    k('dht', 'Sıcaklık ve nem sensörü', 'dht\\d*|bme280|bmp\\d+|sht\\d+|aht\\d+|am2302|lm35|barometre ~ nem|sicaklik', ['Model*: DHT11|DHT22 (AM2302)|AHT20|SHT31|BME280|BMP280 (basınç)|BMP388|LM35', BUS, LOGIC]),
    k('ds18b20', 'DS18B20 sıcaklık sensörü', 'ds18b20', ['Biçim*: TO-92|Su geçirmez kablolu|Modül', 'Kablo: 1 m|2 m|3 m|5 m', LOGIC], { noun: 'DS18B20 sıcaklık sensörü' }),
    k('hcsr04', 'Mesafe sensörü', 'mesafe|hc-?sr04|ultrasonik|vl53|lidar|tof|sharp|jsn', ['Model*: HC-SR04|HC-SR04P (3,3 V)|JSN-SR04T (su geçirmez)|VL53L0X (lazer)|VL53L1X (lazer)|TF-Luna (lidar)|GP2Y0A21 (Sharp)', 'Menzil: 80 cm|2 m|4 m|6 m|8 m', LOGIC]),
    k('pir', 'Hareket sensörü (PIR)', 'pir(?![a-z])|hareket|hc-?sr501|rcwl|am312', ['Model*: HC-SR501|HC-SR505 (mini)|AM312|RCWL-0516 (radar)|LD2410 (mmWave)', LOGIC], { noun: 'hareket sensörü' }),
    k('toprak-nem', 'Toprak ve su sensörü', 'toprak|su (seviye|akis)|yagmur|yf-s\\w*|sulama ~ su(?![a-z])', ['Tip*: Kapasitif toprak nem|Dirençli toprak nem|Su seviyesi|Su akış (YF-S201)|Yağmur', 'Sürüm: v1.2|v2.0', LOGIC], { noun: 'sensörü' }),
    k('ldr', 'Işık sensörü (LDR)', 'ldr|isik|bh1750|tsl25|fotodiren', ['Model*: GL5516|GL5528|GL5539|LDR modülü|BH1750|TSL2561', 'Boy: 5 mm|7 mm|12 mm'], { noun: 'ışık sensörü' }),
    k('ntc', 'NTC termistör', 'ntc|ptc|termistor|termokupl|max6675', ['Değer*: 5 kΩ|10 kΩ|47 kΩ|50 kΩ|100 kΩ', 'Beta: 3435|3950|4100', 'Biçim: Boncuk|Kablolu|Vidalı|Kartuş'], { noun: 'NTC termistör' }),
    k('imu', 'İvme ve jiroskop sensörü', 'mpu\\d*|imu|ivme|jiroskop|gyro|adxl|bno|qmc5883|hmc5883|pusula|icm', ['Model*: MPU6050|MPU6500|MPU9250|BNO055|BMI270|ADXL345|QMC5883L (pusula)', 'Eksen: 3|6|9', BUS, LOGIC]),
    k('hall', 'Manyetik ve yaklaşım sensörü', 'hall|yaklasim|manyetik|a3144|reed|enduktif|lj12|kapasitif sens', ['Model*: A3144 (Hall)|49E (doğrusal Hall)|AS5600 (açı)|Reed kontak|LJ12A3-4-Z (endüktif)|LJC18A3 (kapasitif)', 'Çıkış: NPN NO|NPN NC|PNP NO|Analog|I2C', 'Besleme: 3,3 V|5 V|6 - 36 V'], { noun: 'sensör' }),
    k('akim-sensoru', 'Akım ve gerilim sensörü', 'akim|acs712|ina\\d+|gerilim sens|voltaj sens|zmpt|sct-?013|pzem', ['Model*: ACS712|INA219|INA226|INA3221|ZMPT101B|SCT-013|PZEM-004T', 'Aralık*: 3,2 A|5 A|20 A|30 A|100 A|25 V DC|250 V AC', BUS]),
    k('gaz-sensoru', 'Gaz ve hava kalitesi sensörü', 'gaz(?![a-z])|mq-?\\d+|hava kalite|ccs811|sgp|co2|duman|mh-?z19\\w*|toz(?![a-z]) ~ alev', ['Model*: MQ-2 (duman, LPG)|MQ-3 (alkol)|MQ-7 (karbonmonoksit)|MQ-135 (hava kalitesi)|CCS811|SGP30|MH-Z19B (CO2)|SCD40 (CO2)|PMS5003 (toz)', BUS], { noun: 'gaz sensörü' }),
  ]),
  g('Kablosuz modül', 'nrf24', [
    k('nrf24', 'nRF24L01', 'nrf24', ['Sürüm*: Standart|PA+LNA antenli|SMD mini|Adaptörlü', 'Menzil: 100 m|800 m|1000 m'], { noun: 'nRF24L01 modül' }),
    k('bluetooth', 'Bluetooth modülü', 'bluetooth|hc-?0[568]|ble(?![a-z])|hm-?10|jdy', ['Model*: HC-05|HC-06|HM-10 (BLE)|JDY-31|JDY-33|nRF52840|XY-BT (ses)', 'Sürüm: 2.0|4.0|4.2|5.0|5.3']),
    k('lora', 'LoRa modülü', 'lora|sx12\\d\\d|ra-?0\\d|elrs|e32|e22', ['Model*: Ra-01|Ra-02|SX1276|SX1278|SX1262|E32-433T20D|E22-900T22D|TTGO LoRa32', 'Frekans*: 433 MHz|868 MHz|915 MHz|2,4 GHz', 'Güç: 100 mW|160 mW|500 mW|1 W'], { noun: 'LoRa modül' }),
    k('rf-433', 'RF modül (433 MHz)', '433 ?mhz|315 ?mhz|cc1101 ~ rf(?![a-z])|433|telsiz|kumanda', ['Tip*: Verici|Alıcı|Verici ve alıcı|Alıcı-verici', 'Frekans*: 315 MHz|433 MHz|868 MHz|915 MHz', 'Model: FS1000A|RXB6|CC1101|SYN115|HC-12|SI4432'], { noun: 'RF modül' }),
    k('gps', 'GPS modülü', 'gps|gnss|neo-?|bn-?\\d{3}', ['Model*: NEO-6M|NEO-7M|NEO-M8N|NEO-M9N|BN-180|BN-220|BN-880|M10|ATGM336H', 'Pusula: Var|Yok'], { noun: 'GPS modülü' }),
    k('gsm', 'GSM ve 4G modülü', 'gsm|gprs|sim\\d{3}|4g|lte|a7670|sim kart', ['Model*: SIM800L|SIM900|SIM808|SIM7600|A7670|EC200', 'Şebeke: 2G|3G|4G LTE|NB-IoT'], { noun: 'GSM modülü' }),
    k('rc-alici', 'RC alıcı', 'rc alici|receiver|frsky|flysky|ep[12]|rp[1234]|crossfire|fs-?i\\w* ~ alici(?![a-z])', ['Protokol*: ELRS 2,4 GHz|ELRS 868/915 MHz|Crossfire|FrSky ACCST|FrSky ACCESS|FlySky AFHDS 2A|Futaba S-FHSS|DSMX', 'Kanal: 4|6|8|10|12|16', 'Çıkış: CRSF|SBUS|IBUS|PPM|PWM', 'Model: RP1|RP3|EP1|EP2|X8R|XM+|FS-iA6B'], { noun: 'RC alıcı' }),
    k('vtx', 'Görüntü vericisi (VTX)', 'vtx|goruntu verici|video verici|fpv ~ kamera|5[,.]8(?= ?g)', ['Tip*: Analog|DJI O3|DJI O4|Walksnail|HDZero', 'Güç*: 25 mW|200 mW|400 mW|600 mW|800 mW|1 W|1,6 W|2,5 W', 'Frekans: 5,8 GHz|1,2 GHz', 'Giriş: 5 V|2-6S|7-36 V', 'Anten: MMCX|u.FL|SMA|RP-SMA'], { noun: 'VTX' }),
    k('anten', 'Anten', ' ~ anten', ['Frekans*: 433 MHz|868 MHz|915 MHz|1,2 GHz|2,4 GHz|5,8 GHz|GSM/4G|GPS', 'Konnektör*: SMA|RP-SMA|MMCX|u.FL (IPEX)', 'Polarizasyon: RHCP|LHCP|Doğrusal', 'Kazanç: 2 dBi|3 dBi|5 dBi|8 dBi|14 dBi']),
    k('rfid', 'RFID ve NFC', 'rfid|nfc|rc522|pn532|rdm6300|mifare', ['Model*: RC522|PN532|RDM6300', 'Frekans: 125 kHz|13,56 MHz', 'Parça: Okuyucu|Kart|Anahtarlık|Etiket|Set'], { noun: 'RFID modülü' }),
  ]),
  g('Motor ve sürücü', 'step-motor', [
    k('motor-dc', 'DC motor', 'dc motor|coreless ~ motor(?![a-z])', ['Boy*: 030|130|180|370|385|540|555|775|720 (coreless)|8520 (coreless)', 'Gerilim*: 3 V|3,7 V|5 V|6 V|9 V|12 V|24 V', 'Devir: 3000 dev/dk|6000 dev/dk|10000 dev/dk|15000 dev/dk|20000 dev/dk']),
    k('motor-reduktorlu', 'Redüktörlü DC motor', 'reduktor\\w*|n20|tt motor|jgb|gear', ['Model*: TT (sarı)|N20|JGB37-520|25GA370|JGA25', 'Gerilim*: 3 V|6 V|12 V|24 V', 'Devir*: 15 dev/dk|30 dev/dk|60 dev/dk|100 dev/dk|200 dev/dk|300 dev/dk|500 dev/dk|1000 dev/dk', 'Enkoder: Var|Yok'], { noun: 'redüktörlü motor' }),
    k('motor-fircasiz', 'Fırçasız motor', 'fircasiz|brushless|bldc|\\d{4} ?\\d* ?kv|\\d{3,5} ?kv|a2212 ~ 22\\d\\d|23\\d\\d|28\\d\\d', ['Boy*: 0802|1103|1404|1507|2004|2207|2306|2312|2806,5|2807|3110|A2212|3508|4010|5010', 'KV*: 380 KV|700 KV|920 KV|1000 KV|1300 KV|1400 KV|1750 KV|1800 KV|1950 KV|2400 KV|2750 KV|3800 KV|19000 KV', 'Önerilen pil: 1S|2-3S|3-4S|4S|4-6S|6S|8S|12S', 'Mil: 1,5 mm|3,17 mm|4 mm|M5']),
    k('servo', 'Servo motor', 'servo|sg90|mg9\\d|mg90|ds\\d{4}', ['Model*: SG90|MG90S|MG995|MG996R|DS3218|DS3225|ES08MA|SG5010', 'Dişli: Plastik|Metal', 'Açı: 90°|180°|270°|360° (sürekli)', 'Tork: 1,8 kg·cm|2,2 kg·cm|10 kg·cm|13 kg·cm|20 kg·cm|25 kg·cm'], { noun: 'servo' }),
    k('step-motor', 'Step motor (NEMA)', 'step|nema|stepper', ['Boy*: NEMA 8|NEMA 11|NEMA 14|NEMA 17|NEMA 23|NEMA 34', 'Tork: 13 N·cm|26 N·cm|42 N·cm|59 N·cm|1,2 N·m|1,9 N·m|3 N·m', 'Akım: 0,4 A|1 A|1,5 A|1,7 A|2 A|2,8 A|4,2 A', 'Adım açısı: 1,8°|0,9°'], { noun: 'step motor' }),
    k('step-28byj', '28BYJ-48 step motor', '28byj', ['Gerilim*: 5 V|12 V', 'Sürücü: ULN2003 kartlı|Yalnız motor'], { noun: '28BYJ-48 step motor' }),
    k('esc', 'ESC (hız kontrolcüsü)', 'esc(?![a-z])|hiz kontrol|blheli|4in1', ['Akım*: 6 A|12 A|20 A|30 A|35 A|40 A|45 A|50 A|55 A|60 A|80 A|100 A|120 A', 'Pil*: 1S|1-2S|2-3S|2-4S|2-6S|3-6S|4-6S|3-8S|6-12S', 'Biçim*: Tekli|4in1|AIO', 'Yazılım: BLHeli_S|Bluejay|BLHeli_32|AM32|SimonK', 'Montaj: 20x20 mm|25,5x25,5 mm|30,5x30,5 mm'], { noun: 'ESC' }),
    k('surucu-l298n', 'DC motor sürücü', 'l298n?|l293d?|tb6612|drv88(33|71)|bts7960|motor surucu|mx1508|l9110', ['Model*: L298N|L293D|TB6612FNG|DRV8833|DRV8871|MX1508|L9110S|BTS7960', 'Akım: 0,6 A|1,2 A|1,5 A|2 A|3,6 A|43 A', 'Kanal: 1|2|4'], { noun: 'motor sürücü' }),
    k('surucu-step', 'Step motor sürücü', 'a4988|drv8825|tmc\\d+|tb6600|dm542|step (motor )?surucu', ['Model*: A4988|DRV8825|TMC2208|TMC2209|TMC2226|TB6600|DM542', 'Akım: 1 A|1,5 A|2 A|2,8 A|4 A', 'Mikro adım: 1/16|1/32|1/128|1/256']),
    k('pervane', 'Pervane', 'pervane|prop(eller)?(?![a-z])', ['Çap*: 31 mm|40 mm|65 mm|3 inç|4 inç|5 inç|5,1 inç|6 inç|7 inç|8 inç|10 inç', 'Hatve: 2,5|3|3,5|3,6|4|4,3|4,5|4,8|5', 'Kanat*: 2 kanat|3 kanat|4 kanat|5 kanat', 'Göbek: 1,5 mm|5 mm|8 mm', 'Yön: CW|CCW|Takım']),
    k('fan', 'Fan', 'sogutma fan ~ fan(?![a-z])', ['Boy*: 25 mm|30 mm|40 mm|50 mm|60 mm|80 mm|92 mm|120 mm|140 mm|5015 (salyangoz)', 'Gerilim*: 5 V|12 V|24 V|220 V AC', 'Kalınlık: 7 mm|10 mm|15 mm|20 mm|25 mm', 'Pin: 2 pin|3 pin|4 pin (PWM)']),
  ]),
  g('Güç ve pil', 'lipo', [
    k('lipo', 'LiPo pil', 'li-?po|lihv|\\d+ ?s (pil|batarya) ~ \\d+ ?s \\d+ ?mah|\\d+s\\d+p|batarya|pil(?![a-z])', ['Hücre*: ' + CELLS, AH, 'Deşarj*: 20C|25C|30C|35C|45C|50C|60C|75C|80C|95C|100C|120C|130C|150C', PLUG, 'Denge fişi: JST-XH|JST-PH|JST-GH', 'Kimya: LiPo|LiHV (4,35 V)'], { noun: 'LiPo pil' }),
    k('lipo-tek', 'Tek hücre LiPo (3,7 V)', '1s li-?po|li-?po 1s|tek hucre|3[,.]7 ?v li-?po', ['Kapasite*: 50 mAh|100 mAh|150 mAh|250 mAh|300 mAh|400 mAh|450 mAh|500 mAh|650 mAh|800 mAh|1000 mAh|1200 mAh|2000 mAh|2500 mAh|3000 mAh|5000 mAh', 'Ölçü kodu: 401230|502030|603450|803040|103450', 'Fiş*: JST-PH 2,0|JST-SH 1,0|PH2.0 (Whoop)|BT2.0|A30|Kablo ucu açık', 'Koruma devresi: Var|Yok'], { noun: '1S LiPo pil' }),
    k('li-ion', 'Li-ion pil (18650, 21700)', '18650|21700|14500|18350|26650|16340|li-?ion', ['Boy*: 18650|21700|14500|16340|18350|26650', 'Kapasite*: 700 mAh|1500 mAh|2000 mAh|2200 mAh|2500 mAh|2600 mAh|3000 mAh|3200 mAh|3400 mAh|3500 mAh|4000 mAh|4200 mAh|5000 mAh', 'Sürekli akım: 5 A|8 A|10 A|15 A|20 A|25 A|30 A|35 A|45 A', 'Marka: Samsung|LG|Sony / Murata|Panasonic|Molicel|EVE', 'Koruma devresi: Var|Yok', 'Uç: Düz|Çıkıntılı|Puntalı (nikel şeritli)'], { noun: 'Li-ion pil' }),
    k('li-ion-paket', 'Li-ion pil paketi', 'pil paketi|long ?range|\\d+s\\d+p li-?ion|li-?ion \\d+s|\\d+s( \\d+ ?mah)? li-?ion', ['Hücre*: ' + CELLS, 'Paralel*: 1P|2P|3P|4P|5P|6P|8P', 'Kapasite*: 2500 mAh|3000 mAh|3500 mAh|4000 mAh|4200 mAh|5000 mAh|6000 mAh|7000 mAh|8000 mAh|8400 mAh|10000 mAh|12000 mAh', 'Pil boyu: 18650|21700', PLUG, 'BMS: Var|Yok'], { photo: 'li-ion', noun: 'Li-ion paket' }),
    k('lifepo4', 'LiFePO4 pil', 'li-?fe(po4)?(?![a-z])', ['Hücre*: 1S (3,2 V)|2S (6,4 V)|3S (9,6 V)|4S (12,8 V)|8S (25,6 V)|16S (51,2 V)', 'Kapasite*: 600 mAh|1500 mAh|1800 mAh|3300 mAh|6 Ah|10 Ah|20 Ah|50 Ah|100 Ah|280 Ah', 'Boy: 14500|18650|26650|32700|38120|Prizmatik|Paket'], { noun: 'LiFePO4 pil' }),
    k('nimh', 'NiMH şarjlı pil', 'ni-?mh|ni-?cd|sarjli pil|eneloop', ['Boy*: AA|AAA|C|D|9V|2/3A|Sub-C', 'Gerilim*: 1,2 V|2,4 V|3,6 V|4,8 V|6 V|7,2 V|8,4 V|9,6 V|12 V', 'Kapasite*: 300 mAh|600 mAh|800 mAh|1000 mAh|1300 mAh|2000 mAh|2500 mAh|2700 mAh|3000 mAh|5000 mAh'], { noun: 'NiMH pil' }),
    k('pil-alkalin', 'Alkalin pil', 'alkalin|kalem pil|cinko|aaa? pil ~ aaa?(?![a-z])', ['Boy*: AA|AAA|AAAA|C|D|A23 (12 V)|A27 (12 V)', 'Marka: Duracell|Energizer|Varta|GP|Panasonic']),
    k('pil-9v', '9V pil', '9 ?v pil|pp3|6lr61', ['Tip*: Alkalin|Çinko karbon|NiMH şarjlı|Li-ion şarjlı'], { noun: '9V pil' }),
    k('pil-dugme', 'Düğme pil', 'dugme pil|cr\\d{4}|lr44|ag13|saat pili', ['Model*: CR2032 (3 V)|CR2025 (3 V)|CR2016 (3 V)|CR2450 (3 V)|CR1220 (3 V)|LR44 (1,5 V)|LIR2032 (3,6 V, şarjlı)']),
    k('aku-kursun', 'Kurşun asit akü', 'aku(?![a-z])|kursun asit|agm', ['Gerilim*: 4 V|6 V|12 V|24 V', 'Kapasite*: 1,3 Ah|4,5 Ah|5 Ah|7 Ah|7,5 Ah|9 Ah|12 Ah|18 Ah|26 Ah|60 Ah|100 Ah', 'Tip: AGM|Jel|Sulu'], { noun: 'akü' }),
    k('adaptor', 'Adaptör', 'adaptor|adapter|sarj aleti|usb-?c sarj', ['Gerilim*: 3,3 V|5 V|6 V|7,5 V|9 V|12 V|15 V|19 V|24 V|Ayarlı', 'Akım*: 0,5 A|1 A|1,5 A|2 A|2,5 A|3 A|4 A|5 A|6 A|10 A', 'Uç: 5,5x2,1 mm|5,5x2,5 mm|USB-C|Micro USB|Uçsuz']),
    k('smps', 'Güç kaynağı (SMPS)', 'smps|guc kaynagi|mean ?well|anahtarlamali|hlk|ac-?dc|psu(?![a-z])', ['Gerilim*: 3,3 V|5 V|12 V|15 V|24 V|36 V|48 V', 'Akım*: 0,6 A|1 A|2 A|3 A|5 A|10 A|12,5 A|15 A|20 A|30 A|60 A', 'Tip: Metal kasa|Açık kart|Modül (HLK)|Laboratuvar'], { noun: 'güç kaynağı' }),
    k('dcdc', 'DC-DC dönüştürücü', 'dc-?dc|lm2596|mp1584|xl\\d{4}|mt3608|buck|boost|step-?(down|up)|u?bec(?![a-z])|donusturucu ~ regulator', ['Tip*: Düşürücü (buck)|Yükseltici (boost)|Düşürücü-yükseltici|İzole (galvanik)', 'Model*: LM2596|MP1584|MT3608|XL4015|XL4016|XL6009|XL6019|Mini560|UBEC', 'Çıkış: 3,3 V|5 V|9 V|12 V|Ayarlı', 'Akım: 1 A|2 A|3 A|5 A|8 A|10 A|15 A'], { noun: 'dönüştürücü' }),
    k('sarj-modulu', 'Şarj modülü', 'tp4056|sarj (modul|devre)|imax|ip23|charger|usb-?pd|tetik', ['Model*: TP4056|TP5100|IP2312|IP2326|CN3791 (güneş paneli)|MAX1555|iMAX B6', 'Hücre: 1S|2S|3S|4S|1-6S', 'Akım: 0,5 A|1 A|2 A|3 A', 'Giriş: USB-C|Micro USB|Lehim ucu', 'Koruma: Var|Yok']),
    k('bms', 'BMS (pil koruma)', 'bms|pil koruma|balans', ['Hücre*: 1S|2S|3S|4S|5S|6S|7S|8S|10S|13S|14S|16S', 'Akım*: 3 A|8 A|10 A|15 A|20 A|25 A|30 A|40 A|60 A|100 A', 'Kimya: Li-ion / LiPo|LiFePO4', 'Balans: Var|Yok'], { noun: 'BMS' }),
    k('gunes-paneli', 'Güneş paneli', 'gunes pan\\w*|solar ~ gunes', ['Gerilim*: 0,5 V|2 V|5 V|6 V|9 V|12 V|18 V|24 V', 'Güç*: 0,5 W|1 W|2 W|3 W|5 W|10 W|20 W|50 W|100 W', 'Tip: Monokristal|Polikristal|Esnek']),
  ]),
  g('Anahtar ve röle', 'role-modulu', [
    k('role', 'Röle', 'srd-?\\d+ ~ role(?![a-z])|relay', [COILV, CONTACT, POLES, 'Pin sayısı: 4 pin|5 pin|8 pin|14 pin']),
    k('role-modulu', 'Röle modülü', 'role (modul|kart)|(tek|iki|dort|sekiz|\\d+)[ -]kanal(li)? .*role', ['Kanal*: 1 kanal|2 kanal|4 kanal|8 kanal|16 kanal', 'Bobin gerilimi*: 3,3 V|5 V|12 V|24 V', CONTACT, 'Tetik: Low|High|Seçilebilir', 'Optokuplör: Var|Yok']),
    k('ssr', 'Katı hal rölesi (SSR)', 'ssr|kati hal|solid state', ['Akım*: 2 A|10 A|25 A|40 A|60 A|100 A', 'Tip*: DC-AC|DC-DC|AC-AC', 'Kontrol gerilimi: 3 - 32 V DC|5 V DC|90 - 250 V AC'], { noun: 'SSR' }),
    k('buton', 'Buton', 'buton|tact|basmali ~ button', ['Tip*: Tact|Panel|Arcade|Kapasitif (TTP223)|Acil stop', 'Boy*: 6x6 mm|12x12 mm|7 mm|12 mm|16 mm|19 mm|22 mm|24 mm|30 mm', 'Çalışma: Yaylı (anlık)|Kalıcı (kilitli)', 'Yükseklik: 4,3 mm|5 mm|7 mm|9 mm|13 mm', 'Işık: Işıksız|Kırmızı|Yeşil|Mavi|Beyaz']),
    k('anahtar-toggle', 'Toggle anahtar', 'toggle|mandalli|kol anahtar|mts-?\\d', [POLES.replace('düzeni', 'düzeni*'), 'Konum*: ON-OFF|ON-ON|ON-OFF-ON|(ON)-OFF-(ON)', 'Akım: 1 A|3 A|6 A|10 A|15 A']),
    k('anahtar-rocker', 'On/off anahtar', 'on ?[/-] ?off|rocker|kcd\\d* ~ anahtar|surgulu|switch', ['Tip*: Rocker|Sürgülü|Işıklı rocker|Yuvarlak rocker', 'Pin sayısı*: 2 pin|3 pin|4 pin|6 pin', 'Akım: 0,5 A|3 A|6 A|10 A|16 A|20 A'], { noun: 'anahtar' }),
    k('mikro-switch', 'Mikro switch', 'mi[kc]ro ?switch|limit|end ?stop|sinir anahtar', ['Kol*: Kolsuz|Düz kollu|Makaralı|Kavisli', 'Akım: 1 A|3 A|5 A|10 A|15 A', 'Pin: 2 pin|3 pin']),
    k('dip-switch', 'DIP switch', 'dip ?switch', ['Yol*: 1 yol|2 yol|3 yol|4 yol|6 yol|8 yol|10 yol|12 yol', 'Tip: Düz|Piyano|SMD'], { noun: 'DIP switch' }),
    k('encoder', 'Döner enkoder', 'enkoder|encoder|ky-?040|ec11', ['Model*: EC11|KY-040 (modül)|EC12|600 darbe (optik)', 'Darbe: 12|15|20|24|30|600', 'Buton: Var|Yok']),
    k('keypad', 'Tuş takımı', 'keypad|tus takimi|membran', ['Düzen*: 1x4|3x4|4x4', 'Tip: Membran|Plastik tuşlu|Kapasitif (MPR121)']),
    k('sigorta', 'Sigorta', 'sigorta|fuse|polyfuse ~ ptc', ['Akım*: 100 mA|250 mA|500 mA|1 A|2 A|3 A|3,15 A|5 A|6,3 A|7,5 A|10 A|15 A|20 A|30 A', 'Tip*: Cam 5x20|Cam 6x30|Bıçak (oto)|PTC (kendini sıfırlayan)|SMD|Termik', 'Hız: Hızlı (F)|Gecikmeli (T)', 'Gerilim: 32 V|60 V|250 V']),
  ]),
  g('Ekran', 'lcd', [
    k('oled', 'OLED ekran', 'oled|ssd13|sh110', [SIZE, 'Çözünürlük: 72x40|64x48|128x32|128x64|128x128', 'Sürücü çip: SSD1306|SH1106|SSD1309|SSD1351', 'Arayüz: I2C|SPI', 'Renk: Beyaz|Mavi|Sarı-mavi|Renkli'], { noun: 'OLED ekran' }),
    k('lcd', 'Karakter LCD', 'lcd|16x2|20x4|1602|2004|hd44780 ~ ekran', ['Boyut*: 8x2|16x2|16x4|20x4|128x64 (grafik)', 'I2C kartı*: I2C|Yok (paralel)', 'Zemin: Mavi|Yeşil|Sarı-yeşil|Siyah'], { noun: 'LCD ekran' }),
    k('tft', 'TFT ekran', 'tft|ili9\\d|st77|dokunmatik|ips|nextion|hdmi', ['Boyut*: 0,96 inç|1,28 inç (yuvarlak)|1,3 inç|1,44 inç|1,8 inç|2,0 inç|2,4 inç|2,8 inç|3,2 inç|3,5 inç|4,3 inç|5 inç|7 inç|10,1 inç', 'Çözünürlük: 80x160|128x160|240x240|240x320|320x480|480x272|800x480|1024x600', 'Sürücü çip: ST7735|ST7789|ILI9341|ILI9486|ILI9488|GC9A01', 'Arayüz: SPI|Paralel|UART (Nextion)|HDMI|DSI', 'Dokunmatik: Yok|Dirençli|Kapasitif'], { noun: 'TFT ekran' }),
    k('yedi-segment', '7 segment gösterge', '7 ?seg|yedi seg|tm163\\d|segment ~ display', ['Hane*: 1 hane|2 hane|3 hane|4 hane|6 hane|8 hane', 'Renk*: Kırmızı|Yeşil|Mavi|Sarı|Beyaz', 'Boy: 0,28 inç|0,36 inç|0,56 inç|0,8 inç|1 inç', 'Bağlantı: Ortak katot|Ortak anot|TM1637 modül|MAX7219 modül'], { noun: '7 segment gösterge' }),
    k('dot-matrix', 'LED matris', 'matri[sx]|max7219|p10|hub75', ['Boyut*: 8x8|8x32 (4\'lü MAX7219)|16x16|32x16 (P10)|64x32|64x64', 'Renk*: Kırmızı|Yeşil|Mavi|RGB', 'LED çapı: 1,9 mm|3 mm|3,75 mm|5 mm'], { noun: 'LED matris' }),
    k('e-paper', 'E-kâğıt ekran', 'e-?paper|e-?ink|e-?kagit|epaper', ['Boyut*: 1,54 inç|2,13 inç|2,66 inç|2,9 inç|4,2 inç|7,5 inç', 'Renk: Siyah-beyaz|Siyah-beyaz-kırmızı|Siyah-beyaz-sarı|Çok renkli', 'Çözünürlük: 200x200|250x122|296x128|400x300|800x480'], { noun: 'e-kâğıt ekran' }),
  ]),
  g('Konnektör ve kablo', 'jumper', [
    k('jumper', 'Jumper kablo', 'jumper|dupont|disi-?(erkek|disi)|erkek-?erkek', ['Uç*: Erkek-erkek|Dişi-erkek|Dişi-dişi', 'Uzunluk*: 10 cm|15 cm|20 cm|30 cm|40 cm', 'Adet: 10\'lu|20\'li|40\'lı|65\'li set']),
    k('pin-header', 'Pin header', 'pin header|header|entegre soket ~ pin(?![a-z])|soket', ['Uç*: Erkek|Dişi|Erkek 90°|Dişi uzun bacaklı|Entegre soketi', 'Dizilim*: 1x4|1x6|1x8|1x15|1x40|2x4|2x5|2x8|2x20|2x40|DIP-8|DIP-28', PITCH]),
    k('jst', 'JST konnektör', 'jst\\w*|molex', ['Seri*: XH|PH|ZH|SH|GH|SM|RCY|VH|Molex', PINS, 'Parça: Erkek|Dişi|Takım|Kablolu', PITCH], { noun: 'JST konnektör' }),
    k('guc-konnektor', 'Güç konnektörü (XT60, T-plug)', 'xt\\d0|ec[35]|t-?plug|deans|bullet|tamiya|anderson|mr30', ['Model*: XT30|XT60|XT60H|XT90|XT90-S|MR30|MT60|EC3|EC5|T-plug (Deans)|Bullet 3,5 mm|Bullet 4 mm|Tamiya|Anderson', 'Parça*: Erkek|Dişi|Takım', 'Kablo: Kablosuz|18 AWG|16 AWG|14 AWG|12 AWG'], { noun: 'konnektör' }),
    k('klemens', 'Klemens', 'klemens|terminal|kf\\d{3}|wago', ['Tip*: Vidalı|Yaylı|Soketli|Wago|Sıra klemens', 'Pin sayısı*: 2\'li|3\'lü|4\'lü|5\'li|6\'lı|8\'li|12\'li', PITCH]),
    k('usb-kablo', 'USB kablo ve konnektör', 'usb\\S* kablo|micro usb ~ usb', ['Uç*: USB-C|USB-A - USB-C|USB-C - USB-C|USB-A - Micro USB|USB-A - Mini USB|USB-A - USB-B|Micro USB|USB-C dişi soket', 'Uzunluk*: 15 cm|30 cm|50 cm|1 m|1,5 m|2 m|3 m', 'Tip: Veri ve şarj|Yalnız şarj|100 W (PD)'], { noun: 'USB kablo' }),
    k('dc-jack', 'DC jak ve fişler', 'dc jak|dc jack|barrel|bnc|rca ~ jak|jack|sma', ['Tip*: DC jak|3,5 mm ses jakı|6,3 mm ses jakı|RCA fiş|BNC fiş|SMA fiş', 'Uç*: Erkek|Dişi|Panel tipi|Kart tipi', 'Ölçü: 5,5x2,1 mm|5,5x2,5 mm|3,5x1,35 mm'], { noun: 'fiş', self: 'Tip' }),
    k('krokodil', 'Krokodil kablo', 'krokodil|timsah|alligator', [LEN, 'Uç: Krokodil-krokodil|Krokodil-banana|Krokodil-dupont', 'Adet: Tekli|5\'li|10\'lu']),
    k('kablo', 'Kablo', '\\d+ ?awg|silikon kablo|cat ?\\d ~ kablo|tel(?![a-z])|cable', ['Tip*: Silikon|Montaj (tek damar)|Montaj (çok damar)|Yassı (ribbon)|Ekranlı|Hoparlör|CAT5e / CAT6', 'Kesit*: 30 AWG|28 AWG|26 AWG|24 AWG|22 AWG|20 AWG|18 AWG|16 AWG|14 AWG|12 AWG|10 AWG|0,22 mm²|0,5 mm²|0,75 mm²|1,5 mm²|2,5 mm²', 'Renk*: Kırmızı|Siyah|Mavi|Sarı|Yeşil|Beyaz|Karışık']),
  ]),
  g('Mekanik ve vida', 'standoff', [
    k('vida', 'Vida', 'vida|civata|m\\d(,\\d)?x\\d|screw|imbus', ['Ölçü*: M2x4|M2x6|M2x8|M2x10|M2,5x6|M2,5x10|M3x5|M3x6|M3x8|M3x10|M3x12|M3x16|M3x20|M3x25|M3x30|M4x10|M4x16|M4x20|M5x10|M5x20|M6x20', 'Baş*: İmbus silindir|Bombe imbus|Havşa|Yıldız (YHB)|Setskur|Altı köşe', METAL, 'Kaplama: Siyah oksit|Çinko|Nikel|Kaplamasız']),
    k('somun', 'Somun ve pul', 'somun|pul(?![a-z])|insert|nut', [M, 'Tip*: Altı köşe somun|Fiberli somun|Flanşlı somun|Kelebek somun|T somun|Isıl insert (pirinç)|Düz pul|Yaylı pul', METAL], { self: 'Tip' }),
    k('standoff', 'Ara parça (standoff)', 'standoff|ara parca|distans|spacer', [M, 'Boy*: 5 mm|6 mm|8 mm|10 mm|12 mm|15 mm|20 mm|25 mm|30 mm|35 mm|40 mm', 'Uç: Dişi-dişi|Erkek-dişi|Erkek-erkek', METAL], { noun: 'ara parça' }),
    k('rulman', 'Rulman', 'rulman|bearing|6\\d\\d ?(zz|2rs)|lm\\dluu|bilya', ['Model*: 604ZZ|608ZZ|623ZZ|624ZZ|625ZZ|688ZZ|MR105|F623ZZ (flanşlı)|LM8UU (doğrusal)|LM6UU (doğrusal)|SC8UU (yataklı)', 'İç çap: 3 mm|4 mm|5 mm|6 mm|8 mm|10 mm']),
    k('kayis', 'Kayış ve kasnak', 'kayis|kasnak|gt2|triger|pulley|kaplin ~ disli', ['Tip*: GT2 açık kayış|GT2 kapalı kayış|GT2 kasnak|Avara|Kaplin|Dişli', 'Genişlik: 6 mm|9 mm|10 mm|15 mm', 'Diş: 16 diş|20 diş|36 diş|40 diş|60 diş|80 diş', 'Mil çapı: 5 mm|6,35 mm|8 mm|10 mm'], { noun: 'kayış', self: 'Tip' }),
    k('yay', 'Yay', 'yay(?![a-z])|spring', ['Tip*: Baskı yayı|Çekme yayı|Burulma yayı', 'Dış çap: 4 mm|5 mm|6 mm|8 mm|10 mm|12 mm', 'Boy*: 10 mm|15 mm|20 mm|25 mm|30 mm|50 mm'], { self: 'Tip' }),
    k('sogutucu', 'Soğutucu', 'sogutucu|heat ?sink|aluminyum blok', ['Ölçü*: 9x9x5 mm|14x14x6 mm|20x20x10 mm|40x40x11 mm|76x50 mm|100x60 mm', 'Kullanım: TO-220|Raspberry Pi|Step sürücü|SSR|Genel', 'Bant: Yapışkanlı|Yapışkansız']),
    k('drone-sase', 'Drone şasesi', 'sase|frame ~ govde', ['Boy*: 65 mm (whoop)|75 mm|2,5 inç|3 inç|3,5 inç|5 inç|6 inç|7 inç|10 inç', 'Tip*: Freestyle|Long range|Yarış|Cinewhoop', 'Kol kalınlığı: 3 mm|4 mm|5 mm|6 mm', 'Malzeme: Karbon fiber|Plastik|Alüminyum']),
  ]),
  g('Sarf malzemesi', 'lehim', [
    k('lehim', 'Lehim teli ve flux', 'lehim (tel|past|fitil)\\w*|krem lehim|flux ~ lehim|solder|pasta', ['Tip*: Lehim teli|Krem lehim|Flux (jel)|Flux (kalem)|Lehim emici fitil', 'Çap*: 0,3 mm|0,5 mm|0,6 mm|0,8 mm|1 mm|1,2 mm|1,5 mm', 'Alaşım: Sn60Pb40|Sn63Pb37|Sn99,3Cu0,7 (kurşunsuz)|SAC305 (kurşunsuz)', 'Ağırlık: 50 g|100 g|200 g|250 g|500 g'], { noun: 'lehim', self: 'Tip' }),
    k('makaron', 'Isıyla daralan makaron', 'makaron|shrink', ['Çap*: 1 mm|1,5 mm|2 mm|2,5 mm|3 mm|4 mm|5 mm|6 mm|8 mm|10 mm|12 mm|20 mm|Karışık set', 'Renk: Siyah|Kırmızı|Şeffaf|Karışık', 'Oran: 2:1|3:1|4:1 (yapışkanlı)'], { noun: 'makaron' }),
    k('filament', '3D yazıcı filamenti', 'filament|pla(?![a-z])|petg|abs(?![a-z])|tpu|recine', ['Malzeme*: PLA|PLA+|PETG|ABS|ASA|TPU|PLA-CF|PETG-CF|Naylon|Reçine', 'Renk*: Siyah|Beyaz|Gri|Kırmızı|Mavi|Yeşil|Sarı|Turuncu|Mor|Şeffaf', 'Çap: 1,75 mm|2,85 mm', 'Ağırlık: 250 g|500 g|1 kg', 'Marka: Porima|Filameon|Esun|Creality|Bambu Lab'], { noun: 'filament' }),
    k('bant', 'Bant', 'kapton|izole bant|cift taraf\\w* ~ bant(?![a-z])|tape', ['Tip*: İzole|Kapton|Çift taraflı|Çift taraflı köpük|Alüminyum|Bakır|Kumaş|Cırt', 'Genişlik*: 5 mm|10 mm|12 mm|19 mm|20 mm|25 mm|50 mm', 'Renk: Siyah|Kırmızı|Mavi|Sarı|Şeffaf'], { noun: 'bant' }),
    k('kablo-bagi', 'Kablo bağı', 'kablo bag|cirt kelepce|zip ?tie|kelepce|lipo kayis|strap', ['Ölçü*: 2,5x100 mm|2,5x150 mm|3,6x200 mm|4,8x200 mm|4,8x300 mm|7,6x350 mm', 'Renk: Siyah|Beyaz|Karışık', 'Tip: Plastik|Cırt|Çelik']),
    k('termal-macun', 'Termal macun ve ped', 'termal|thermal', ['Tip*: Termal macun|Termal ped|Termal yapıştırıcı|Termal bant', 'İletkenlik: 1,2 W/mK|3 W/mK|6 W/mK|8,5 W/mK|12,5 W/mK', 'Miktar: 1 g|2 g|4 g|10 g|30 g'], { self: 'Tip' }),
    k('plaket', 'Delikli plaket', 'plaket|pertinaks|pcb|bakirli|perf ?board|strip ?board', ['Ölçü*: 2x8 cm|3x7 cm|4x6 cm|5x7 cm|7x9 cm|9x15 cm|10x10 cm|10x20 cm', 'Tip: Delikli tek yüz|Delikli çift yüz|Hat yollu|Bakır kaplı düz'], { noun: 'plaket' }),
  ]),
  g('Diğer', 'breadboard', [
    k('breadboard', 'Breadboard', 'breadboard|deney tahta', ['Delik*: 170 delik|400 delik|830 delik', 'Renk: Beyaz|Şeffaf|Siyah|Renkli']),
    k('buzzer', 'Buzzer', 'buzzer|piezo ~ zil(?![a-z])', ['Tip*: Aktif|Pasif|Piezo disk', 'Gerilim*: 3 V|5 V|12 V|3 - 24 V', 'Çap: 9 mm|12 mm|20 mm|27 mm|35 mm']),
    k('hoparlor', 'Hoparlör', 'hoparlor|speaker', ['Empedans*: 4 Ω|8 Ω|16 Ω|32 Ω', 'Güç*: 0,25 W|0,5 W|1 W|2 W|3 W|5 W|10 W|20 W', 'Çap: 20 mm|28 mm|36 mm|40 mm|50 mm|77 mm|100 mm']),
    k('mikrofon', 'Mikrofon', 'mikrofon|microphone|max9814|max4466|inmp', ['Tip*: Elektret kapsül|MAX4466 modül|MAX9814 modül|INMP441 (I2S)|KY-037']),
    k('kristal', 'Kristal osilatör', 'kristal|crystal|osilator ~ \\d+ ?mhz', ['Frekans*: 32,768 kHz|4 MHz|8 MHz|11,0592 MHz|12 MHz|16 MHz|20 MHz|24 MHz|25 MHz|27 MHz', 'Kılıf: HC-49S|HC-49U|SMD 3225|SMD 5032|Silindir'], { noun: 'kristal' }),
    k('sd-kart', 'Hafıza kartı', 'sd ?kart|micro ?sd|hafiza|usb bellek|ssd', ['Kapasite*: 2 GB|4 GB|8 GB|16 GB|32 GB|64 GB|128 GB|256 GB|512 GB', 'Tip*: microSD kart|SD kart|USB bellek|SD kart modülü', 'Hız: Class 4|Class 10|U1|U3 / V30'], { self: 'Tip' }),
    k('havya', 'Havya ve lehim gereçleri', 'havya|lehim pomp\\w*', ['Tip*: Kalem havya|İstasyon|Havya ucu|Havya altlığı|Sıcak hava|Lehim pompası', 'Güç: 30 W|40 W|60 W|65 W|80 W|100 W', 'Model: TS100|TS101|Pinecil|T12|936|C210|C245'], { noun: 'havya', self: 'Tip' }),
    k('multimetre', 'Ölçü aleti', 'multimetre|olcu aleti|osiloskop|pens ?ampermetre|lcr|test kalemi|kumpas', ['Tip*: Multimetre|Pens ampermetre|Osiloskop|LCR metre|Lojik analizör|Kumpas', 'Marka*: UNI-T|Fluke|ANENG|FNIRSI|Zoyi|Hantek|Rigol'], { self: 'Tip' }),
  ]),
]

/** Türün seçili dildeki adı ve malzeme adında kullanılan sözcüğü. */
export const kindLabel = (k: Kind) => (lang.value === 'en' && enKind(k.id)?.[0]) || k.label
const kindNoun = (k: Kind) => (lang.value === 'en' && (enKind(k.id)?.[1] || lower(kindLabel(k), 'en'))) || k.noun

export const KINDS = new Map(CATALOG.flatMap(x => x.kinds).map(x => [x.id, x]))
const GROUPS = new Map(CATALOG.map(x => [x.base, x]))
export const groupOf = (base: string | undefined) => (base ? GROUPS.get(base) : undefined)

/**
 * Yazılan addan türü bulur; ayırt edici sözcük genel sözcüğü, uzun eşleşme kısayı yener. Bilinen kategoride yalnızca o kategorinin türlerine bakar.
 * Kullanıcının kendi kategorisinde ya da kategorisizde bütün katalog aranır.
 */
export function guess(name: string, base?: string): Kind | undefined {
  const s = fold(name)
  let best: Kind | undefined, score = 0
  for (const x of groupOf(base)?.kinds ?? KINDS.values()) {
    for (const [re, plus] of [[x.strong, 100], [x.weak, 0]] as const)
      if (re) for (const m of s.matchAll(re)) if (m[0].length + plus > score) { best = x; score = m[0].length + plus }
  }
  return best
}

const UNIT = /(\d) (?=(?:[munpkg]?(?:f|h|w|a|v|g|m|b|ohm|hz|ah|bit)|cm|inch?|kv|pin|kanal|yol|hane|delik|rpm|°c)(?![a-z]))/g
const COUNT = /(\d)[ -](?=(?:pin|channel|way|digit|hole|blade|tooth|inch)(?![a-z]))/g
const tight = (s: string) => fold(s).replace(UNIT, '$1').replace(COUNT, '$1').replace(/(\d)[.](?=\d)/g, '$1,')
/** "4S 1500mAh lipo" -> Hücre 4S (14,8 V), Kapasite 1500 mAh. Aynı metin iki alana yazılmaz. */
export function readSpecs(kind: Kind, name: string): Record<string, string> {
  let s = tight(name)
  const out: Record<string, string> = {}
  for (const f of kind.fields) {
    let hit = '', text = ''
    for (const o of f.options) for (const [v, noun] of [[o, kind.noun], [enSpec(o, f.label), enKind(kind.id)?.[1] || enKind(kind.id)?.[0] || '']] as const) {
      const t = tight(short(v))
      if (f.label !== kind.self && fold(noun).includes(t)) continue
      if (t.length < 2 || t.length <= text.length) continue
      if (new RegExp(`(?<![a-z0-9,./-])${esc(t)}(?![a-z0-9²]|[,./-]\\d)`).test(s)) { hit = o; text = t }
    }
    if (hit) { out[f.label] = hit; s = s.replace(text, '\u0001') }
  }
  return out
}

const PROPER = /^(Kapton|Wago|Molex|Walksnail|Crossfire|Futaba|Tamiya|Anderson|Panasonic)/
const words = (f: SpecField, v: string) => /^(Model|Marka|Protokol|Seri|Kılıf|Sürüm)$/.test(f.label) || PROPER.test(v) ? v : lower(v, lang.value)
const shown = (f: SpecField, v: string) => words(f, short(specValue(v.trim(), f.label)))

/** Özelliklerden ad: "4S 1500 mAh 100C LiPo pil" */
export function buildName(kind: Kind, specs: Record<string, string>): string {
  const has = (l: string) => !!specs[l]?.trim()
  const on = kind.fields.filter(f => f.named && has(f.label) && !(f.lone && has('Model')) && f.label !== kind.self && !/^(yok|tekli|standart|takım)(?!\p{L})/iu.test(specs[f.label]!))
  const vals = on.map(f => shown(f, specs[f.label]!)).join(' ')
  const self = kind.self && has(kind.self) ? lower(short(specValue(specs[kind.self]!.trim(), kind.self)), lang.value) : ''
  const noun = self || kindNoun(kind)
  // İngilizcede sözcük sırası farklı olan türler: "WS2812B LED strip"
  const order = lang.value === 'en' ? enKind(kind.id)?.[3] : undefined
  // Kartlarda marka önce gelir: "ESP32 DevKit V1", "Raspberry Pi 4 Model B 4 GB"
  const all = order ? order.replace(/\{([^}]+)\}/g, (_, l: string) => { const f = on.find(x => x.label === l); return f ? shown(f, specs[l]!) : '' }).replace(/ +/g, ' ')
    : /^(Arduino|Raspberry Pi|ESP32|ESP8266|STM32)$/.test(noun)
    ? (/^(ESP|WROOM|WROVER|RP2)/.test(vals) ? vals : `${noun} ${vals}`)
    : fold(vals).split(' ').includes(fold(noun)) ? vals : `${vals} ${noun}`
  const t = all.trim()
  return t && t[0]!.toLocaleUpperCase(lang.value) + t.slice(1)
}
