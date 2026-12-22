# ViewQuotaWithPet

**简体中文** | [English](README.en.md)

通过任务栏图形和桌面角色，查看 AI 服务的剩余额度，并用动画反馈额度变化。

**最新版本：v0.7.2 · Windows x64 · 简体中文 / English / 한국어**

## 功能

- 查看 Codex、AGY 和 Gemini 网页端的五小时与每周额度。
- 任务栏提供自动、完整、紧凑布局，也可手动切换为可拖动的置顶浮动组件。
- 显示剩余百分比、本地倒计时、重置时间、最近成功查询和下次自动查询时间。
- 配置来源开关、启动查询、自动间隔和随机偏移；统一处理冷却、限流退避和认证失败暂停。
- 查询日志：在本机记录实际查询与诊断摘要，按天轮转并自动清理；常规设置提供开关和管理入口。此功能从 0.7.0 提供。
- 内置“星月猫 · Moonstar”，支持鼠标交互、额度事件动画，以及通用九行 ZIP 和专属 v3 动画资源包导入。
- 界面支持简体中文、英文、韩文及跟随系统；修改语言后完全退出并重启生效。

日志管理入口为“设置 → 常规 → 查询日志”；“设置 → 用量”中的“应用查询设置”按钮位于随机偏移输入框右侧，同时保存自动查询间隔与随机偏移。完整规则见[使用说明](docs/USAGE.md)。

任务栏组件的完整布局：

<img src="docs/images/taskbar-full.png" alt="任务栏完整布局：Codex、AGY、Gemini 的五小时与每周额度、倒计时及进度条" width="612">

空间较小时可使用紧凑布局：

<img src="docs/images/taskbar-compact.png" alt="任务栏紧凑布局：按来源分组显示五小时与每周剩余额度" width="306">

![额度详情预览](docs/images/quota-popup.png)

![内置角色与动画设置预览](docs/images/pet-settings.png)

预览使用模拟额度和测试身份，不代表真实账号或实时额度。资源包中的角色名称保留作者原命名。

## 下载与运行

在本仓库的 [Releases](https://github.com/jiucha1943/ViewQuotaWithPet/releases) 页面下载 `ViewQuotaWithPet-0.7.2.exe`，双击运行；无需安装 Node.js。应用常驻系统托盘，关闭设置窗口不会退出程序，请通过托盘菜单“完全退出”结束运行。

0.7.2 修复角色窗口关闭后的恢复与便携版开机启动。升级后请先固定 EXE 的位置，再在“设置 → 常规”开启一次开机启动，以替换旧的临时路径登记；详见 [v0.7.2 发布说明](docs/releases/v0.7.2.md)。

任务栏或浮动组件：**左键查询，右键查看详情**。默认仅开启 Codex；AGY 和 Gemini 网页端需在“设置 → 用量”开启。自动间隔默认 0，不定时查询；启动查询是独立开关。详情页打开和本地倒计时更新不会产生额外额度请求。

| 额度来源 | 使用前置与读取方式 |
| --- | --- |
| Codex | 安装并登录支持官方额度读取方法的 Codex CLI，通过官方 app-server 读取。 |
| AGY | 安装并登录 AGY CLI，使用官方 `agy -p /usage`；当前还会读取本地 AGY 凭据计算身份指纹并取得邮箱，用于查询前后的账号一致性校验，不将该 token 用于本项目自行请求后端。 |
| Gemini 网页端 | 实验功能。需正常登录 Gemini、运行 Chrome 或 Edge，并加载配对的浏览器扩展；依赖未公开网页接口，可能随网页更新失效。 |

程序只连接现有登录状态，不提供登录、退出登录、账号轮换或代理聊天。额度显示用于参考，服务商实际状态为准。30 秒是应用自身的最短查询冷却，不是服务商对查询频率的承诺。

Gemini 扩展可从连接页打开目录，也可下载 Release 中的 `ViewQuotaWithPet-Gemini-Bridge-0.1.5.zip`，解压到固定目录后以“加载已解压的扩展”方式安装。配对、配置位置和故障处理见[使用说明](docs/USAGE.md)。扩展语言由浏览器独立决定。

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

## 角色资源包与动画

支持直接导入**通用九行动画资源包 ZIP**：九种基础动画依次为 Idle、Run Right、Run Left、Waving、Jumping、Failed、Waiting、Running、Review。左右奔跑与 Running 是不同片段，后者是基础格式中的处理／工作动画。

可以从 [Petdex](https://petdex.dev/zh) 等此类动画网站下载符合下面规格的角色 ZIP，在“设置 → 角色与动画 → 导入角色 ZIP”中直接选择，预览后点击“启用此角色”。符合规格的通用包不需要转换，也不需要额外添加 `viewquota.json`。

- ZIP 中有唯一的 `pet.json`，包含角色 ID、显示名称及 `spritesheetPath`，并附上该路径引用的透明 PNG 或 WebP 图集。
- 图集为 **1536 × 1872 像素、8 列 × 9 行、单帧 192 × 208 像素**，按上述顺序排列。每行从左侧连续放置 1～8 个有效帧，剩余格子完全透明。
- 是否兼容以文件结构和图集规格为准；网站上的其他格式不一定能直接导入。只有 GIF、单张图集而缺少 `pet.json`，或采用其他行列／方向布局的文件，需要先整理为受支持的 ZIP。

额度耗尽、长休息、查询等专属动画在通用包中会沿退化链使用已有基础片段；也可以制作本项目的专属 v3 包，提供独立片段和多张扩展图集。下载素材仍遵循其作者的许可，导入不会将其自动改为本项目的 MIT 许可。

动画相关文档：

- [动画行为与触发条件](docs/ANIMATION_PLAN.md)：何时播放、循环、打断和片段退化。
- [创建与组织动画资源包](docs/CREATING_PET_PACKAGES.md)：目录组织、图集制作与专属包示例。
- [动画资源包规格](docs/PET_PACKAGES.md)：九行规则、v3 描述文件、帧时长和导入校验。

## 扩展额度来源与本地化

额度来源采用适配器与统一额度模型，可通过新增源码模块并注册来接入其他服务商。适配器分别负责查询和解析，声明需要展示的周期；设置、详情和任务栏根据注册信息生成，来源数量与周期栏位数量不写死。新增来源可复用现有查询调度、冷却与限流策略，具体接口见 [扩展额度来源](docs/ADDING_PROVIDERS.md)。扩展需修改源码并构建，当前不提供运行时插件安装。

界面文案集中维护在 `src/i18n/locales/`，浏览器扩展使用独立的 `browser-extension/gemini-web/_locales/`。当前支持简体中文、英文和韩文；新增语言可沿用现有资源键与占位符，补充翻译并注册语言选项。资源组织、回退规则与一致性检查见 [本地化维护](docs/LOCALIZATION.md)。

## 文档

- [使用说明](docs/USAGE.md)：连接前置、浏览器配对、配置与限制。
- [查询失败与自调整调度](docs/QUERY_FAIL_BEHAVIOR.md)：失败退避、认证暂停、断联恢复与重启后的基线。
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
