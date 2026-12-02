# 扩展服务商与本地化

**简体中文** | [English](en/ADDING_PROVIDERS.md)

## 注册接口

本项目支持通过修改源码添加适配器，不提供运行时安装第三方脚本的插件功能。通用调度、设置、详情和任务栏均读取 ProviderRegistry，不包含内置服务商清单。

新增模块应提供 id、nameKey、defaultEnabled、icon、windows，以及 query 和 parse 方法。可选提供 setEnabled、invalidate、dispose、onFailure 生命周期方法；需要因查询失败清除预检缓存时使用 onFailure，不在 parse 中操作缓存。每个周期声明 id、labelKey、shortLabelKey、durationMs 和 resetMode。resetMode 为 fixed 时允许按固定时长本地推进；none 不在截止后假定恢复。

示例结构如下，query 的具体读取逻辑由新服务商模块实现：

```javascript
module.exports = {
  id: 'exampleVendor',
  nameKey: 'provider.exampleVendor',
  defaultEnabled: false,
  icon: { type: 'letter', text: 'E', color: '#94A3B8' },
  windows: [
    { id: 'daily', labelKey: 'period.daily', shortLabelKey: 'period.shortDaily',
      durationMs: 86400000, resetMode: 'fixed' },
  ],
  async query({ signal }) {
    // 使用受限的来源读取方法，并响应取消；不自行轮询。
    return readOfficialQuota({ signal });
  },
  parse(raw) {
    // 纯函数：核验来源字段并转换，不能发请求或读凭据。
    return { windows: [{ windowId: 'daily', remainingPercent: raw.remaining,
      resetAt: raw.resetTimestamp }] };
  },
};
```

在创建注册表的位置增加 `registry.register(require('./providers/example-vendor'))`，或在内置适配器工厂的注册位置注册。随后添加资源键与测试。无需修改 renderer.js、usage-scheduler.js 或 windows-taskbar-host.cs。配置会保留扩展服务商已保存的布尔开关，调度器只执行已注册的模块。

## 数据契约

parse 返回 windows 数组；windowId 必须对应注册周期且不重复。remainingPercent 为 0～100 的有限数字；resetAt 为毫秒时间戳或带时区的 ISO 时间。缺失额度或时间可为 null，使整个周期不可用。可通过窗口 parseError 标记局部解析错误；无法定位窗口时抛出 QueryError('parse')。

关键结构改变时应明确报错；不要根据翻译、字段出现顺序或距重置时间猜周期。不要将真实凭据、原始响应或敏感诊断附加到公开结果。

可选 account 结构为 key、hasAuth、email、label、plan；key 用于身份一致性，不是访问令牌。浏览器等未核验来源应使用 source 的 key、label、accountVerified:false，不伪造已验证账号。当前统一周期模型针对百分比与固定时长；金额、绝对 token 数及不规则重置需要先扩展契约。

来源错误使用 usage-policy.js 的 QueryError，kind 包括 auth、permission、rate-limit、network、unavailable、account-changed、parse、aborted。限流可提供 retryAfterMs。查询开关、请求合并、冷却、退避和认证暂停统一由调度器执行。账号核验、受限读取方式及关闭时释放资源由适配器负责。

## 动态布局与图标

周期数量和服务商数量独立变化。尚未查询时按定义保留占位；关闭服务商时隐藏整组。短标签需适合小方框，建议 1～3 个字符。原生管道有 256 个总栏位的资源保护上限，不是固定业务栏位。

icon 支持 letter、star、image；缺失时使用通用 Q。image 的 dark/light 是 src/assets/agent-icons 内的文件名。新图片需记录来源和许可，不能把品牌素材默认视为项目 MIT 资源。

## 本地化维护

集中资源位于 src/i18n/locales。每种语言按额度模块、ui、pets 三份文件维护，由同一个 i18n/index.js 加载；目前语言为 zh-CN、en、ko。相同语言中的每个键只能归属一个文件，不依赖加载顺序覆盖。system 按系统语言匹配这三种语言，其他语言回退英文；修改语言后重启生效。具体维护方式与检查范围见[本地化资源维护](LOCALIZATION.md)。

新增文案使用稳定语义键和占位符，不拼接可翻译句子。主进程使用 t，页面使用启动快照中的资源；C# 接收已经翻译的文本。新增语言需要补齐所有键、保留占位符并扩展语言注册逻辑及设置选项。日期格式依当前界面语言。

浏览器扩展资源位于 browser-extension/gemini-web/_locales，使用 Chrome i18n 的 messages.json，当前默认 en。扩展与主应用独立运行，因此使用浏览器要求的资源格式。

## 验证要求

0.7.0 起，统一查询调度记录实际查询的开始、结果和耗时。适配器可在解析结果的 diagnostics，或 QueryError 选项的 diagnostics 中提供阶段诊断，统一由 src/query-diagnostics.js 筛选。只支持固定词表中的 stage／reason／format、HTTP 状态、计数及字段存在标志；不要传入原始错误文字、响应、URL、账号或凭据。未提供时仍记录查询结果，并区分 adapter-query 与 adapter-parse 的失败阶段。

提供原始响应样例与纯解析测试，覆盖缺失、重复、非法数值、未知结构和取消。用模拟账号验证身份变化与来源失败，不把别人的旧数据重新标为新账号。core.test.js 展示四家模拟服务商及 1/2/3/4 个周期的动态展示测试，native-protocol.test.js 验证真实 UTF-8 管道及坏消息恢复。

周期定义还可指定 pauseWhenFull:boolean，默认 false。为 true 时，原始额度恰为 100% 或本地固定周期归零后，展示为完整周期且不推算绝对重置时刻。此时 countdownPaused 为 true、resetAt 为 null，详情应显示待使用说明。不要通过舍入后的整数百分比判断；计时策略属于适配器元数据，不在通用界面按厂商名称分支。
