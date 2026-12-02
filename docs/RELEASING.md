# 发布流程

首个公开版本沿用 v0.6.0；应用功能版本与浏览器扩展版本（0.1.3）分别维护。资源包生成 skill 暂不纳入首发。

## 本地准备与验证

1. 更新 README、CHANGELOG、使用说明、素材来源和第三方声明。保留上游版权与完整许可；内置星月猫按作者授权使用 MIT，品牌标志单独列明。
2. 检查 Git 差异、待提交文件和历史，排除登录数据、配对密钥、旧仓库、参考目录、依赖、日志及构建输出。确认提交署名适合公开。
3. 从计划提交的源码在独立目录执行 `npm ci`，再执行 `npm test`、`npm run test:native`、`npm run smoke`。不要复制原目录的 node_modules 或实际账号配置。
4. 如需额外验证用户提供的真实九行包，用环境变量指定 `VIEWQUOTA_IMPORT_FIXTURE`，当前对应 Nappy Owl 验收场景；不把该素材放入源码仓库。未提供时，报告将其列为 skipped，不计入通过项。合成的通用／v3 资源测试仍执行。
5. 在同一份源码上执行 `npm run pack`、`node scripts/verify-package.js <win-unpacked目录>`，然后执行 `npm run dist`。版本化输出可通过 electron-builder 的 directories.output 参数指定。
6. 对最终便携包设置 `VIEWQUOTA_SMOKE_EXE` 后运行 `npm run smoke`。保留初始、语言切换及可选重启报告，分别记录通过与跳过项。

GitHub Actions 的 Windows checks 执行无真实账号的测试；工作流只有仓库读取权限，不自动推送标签或发布。GitHub 托管运行器上的首次执行结果应单独观察，本地通过不替代远程结果。

## Release 附件

- `ViewQuotaWithPet-0.6.0.exe`：Windows x64 便携程序，随包包含适用许可和扩展目录。electron-builder 默认生成的含空格文件名在上传前统一改为此名称，避免 GitHub 自动替换空格后与校验清单不一致。
- `ViewQuotaWithPet-Gemini-Bridge-0.1.3.zip`：独立扩展 ZIP，根目录含 manifest.json、许可证和第三方声明；用户应解压到固定目录加载。
- `SHA256SUMS.txt`：上述附件的 SHA-256 校验值，在最终打包后生成。

EXE 和 ZIP 放在 GitHub Releases，不加入源码提交；GitHub 会为标签生成源码下载包。实际发布说明草稿见 [v0.6.0](releases/v0.6.0.md)。草稿中的验证数量以最终报告为准。

校验示例：

```powershell
Get-FileHash -Algorithm SHA256 '.\ViewQuotaWithPet-0.6.0.exe'
```

## 提交与远程发布

本地准备完成后，检查最终差异并提交。只有在源码与验证对应且工作区没有遗漏时，才为最终提交创建 v0.6.0 标签；不要把标签指向更早的本地开发提交。

在 GitHub 创建空仓库后绑定远程、推送分支和标签，再创建 Release，填写草稿内容并上传最终附件。目标仓库、可见性、标签及公开发布内容应在上传前确认；本地准备不会自动执行这些步骤。

首次下载后复核附件哈希、运行与扩展解压加载步骤，再将草稿标记为正式发布。若后续修改了已发布的程序，使用新版本发布，避免悄悄替换同名附件。

## 2026-12-02 收尾记录

已完成 README、AI 开发声明、CHANGELOG、首发说明草稿、模拟数据预览、只读权限的 Windows CI 配置，以及作者确认的星月猫 MIT 授权。skill 暂不纳入首发。原始图集和片段时长保持不变，来源记录分别保留原始与当前文件哈希。

在项目之外的独立目录从源码执行 npm ci，确认没有继承原项目的 Electron 依赖。最终锁文件仅将构建依赖 cross-spawn 从 7.0.6 更新至已修复的 7.1.2；103 项测试和 30 次原生绘制通过。干净源码默认流程通过 28 项界面检查、英文和韩文各 4 项，外部 Nappy Owl 场景明确列为 1 项跳过；最终便携包另外使用作者提供的 ZIP，通过 29 项界面检查、3 项实际重启检查及两种语言各 4 项检查。均为隔离配置与模拟额度。

最终产物在 artifacts/0.6.0-first-release：EXE、独立扩展 ZIP、SHA256SUMS.txt、RELEASE_NOTES.md 和 validation.json。已核对 72 个应用文件和 10 个扩展源文件与包内字节一致，附件 SHA-256 已复核。生产依赖 npm audit 为 0；构建工具链保留 minimatch 相关的 6 条中等级关联告警（GHSA-g3hv-75wg-m249），没有强制跨主版本覆盖这些依赖，也未把构建依赖打入应用运行时。GitHub 上的 CI 尚未实际执行。

常见密钥特征扫描未在当时的 126 个候选文件及现有历史的 284 个文本 blob 中发现匹配；这不是完整安全审计。文档本地链接检查通过。

应作者因电脑即将没电而要求收尾，当前准备改动尚未提交，未创建版本标签、绑定远程、推送或公开发布。续接时先检查最终 Git 差异、验证独立扩展 ZIP 的结构与内容，再提交准备改动，为正确提交创建 v0.6.0 标签；取得目标 GitHub 仓库后继续推送和 Release。现有先前提交 a3e0605 保持不变。

## 2026-12-02 续接复核

两份发布附件的 SHA-256 再次核对通过。独立扩展 ZIP 含 10 个与源码逐字节一致的扩展文件，以及 LICENSE、THIRD_PARTY_NOTICES.md、README.txt；manifest.json 位于 ZIP 根目录，版本为 0.1.3。所有文件 CRC 检查通过，无重复或越界路径。独立报告保存在发布产物目录的 extension-validation.json。

本记录与首发整理保存在单独的本地提交，使用 v0.6.0 标签标记；实际提交标识以 Git 为准。GitHub 目标仓库尚待作者提供，本记录不表示已经推送或公开发布。CI 的托管运行结果与发布后下载复核仍需在远程发布阶段完成。

## GitHub 首次运行修正

目标仓库为 jiucha1943/ViewQuotaWithPet。首次远程检查中，依赖安装、单元测试和原生检查通过；烟雾测试发现 Windows 检出自动转换 SOURCES.txt 换行，导致来源哈希不一致。通过 .gitattributes 将内置素材目录标记为 -text，固定检出字节；图片、应用代码、许可内容和已构建 EXE 字节均不改变。发布附件名称统一使用连字符，校验清单与实际上传名称一致。首次 Release 在复核阶段保持草稿，候选标签在正式发布前更新到包含此修正的提交。
