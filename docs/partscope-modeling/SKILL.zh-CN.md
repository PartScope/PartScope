---
name: partscope-modeling
description: Create, update and validate an interactive PartScope hardware model, including source evidence, precise geometry, assembly registration, and a public model pull request. Use for hardware modeling, model corrections and fit checks.
---

# PartScope 硬件建模

建模前和发布前必读[分品类视觉验收表](references/visual-review.zh-CN.md)。执行通用、品类、随附模块和用户反馈的回归检查。全景拼图只供初筛。新模型和老模型返修均须按最终导出填写 proof/visual.json，逐项提供同角度参考、局部图和独立复核结论。

[English](SKILL.md) · **简体中文**

## 开工前先查成品库，再查标准件库

1. 拆出随附风扇、冷排、转接板、支架和可拔附件的准确型号及别名。进入 `apps/workshop` 运行 `node tools/ps-products.mjs --category fan` 浏览同类，再执行 `node tools/ps-products.mjs Mighty40 --hash` 这类针对型号的查询。可用 `--library` 指向已安装库，用 `--repo` 指向模型仓库的 `models` 目录。检索未命中时，缩短关键词、检查地区别名及进行中的工位，随后运行 `node tools/ps-stock.mjs search 关键词` 查接口与封装。
2. 在 `plan.md` 写清查询、候选、是否复用及理由。先核实同款版次、几何、材料、安装孔距、配线和许可。优先读取启用版本的原始 GLB 和同版 assembly、viewer，使用稳定 ID 与版本锁定，记录解压后 GLB 的 SHA-256。仓库、安装包与工位草稿的版本可能不同，不能混用不同修订的旋转轴、坐标与几何。未发布工位要先与负责人对齐，避免重复制作。
3. 同一部件多次安装时复用一份几何，分别设置实例、分件前缀、变换、转子中心和线根。保留可换装、慢转方向和出线数据。只补建真实差异，记录借件边界、来源、署名和拆换后的净空。若同尺寸不同版或权利不明，不直接套用。交付复核时对照原件与安装件的孔心、轴向、旋向和线束，确认不重复显示。例如 HAF II 500 先查两把前置 Mighty40 F220 和一把后置 V180。

I/O 面板必须同时核对侧视与俯视。从尺寸图或正投影测倾角，注明图测误差。开口、端子、按键、PCB 和线束出口共用安装平面，逐口沿真实插入轴验通。

AM5 必须检查装入 CPU 并锁紧后的横截面。两侧压舌要搭在铜盖下沉台阶上，针脚保持接触，散热器底面不得碰压框。以处理器触点面为 Z 零点，在 |X| = 17.75 mm 处记录测得的 `info.ihsShoulder = { z, slope }`，斜率是 dZ/d|X|。已自带压舌的主板标记 `info.rules.frame.integralTabs = true`，避免重复生成。原模和装机轻量版都要复测。

## 确认对象和资料

先固定 SKU、修订、配色、选装附件和比例。记录厂商手册页码、同版实拍角度、装机视频时间点与支持的结论。安装方式不明时交叉检查拆装视频与手册。每个关键尺寸注明实测、官方、观察或推断。资料互相矛盾时保留差异。无法确定的孔位、针脚、芯片与布线不能标为实测。

用 [工坊命令](references/commands.zh-CN.md) 创建独立工位，或从 [模型库](https://github.com/PartScope/PartScope-Models) 解包已有型号。不要覆盖已发布的版本。保留可复现的参数与构建步骤，未经授权的原始照片、视频、图标、PCB 工程与序列号留在本机。以下资料中的工位号、路径和示例尺寸仅供演练。

## 按品类查阅

先读 [通用材质与交互](references/materials-and-ux.zh-CN.md)，再读相应指南。

| 部件 | 建模重点 |
| --- | --- |
| [主板](references/board.zh-CN.md) · [处理器](references/cpu.zh-CN.md) · [内存](references/ram.zh-CN.md) | 板边与孔位、后 I/O、插座、键位、触点、安装净空 |
| [显卡](references/gpu.zh-CN.md) · [扩展卡](references/expansion.zh-CN.md) | PCB、金手指中心、后挡片、散热结构、供电与风扇 |
| [固态硬盘](references/ssd.zh-CN.md) · [光驱扩展](references/expansion.zh-CN.md) | 规格、定位孔、托盘、背板、锁止与插入路径 |
| [机箱](references/chassis.zh-CN.md) · [电源](references/psu.zh-CN.md) | 安装基准、可动框架、面板、穿线孔、固定点与插头 |
| [风扇](references/fan.zh-CN.md) · [CPU 散热器](references/cooler.zh-CN.md) | 独立转子、风向、安装面、替换风扇、冷排与水管 |

## 构建和核对

1. 统一用毫米。用孔阵、插槽、PCB 平面和安装面建立局部坐标系。核对真实标准件的针距、止口、键位和进出方向。先验证装配，再加细节。
2. 所有影响轮廓、拆解或碰撞的结构建实体。平面与倒角、孔壁与端面按法线断开。检查绕序、负缩放、重面和零面积面。金属字标优先用有权使用的矢量轮廓，处理内孔与小倒角。用掠射光特写和旋转视频检查涂层、风叶、PCB 与平面高光。
3. 复用标准件、材质、配色、装配和动作接口。独立组织交换风扇、转子、卡扣和支架。配色变体共享装配点。校验原模和轻量版的基准、开孔、实体尺寸与可见部件。
4. 涉及机箱、机架、风扇或水冷时按[装配推理](references/mounting.zh-CN.md)和[建议走线](references/wiring.zh-CN.md)交付结构数据。记录可动范围和禁止穿越的实体，给出走线通道与参考证据。让求解器处理不同配置。用不同板型、显卡厚度、冷排和电源位置验证，保留至少一个冲突反例。
5. 在图鉴中核对六面、特写、标注、爆炸、背面、配色和可选部件。在装机台回读同版本，验证安装和拆除、占位、转子、管线与分享后恢复。无法试装时标明缺失数据。
6. 参考[模型包说明](../model-packages.zh-CN.md)和[贡献流程](https://github.com/PartScope/PartScope-Models/blob/main/CONTRIBUTING.md)。提交可编辑模型、来源链接、授权、变更记录与验证结果。仅在本机保存未获授权的参考材料。GitHub PR 由维护者审核后合并。
