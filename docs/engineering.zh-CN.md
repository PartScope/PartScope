# 工程与发布规范

[English](engineering.md) · **简体中文**

## 按职责组织

| 目录 | 责任 | 边界 |
| --- | --- | --- |
| `apps/web` | React 19 图鉴、预览、装机台、包管理及路由 | 通过 HTTP 读取目录和模型资源，节点测试走独立入口 |
| `apps/api` | Fastify 5 本机服务、上传、版本和静态文件 | 对接已有工坊接口及事件流，绑定回环地址 |
| `apps/workshop` | 工单、证据、注册配准、BOM、公共件、试装与交付 | 保留四步工序。工位工作目录属于私有输入 |
| `packages/contract` | Zod 4 的交付协议和浏览器可用类型 | 资源路径、版本、品类和命令的单一约定 |
| `packages/store` | SQLite 版本指针、归档、检查和快照 | 只向前端投影包中已声明的入口 |
| `packages/publisher` | 写出交付清单、公共资源、版本和修订 | 为工坊及一次性迁移共用 |
| `packages/renderer` | Three.js 影棚、材质、分件、动画、板级观察和装机显示 | 与目录和私有证据库解耦 |
| `packages/fit` | 选件、接口、限高、槽位冲突、装配坐标 | 由模型包提供硬件参数。尺寸参考可以参加计算，模型缺席时使用轮廓 |
| `packages/i18n` | 语言偏好、界面文案、无障碍名称和可选的英文说明 | 界面用 `msgText(id, ...args)`。在 `en` 定义消息键，在 `zh-CN` 保持相同的键和占位符。保留求解器输入和产品编号 |
| `tools/cli` | 安装、回读、导出、回退和审计 | 复用后端的存储与检查逻辑 |
| `tests/fixtures/editions` | 历史发行版清单 | 仅用于版本回归测试 |

工程按 [npm workspaces](https://docs.npmjs.com/cli/v11/using-npm/workspaces) 组织，单一锁文件。用 [Vite](https://vite.dev/guide/) 构建本机、公开两种目标。路径保留 [React Router 哈希路由](https://reactrouter.com/api/declarative-routers/HashRouter)，兼容历史产品深链接与静态子目录。查询与目录刷新使用 TanStack Query。本机服务按 [Fastify 插件](https://fastify.dev/docs/latest/Reference/Plugins/) 分离管理、资源读取和工坊兼容接口。

## 变更约定

1. 新功能放入对应工作区。共享包不依赖应用目录、某一工位或单次迁移输入。新增产品从交付包进入，不改前端产品列表。新增交互能力先确定数据协议和兼容行为，再扩展共享渲染器。
2. 全仓使用严格 TypeScript，包括渲染器、工坊、构建工具和测试。React 组件用 `.tsx`。Node 入口显式写出 `.ts` 扩展名，只用可擦除的类型语法。外部数据先按 `unknown` 校验再使用。测试会拦截 `any`、诊断抑制和漏检的源码文件。不要把用户资料写入 `public`、前端源码、环境示例或静态站。
3. 提交依赖时同步锁文件。执行 `npm run format` 后执行 `npm run verify`。格式及 lint 覆盖 API、新前端平台和包管理、共享包、根测试与工程工具。原工作流和图形交互另做回归。更改公共协议时同步更新 `docs/manifest.schema.json` 和负例测试。
4. 模型文件按型号和版本隔离，同一编号与版本禁止覆盖。切版本只变更有效指针。上传先在暂存目录校验，失败保留当前版本。跨终端写入可使用 `revision` 拒绝过期修改。删除命令保留文件和历史，方便恢复。
5. 模型库升级无需重新编译。前端升级先在独立目录完成，写入依赖资源后再替换入口。在用页面仍可读取旧的动态模块。发放 Windows 包时只取本次构建产生的文件。需要腾出旧资源空间时，等所有旧标签退出后在停服状态下清理构建产物。
6. 备份前停止工坊和 API，复制模型库、私有工坊库、工位目录及本机配置。模型包导出不包含任务记录。生产机器的开发目录、兼容服务及测试副本不得同时写同一个工单。

## 本机接口

| 方法与地址 | 用途 |
| --- | --- |
| GET `/api/v1/health`、`/api/v1/revision` | 服务及当前目录版本 |
| GET `/api/v1/catalog` 或 `/models/catalog.json` | 已启用产品 |
| GET `/api/v1/packages`、`/api/v1/changes` | 版本状态与变更摘要 |
| GET `/api/v1/manifest.schema.json` | 当前安装器的清单结构 |
| GET `/api/v1/packages/{id}/{version}/manifest` | 该版本的清单 |
| GET `/api/v1/packages/{id}/{version}/download` | 可公开的模型包 |
| GET `/models/{id}/{version}/{path}` | 按声明读取文件 |
| POST `/api/v1/packages?stage=1&revision=N` | 用 application/octet-stream 上传。省略 stage 时按默认方式启用 |
| POST `/api/v1/packages/{id}/actions` | JSON 操作体含 action，按需带 version、revision |

本机管理页面通过 GET `/api/v1/session` 取得令牌，并以 `x-partscope-session` 提交。这个进程为同机工作区设计，不提供多用户账户权限隔离。对外分发使用公开快照。

## 构建与归档

```powershell
npm run verify
npm run test:pack
npm run build:public
$env:PS_ALL='1'
npm run test:public
npm run model -- export-all --out deliveries
npm run bundle -- packages
npm run bundle -- source
npm run bundle -- site
```

归档默认在 `storage/releases` 下。导出时选择新的目标文件夹。生成 Windows 包时先准备空目录，按本工程结构复制工作区 package.json、根清单和锁文件。在准备目录执行 `npm ci --omit=dev`，把相应版本的 Node x64 和许可放进 `runtime/node.exe` 和 `runtime/LICENSE.txt`。用 `install-all` 把公开包安装进独立空库，关闭写入者后运行 `npm run bundle -- win --prepared 准备目录 --library 独立空库路径`。生成器拒绝含本机样品、私有附件或多版本的分发库。
