// Once-only translation from rules which used to live in the old SPA.
// The new assembly evaluator consumes only these data fields.
export const initialRules = {
  rog: { frame: { center: [418.5, 520, 0], pixels: [751, 932] }, verifySingleShare: true },
  'tachyon-ice': { rotatePackage: true },
  'x14sra-t-e5b73e31f72c41': { frame: { turns: 1 } },
  'mpg-z890i-edge-ti-wifi': {
    sataNote: '数据口位于 5-in-1 竖卡。',
    extensionNote: '基板 170 mm 见方。模型右侧接口超出约 10.2 mm，背部金属件约 6.2 mm，未含线束。',
  },
  strix: {
    slotWarnings: {
      'M.2_3': ['与第二长槽互斥', '默认该盘位优先，启用 PCIEX16(G4) 或在该槽安装雷电扩展卡后盘位停用。'],
    },
  },
  'z890-xtreme': { slotWarnings: { M2L_SB: ['PCIEX4 停用', '使用此 M.2 插座会停用芯片组的 PCIEX4。'] } },
  'meg-x870e-godlike-max-1091a12401c045': {
    slotAllocation: { M2_4: ['第三长槽降为 ×2', 'M2_4 与 PCI_E3 各占两条 Gen4 通道。'] },
  },
  'unify-x': { slotAllocation: { M2_5: ['PCI_E3 默认停用', '若在 BIOS 强制启用 PCI_E3，M2_5 将不可用。'] } },
  'edition-20': {
    usbFallback: '两口回落至 USB 2.0。',
    sharedLinks: [
      {
        slots: ['M.2_4', 'M.2_5'],
        caption: '两块盘共用上联',
        explanation: 'M.2_4 与 M.2_5 可同时使用，两盘经同一颗 ASM58012 共用 Gen4 ×4 上联。',
        page: 86,
      },
    ],
  },
  hero: { secondaryLaneCut: 'M.2_2' },
  apex: { secondaryLaneCut: 'M.2_4', uncertainWidthIfAlone: 'M.2_4' },
}
