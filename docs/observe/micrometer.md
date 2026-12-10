---
level: 进阶
tags: [Micrometer, Prometheus, 指标, 基数]
summary: 四种指标类型选错就白埋、时间序列数是乘出来的，以及哪些指标开箱就有、哪些要自己加
---

# Micrometer 埋点与指标基数

> [!ABSTRACT] 一句话版本
> - 指标类型选错，数据埋了也用不了：用 Gauge 记耗时，只看得到最后一次。
> - 时间序列数是各个标签取值数**相乘**，再乘实例数——很容易一不小心就上百万。
> - 把 `userId` 这类高基数字段放进标签，是压垮监控系统最快的方式。

> [!NOTE] 分工
> 本页讲**指标怎么埋**；埋好之后怎么配告警在 [告警设计](#/observe/alerting)；怎么画在 [Grafana 面板与 PromQL 速查](#/ops/grafana-promql)。

## 一、四种指标类型

| 类型 | 适合记什么 | 怎么查 |
| --- | --- | --- |
| `Counter` | 只增不减的累计次数：请求数、错误数 | 查询时取 `rate()` 看速率 |
| `Gauge` | 可增可减的瞬时值：队列长度、连接池活跃数 | 直接看当前值 |
| `Timer` | 耗时的分布：接口响应时间 | 能算出 P50 / P95 / P99 |
| `DistributionSummary` | 非时间的分布：响应体大小、批次条数 | 同上 |

<figure class="fig">
<svg viewBox="0 0 760 314" class="dg" role="img" aria-label="图 1：四种 Micrometer 指标类型各自适合记录什么">
<text class="th" x="380" y="28" text-anchor="middle">四种类型，选错了数据就用不上</text>
<rect class="b1" x="40" y="62" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="79" text-anchor="middle" dominant-baseline="middle">Counter</text>
<text class="ta" x="230" y="84">只增不减的次数，查询时取 rate</text>
<rect class="b2" x="40" y="108" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="125" text-anchor="middle" dominant-baseline="middle">Gauge</text>
<text class="ta" x="230" y="130">可增可减的瞬时值，比如队列长度</text>
<rect class="b3" x="40" y="154" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="171" text-anchor="middle" dominant-baseline="middle">Timer</text>
<text class="ta" x="230" y="176">耗时的分布，能算出 P99</text>
<rect class="b5" x="40" y="200" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="217" text-anchor="middle" dominant-baseline="middle">DistributionSummary</text>
<text class="ta" x="230" y="222">非时间的分布，比如响应体大小</text>
<text class="ta" x="380" y="258" text-anchor="middle">最常见的错是用 Gauge 记耗时：只看得到最后一次</text>
<rect class="bg" x="40" y="272" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="289" text-anchor="middle" dominant-baseline="middle">Counter 也别拿来记「当前值」，它掉下来只说明进程重启了</text>
</svg>
<figcaption>图 1：类型决定了这条指标将来能回答什么问题</figcaption>
</figure>

两个最常见的误用：

**用 `Gauge` 记请求耗时。** Gauge 只保留最后一次采样的值，而 Prometheus 每 15 秒才拉一次——这 15 秒里的几百个请求，你只会看到最后那一个的耗时。P99 根本算不出来。耗时一律用 `Timer`。

**用 `Counter` 记当前在线数。** Counter 只增不减，Prometheus 把它掉下来解释成「计数器重置」（进程重启）。当前值要用 `Gauge`。

还有一个关于 `Gauge` 的陷阱：Micrometer 对被测对象持**弱引用**。

```java
// 错误：lambda 捕获的临时对象被 GC 后，指标变成 NaN
Gauge.builder("queue.size", () -> queue.size()).register(registry);

// 正确：传入一个长期存活的对象引用
Gauge.builder("queue.size", queue, Queue::size).register(registry);
```

指标突然变 `NaN` 并且怎么都查不出原因时，先看是不是这个。

## 二、基数是最大的雷

一条指标在 Prometheus 里不是一行数据，而是**每种标签组合各一条时间序列**。序列数是各标签取值数相乘：

<figure class="fig">
<svg viewBox="0 0 760 276" class="dg" role="img" aria-label="图 2：时间序列数由各标签取值数相乘得出">
<text class="th" x="380" y="28" text-anchor="middle">时间序列数是乘出来的，不是加出来的</text>
<rect class="b1" x="40" y="62" width="140" height="44" rx="8"/>
<text class="ts" x="110" y="78" text-anchor="middle" dominant-baseline="middle">method</text>
<text class="ts" x="110" y="96" text-anchor="middle" dominant-baseline="middle">5 种</text>
<text class="ts" x="195" y="84" text-anchor="middle" dominant-baseline="middle">×</text>
<rect class="b2" x="210" y="62" width="140" height="44" rx="8"/>
<text class="ts" x="280" y="78" text-anchor="middle" dominant-baseline="middle">uri</text>
<text class="ts" x="280" y="96" text-anchor="middle" dominant-baseline="middle">200 个</text>
<text class="ts" x="365" y="84" text-anchor="middle" dominant-baseline="middle">×</text>
<rect class="b3" x="380" y="62" width="140" height="44" rx="8"/>
<text class="ts" x="450" y="78" text-anchor="middle" dominant-baseline="middle">status</text>
<text class="ts" x="450" y="96" text-anchor="middle" dominant-baseline="middle">10 种</text>
<text class="ts" x="535" y="84" text-anchor="middle" dominant-baseline="middle">×</text>
<rect class="b5" x="550" y="62" width="170" height="44" rx="8"/>
<text class="ts" x="635" y="78" text-anchor="middle" dominant-baseline="middle">直方图桶</text>
<text class="ts" x="635" y="96" text-anchor="middle" dominant-baseline="middle">20 个</text>
<line class="la" x1="380" y1="110" x2="380" y2="132" marker-end="url(#arr-a)"/>
<rect class="b4" x="230" y="136" width="300" height="46" rx="9"/>
<text class="th" x="380" y="154" text-anchor="middle">单实例 20 万条序列</text>
<text class="ts" x="380" y="174" text-anchor="middle">50 个实例就是 1000 万条</text>
<text class="ta" x="380" y="208" text-anchor="middle">再往标签里塞一个 userId，这个数就没有上限了</text>
<rect class="bg" x="40" y="222" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="240" text-anchor="middle" dominant-baseline="middle">Prometheus 单实例通常撑到几百万序列，超了就是 OOM</text>
<text class="ts" x="380" y="260" text-anchor="middle" dominant-baseline="middle">uri 必须模板化成 /order/{id}，而不是 /order/12345</text>
</svg>
<figcaption>图 2：每多一个标签，序列数不是加一点，是乘一遍</figcaption>
</figure>

实践上三条规矩：

- **标签只放有限枚举。** 方法名、状态码、服务名、集群名可以；用户 ID、订单号、IP、完整 URL 不行。
- **URI 必须模板化。** Spring 的 `http_server_requests` 默认用 `@RequestMapping` 的模板（`/order/{id}`）。但如果你手写了 `registry.timer("api", "uri", request.getRequestURI())`，就把订单号带进标签了。
- **直方图桶数也算进乘法。** `Timer` 开启 `publishPercentileHistogram` 之后会产生几十个桶，等于把这条指标的序列数乘了几十倍。只给真正需要算分位数的接口开。

> [!WARNING] 基数爆炸是不可逆的
> 高基数的序列写进去之后，即使立刻改代码停止上报，那些序列仍然留在 TSDB 里直到过保留期。而 Prometheus 的内存占用和**活跃序列数**成正比——很可能在你改完之前它就先 OOM 了。所以这件事只能事前防，不能事后修。

## 三、哪些开箱就有，哪些要自己加

Spring Boot Actuator 加上 `micrometer-registry-prometheus` 之后，这些自动就有：

| 指标前缀 | 内容 |
| --- | --- |
| `http_server_requests` | 接口 QPS、耗时分布、状态码 |
| `jvm_memory_used_bytes` | 各内存区域用量，按 `area` 和 `id` 分 |
| `jvm_gc_pause_seconds` | GC 停顿次数与分布 |
| `jvm_threads_states_threads` | 各状态线程数 |
| `hikaricp_connections_*` | 连接池活跃、空闲、等待 |
| `process_cpu_usage` / `system_cpu_usage` | CPU |

真正要自己埋的是**业务指标**，而这才是出事时最有用的那一类：

```java
// 下单成功数 —— 技术指标全绿但这个掉了，照样是事故
Counter orderSuccess = Counter.builder("order.created")
    .tag("channel", channel)          // 渠道是有限枚举，可以做标签
    .register(registry);

// 外部依赖耗时 —— 把「慢」归因到具体依赖
Timer.builder("external.call")
    .tag("target", "payment-gateway")
    .publishPercentileHistogram()
    .register(registry);
```

一条经验：**技术指标回答「系统有没有坏」，业务指标回答「用户有没有受影响」**。只有前者的监控，会漏掉「接口 200 但返回的是空列表」这类故障。

## 深化：指标、日志、链路，各自只擅长一件事

三者常被并列成「可观测性三支柱」，但它们的成本结构完全不同，混用会很贵。

**指标便宜，但只能回答「有没有」和「多少」。** 一条时间序列一天的存储成本大约是几 KB，可以永久保留、任意聚合。代价是它丢掉了所有细节——你知道错误率涨到 2%，但不知道是哪些请求错了。

**日志贵，能回答「发生了什么」。** 一天上百 GB 是常态，所以保留期通常只有 7 到 30 天。它适合在已经定位到时间和范围之后去查细节。

**链路最贵，能回答「慢在哪一段」。** 全量采集的成本比日志还高，所以必须采样。

这决定了排查的正确顺序：**指标定位时间和范围 → 链路定位环节 → 日志定位细节**。反过来做就很痛苦——从几百 GB 日志里找「什么时候开始变慢的」，而这个问题看一眼指标图就有答案。

也决定了什么不该做：不要试图用日志算指标（从日志里统计 QPS，成本是直接埋一个 Counter 的几百倍），也不要试图用指标存细节（把请求参数放进标签，就是上一节那个基数爆炸）。

## 进阶：拉取模式下，指标的时间精度是假的

Prometheus 每 15 秒拉一次，这带来两个经常被忽略的后果。

**一、比抓取间隔短的事件会完全消失。** 一次 3 秒的 CPU 尖峰、一次 5 秒的连接池耗尽，很可能恰好落在两次抓取之间，监控上什么都看不到。所以「监控上没异常」不等于「没发生过」——这也是为什么 `Counter` 比 `Gauge` 可靠：Counter 累计了期间发生的全部，Gauge 只是一个瞬时快照。

遇到「用户说慢但监控很平」的情况，先想想是不是被抓取间隔平滑掉了。

**二、`rate()` 的时间窗口必须至少是抓取间隔的四倍。** `rate(x[1m])` 配 15 秒抓取，窗口内只有 4 个点，一旦丢一次抓取就只剩 3 个，曲线会出现剧烈毛刺。经验是写 `rate(x[5m])`，用更长的窗口换平滑。

代价是**响应变慢**：5 分钟窗口意味着一个突变要 2 到 3 分钟才在曲线上充分体现。所以告警的窗口选择本质是在「误报」和「迟报」之间取舍，这一点在下一页的多窗口告警里会被正面处理。

**三、分位数不能跨实例相加。** 这是直方图存在的理由。如果上报的是每个实例算好的 P99，那么十个实例的 P99 没有任何办法合并成全局 P99（平均几个 P99 在数学上没有意义）。必须上报直方图的桶，让 `histogram_quantile()` 在查询时从原始桶算——这也是前面说桶数会乘进基数的原因。两者是同一个权衡的两面。

## 常见坑

1. **用 `Gauge` 记耗时。** 只保留最后一次采样，算不出分位数。耗时一律用 `Timer`。
2. **把 `userId`、订单号、完整 URL 放进标签。** 序列数无上限，而且写进去之后无法回收，只能等过期。
3. **`Gauge` 的被测对象被 GC。** Micrometer 持弱引用，对象没了指标变 `NaN`。要传长期存活的引用。
4. **给所有 `Timer` 都开直方图。** 桶数乘进基数，几十倍地放大序列数。只给需要算分位数的开。
5. **只有技术指标没有业务指标。** 「接口 200 但返回空列表」这类故障，技术指标全绿。
6. **`rate()` 窗口等于抓取间隔。** 窗口内点太少，丢一次抓取曲线就剧烈抖动。至少取四倍。
7. **上报每个实例算好的分位数。** 跨实例无法合并，全局 P99 永远算不出来。要上报直方图桶。

## 自测题

> [!QUESTION] 为什么不能用 `Gauge` 记录接口耗时？
> Gauge 只保留最后一次采样的瞬时值，而 Prometheus 每 15 秒才拉一次。这 15 秒内的所有请求只会留下最后一个的耗时，分位数完全算不出来。应该用 `Timer`。

> [!QUESTION] 一个指标有 method（5 种）、uri（200 个）、status（10 种）三个标签，又开了 20 个直方图桶，50 个实例，一共多少条时间序列？
> 5 × 200 × 10 × 20 × 50 = 1000 万条。序列数是各标签取值数相乘再乘实例数，而 Prometheus 单实例通常只撑得住几百万条。

> [!QUESTION] 为什么说基数爆炸只能事前防、不能事后修？
> 高基数序列一旦写进去，即使立刻停止上报，它们仍然留在 TSDB 里直到过保留期。而内存占用和活跃序列数成正比，很可能在改完代码之前 Prometheus 就先 OOM 了。

> [!QUESTION] 为什么要上报直方图桶，而不是每个实例算好的 P99？
> 分位数不能跨实例合并——把十个实例的 P99 平均一下在数学上没有意义。只有上报原始桶，才能用 `histogram_quantile()` 在查询时算出全局分位数。代价是桶数会乘进基数。
