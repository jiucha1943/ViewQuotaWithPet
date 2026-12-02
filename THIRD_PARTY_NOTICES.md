# 项目来源与第三方声明

**简体中文** | [English](THIRD_PARTY_NOTICES.en.md)

## CodePet 来源与实际复用

ViewQuotaWithPet 从 [nokryong/CodePet](https://github.com/nokryong/CodePet) 的本地修改版发展而来，独立维护，不是原项目或各服务商的官方版本。感谢 CodePet 原作者与贡献者提供的基础工作。

Copyright (c) 2026 CodePet contributors

CodePet 的完整 MIT 许可保留在 [LICENSE](LICENSE)。迁入基线为本地提交 8b26540d9e191904796340a916bf0e625ed718cc，不表示该提交可在上游公开仓库找到。

实际复用了额度调度、Codex 官方 CLI 读取、AGY 受限 CLI 与身份辅助程序、Gemini 浏览器桥接与网页解析、Windows 任务栏绘制及相关测试。新项目重新组织了应用入口、设置、资源、统一额度模型和可扩展注册接口。没有迁入旧项目角色、工作状态监测或其他服务商功能；0.2.0 的动画播放器与额度事件层在新项目中实现。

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

## Moonstar 内置角色与导入素材

从 0.5.2 起，内置角色为项目作者提供的“星月猫 · Moonstar”，来自 moonstar-viewquota-v1-useredit.zip。基础图集、扩展图集、v3 片段清单及时长按原包保留；pet.json 的 ID 规范化为应用稳定的 builtin 标识。来源元数据、原 ZIP 与原文件／当前文件 SHA-256 记录在 src/assets/pets/builtin/provenance.json；同目录 SOURCES.txt 在首发前补充了作者确认的生成来源和素材许可。

项目作者于 2026-12-02 确认：参考图由作者在另一 AI 对话中通过原创文字描述生成，没有使用第三方参考素材；作者确认后的新概念与动画使用 OpenAI 内置图像生成工具于 2026-12-01 制作，后续做确定性的去底、提取和图集组织。作者同日明确同意将本项目内置的星月猫图片与动画按 MIT 许可提供，允许修改与再分发，完整许可见 LICENSE 及素材目录内 SOURCES.txt。本角色不是 OpenAI 官方角色或商标。

此前版本使用用户提供的 Qingya 玉色小龙，采用最终清理边色图集前九行的无损裁切；0.5.2 起不再随包预装，历史来源记录保留在版本历史中。

Nappy Owl ZIP 由用户提供，仅用于本地导入、重启恢复与删除验收，不随应用预装或分发。用户导入的其他素材保留各自权利与许可。

## MIT-licensed components

The Windows taskbar renderer adapts the layered-window rendering approach from:

- [RHPLUSSEUNG/codex-usage-monitor](https://github.com/RHPLUSSEUNG/codex-usage-monitor): Copyright (c) 2026 RHPLUSSEUNG
- [upstream-ray/codex-usage-monitor](https://github.com/upstream-ray/codex-usage-monitor): Copyright (c) 2025 Craig Constable

ZIP 读取运行组件及内含改编代码也适用下方完整 MIT 文本：

- [yauzl](https://github.com/thejoshwolfe/yauzl) 3.4.0：Copyright (c) 2014 Josh Wolfe。
- [pend](https://github.com/andrewrk/node-pend) 1.2.0，以及 yauzl 内含改编的 fd-slicer：Copyright (c) 2014 Andrew Kelley。
- yauzl 内含 CRC32 代码改编自 [buffer-crc32](https://github.com/brianloveswords/buffer-crc32) v0.2.13：Copyright (c) 2013 Brian J. Brennan。

All components listed in this section are licensed under the MIT License:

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
