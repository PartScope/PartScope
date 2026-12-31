# PartScope 实际操作

[English](commands.md) · **简体中文**

有可移动机架、换扇或冷排的工位按 [可调机架与装配推理](mounting.zh-CN.md) 取证、试装并留存反例。

在 PartScope 工程的 `apps/workshop` 执行 Node 26.15.1 命令。工程根以 package.json 中的 partscope-project 为准。确认 `tools/ps-stock.mjs` 存在。用 `node tools/ps-slots.mjs list` 查看工位，新工作区可用 `node tools/ps-slots.mjs add job.json` 新建。由工程根 `.env.local` 或进程环境的 `PARTSCOPE_LIBRARY` 定位工坊，`PS_MODELS` 定位已安装的版本库。请勿把测试写入生产库。

## 工位与版本

一件产品一个目录。先记录型号、资料来源、部件和装配基准。复用已有工位时先查看之前的证据和版本。以下命令使用示例工位，执行前替换成自己的路径。

首次迁移用 `node tools/ps-stock.mjs project 2`。已有 `products/02-godlike-max/input/baseline.json` 时直接用。每位只改自己目录及公共库的独立候选。用 `input/document.json` 读事实、配准和 BOM，`input/sources/` 看原件，`input/baseline.glb` 对应最近有效帧，`input/inventory.json` 仅供核对旧几何来源。先写 `plan.md`，逐行列出真实规格、来源和图中坐标、需做的结构、库件、核验方法及未决项。能见区域从实拍配准，未知内部只画可说明依据的工程推断。禁止按表格默认套用相数、引脚数、内存组织、灯珠、料号、孔数和丝印。蓝图中的示例型号与标称尺寸须让位给同版证据。未证实的 MUX 坐标只进逻辑层。

## 标准件与丝印

芯片对照文件为产品根目录 `packages.json`，所有图片为目录内相对路径。不同字版分别登记，parts 是实际 GLB owner。相同字版可复用。source.path 记录原图，crop 为原图像素，rect 为校正后裁区内的百分比。grade 用 verified、observed、inferred。relationship 选 same-device、same-package、comparison、unresolved。没有适用实拍时选 unresolved 并填写 note，不需要伪造文件。

```json
{
  "version": 1,
  "packages": [{
    "id": "dram",
    "label": "DRAM 封装",
    "parts": ["dram-1", "dram-2"],
    "grade": "inferred",
    "relationship": "comparison",
    "source": {"title": "样片来源", "url": "https://example.org", "path": "evidence/original.jpg", "crop": [0, 0, 800, 800]},
    "raw": "proof/crop.png",
    "restored": "proof/mould.png",
    "ink": "inks/sample.png",
    "proof": "proof/macro.jpg",
    "lines": [{"text":"样片已辨字样","family":"实际使用的字体","weight":"500","rect":[10, 10, 70, 15]}],
    "note": "样本与本品关系、对应批次和未确认字段"
  }]
}
```

样本和实装不同可附 installedNote、installedInk、installedLines。若需在 3D 中切换，在同一 owner 下将两张字膜放为独立网格。材质 extras.partscopeMarkId 等于清单 id，partscopeMark 分别填 installed、sample，样片用 BLEND、alpha 0，extras.partscopeOpacity 写选中时的实际值。默认影棚和图鉴始终用实装层，另一片只有显式开启后可见。检查默认隐藏层没有抢点击、投影或深度遮挡。

```powershell
node tools/ps-stock.mjs search sff-8639
node tools/ps-stock.mjs search USB --origin kicad --pins 9 --limit 5
node tools/ps-stock.mjs export local.standard-sff-8639@1.0.0 --out products/07-p5800x/stock/u2.glb
node tools/ps-stock.mjs preview local.standard-sff-8639@1.0.0 --out products/07-p5800x/stock/u2.jpg
```

新件按 `download CANDIDATE`、`create spec.json`（例如 `parts-spec/lga4710-2.json`）或 `import metadata.json model.glb` 生成候选，用 `preview draft-... --out ...jpg` 预览并核对原厂图及授权，再用 `add draft-... --review "核对依据和局限"`。传相同的 `--session 槽号` 隔离候选。旧件错误可出新版本，保留原键和授权信息。严禁把标准件预览当作实物证据。

`node tools/ps-ink.mjs spec.json --out ink.png`。spec 相对自身文件夹引用 `{"source":"input/sources/s-....jpg","crop":[x,y,w,h],"span":2048,"lines":[{"label":"已读字样","rect":[5,10,90,20],"ink":"#bab8ac","family":"engraved","weight":"500"}]}`，crop 为源图像素，rect 为裁切内的百分比。只写可见字符，使用高清透明字层，哑光、法线与镜面在封装上另做。多面丝印逐面核对。复杂商标提取透明层再放置，勿烘焙照片高光。

## 组装接口

在自己目录新建 `build.mjs`。可直接用 `@gltf-transform/core` 或以下公共接口。复用基准时先找出灰模、估算轮廓和错误的老字层，逐件替换。每项判断以真实网格为准。

```js
import * as T from 'three'
import {openProduct} from '../../tools/ps-kit.mjs'
const p=await openProduct(import.meta.url) // 可加第二参数 {empty:true} 清空基准几何
// p.doc、p.scene 是 glTF Transform 对象。p.base 是 input/baseline.json。
// p.parts 是 Map<id,metadata>，p.node(id) 查拥有者，p.remove(id) 移除旧件与子网格。
// p.part({id,name,kind,grade,detail,explode:[0,0,0],side:'front'}) 创建或更新分件，返回 glTF Node。
// p.xyz(x,y,z) 把左上角为原点的 BOM 毫米位置变为中心为原点、Y 向上的世界毫米。
// const mat=await p.material('epoxy',{color:'#353537',metalness:.01,roughness:.58,texture:'polymer',grain:.22})
// p.mesh('owner-id',threeBufferGeometry,mat) 顶点按世界毫米，BoxGeometry 等先变换再传入。
// await p.stock('owner-id','stock/u2.glb',worldCenterMM,[rx,ry,rz]) XYZ 旋转为角度，文件来自 ps-stock export。
// await p.decal('owner-id','ink.png',worldCenterMM,[width,height],[rx,ry,rz],{roughness:.52,emission:0})
// 材质支持 texture: 'brushed'|'polymer'|'matte'，grain、coat、coatRough、ior、transmission、anisotropy、emission、light、zone。
await p.finish({
 scopeNote:'详述实拍版本、推断范围、未取得内容',
 checks:[{label:'检查项名',ids:['实际分件ID'],note:'检验依据及实测结果'}],
 views:{port:'left',hide:['拆掉的壳体ID'],focus:['用于特写的ID'],macro:'hero',
   references:[{path:'input/sources/s-....jpg',view:'top',label:'实拍正面',crop:[0,0,800,900]}]},
 // 有发光组件时给出 emitting:true。有板载 IO 时在本目录另交 board.json。
})
```

`p.finish` 输出同目录的 `product.glb`、`product.json`。手写导出须有同样元数据，含 id、name、category、sku、dimensions {width,height,depth}、model、scopeNote、components、checks、views。components[].center 采用 BOM 左上角系，size 为三轴包围盒尺寸，单位 mm。explode 向量用 GLB 轴向，单位 mm。分件必须包含 id、label、kind、grade、detail，推断项逐件写依据。只在确有光源的型号开启 emitting。

## 机箱和装机台

按 [机箱标准](chassis.zh-CN.md) 同步输出产品文件和 `chassis.json`。下面是首件示例。新工位换成当前产品目录及从装机台导出的清单。未给清单时，已登记的机箱载入示例方案，其他机箱只检查已有锚点和支架。

```powershell
$product = 'products/13-formd-t1-reference/product.json'
node tools/ps-rig.mjs $product --out ../qa/chassis/fit.json
node tools/ps-rig.mjs $product --config ../qa/chassis/build.json --out ../qa/chassis/fit-custom.json
```

逐项查看 `layout`、`unplaced`、`outside`、`board.frameContacts`、`board.trayClearances` 和 `board.envelopes`。试装页为 `#live/<id>/trial`，先检查各面和零件，再进入“整机试装”。试装不会写入本机装机清单。跨版检查失效时重新运行同版配合检查，不沿用旧的最近点。发布后在 `#<id>` 和 `#build/case/<id>` 核对部署。用“装机”加入当前清单，用“试装一套整机”单独打开示例。

## 看图与交付

```powershell
node products/02-godlike-max/build.mjs
node tools/ps-publish.mjs products/02-godlike-max/product.json --preview --label "整板初装 · 仍在复核"
node tools/ps-render.mjs products/02-godlike-max/product.json
node tools/ps-publish.mjs products/02-godlike-max/product.json --check
node tools/ps-publish.mjs products/02-godlike-max/product.json --stage
```

六机位包括 top、bottom、port、hero、inside、macro。port 和 macro 可用 top、bottom、left、side、north、front、hero、inboard、low、rim、rear 或三维方向数组。hide 指要在内部视角拆下的分件，focus 必须准确指向微距对象。原图路径相对 product.json。单机位排错用 `--view macro`，完整复核看 `proof/sheet.jpg`、`proof/compare.jpg`。不在聊天内堆放原始 PNG。每轮用 `review.md` 记录检查到的误差、修改和遗留。最多两轮完整视觉打样，禁止无尽修补。重做前保留第一轮拼图。仍有硬伤只交可操作的预览，列出具体缺口，不能宣称通过。

试装后复核同型号证据、安装关系与交互。`--apply` 只针对自己的本机工坊。向公共目录发布需走模型仓库的 Pull Request。

发布时把已核实的装机接口及安装关系放到产品目录的 `rig.json`。缺失的装配依据注明不可用，禁止凭同系列外推。让 `ps-publish` 生成带版本的独立交付包，新增型号不改前端目录、图鉴列表或迁移清单。修订可指定 `--version 1.0.1`，用未占用版本。回读已装包的 manifest、图鉴、分件、来源、实物尺寸、装机台及私有资源隔离。原有授权前提、证据等级和四步工序保持不变。

## 实时预览与运动复核

主板的产品目录使用 `contacts.json` 登记触针。例 `{"arrays":[{"owner":"insert","material":"contact","count":1718,"faces":8,"endFaces":8,"covers":["cap","cap-label"]}]}`。按实际针数、GLB 里的镀金接触峰材质、每枚峰面三角数及结尾非阵列三角数填写，不得拿脚底材质替代针尖。分件须保证相同针形的面连续排列。每次 `ps-publish --check`、`--preview` 和 `--stage` 将在 `inspection.json` 写入 `contacts`，核查闭盖、取盖、半爆炸、全爆炸和网页总览偏移。错位点给出毫米位置及最近遮挡分件，警告须在评审说明中逐项说明。网页实测「闭盖」「拆盖」「针床」及整板「爆炸视图」。禁止将压框、绝缘底或遮挡穿模的实体列入保护盖清单。

环氧塑封材质使用 glTF material.extras 的 `partscopeSurface: "mould"` 与 `partscopeStockMM: [宽, 高]`，按真实毫米尺寸调节颗粒微纹。不要在大小相差显著的封装上共用带有单一尺寸的材质。

在有首个可装配 GLB 和对应的分件清单后立即用 `--preview` 送帧，回读帧号并在工位留言。此时保持制作状态。结构明显更新时再送一帧，最终复核完毕使用 `--stage`。两种命令都会给出实时网址。核查队列、预览和产品文件三处的 ID、分件数量以及当前帧。不能只看影棚截图。

工程图坐标以左上为原点，X 向右，Y 向下。GLB 世界轴 Y 向上。新件的 `explode` 一律给毫米世界位移，`explodeSpace` 用 `world`。只有整份清单采用旧图纸位移才填 `drawing`。导入老基线时 ps-kit 会将其位移转为世界轴。注意子件位移会叠加父件位移，同组跟随时子件填零。工位提供 `views.hide` 的完整拆卸清单，翻到裸板后逐项复查遮挡。电源风扇、内存顶盖、外露的接口与散热器从侧面最容易看到轴向错误。

可在 `p.finish` 给出 `clearances:[{low:'pcb',high:'guide',axis:'Y',min:0,open:20}]`。这是一例沿 Y 正方向分离的结构，数字由当前装配选取。检查器沿指定世界轴测 GLB 上界到另一件下界的空隙，报告装配、四分之一、半程、四分之三、完全分离五个位置。若两件确实套合，应用射线和截面测内壁，不可把包围盒重叠判定为实体干涉。保留量测结果并在浏览器检验单件「分离」及整机「爆炸视图」。

可在 `optics.json` 附显微图和分区。用 `engine/production/contract.mjs` 的 microType 填 `microscopy`，用 `sources` 给出 id、title、url、width、height 和相对产品目录的 image。分区多边形按 crop 内 0 到 1 坐标标记。明确同片、同型号、同芯片或对照关系。缺少可再分发原图时只保留资料链接或使用自行绘制且明确标注的功能示意。

## 实拍入库与交互试装

- 保留已配准的旧工单。全新脚本工位用产品目录下的 `sources.json` 登记每张原片，数组中每项记录 `file`、`url`、`label`、`view`、`owner`、`role`、`note`，必要时附 `batch` 和 `terms`。文件须在本工位目录内。用原始出处 URL，区分同型号、同芯片和异机参照。在 `apps/workshop` 运行 `node tools/ps-sources.mjs 9 10` 预查，核对后附 `--save` 写入，回读 `source-index.json` 和实际工坊证据库。已有独立装配、BOM 或审签的修订保留工位本地原件与引用，不改写其上游输入。没有分发许可的原片只在本机使用。
- 送帧会同步保存该帧的交互试装。由 `http://127.0.0.1:5193/#workshop/crew` 进入工位，点「查看模型」及「交互试装」。直达地址为 `#live/<产品ID>/trial`，默认取最新帧。用 `#live/<产品ID>/part/<分件ID>?view=explode` 核对选中状态的展开。先看实物、再看同机位分件、试装交互和全局爆炸，检查拆卸偏移、材质辨识、端子贯通、单件特写与返回。保留浏览器实测截图。只有模型未变、交互资料更新时可运行 `node tools/ps/trial.mjs 6` 刷新试装配置，支持空格分隔的多个槽号。几何改变要重新送帧。
- 允许仅调整镜头、运动或交互时复用原几何。按当前帧序号或明确选择的历史帧复核，禁止从几何相同的多帧中取第一帧。旧版未具备的资料不能混入新版。执行 `node tools/ps-slots.mjs batch check --limit 2` 可对固定工位本地成品复检，不会发布。并行度根据本机内存和任务数量设定。
- 查看 `inspection.json` 中的逐针首命中结果。合盖时防尘盖可以遮挡。取盖后让压框留在原位检查，尤其要用上压框与针床高度不同的展开状态复查。若缺针，先看遮挡分件，再查压框中央开窗与侧窗相交、共边引起的跨孔三角面及定位误差。保留原孔和压片，修改真实开窗几何，不能整件隐藏或上移针床。验收说明射线方向和各状态可见数。

## 缩略图、显微图、装机和全流程回归

在 `apps/workshop` 执行下列命令。日常上架沿用 `tools/ps-publish.mjs`，其中已包含封面与装机衍生文件处理。单独修复显微图时先预演，确认目标版本与绑定关系后再加 `--apply`。把芯片标识与产品目录相对图片路径写进 `optics-media.json`，例如 `{"chip-id":{"file":"evidence/sample.jpg"}}`。项目原创示意才标 `authored:true`。

```powershell
node tools/ps-slots.mjs list
node tools/ps-slots.mjs batch check --limit 2
node tools/ps-optics.mjs --slots 7
node tools/ps-publish.mjs products/02-godlike-max/product.json --check
```

在工程根执行下列只读验证。封面由交付包生成器统一渲染，修复后用新版本发布。单品验收仍须逐视图检查实物、爆炸和分区。

```powershell
$env:PS_URL='http://127.0.0.1:5230/'
npm run model -- verify
npm run test:viewer
npm run test:gallery
node apps/web/test/slimsas-live.mjs
node apps/web/test/builder-live.mjs
npm run test:pack
```

- 交付独立 PWA 时在工程根运行 `npm run build:public`。再设 `$env:PS_ALL="1"` 并运行 `npm run test:public`。检验静态站在子路径断网重载、显微与丝印、模型切换及装机台。检查仅本机模型与 `private/` 未随公开包导出。
- 检查正式站与工坊试装页所指向的产品、帧号和资料库。
- 装机模式使用单独的轻量模型。压缩文件只服务整机预览，原始 GLB 仍供图鉴特写、证据与验收。浏览器应能在原站点安全策略下解码。无模型的规格参考应显示为轮廓，安装关系未核实时明确提示。
- 核对配置冲突、恢复、分享和清单导出。更换主板后重新计算插座、BIOS、内存、盘位、带宽共享及安装基准。实物尺寸、扣具、供电线、固件和散热尚未确认的事项保留提示。
