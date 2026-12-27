# PartScope 硬件图鉴

[![CI](https://github.com/PartScope/PartScope/actions/workflows/ci.yml/badge.svg)](https://github.com/PartScope/PartScope/actions/workflows/ci.yml) · [在线图鉴](https://partscope-app.pages.dev/) · [装机台](https://partscope-app.pages.dev/#build) · [浏览模型](https://partscope-models.pages.dev/) · [模型源码](https://github.com/PartScope/PartScope-Models) · [下载程序](https://github.com/PartScope/PartScope/releases) · [讨论区](https://github.com/PartScope/PartScope/discussions) · [贡献指南](CONTRIBUTING.md) · [AGPL-3.0-only](LICENSE)

用浏览器查看硬件内部结构、试装整机、检查净空和管线。可在本机工坊制作模型，并通过独立的模型仓库提交 Pull Request。

[看 G360 水冷](https://partscope-app.pages.dev/#g360-atmos-ii-pro-gold) · [试装 NH-C14S](https://partscope-app.pages.dev/#build/demo/nh-c14s) · [体验 EVOLV X2 MATRIX](https://partscope-app.pages.dev/#build/case/phanteks-evolv-x2-matrix)

## 快速体验

下载[最新发布版](https://github.com/PartScope/PartScope/releases/latest)的 `PartScope-Web.zip`，解压后使用 Node.js 24 运行 `node serve.mjs`，Windows 也可以双击 `start.cmd`。只需静态部署时上传 `site/` 的内容。第一次打开需要联网取模型。

从源码构建需要 Node.js 24 和 npm 11。推荐使用 `.node-version` 中的版本。克隆程序仓库或解压 `PartScope-Source.zip`，再执行以下命令。

```sh
npm ci
npm run build:cloud
npm run serve:static
```

打开 [图鉴](http://127.0.0.1:5231/) 或 [装机台](http://127.0.0.1:5231/#build)。程序先读取[公开目录](https://partscope-models.pages.dev/catalog.json)，查看某件硬件或整机才加载相关几何。无需克隆整个模型仓库。可在「微应用」里选择「下载完整图鉴」准备离线使用。

## 本机建模与调试

```sh
npm run build:all
npm start
```

本地默认仅监听回环地址。打开 [模型包](http://127.0.0.1:5230/#packages) 导入[模型发布页](https://github.com/PartScope/PartScope-Models/releases)的 `.psmodel`，到[建模工坊](http://127.0.0.1:5230/#workshop)创建工单。开发期间可改用 `npm run dev`。初始工坊和本机模型库为空，建模工具、代理和素材授权由使用者自行配置。

| 目标 | 从这里开始 |
| --- | --- |
| 做第一个模型 | [建模工作流](docs/partscope-modeling/SKILL.md) · [包格式](docs/model-packages.md) |
| 测试装配 | [装机工作台](docs/assembly-studio.md) · [走线依据](docs/partscope-modeling/references/wiring.md) |
| 维护或部署 | [工程规范](docs/engineering.md) · [安装与回退](docs/install-models.md) · [公开站](docs/public-site.md) |
| 提型号或整机需求 | [填写模型需求](https://github.com/PartScope/PartScope-Models/issues/new?template=request.yml) |
| 自带模型做视频 | [合作投稿](https://github.com/PartScope/PartScope-Models/issues/new?template=video.yml) |

## 许可与边界

原创程序采用 [GNU AGPL v3](LICENSE)，独立仓库的原创模型采用 [CC BY-SA 4.0](https://github.com/PartScope/PartScope-Models/blob/main/LICENSE)。改版部署请在「开源与共创」提供实际运行版本的对应源码。第三方资源、商标及归属见 [NOTICE](NOTICE.md)。

尺寸推断和试装结果供参考。采购、加工和接线前请核对实体与厂商说明。
