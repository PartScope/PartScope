import {
  CircuitBoard,
  Server,
  Microchip,
  Cpu,
  MemoryStick,
  Fan,
  HardDrive,
  PcCase,
  PlugZap,
  PanelTop,
  Snowflake,
} from 'lucide-react'
import { GpuSupportIcon } from '../../shared/GpuSupportIcon.tsx'
import type { HardwareRole } from '@partscope/fit/types'
import type { PartIcon } from './types.ts'
export const hardwareIcons = {
  support: GpuSupportIcon,
  aic: CircuitBoard,
  bay: Server,
  board: Microchip,
  cpu: Cpu,
  memory: MemoryStick,
  drive: HardDrive,
  second: HardDrive,
  fan: Fan,
  gpu: PanelTop,
  chassis: PcCase,
  cooler: Snowflake,
  psu: PlugZap,
} satisfies Record<HardwareRole, PartIcon>
