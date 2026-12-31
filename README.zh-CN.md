<a href="https://partscope.madtom.us/?lang=zh-CN"><img src="docs/media/cover.jpg" width="100%" alt="PartScope · 三维装机台，银色主板与处理器"></a>

<p align="center">
  <a href="https://partscope.madtom.us/?lang=zh-CN"><strong>打开图鉴</strong></a>　·　<a href="https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold">试装整机</a>　·　<a href="https://github.com/PartScope/PartScope/releases/latest">下载</a>　·　<a href="https://partscope-models.madtom.us/?lang=zh-CN">模型库</a>　·　<a href="README.md">English</a>
</p>

# PartScope 硬件图鉴

在浏览器里拆开一件硬件，看看它的结构，再把它装进整机。图鉴按需加载选中的模型，打开链接就能用，无需注册。

[![持续集成](https://github.com/PartScope/PartScope/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/PartScope/PartScope/actions/workflows/ci.yml)　[简体中文](https://partscope.madtom.us/?lang=zh-CN) · [English](https://partscope.madtom.us/?lang=en)　·　[程序许可](LICENSE)　·　[讨论区](https://github.com/PartScope/PartScope/discussions)

## 从拆开一套水冷，到装进机箱

打开 [G360 龙影二代 Pro GOLD](https://partscope.madtom.us/?lang=zh-CN#g360-atmos-ii-pro-gold)，选择**爆炸视图**。沿着固定螺钉看护网、风扇和冷排的叠放顺序，或者选中冷头顶盖，看看下面的辅助风扇。打开**数据来源**可以核对建模依据。

[![G360 爆炸视图，展示三把金色风扇、护网、冷排和冷头分件](docs/media/atlas.zh-CN.jpg)](https://partscope.madtom.us/?lang=zh-CN#g360-atmos-ii-pro-gold)

再将同一套水冷[装入 MasterFrame 400](https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold)。打开侧板，切换电源挂位，检查冷排、水管和显卡之间还剩多少空间。点击**分享**可以把这份装机清单发给别人。

[![装好水冷的金色 MasterFrame 400，右侧可选电源挂位](docs/media/builder.zh-CN.jpg)](https://partscope.madtom.us/?lang=zh-CN#build/demo/g360-atmos-ii-pro-gold)

还可以[试装 NH-C14S](https://partscope.madtom.us/?lang=zh-CN#build/demo/nh-c14s)，旋转下压式散热器，检查风扇下方的内存净空。尺寸与试装结论取决于具体硬件版本，采购前请核对推断项、待核项及厂商资料。

## 选择使用方式

| 目标 | 操作 |
| --- | --- |
| 在线体验 | [打开硬件图鉴](https://partscope.madtom.us/?lang=zh-CN)。顶部可切换中文和英文，当前型号和装机清单会保留。 |
| 离线看模型 | 联网打开要看的型号，或在「微应用」里选择「下载完整图鉴」。断网前先试一次离线刷新，浏览器可能回收缓存。 |
| 运行网页版 | 解压 [PartScope-Web.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Web.zip)，安装 Node.js 26.15.1 后运行 `node serve.mjs`，Windows 也可以双击 `start.cmd`。静态部署只需上传 `site/` 里的内容。 |
| 自己建模 | 下载 [PartScope-Source.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Source.zip) 或克隆本仓库，按下方步骤启动本机工坊。 |

### 从源码启动

使用[项目指定版本的 Node.js](.node-version) 和 npm 11，在仓库根目录运行以下命令。

```sh
npm ci
npm run build:cloud
npm run serve:static
```

打开[本机 5231 端口](http://127.0.0.1:5231/)。首次访问需要联网读取[公开目录](https://partscope-models.madtom.us/catalog.json)，选中单件或整机后才会加载相关几何。切换模型源请参见[部署与离线使用](docs/public-site.zh-CN.md)。

### 本机建模工坊

执行完 `npm ci` 后，在另一个终端里构建本机应用并启动 API。

```sh
npm run build:all
npm start
```

打开[模型包管理](http://127.0.0.1:5230/#packages)，导入[独立模型包](https://github.com/PartScope/PartScope-Models/releases/latest)。进入[建模工坊](http://127.0.0.1:5230/#workshop)创建工单。本机模型库初始为空，也可以[接入在线模型库](docs/public-site.zh-CN.md#本机工坊)，加载公开型号和英文说明。工坊只在回环地址运行。开发时可使用 `npm run dev`。

## 参与共建

| 目标 | 入口 |
| --- | --- |
| 改进界面或装配规则 | [贡献指南](CONTRIBUTING.zh-CN.md) · [工程规范](docs/engineering.zh-CN.md) · [开发技能](.agents/skills/partscope-development/SKILL.md) |
| 制作或修正模型 | [建模工作流](docs/partscope-modeling/SKILL.zh-CN.md) · [包格式](docs/model-packages.zh-CN.md) · [模型仓库](https://github.com/PartScope/PartScope-Models) |
| 复核整机方案 | [安装与回退](docs/install-models.zh-CN.md) · [装配验证](docs/assembly-studio.zh-CN.md) · [走线依据](docs/partscope-modeling/references/wiring.zh-CN.md) |
| 提出单件或整机需求 | [填写需求](https://github.com/PartScope/PartScope-Models/issues/new?template=request.yml) · [反馈模型问题](https://github.com/PartScope/PartScope-Models/issues/new?template=model-fix.yml) |

程序采用 [AGPL-3.0-only](LICENSE)。将修改版用于网络服务时，请通过「开源与共创」提供运行版本对应的源码。独立仓库的原创模型采用 [CC BY-SA 4.0](https://github.com/PartScope/PartScope-Models/blob/main/LICENSE)。第三方资源与商标说明见[授权声明](NOTICE.md)。
