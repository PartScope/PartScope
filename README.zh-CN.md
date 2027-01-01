<a href="https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/cover-mobile.zh-CN.jpg">
    <img src="docs/media/cover.zh-CN.jpg" width="100%" alt="PartScope · 装得下吗？打开安装了 G360 的 MasterFrame 400">
  </picture>
</a>

<p align="center">
  <a href="https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold"><strong>试装这台电脑</strong></a>  ·  <a href="https://partscope.madtom.us/?lang=zh-CN">硬件图鉴</a>  ·  <a href="https://github.com/PartScope/PartScope/releases/latest">下载</a>  ·  <a href="https://partscope-models.madtom.us/zh.html?lang=zh-CN">模型库</a>  ·  <a href="README.md">English</a>
</p>

**PartScope** 是开源的三维硬件图鉴和装机台。选一件硬件，拆开看内部结构，再放进整机检查空间和安装冲突。浏览器打开就能用，无需注册。

## 电源往上挪 40 mm，冷排还装得下吗？

[打开这套装机方案](https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold)，试试在 MasterFrame 400 里给显卡多留一点空间。

1. 选择**机箱**，点**开侧板**。在**电源挂位**里找到「低位／竖条外侧」，看看 G360 的冷排和两根水管在哪里。
2. 换到「高位／竖条外侧」。电源上移 40 mm，装机台会在**装机检查**中报告冷排与电源干涉。预览会撤下整套水冷，清单里仍保留 G360。
3. 切回低位，确认水冷重新出现。点**分享**，就能把这份配置发给别人。

<a href="https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/mounts-mobile.zh-CN.jpg">
    <img src="docs/media/mounts.zh-CN.jpg" width="100%" alt="同一机位下的两种挂位。低位可装入 G360，电源升高 40 mm 后与冷排冲突，预览撤下水冷。">
  </picture>
</a>

<details>
<summary>在哪里切换电源挂位？</summary>

在装机清单里选中机箱，右侧会列出这个型号支持的安装方式。对比图使用的是同一副竖条外侧的两个高度。

<a href="https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/builder-mobile.zh-CN.jpg">
    <img src="docs/media/builder.zh-CN.jpg" width="100%" alt="电源装在 MasterFrame 400 的低位，右侧为装机台的电源挂位选项">
  </picture>
</a>

</details>

检查结果取决于具体型号和修订版。下单前请核对待确认项，尤其是水管弯折、插头和走线空间。

## 拆开看，也能拍下来

[单独打开 G360](https://partscope.madtom.us/?lang=zh-CN#g360-atmos-ii-pro-gold)，切到**爆炸视图**，顺着螺钉看护网、风扇和冷排怎样叠放。**数据来源**里可以查到建模依据。

回到 **3D 视图**，点显示焦距的按钮打开**相机与影棚**。试着把灯光方位调到 −33°，观察金属扇叶上的反光，再调整景深和曝光。桌面端可直接导出 PNG。

<a href="https://partscope.madtom.us/?lang=zh-CN#g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/atlas-mobile.zh-CN.jpg">
    <img src="docs/media/atlas.zh-CN.jpg" width="100%" alt="G360 冷头和三把金色风扇，旁边是相机与影棚中的灯光、对焦和曝光设置">
  </picture>
</a>

## 在本机运行

- **只使用图鉴和装机台**　下载 [PartScope-Web.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Web.zip)，对照[发布页](https://github.com/PartScope/PartScope/releases/latest)的 `SHA256SUMS` 校验后解压。安装 Node.js 26.15.1，运行 `node serve.mjs`，或在 Windows 双击 `start.cmd`。打开 [127.0.0.1:5231](http://127.0.0.1:5231/)。
- **准备离线使用**　首次联网时打开需要的型号，或在**微应用**里选择**下载完整图鉴**。断网前先测试离线刷新。浏览器可能会清理缓存。

### 从源码启动

克隆本仓库或解压 [PartScope-Source.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Source.zip)。使用[项目指定的 Node.js 版本](.node-version)和 npm 11，在仓库根目录执行

```sh
npm ci
npm run build:cloud
npm run serve:static
```

打开[本机图鉴](http://127.0.0.1:5231/)。首次访问会读取[公开目录](https://partscope-models.madtom.us/catalog.json)，按需加载几何。静态托管可发布压缩包的 `site/` 目录或源码构建的 `apps/web/dist-public/`。参见[部署与离线使用](docs/public-site.zh-CN.md)。

<details>
<summary>导入模型包或使用本机建模工坊</summary>

完成 `npm ci` 后，在仓库根目录另开终端，构建并启动本机应用和 API。

```sh
npm run build:all
npm start
```

本机模型库初始为空。请在[模型包管理](http://127.0.0.1:5230/#packages)导入[单个模型包](https://github.com/PartScope/PartScope-Models/releases/latest)，或[接入在线模型库](docs/public-site.zh-CN.md#本机工坊)。在[建模工坊](http://127.0.0.1:5230/#workshop)创建工单。请让工坊仅监听回环地址。开发时可用 `npm run dev`。

</details>

## 参与开发

[![持续集成](https://github.com/PartScope/PartScope/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/PartScope/PartScope/actions/workflows/ci.yml) · [贡献指南](CONTRIBUTING.zh-CN.md) · [工程规范](docs/engineering.zh-CN.md) · [开发技能](.agents/skills/partscope-development/SKILL.md) · [讨论区](https://github.com/PartScope/PartScope/discussions)

- **复现装机问题**　[装配检查](docs/assembly-studio.zh-CN.md) · [走线依据](docs/partscope-modeling/references/wiring.zh-CN.md) · [提交程序问题](https://github.com/PartScope/PartScope/issues/new?template=bug.yml)
- **制作或修改硬件**　[模型仓库](https://github.com/PartScope/PartScope-Models) · [建模工作流](docs/partscope-modeling/SKILL.zh-CN.md) · [包格式](docs/model-packages.zh-CN.md) · [安装与回退](docs/install-models.zh-CN.md)
- **补充图鉴**　[申请单件或整机](https://github.com/PartScope/PartScope-Models/issues/new?template=request.yml) · [反馈模型问题](https://github.com/PartScope/PartScope-Models/issues/new?template=model-fix.yml)

程序采用 [AGPL-3.0-only](LICENSE)。通过网络提供修改版时，请在「开源与共创」提供运行版本对应的源码。独立模型库的原创模型和本页渲染图采用 [CC BY-SA 4.0](https://github.com/PartScope/PartScope-Models/blob/main/LICENSE)。[配图署名与第三方声明](NOTICE.md)
