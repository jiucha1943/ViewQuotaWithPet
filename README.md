# ViewQuotaWithPet

通过任务栏图形和桌面角色，查看 AI 服务的剩余额度，并用动画反馈额度变化。

**首个公开版本：v0.6.0 · Windows x64 · 简体中文 / English / 한국어**

## 功能

- 查看 Codex、AGY 和 Gemini 网页端的五小时与每周额度。
- 任务栏提供自动、完整、紧凑布局，也可手动切换为可拖动的置顶浮动组件。
- 显示剩余百分比、本地倒计时、重置时间、最近成功查询和下次自动查询时间。
- 配置来源开关、启动查询、自动间隔和随机偏移；统一处理冷却、限流退避和认证失败暂停。
- 内置“星月猫 · Moonstar”，支持鼠标交互、额度事件动画，以及通用九行 ZIP 和专属 v3 动画资源包导入。
- 界面支持简体中文、英文、韩文及跟随系统；修改语言后完全退出并重启生效。

任务栏组件的完整布局：

<img src="docs/images/taskbar-full.png" alt="任务栏完整布局：Codex、AGY、Gemini 的五小时与每周额度、倒计时及进度条" width="612">

空间较小时可使用紧凑布局：

<img src="docs/images/taskbar-compact.png" alt="任务栏紧凑布局：按来源分组显示五小时与每周剩余额度" width="306">

![额度详情预览](docs/images/quota-popup.png)

![内置角色与动画设置预览](docs/images/pet-settings.png)

预览使用模拟额度和测试身份，不代表真实账号或实时额度。资源包中的角色名称保留作者原命名。

## 下载与运行

在本仓库的 [Releases](https://github.com/jiucha1943/ViewQuotaWithPet/releases) 页面下载 `ViewQuotaWithPet-0.6.0.exe`，双击运行；无需安装 Node.js。应用常驻系统托盘，关闭设置窗口不会退出程序，请通过托盘菜单“完全退出”结束运行。

任务栏或浮动组件：**左键查询，右键查看详情**。默认仅开启 Codex；AGY 和 Gemini 网页端需在“设置 → 用量”开启。自动间隔默认 0，不定时查询；启动查询是独立开关。详情页打开和本地倒计时更新不会产生额外额度请求。

| 额度来源 | 使用前置与读取方式 |
| --- | --- |
| Codex | 安装并登录支持官方额度读取方法的 Codex CLI，通过官方 app-server 读取。 |
| AGY | 安装并登录 AGY CLI，使用官方 `agy -p /usage`；当前还会读取本地 AGY 凭据计算身份指纹并取得邮箱，用于查询前后的账号一致性校验，不将该 token 用于本项目自行请求后端。 |
| Gemini 网页端 | 实验功能。需正常登录 Gemini、运行 Chrome 或 Edge，并加载配对的浏览器扩展；依赖未公开网页接口，可能随网页更新失效。 |

程序只连接现有登录状态，不提供登录、退出登录、账号轮换或代理聊天。额度显示用于参考，服务商实际状态为准。30 秒是应用自身的最短查询冷却，不是服务商对查询频率的承诺。

Gemini 扩展可从连接页打开目录，也可下载 Release 中的 `ViewQuotaWithPet-Gemini-Bridge-0.1.3.zip`，解压到固定目录后以“加载已解压的扩展”方式安装。配对、配置位置和故障处理见[使用说明](docs/USAGE.md)。扩展语言由浏览器独立决定。

当前便携包未做代码签名，Windows 可能显示未知发布者提示。便携包使用当前 Windows 用户的配置目录，并非将全部数据保存在 EXE 旁；配置位置见使用说明。

## 从源码运行

要求 Windows x64、Node.js 22 或更新版本、npm、Windows PowerShell 与系统 .NET Framework。日常开发与首发验证使用 Node.js 24。

```powershell
npm ci
npm start
```

已有依赖时也可双击 `Start.cmd`。常用开发命令：

```powershell
npm test
npm run test:native
npm run smoke
npm run dist
```

烟雾测试使用隔离配置与模拟额度，不要求登录真实账号。可选的外部角色 ZIP 由 `VIEWQUOTA_IMPORT_FIXTURE` 指定；未提供时明确跳过对应外部素材的导入／重启场景，其他资源包测试仍执行。构建产物位于 `artifacts/`。

## 文档

- [使用说明](docs/USAGE.md)：连接前置、浏览器配对、配置与限制。
- [动画行为](docs/ANIMATION_PLAN.md)：额度事件、交互和播放规则。
- [创建动画资源包](docs/CREATING_PET_PACKAGES.md)与[资源包规格](docs/PET_PACKAGES.md)。
- [扩展额度来源](docs/ADDING_PROVIDERS.md)与[本地化维护](docs/LOCALIZATION.md)。
- [变更记录](CHANGELOG.md)、[已执行验证](docs/VALIDATION.md)与[发布流程](docs/RELEASING.md)。
- [项目定位](docs/PROJECT.md)、[第一阶段规划](docs/PHASE_ONE.md)与[迁移记录](docs/MIGRATION.md)。

以上文档不依赖本地参考目录。资源包生成 skill 暂不随本次首发分发。

## 开发方式

本项目由作者主导需求、功能设计、交互方案与版本取舍，大部分代码编写、重构及自动化测试由 AI 编程工具完成，并通过持续使用与测试迭代。作者负责项目维护、问题处理和发布决策。已执行的验证与已知限制见验证文档。

## 项目来源与许可

本项目从 [nokryong/CodePet](https://github.com/nokryong/CodePet) 的本地修改版发展而来，重新组织了额度监测、设置与额度驱动的角色动画。感谢 CodePet 原作者与贡献者提供的基础工作。

ViewQuotaWithPet 独立维护，不是 CodePet 或各 AI 服务商的官方版本，不表示获得官方背书。

项目代码及作者提供的内置星月猫图片、动画采用 [MIT 许可](LICENSE)，保留原有版权和许可。OpenAI 品牌标志、运行时组件与用户另行导入的素材按各自条件处理，详见[第三方来源与声明](THIRD_PARTY_NOTICES.md)。
