# 创建独立的模型包

[English](model-packages.md) · **简体中文**

一个型号对应一个稳定的 ID。版本使用三段数字。安装器按型号和版本存放资源。用户获得的 `.psmodel` 是 ZIP 文件，根部直接放 `manifest.json`。不允许外层目录、脚本、动态插件代码、路径跳转或 GLB 的外部缓冲区。

## 真实目录例子

```text
rocket-2230/
  manifest.json
  product.json
  geometry/model.glb
  assembly.json
  cover.webp
  sources.json
  viewer.json
  media/
  printing/
```

根清单遵循 [manifest.schema.json](manifest.schema.json)。其中 `entries` 列出入口，`files` 记录每个资源的路径与字节数。其他 JSON 内引用资源时使用 `pkg:/media/1.webp`。运行时映射为当前型号和版本下的地址，禁止跨包引用磁盘文件。资料出典用 HTTP 或 HTTPS 链接。公共字段不能引用 `private/`。相同的公共器件可在构建期复用，交付包内必须带齐实际运行时所需文件。

| 入口 | 内容 |
| --- | --- |
| catalog | 型号、厂商、标签、规格、分区、资料入口。需要新品牌时可直接携带 brandMark 图片 |
| geometry | 自包含的 GLB 或受支持的声明式参数 |
| cover | 图鉴封面。建议透明背景、统一影棚和投影比例 |
| sources | 来源链接数组 links、版本、批次、证据等级和保留意见 |
| assembly | 装机台参数 info、可选方案 example。未取得依据时使用 `{"info":{"unavailable":true}}` |
| viewer | 工坊或装配检查模型的分件定义、镜头和附加资料 |
| fit | 可选的轻量装机 GLB，通常为 gzip 压缩。需要与主模型共用安装基准 |
| study | 可选的显微资料。原片许可有限时留在本机 |

## 实装配准

CPU 散热器属于 `cooler`。按[散热器工位蓝图](partscope-modeling/references/cooler.zh-CN.md)登记接触面、定向安装件和可旋转组件。模型内的 `rig.example` 可携带完整装机演示。工位发布时用真实模型复核各方向，把 `coolerSurvey` 写入清单数据。主板和机箱必须指向相应版本，CPU 必须匹配冷板安装平面，内存和风扇另行核对。更换主板或机箱后可用 `ps-mating.mjs` 在发布前比对。详见[实装与影棚](assembly-studio.zh-CN.md)。

## 新项目的入口

普通 GLB 选择 `glb`。根据清单的品类顺序，主板、CPU、显卡、内存、SSD、风扇、电源、机箱、CPU 散热器、光驱扩展和扩展卡的 type 为 0 到 10。模型文件使用 glTF 的米制坐标，目录和装机参数使用毫米。普通交付的每个命名节点和 `components` 中的 id 一一对应，`parts` 顺序与分件相同。元数据示意如下。

```json
{
  "id": "example-cpu",
  "type": 1,
  "name": "Example CPU",
  "brand": "Example",
  "tags": ["AM5"],
  "parts": [["盖板", "金属顶盖", "按实测尺寸记录"]],
  "specs": [["平台", [["插座", "AM5"]]]],
  "data": {
    "id": "example-cpu",
    "dimensions": {"width": 40, "height": 40, "depth": 3},
    "components": [{"id": "lid", "center": [20,20,1.5], "size": [40,40,3], "explode": [0,0,8]}]
  }
}
```

联名产品在 `brand` 中保留主品牌，在图鉴资料中按展示顺序列出合作方，例如 `{"brand":"Seasonic","coBrands":["Noctua"]}`。只填写有资料确认的联名关系。图鉴会依次读取[品牌标识](../apps/web/brand-sources.md)，缺图的品牌单独显示名称。

可选 `brandMark` 例如 `{"src":"pkg:/vendor.webp","width":82,"cn":"厂商名称"}`。封面与标识必须在本包中。复杂的后置接口、走线和插槽联动需要 `profile` 或工坊场景说明。缺少这些资料时，通用查看器仅按分件与镜头显示。不会根据品类虚构通道。

`workbench` 用于正式工位生成的几何和场景。`assembly` 用于已保留检查记录的装配包。`recipe` 仅接受内置的 CPU、显卡、风扇参数和本包内的公共件数据。主板、内存或 SSD 不使用旧式程序化替代件。增加新渲染算法需要随软件发布，数据包不能注入 JS。

## 从已有包制作一个新版本

```powershell
npm run model -- export rocket-2230 --out sample.psmodel
npm run model -- unpack sample.psmodel --out sample-work
npm run model -- seal sample-work --version 1.1.0
npm run model -- check sample-work
npm run model -- pack sample-work --out sample-1.1.0.psmodel
npm run model -- install sample-1.1.0.psmodel --stage
```

以上是独立演练示例。编辑实际内容应在 unpack 和 seal 之间进行。在演练目录中使用 `--root`，避免占用正式版本号。普通 GLB 的最小可运行构建器见 `tests/fixture.ts` 的 sample 函数，运行 `npm run test:pack` 可从零验证。资料、外观、尺寸、针脚、安装关系等真实性仍由交付复核负责。

## 连接工位

使用随附的 [partscope-modeling 技能](partscope-modeling/SKILL.zh-CN.md)。进入 `apps/workshop` 后查看 `node tools/ps-slots.mjs list`，读取用户反馈，完成取证、配准、装配和复核。依据同版来源制作 `product.json`、`product.glb` 与 `rig.json`。按型号加入 `board.json`、`chassis.json`、`contacts.json`、`optics.json`、`vendor.webp` 等资料。

| 命令 | 结果 |
| --- | --- |
| `node tools/ps-publish.mjs 产品目录/product.json --check` | 在本机检查，不切换正式版本 |
| `--preview` | 更新进行中的实时预览 |
| `--stage` | 将候选送到复核 |
| `--apply --version 1.1.0` | 复核及授权后生成不可覆盖的新版并切换目录 |

公开快照需另外执行 `npm run build:public`。不要将内部任务目录复制进静态站。只改资料、镜头、标注等内容时也应生成新版本，保留前一版可回退。

工位处理器的 `rig.info` 通过 `contactZ` 和 `ihsZ` 记录接触平面和顶盖平面。两项均使用 GLB 本地 Z 坐标，单位为毫米。用[处理器复核方法](processors.zh-CN.md)验证落座、可见范围和版本切换。
