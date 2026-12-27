# 处理器交付与复核

[English](processors.md) · **简体中文**

## 在图鉴里检查

使用「背面」看触盘与防呆方向。「内部结构」打开热盖，选择底部的芯粒名称查看特写。上层芯片会遮住实际埋在下方的硅片，点选下置缓存可打开对应的剖面。用「芯粒总览」回到开盖视角。「爆炸视图」提供 0–100% 的分离调节，支持鼠标、方向键和加减按钮。

| 型号 | 包编号及版本 | 可选分件 | 模型触盘 | 芯粒入口 | 图层 | 可点分区 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [Ryzen 7 9800X3D](https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-7-9800x3d.html) | `cpu` 2.0.0 | 19 | 1,718 | 3 | 4 | 74 |
| [EPYC 9996](https://www.amd.com/en/products/processors/server/epyc/9006-series/amd-epyc-9996.html) | `epyc-9996` 1.0.0 | 30 | 7,536 | 10 | 30 | 268 |
| [Xeon 698X](https://www.intel.com/content/www/us/en/products/sku/243857/intel-xeon-698x-processor-336m-cache-2-00-ghz/specifications.html) | `xeon-698x` 1.0.0 | 30 | 4,710 | 4 | 12 | 82 |

图层和分区按每个实体的入口计数。同类芯粒可以共用一张底图，区域说明随所选芯粒切换。封装内的隐藏厚度、黏合面与互连均有工程估算。模型用于交互浏览、几何配准和空间检查，不能据此推定针号、电气定义、生产公差或固件支持。

### 9800X3D

按 [Coolaler 实物](https://www.coolaler.com/forums/threads/amd-ryzen-7-9800x3d-2nd-gen-3d-v-cache-jia-shen-kan-you-xi-xin-ba-zhu-lian-shou-asus-x870e-hero-gskill-ddr5-8000li-ke-core-ultra-9-285k.387169/) 的热盖批次重绘激光标记，使用 [Thermal Grizzly 去盖样品](https://www.thermal-grizzly.com/en/amd-tg-delidded-cpu/s-tg-del-cpu-001) 核对芯粒与六组贴装。计 152 个装件、22 个空位。正面 Pin 1 在左上，背面在右上。CCD 下方保留 64 MB 缓存。显微图来自 FritzchensFritz 公开的同代 9600X 样片，缓存和热流为剖面示意。

在 MEG X870E UNIFY-X MAX、ROG CROSSHAIR X870E EDITION 20 和 MEG X870E GODLIKE MAX 中，三块主板各有 1,718 个独立针尖命中对应触盘，针尖中心到触盘中心的最大投影偏移为 0.08488 mm。

### EPYC 9996

依据 [9996 热盖照片](https://www.storagereview.com/review/amd-epyc-venice-sp7-review)、[AMD 架构资料](https://docs.amd.com/api/khub/documents/erxSLln6OQx26yZNNjGVzw/content#page=6) 和 [Venice 展品](https://www.servethehome.com/amd-takes-the-lid-off-of-next-gen-epyc-9006-venice-as-zen-6-comes-to-servers/) 建立八枚计算芯粒与两枚 I/O 芯粒。背面使用同平台 [9686F 样片](https://www.servethehome.com/amd-epyc-9006-results-are-here-and-amd-delivers-a-knockout-part-deux/4/)、[SP7 主板资料](https://download.gigabyte.com/FileList/DataSheet/GIGABYTE%20MD25-CG0%20%28Rev.%201.x%29_datasheet.pdf?v=8fee9bc40b66da516c18f00bd5a4d7bd) 及展示样本对照，保留 304 个空位。没有取得目标型号背照或去盖实拍。各芯粒使用架构示意。当前没有 SP7 主板模型，已核对触盘数量，未做针尖配对。装机台会阻止装入 SP3。

### Xeon 698X

[Intel 订货资料](https://www.intel.com/content/www/us/en/products/sku/243857/intel-xeon-698x-processor-336m-cache-2-00-ghz/ordering.html) 用于核对 SRWQ6 和 E2A。外形和字位参考同封装的 6767P、6776P 与[同系列 658X](https://www.storagereview.com/review/intel-xeon-658x-review-24-cores-into-intels-new-workstation-platform)，保留真实料号，省略无法证实的批次和个体码。两枚计算芯粒、两枚 I/O 芯粒和分区图按 [Intel 工作站资料](https://cdrdv2-public.intel.com/873642/Intel%20Xeon%20600%20Processors%20for%20Workstation_GNR-W_PressPresentation_Rev1.pdf) 与 [XCC 架构](https://cdrdv2-public.intel.com/852810/HPC-and-AI-Workloads-with-Intel-Xeon-6-Processors.pdf#page=6) 表达。没有取得该型号清晰双面和去盖实拍。

X14SRA-T 1.0.1 修正试装用网格。未安装 CPU 时保留保护盖和警告贴纸，装入后两者同时退场。4,710 个针尖各命中独立触盘，最大中心投影偏移为 0.18479 mm。[主板手册](https://www.supermicro.com/en/support/manuals/product/motherboard/x14sra-t-f/Content/introduction/quick-reference/motherboard-features-x14sra-t-f.htm)给出插座及系列范围，装机台仍提示核实具体 CPU 支持清单和最低 BIOS。

## 工位执行方法

在 `apps/workshop` 下操作。先检索可复用的 CPU 触盘组件。AM5、SP7、E2A 的标准件分别为 `local.am5-1718-cpu-lands`、`local.sp7-7536-cpu-lands`、`local.e2a-4710-cpu-lands`。标准件制作输入留在原工坊，公开模型包包含运行所需的几何。新工坊如没有相应库存，应按同版实拍和机械图核对后入库。

- `rig.json` 的 `info.contactZ` 和 `info.ihsZ` 使用相同原点和毫米数值，分别取镀金工作面与热盖工作面。勿用凸出的电容或文字层代替接触面。
- 用 `kind: "die"` 对应独立实体、分解运动和阅读入口。`views.focus` 记录需要重点展示的分件，开盖视角会补齐未遮挡的芯粒标注。可通过 `views.anchors` 按分件编号填写位于该件包围盒内的三维标注点，坐标与 `components[].center` 同系。超界点回退到该件表面。
- 对已有审签或独立装配历史的旧工单，`node tools/ps-sources.mjs 14 --supplement` 可在当前修订下附加本机只读对照图。保留旧 BOM、配准和审签，工单或版本不匹配时隔离图片。原片不随公开站发布。
- 在完整库运行以下只读检查，从交付网格取工作面三角形和插座针尖，按装机台的坐标系核对。无配套主板时返回空板列表。也可以把首个参数换成工位的 `product.json`。仅当装机用网格合批误并保护盖时，使用 `node tools/ps-fit-covers.mjs 主板编号 --apply` 发布已复核的修订。

```powershell
node tools/ps-contacts.mjs cpu lands 1718
node tools/ps-contacts.mjs epyc-9996 lands 7536
node tools/ps-contacts.mjs xeon-698x lands 4710
node tools/ps-fit-covers.mjs --all --check
```

回到工程根目录，启动本机服务后在另一个终端运行。浏览器按当前版本检查焦点、图层和选区，`PS_ALL` 开启逐区点击，`PS_SHOTS` 保存各视图。

```powershell
$env:PS_URL='http://127.0.0.1:5230/'
$env:PS_ALL='1'
$env:PS_SHOTS='1'
npm run test:cpu
```
