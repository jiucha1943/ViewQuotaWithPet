# 动画资源包规格 v1

0.2.0 的导入入口为设置 → 角色与动画 → 导入角色 ZIP。资源仅包含数据与图片，不执行包内脚本。包内其他说明可随 ZIP 保留，但应用仅复制已引用的图片与规范化描述，不复制任意文件。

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

id 是 1～64 位小写英文字母、数字或连字符，首位为字母或数字。显示名称必填、最多 100 字符。图片引用须为包内相对路径。qingya 为内置保留 ID，相同 ID 不覆盖已有角色。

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

## 本项目专属包

保留上述完整九行资源，额外放置 viewquota.json。省略任一专属片段时按动画行为表回退；文件存在但内容不合法时拒绝整个导入，不默默忽略错误。

```json
{
  "format": "viewquotawithpet",
  "version": 1,
  "animations": {
    "UseUp": {
      "sheet": "extras.png",
      "frames": [
        {"x":0,"y":0,"width":192,"height":208,"durationMs":150},
        {"x":192,"y":0,"width":192,"height":208,"durationMs":280}
      ]
    }
  }
}
```

sheet 相对 pet.json 所在目录，可指向基础图集或额外 PNG/WebP。v1 每帧固定 192×208；x/y 为左上角像素坐标，非负整数且不得越界。每片段 1～120 帧，单帧时长 16～5000 毫秒，片段总长不超过 60 秒。额外图集不要求八列九行。

可用名称：Idle、DragRight、DragLeft、Waving、Jumping、Failed、Running、UseUp、LongBreak、EndBreak，区分大小写。未知名称、未知格式版本明确拒绝。循环与打断策略由播放器统一决定，资源包不能改变优先级或触发网络请求。

UseUp → failed、LongBreak → waiting、EndBreak → jumping。完整映射在 src/pets/contract.js；新增语义必须同时登记回退和播放器语义，旧包无需补文件便有可播放片段。事件逻辑、优先级及默认恢复见 [动画行为](ANIMATION_PLAN.md)。

## 导入与副本

ZIP 和总解压数据各不超过 32 MiB，最多 128 个条目；JSON 不超过 64 KiB。图集单边不超过 8192 像素，引用图片总计不超过 1600 万像素。拒绝加密、路径穿越、绝对路径、符号链接、重复文件名和损坏的 CRC。Windows 不区分大小写的重名也拒绝。

图片在本地校验；WebP 用临时隐藏浏览器窗口解码，再保存为应用分配名称的 PNG。完成校验后以临时目录提交为独立副本，失败不改变当前角色。选择角色、缩放和鼠标交互不联网。

内置 Qingya 随应用提供。导入包属于用户自己的素材，不因被导入而改为 MIT；自行分发资源时须保留适用来源与许可。本项目不预装 Nappy Owl，其 ZIP 仅用于本地验收。
