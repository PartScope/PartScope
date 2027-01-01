import { defineSpec } from './spec-enum.ts'

// Internal motherboard headers, not external USB receptacles. The archived
// front-panel fields "usb3" and "typeE" designate different keyed housings.
export const SignalPlug = defineSpec({
  USB2: ['usb2', 'USB 2.0', 'USB2.0', 'USB 2', 'USB 2.0 9-pin'],
  USB19: ['usb19', 'usb3', 'USB 19-pin', 'USB 3.0 19-pin', 'USB 3.2 Gen 1 19-pin'],
  TYPE_E: ['type-e', 'typeE', 'Type E', 'USB Type-E', 'USB Type E', 'USB-C Type-E'],
  AUDIO: ['audio', 'HD Audio', 'HD-Audio', 'HDAudio'],
  AC97: ['AC97', "AC'97"],
  PANEL: ['panel', 'Front panel', 'Front-panel', 'System panel'],
  ARGB: ['argb', 'A-RGB', '5V ARGB', '5 V ARGB', 'ARGB 5V', 'ARGB 5 V', 'Addressable RGB'],
  RGB: ['rgb', '12V RGB', '12 V RGB', 'RGB 12V', 'RGB 12 V'],
  PWM: ['pwm', '4-pin PWM', '4 pin PWM', 'PWM 4-pin', 'PWM 4 pin'],
  DC_FAN: ['3-pin DC fan', 'DC fan 3-pin'],
  SPDIF: ['spdif', 'S/PDIF'],
  COM: ['com', 'Serial port'],
  CLEAR: ['clear', 'Clear CMOS'],
  SATA_DATA: ['sata', 'SATA data', 'SATA 7-pin'],
  SLIMSAS: ['slimsas', 'Slim SAS'],
})

// Only these front-panel housings have measured or estimated plug geometry.
// A supported signal type still needs the correct pin count and voltage.
export const panelSignals = Object.freeze([
  SignalPlug.USB19,
  SignalPlug.TYPE_E,
  SignalPlug.AUDIO,
  SignalPlug.PANEL,
  SignalPlug.ARGB,
])
const front = new Set([...panelSignals, SignalPlug.USB2])
export const isFrontSignal = (type: unknown) => front.has(SignalPlug.of(type) ?? '')

export const FanHeaderUse = defineSpec({
  CPU: 'cpu',
  CPU_OPT: ['cpu-opt', 'CPU optional', 'CPU opt'],
  PUMP: 'pump',
  CHASSIS: ['chassis', 'case fan'],
  FULL_SPEED: ['full-speed', 'Full speed'],
  RADIATOR: 'radiator',
})
