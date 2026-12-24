// Simgeler Tabler Icons (MIT). Kategori simgeleri gerçek devre şeması sembolleridir.
import home from 'icon:layout-dashboard'
import packages from 'icon:packages'
import basket from 'icon:shopping-cart'
import project from 'icon:hammer'
import folder from 'icon:folder'
import folderPlus from 'icon:folder-plus'
import folderOpen from 'icon:folder-open'
import history from 'icon:history'
import settings from 'icon:settings'
import plus from 'icon:plus'
import minus from 'icon:minus'
import x from 'icon:x'
import search from 'icon:search'
import pencil from 'icon:pencil'
import trash from 'icon:trash'
import dots from 'icon:dots-vertical'
import download from 'icon:download'
import upload from 'icon:upload'
import external from 'icon:external-link'
import undo from 'icon:arrow-back-up'
import check from 'icon:check'
import alert from 'icon:alert-triangle'
import photo from 'icon:photo'
import photoPlus from 'icon:photo-plus'
import file from 'icon:file'
import fileText from 'icon:file-text'
import fileCode from 'icon:file-code'
import fileZip from 'icon:file-zip'
import filePdf from 'icon:file-type-pdf'
import fileSheet from 'icon:file-spreadsheet'
import file3d from 'icon:file-3d'
import movie from 'icon:movie'
import music from 'icon:music'
import down from 'icon:chevron-down'
import right from 'icon:chevron-right'
import left from 'icon:arrow-left'
import list from 'icon:list'
import grid from 'icon:layout-grid'
import sun from 'icon:sun'
import moon from 'icon:moon'
import screen from 'icon:device-desktop'
import stockIn from 'icon:package-import'
import stockOut from 'icon:package-export'
import count from 'icon:list-numbers'
import clip from 'icon:paperclip'
import dbIn from 'icon:database-import'
import dbOut from 'icon:database-export'
import excel from 'icon:file-type-xls'
import phone from 'icon:device-mobile'
import sync from 'icon:refresh'
import camera from 'icon:camera'
import share from 'icon:share'
import cloud from 'icon:cloud-down'
import unlink from 'icon:link-off'
import sort from 'icon:arrows-sort'

import cResistor from 'icon:circuit-resistor'
import cCapacitor from 'icon:circuit-capacitor'
import cInductor from 'icon:circuit-inductor'
import cTransformer from 'icon:circuit-transformer'
import cLed from 'icon:circuit-led'
import cDiode from 'icon:circuit-diode'
import cTransistor from 'icon:circuit-transistor-npn'
import cMosfet from 'icon:circuit-mosfet-n'
import cOpamp from 'icon:circuit-opamp'
import cCpu from 'icon:cpu'
import cSensor from 'icon:circuit-photoresistor'
import cTemp from 'icon:temperature'
import cAntenna from 'icon:circuit-antenna'
import cWifi from 'icon:wifi'
import cBluetooth from 'icon:bluetooth'
import cMotor from 'icon:circuit-motor'
import cBattery from 'icon:circuit-battery'
import cFuse from 'icon:circuit-fuse'
import cRelay from 'icon:circuit-relay'
import cButton from 'icon:circuit-pushbutton'
import cSwitch from 'icon:circuit-switch-open'
import cPlug from 'icon:plug-connected'
import cUsb from 'icon:usb'
import cTerminal from 'icon:circuit-terminal'
import cCrystal from 'icon:circuit-crystal'
import cBuzzer from 'icon:circuit-buzzer'
import cSpeaker from 'icon:circuit-speaker'
import cMic from 'icon:circuit-microphone'
import cPot from 'icon:circuit-potentiometer'
import cMeter from 'icon:circuit-voltmeter'
import cScope from 'icon:circuit-oscilloscope'
import cAc from 'icon:circuit-source-ac'
import cNut from 'icon:nut'
import cTool from 'icon:tool'
import cDrop from 'icon:droplet'
import cPrinter from 'icon:printer'
import cCube from 'icon:cube'
import cDrone from 'icon:drone'
import cCamera from 'icon:camera'
import cBulb from 'icon:bulb'
import cFan from 'icon:wind'
import cMagnet from 'icon:magnet'
import cRuler from 'icon:ruler'
import cBox from 'icon:box'

import { K } from './dil.ts'

const UI = {
  home, packages, basket, project, folder, folderPlus, folderOpen, history, settings, plus, minus, x, search, pencil, trash, dots, download, upload, external, undo,
  check, alert, photo, photoPlus, file, fileText, fileCode, fileZip, filePdf, fileSheet, file3d, movie, music, down, right, left, list, grid, sun, moon, screen,
  stockIn, stockOut, count, clip, dbIn, dbOut, excel, phone, sync, camera, share, cloud, unlink, sort,
}
export type IconName = keyof typeof UI

/** Sembol, adı ve varsa tel uçlarının yüksekliği: [sol, sağ]. Teller kutunun kenarına kadar uzatılır. */
export const SYMBOLS: Record<string, { svg: string; label: string; wire?: [number[], number[]] }> = {
  resistor: { svg: cResistor, label: K('Direnç'), wire: [[12], [12]] },
  capacitor: { svg: cCapacitor, label: K('Kondansatör'), wire: [[12], [12]] },
  inductor: { svg: cInductor, label: K('Bobin'), wire: [[14], [14]] },
  transformer: { svg: cTransformer, label: K('Trafo') },
  led: { svg: cLed, label: K('LED'), wire: [[16], [16]] },
  diode: { svg: cDiode, label: K('Diyot'), wire: [[12], [12]] },
  transistor: { svg: cTransistor, label: K('Transistör'), wire: [[12], []] },
  mosfet: { svg: cMosfet, label: K('MOSFET') },
  opamp: { svg: cOpamp, label: K('Entegre'), wire: [[8, 16], [12]] },
  cpu: { svg: cCpu, label: K('Mikrodenetleyici') },
  sensor: { svg: cSensor, label: K('Sensör'), wire: [[16], [16]] },
  temperature: { svg: cTemp, label: K('Sıcaklık') },
  antenna: { svg: cAntenna, label: K('Anten') },
  wifi: { svg: cWifi, label: K('Wi-Fi') },
  bluetooth: { svg: cBluetooth, label: K('Bluetooth') },
  motor: { svg: cMotor, label: K('Motor'), wire: [[12], [12]] },
  battery: { svg: cBattery, label: K('Pil'), wire: [[12], [12]] },
  fuse: { svg: cFuse, label: K('Sigorta'), wire: [[12], [12]] },
  relay: { svg: cRelay, label: K('Röle'), wire: [[7, 17], [7, 17]] },
  button: { svg: cButton, label: K('Buton'), wire: [[17], [17]] },
  switch: { svg: cSwitch, label: K('Anahtar'), wire: [[12], [12]] },
  potentiometer: { svg: cPot, label: K('Potansiyometre'), wire: [[15], [15]] },
  crystal: { svg: cCrystal, label: K('Kristal'), wire: [[12], [12]] },
  buzzer: { svg: cBuzzer, label: K('Buzzer') },
  speaker: { svg: cSpeaker, label: K('Hoparlör') },
  microphone: { svg: cMic, label: K('Mikrofon') },
  plug: { svg: cPlug, label: K('Konnektör') },
  usb: { svg: cUsb, label: K('USB') },
  terminal: { svg: cTerminal, label: K('Klemens') },
  meter: { svg: cMeter, label: K('Ölçü aleti'), wire: [[12], [12]] },
  scope: { svg: cScope, label: K('Osiloskop'), wire: [[12], [12]] },
  ac: { svg: cAc, label: K('AC kaynak'), wire: [[12], [12]] },
  display: { svg: screen, label: K('Ekran') },
  mechanic: { svg: cNut, label: K('Somun, vida') },
  tool: { svg: cTool, label: K('Alet') },
  supply: { svg: cDrop, label: K('Sarf') },
  printer: { svg: cPrinter, label: K('Baskı') },
  cube: { svg: cCube, label: K('3D parça') },
  drone: { svg: cDrone, label: K('Drone') },
  camera: { svg: cCamera, label: K('Kamera') },
  bulb: { svg: cBulb, label: K('Lamba') },
  fan: { svg: cFan, label: K('Fan') },
  magnet: { svg: cMagnet, label: K('Mıknatıs') },
  ruler: { svg: cRuler, label: K('Ölçü') },
  box: { svg: cBox, label: K('Kutu') },
}

export function Icon({ name, size = 18, stroke = 1.75 }: { name: IconName; size?: number; stroke?: number }) {
  return <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: UI[name] }} />
}

export function Symbol({ name, size = 20, stroke = 1.6 }: { name: string; size?: number; stroke?: number }) {
  const s = SYMBOLS[name] ?? SYMBOLS.box!
  return <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: s.svg }} />
}

/** Kutuyu dolduran sembol: tel uçları kenara kadar gider, alt alta satırlar bir devre gibi okunur. */
export function WiredSymbol({ name, w = 44, h = 44, scale = 1 }: { name: string; w?: number; h?: number; scale?: number }) {
  const s = SYMBOLS[name] ?? SYMBOLS.box!
  const vw = w / scale, vh = h / scale
  const x0 = 12 - vw / 2, x1 = 12 + vw / 2
  return (
    <svg class="icon" width={w} height={h} viewBox={`${x0} ${12 - vh / 2} ${vw} ${vh}`} fill="none" stroke="currentColor" stroke-width={1.5} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {s.wire && <g class="wire">{s.wire[0].map(y => <path key={y} d={`M${x0} ${y}H2.5`} />)}{s.wire[1].map(y => <path key={y} d={`M21.5 ${y}H${x1}`} />)}</g>}
      <g dangerouslySetInnerHTML={{ __html: s.svg }} />
    </svg>
  )
}

const EXT: [RegExp, IconName][] = [
  [/\.(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i, 'photo'],
  [/\.pdf$/i, 'filePdf'],
  [/\.(zip|rar|7z|gz|tar)$/i, 'fileZip'],
  [/\.(stl|step|stp|3mf|obj|f3d|scad|dxf|skp|blend)$/i, 'file3d'],
  [/\.(xlsx?|csv|ods|tsv)$/i, 'fileSheet'],
  [/\.(ino|pde|c|h|cpp|hpp|py|js|ts|html?|css|java|cs|go|rs|lua|json|xml|ya?ml|sh|bat|hex|bin|gcode|kicad_\w+|sch|brd|net|ini)$/i, 'fileCode'],
  [/\.(docx?|odt|rtf|txt|md|pptx?|odp|log)$/i, 'fileText'],
  [/\.(mp4|webm|mov|avi|mkv)$/i, 'movie'],
  [/\.(mp3|wav|ogg|m4a|flac)$/i, 'music'],
]
export const fileIcon = (name: string): IconName => EXT.find(([r]) => r.test(name))?.[1] ?? 'file'
