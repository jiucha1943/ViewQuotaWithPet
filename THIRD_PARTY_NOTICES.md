# 项目来源与第三方声明

## CodePet 来源与实际复用

ViewQuotaWithPet 从 [nokryong/CodePet](https://github.com/nokryong/CodePet) 的本地修改版发展而来，独立维护，不是原项目或各服务商的官方版本。感谢 CodePet 原作者与贡献者提供的基础工作。

Copyright (c) 2026 CodePet contributors

CodePet 的完整 MIT 许可保留在 [LICENSE](LICENSE)。迁入基线为本地提交 8b26540d9e191904796340a916bf0e625ed718cc，不表示该提交可在上游公开仓库找到。

实际复用了额度调度、Codex 官方 CLI 读取、AGY 受限 CLI 与身份辅助程序、Gemini 浏览器桥接与网页解析、Windows 任务栏绘制及相关测试。新项目重新组织了应用入口、设置、资源、统一额度模型和可扩展注册接口。没有迁入角色、工作状态监测或其他服务商功能。

## 运行时与自身素材

Electron 44.9.3 使用 MIT 许可，Electron 与 Chromium 等运行时组件的版权和第三方条款随 Windows 分发目录中的 LICENSE.electron.txt、LICENSES.chromium.html 提供。开发工具按各自软件包内许可使用；运行时第三方条款不由本项目 MIT 文本替代。

项目自身的 Q 图标由 scripts/create-icon.js 生成，随项目许可提供。以下 OpenAI 标识仅识别 Codex 额度来源；品牌图形不重新授权为 MIT。未来其他素材需要单独记录许可和来源。

## OpenAI identification artwork

The unmodified black/white Blossom SVGs in `src/assets/agent-icons` come from
[OpenAI's official logo archive](https://cdn.openai.com/brand/openai-logos.zip),
linked from the [official brand page](https://openai.com/brand/), retrieved 2026-11-27.
The transparent 64px PNGs are local rendering caches produced by
the upstream `scripts/render-agent-icons.js`; the glyph's geometry and proportions are preserved.
The icon identifies the Codex quota group, not ViewQuotaWithPet's own branding.
OpenAI owns this artwork and its trademarks. These assets are subject to
OpenAI's brand usage terms and are not relicensed under this project's MIT license.

## MIT-licensed components

The Windows taskbar renderer adapts the layered-window rendering approach from:

- [RHPLUSSEUNG/codex-usage-monitor](https://github.com/RHPLUSSEUNG/codex-usage-monitor): Copyright (c) 2026 RHPLUSSEUNG
- [upstream-ray/codex-usage-monitor](https://github.com/upstream-ray/codex-usage-monitor): Copyright (c) 2025 Craig Constable

Both projects are licensed under the MIT License:

The Gemini web usage query discovery and response parsing in `browser-extension/gemini-web/gemini.mjs` adapt:

- [lobner/gemini-usage](https://github.com/lobner/gemini-usage), revision `89c23ef416e073395903a6c280eb0e25a0f293cf`: Copyright (c) 2026 Søren Løbner. MIT License; the same license text below applies. The local bridge, pairing and query scheduling are implemented separately for CodePet.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
