# 部署公开图鉴

[English](public-site.md) · **简体中文**

## 使用发布包

从[程序发布页](https://github.com/PartScope/PartScope/releases/latest)下载 `PartScope-Web.zip` 并完整解压。安装 Node.js 26.15.1 后，在含 `serve.mjs` 的文件夹中运行 `node serve.mjs`。Windows 也可以双击同目录的 `start.cmd`。打开 [http://127.0.0.1:5231/](http://127.0.0.1:5231/)，首次访问需要联网。此版本不要求安装 npm 依赖。自选端口可运行 `node serve.mjs 5232`。结束预览按 Ctrl+C。

部署到静态托管时，仅上传 `site/` 内的文件及目录。不要直接用文件管理器打开 HTML。要导入独立模型包、使用建模工坊或自行修改代码，请下载同一版本的 `PartScope-Source.zip`，按内附 README 操作。

## 远程目录模式

程序与模型独立构建。程序仓库执行 `npm ci` 和 `npm run build:cloud`，发布 `apps/web/dist-public/` 的内容。使用小写哈希路由，部署在子目录时保留尾斜杠。通过 HTTPS 或 localhost 访问以使用 Web Crypto、WebAssembly 和离线缓存。可先运行 `npm run serve:static` 在 [本机 5231](http://127.0.0.1:5231/) 预览。

模型仓库执行 `npm ci` 和 `npm run build:cloud`，发布 `dist/`。保留 `_headers` 中的匿名跨域与缓存设置。跨站读取端不发送 Cookie。索引位于 `catalog.json`，记录摘要、版本、大小和文件引用。`.psgz` 为 gzip 压缩的元数据，`.psbr` 为 Brotli 压缩的 GLB，服务器需按原始字节提供。不要给这两种文件额外设置 Content-Encoding。程序按内容地址校验资源并解压。模型独立更新后，重新打开图鉴即可读取新索引。

两个 Pages 项目均使用 Git 集成，生产分支 `main`，关闭分支预览。模型站只部署静态目录。程序站可以另开站内反馈。CI 无需云平台令牌。发布新模型前检查单文件大小、浏览器内存及构建配额。大规模更新宜合并提交。保留旧版发布包用于回退。

## 网站更新

页面打开、回到前台或恢复联网时会检查同目录的 `release.json`。停留在前台时每分钟再检查一次。发现新版本后选择「立即更新」会刷新当前地址，保留型号或装机链接。正在编辑时可以选「稍后」，同一版本在这个标签页内不再提醒。请在刷新前保存未提交的改动。

发布时将 `index.html`、`release.json`、`sw.js` 和资源一起部署，保留 `_headers` 里的缓存规则。联网时普通刷新优先读取最新首页，断网时使用完整的离线副本。首次从旧版迁移时，浏览器可能先显示已缓存的页面，等几秒再普通刷新即可。模型库单独发布时，重新打开图鉴加载新目录。

## 玩家共创

打开 `#community` 查看需求、进度和已收录模型。图鉴、搜索和装机检查提供反馈入口。默认静态版本使用 GitHub 表单。启用站内提交后仍保留 GitHub 入口。申请收录、模型纠错、装机问题、软件问题与功能建议可任选渠道，待审核的照片仅通过站内提交。

- 在仓库根目录运行 `npm run preview:community`。本机预览默认使用 127.0.0.1 和端口 5297，端口可用 `PS_PUBLIC_PORT` 调整。本机测试数据库和审核密钥位于 `storage/community-preview/`，不接入公网服务。
- 在正式程序站启用时，为共创建立独立的 [D1 数据库](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases)，执行 [初始迁移](../apps/community/migrations/0001_inbox.sql)，用 `COMMUNITY_DB` 绑定到生产环境。将至少 32 字符的独立随机密钥存为程序站的加密变量 `COMMUNITY_ADMIN`。在仓库根目录构建并发布 Pages 项目，启用下表的开关。只有 `/api/community` 需要 Functions。
- 审核入口为 `#community/manage`。整理公开标题和摘要，合并同款或发布，更新制作状态，按需关联公开模型和既有 Issue。决定后会清除工单详情和附件，回执仍保留主题和审核结果。不要把私人信息复制到公开字段。
- `#community/mine` 依赖当前浏览器的本地随机凭据。清除站点数据后无法找回。站内提交不会自动创建 Issue。仅当服务器另配专用 `COMMUNITY_GITHUB_TOKEN` 并由审核员明确确认时，才会使用审核后的摘要创建 Issue。若响应不确定，先查对应仓库并关联已有编号。
- 设置开关为 `0` 并重新构建可恢复 GitHub 单通道。停止接收时同时解除生产数据库绑定。保留数据库供后续处理。

## 构建变量

在构建进程环境中传入。公开站不读取本机工坊数据库。前缀 `VITE_` 的值会写入网页，请勿填入密钥。

| 变量 | 作用 |
| --- | --- |
| `PARTSCOPE_COMMUNITY` | 设为 `1` 开启免登录站内提交与审核，默认关闭。保留 GitHub 反馈 |
| `PARTSCOPE_CATALOG` | 模型库 HTTPS 清单，默认 `https://partscope-models.madtom.us/catalog.json`。本地测试允许 HTTP 回环地址 |
| `VITE_PARTSCOPE_SOURCE` | 部署改版时填入对应源码的公开 HTTPS 地址。官方站默认指向本次构建提交 |
| `VITE_PARTSCOPE_BILIBILI` / `VITE_PARTSCOPE_AFDIAN` | 自选的 B 站、爱发电主页 |
| `VITE_PARTSCOPE_X` / `VITE_PARTSCOPE_PATREON` | 自选的 X、Patreon 主页 |

主页为空或域名与平台不符时不显示入口。需求与纠错引导至 GitHub，不处理扣款或订阅身份。自行部署请核对链接归属和源码可获取性。

## 本机工坊

本机工坊默认读取已安装的模型。需要同时访问公开图鉴时，可在执行 `npm run build:all` 或 `npm run dev` 前设置 `VITE_PARTSCOPE_CATALOG`。在源码根目录中使用 PowerShell 可执行以下命令。

```powershell
$env:VITE_PARTSCOPE_CATALOG = 'https://partscope-models.madtom.us/catalog.json'
npm run build:all
npm start
```

同一编号优先使用本机模型。程序只请求公开索引与资源，本机清单、会话和工单留在本地。可借助在线模型库加载已有的英文说明。单独导入的模型包可能仅带原文。要恢复仅本机模式，请移除变量，在新终端重新构建。API 和工坊只在回环地址运行。

## 语言、离线与排错

哈希路由前可指定 `?lang=en` 或 `?lang=zh-CN`。语言优先级为链接参数、本机保存的选择、浏览器语言，其他语言回退到英文。英文模型说明独立加载，需要离线阅读英文说明时，先联网切到英文页面。早先打开的标签页若仍显示旧版，待新服务接管后刷新。

首次联网加载时缓存应用文件及已使用的模型资源。点「微应用」里的「下载完整图鉴」可按需下载剩余文件，支持暂停和继续。浏览器回收存储、首次未完成缓存、切换到尚未下载的模型，都会影响离线阅读。更新失败时可使用先前已校验的目录。清除网站数据会清空本地方案与缓存，操作前请导出方案。

通过 `remote.json` 核对当前站点提交和目录地址。保留静态包中的 `LICENSE.txt`、`NOTICE.md`、`NOTICE.txt`、`THIRD-PARTY.md`。检查请求是否返回 200、Content-Type 是否正确，且 `catalog.json` 与所有资源来自同一次成功部署。使用独立静态服务器时请为 `.wasm` 提供 `application/wasm`。哈希路由无需服务端重写。部署到子路径时，避免其他 Service Worker 接管同一作用域。

## 端到端检查

先运行 `npm run build:cloud`，再运行 `npm run test:cloud`。该检查在本机子目录下启动临时站点，用浏览器访问构建时指定的模型站，确认单品按需加载、源码链接、断网刷新和缓存。用 `PS_CHROME=msedge` 可改用 Edge。设 `PS_ALL=1` 将在临时浏览器配置中下载完整图鉴，检查暂停与继续、逐件切换和装机台。全库模式会产生数百 MiB 流量，并需可用的磁盘空间。

## 自包含站点

安装并启用经过审核的本机公开模型后，运行 `npm run build:public` 生成内嵌模型版。构建目录与远程版相同，两种结果须分别保存。本机 API、工坊、SQLite、证据、私有模型和账户信息不能复制进公开站。不要将工坊服务直接暴露到公网。
