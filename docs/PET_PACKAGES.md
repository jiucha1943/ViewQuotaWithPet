# 动画资源包规格：通用九行与专属 v3

**简体中文** | [English](en/PET_PACKAGES.md)

当前 0.6.0 的导入入口为设置 → 角色与动画 → 导入角色 ZIP。资源仅包含数据与图片，不执行包内脚本。包内其他说明可随 ZIP 保留，但应用仅复制基础图集、声明的扩展图集与规范化描述，不复制任意文件。面向资源作者的完整步骤见 [创建与组织动画资源包](CREATING_PET_PACKAGES.md)。

动画名采用帕斯卡命名，例如 UseUp；片段名采用小写连字符命名，例如 use-up。动画定义负责目标片段和循环等播放属性，片段资源整体保存图片、帧和时长。符合下述规格的通用九行 ZIP 可直接导入，无需增加专属描述文件；专属 v1／v2 不再支持，不提供旧坐标描述兼容转换。

## 通用九行包

ZIP 根目录（或唯一角色所在的子目录）放置 pet.json 与其引用的 PNG/WebP：

```json
{
  "id": "my-pet",
  "displayName": "My Pet",
  "description": "Optional description",
  "spritesheetPath": "spritesheet.webp"
}
```

id 是 1～64 位小写英文字母、数字或连字符，首位为字母或数字。显示名称必填、最多 100 字符。图片引用须为包内相对路径。builtin 为内置保留 ID，qingya 为旧配置迁移保留别名，均不能导入；相同 ID 不覆盖已有角色。

图集尺寸固定 1536×1872，八列九行；每格 192×208，透明背景。按从上到下的顺序：idle、running-right、running-left、waving、jumping、failed、waiting、running、review。每行动作从第零列连续排列，允许 1～8 个非空帧，未使用的尾格必须完全透明，不允许中间空格或整行动作缺失。有效帧数从透明度识别：Qingya 为 6/8/8/4/5/8/6/6/6；实测 Nappy Owl 待机为八帧，同样兼容。

所有动作使用完整格，锚点为格的底部中心；应用不逐帧裁出角色轮廓或改变位置，制作资源时须自行保持脚底基线与动作留白一致。

默认时序单位为毫秒：

| 基础动作 | 常用帧数 | 帧时序 |
| --- | --- | --- |
| idle | 6 | 280,110,110,140,140,320 |
| running-right / running-left | 8 | 120×7,220 |
| waving | 4 | 140×3,280 |
| jumping | 5 | 140×4,280 |
| failed | 8 | 140×7,240 |
| waiting | 6 | 150×5,260 |
| running | 6 | 120×5,220 |
| review | 6 | 150×5,280 |

帧数变化时保留末帧停顿，前面的帧按该行动作时序取值，超过常用帧数的中间帧沿用末个中间帧时长。例如八帧 idle 为 280,110,110,140,140,140,140,320。通用 pet.json 不从字段名称或图片文件名猜测额外动作。

## 本项目专属包 v3

保留上述完整九行资源，额外放置 viewquota.json。省略可选片段时沿注册的退化链寻找最近的已有片段；文件存在但内容不合法时拒绝整个导入，不将损坏片段当成缺失后退化。

```json
{
  "format": "viewquotawithpet",
  "version": 3,
  "atlases": ["extras_0.png", "extras_1.png"],
  "clips": {
    "use-up": {
      "atlas": 1,
      "row": 0,
      "frameDurationsMs": [150, 280]
    }
  }
}
```

atlases 为相对 pet.json 所在目录的 PNG/WebP 路径数组，最多 128 项且另受图片预算限制；图集号以数组顺序为准，从 0 开始，基础图集不自动占用该编号。row 为 0～8 的整数。每张扩展图集同样固定 1536×1872、八列九行、单格 192×208；从左连续识别 1～8 个有效帧。未引用的行允许全空，引用空行拒绝导入；所有声明图集的所有非空行均检查连续性。多个片段可引用同一行，时序独立。

frameDurationsMs 可省略或为空数组，扩展片段默认每帧 155 ms。数组超长截断、尾部不足补默认值；仅实际采用的项须为 16～5000 ms 的整数，不自动增加末帧停顿。图集行号和退化目标都不决定该时序。基础九行继续采用上述原有时序。片段对象仅允许 atlas、row、frameDurationsMs，不接受旧 sheet／frames。

当前 clips 可用名称：drag-right、drag-left、use-up、long-break、end-break、greeting、clicked、double-clicked、query、random1、random2。必须与应用注册的片段名一致，不接受 PascalCase、未知名称或未注册片段。基础九个片段必须由九行图集提供，不在 clips 中重复声明；要改变基础动作画面，修改九行图集对应行。专属描述不能改写应用退化表，也不能改变播放优先级或触发网络请求。

v3 从应用 0.5.0 引入，本文按当前 0.6.0 实现校准。资源管理器返回的实际片段包含自己的全部帧与时长；退化是整个片段替换。应用没有提供旧业务动画名 Waving／Jumping／Running 的兼容别名，但基础片段 waving／jumping／running 保持原名。

## 退化注册与动画定义

src/pets/contract.js 只维护九行图集契约与默认帧时序。src/pets/clip-resources.js 的 ClipRegistry 先注册固定九个根片段，根的退化目标为 null；之后新增片段只能指向已注册片段，不允许重复、自引用、未注册父节点或新增空退化根。当前十一条扩展路径为：

```text
drag-right → running-right
drag-left  → running-left
use-up     → failed
long-break → waiting
end-break  → jumping
greeting   → waving
clicked    → waving
double-clicked → jumping
query      → review
random1    → clicked → waving
random2    → double-clicked → jumping
```

ClipResources.findExit(target) 首先查找本体，再沿唯一祖先链查找；未知目标返回 null，不搜索兄弟或子节点。返回 sheet、frames、durationMs，以及 requested／resolved／path 诊断信息；不返回循环策略。它仅查询已载入索引，不读磁盘、不联网。A 退化至 B 后，图片、帧数、每帧时长与总时长均来自 B，不从 A 或退化根拼接时序；内部帧数组与帧对象冻结。

src/pets/animations.js 的 definitions 单独定义动画名、目标片段、循环、默认状态和拖动属性。播放器只通过目标片段调用资源管理器，保留业务名称的播放语义。例如 UseUp 使用 failed 时仍为单次，LongBreak 使用 waiting 时仍循环。设置预览展示整条实际解析路径。

新增片段时，在 clip-resources.js 的统一初始化列表末尾登记，例如 ["use-up-critical","use-up"]；主进程与预览共用同一份注册代码。资源包可以提供该已注册片段，但不会因此自动触发播放；还需要让某个动画定义指向它。若只请求 use-up，不会反向搜索 use-up-critical。新增业务动画还须登记动画定义、简体中文／英文／韩文本地化标签和事件请求。详细事件规则见 [动画行为](ANIMATION_PLAN.md)。

## 导入与副本

ZIP 和总解压数据各不超过 32 MiB，最多 128 个条目；JSON 不超过 64 KiB。基础图集和声明的扩展图集按不同文件累计不超过 1600 万像素，在统一规格下通常最多一张基础图集加四张扩展图集。拒绝加密、路径穿越、绝对路径、符号链接、重复文件名和损坏的 CRC。Windows 不区分大小写的重名也拒绝。

图片在本地校验；WebP 用临时隐藏浏览器窗口解码，再保存为应用分配名称的 PNG。托管描述仍保存 v3 图集数组与行号，重写图片路径，时长数组保存为补齐／截断后的有效数组，重载时不改变映射。完成校验后以临时目录提交为独立副本，失败不改变当前角色。选择角色、缩放和鼠标交互不联网。

内置“星月猫 · Moonstar”随应用提供，基础图集与扩展图集仍按本规格解析；来源和哈希在 src/assets/pets/builtin/provenance.json。导入包属于用户自己的素材，不因被导入而改为 MIT；自行分发资源时须保留适用来源与许可。本项目不预装 Nappy Owl，其 ZIP 仅用于本地验收。
