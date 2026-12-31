# 参与 PartScope

[English](CONTRIBUTING.md) · **简体中文**

程序改动在这里提交。几何、装配参数、型号资料和模型纠错请到[模型仓库](https://github.com/PartScope/PartScope-Models/blob/main/CONTRIBUTING.zh-CN.md)。涉及两边时先让读取端向后兼容，交叉链接两个 PR。

## 本地验证

1. Fork 并从 `main` 建分支。使用 `.node-version` 对应的 Node 和 npm 11，运行 `npm ci`。不要复用含私有文件的工作树。
2. `npm run dev` 启动本机前端与 API。若只需公开图鉴，使用 `npm run build:cloud` 和 `npm run serve:static`。详见[公开部署](docs/public-site.zh-CN.md)。
3. 为错误写可复现的最小测试，尤其是单位、方向、占用、边界、安装顺序和资源加载。保持共享文件改动集中。用 `npm run verify` 检查无模型环境，用 `npm run build:cloud` 检查公开构建。
4. 涉及模型包时运行 `npm run test:pack`。需要 Chrome，Windows 可用环境变量 `PS_CHROME=msedge`。本地全库测试需要先安装对应模型，避免改动日常使用的库。
5. PR 说明预期、验证命令、结果和未覆盖项。界面附桌面及手机截图，装配附可复现的公开方案。维护者复核后合并。

## 修改译文

界面用稳定消息 ID 调用 `msgText`，例如 `shell.hardwareAtlas`。英文原文保存在 [en](packages/i18n/en/)，简体中文保存在 [zh-CN](packages/i18n/zh-CN/)。两边使用相同的 ID 和 `{0}`、`{1}` 等编号占位符。`$t` 只用于兼容既有模型和求解器的显示文本。只在显示时翻译，避免影响选中状态、三维场景和导出数据。核对两种语言的可见标签、无障碍名称、标题和错误提示，运行 `node --test tests/i18n.test.ts`。

型号专属说明由[模型仓库](https://github.com/PartScope/PartScope-Models/tree/main/locales/en)维护。反馈术语问题时，请附型号编号、原文和建议译文。

## 建模与 AI

[建模指南](docs/partscope-modeling/SKILL.zh-CN.md) 说明取证、分件和装配验证。仓库附 [AGENTS.md](AGENTS.md) 和 [项目技能](.agents/skills)，可由贡献者自行选择工具。提交者对模型依据、代码、测试与授权负责。

## 授权与隐私

原创代码按 AGPL-3.0-only 贡献。保留第三方许可和来源。不得提交凭据、工坊目录、客户资料、未授权图片或本地生成物。若涉及安全问题，请看 [SECURITY.md](SECURITY.md)。
