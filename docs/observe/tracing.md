---
level: 进阶
tags: [链路追踪, OpenTelemetry, 采样, span]
summary: 一条 trace 由什么构成、头部采样和尾部采样差在哪，以及为什么 1% 采样查不到偶发问题
---

# 链路追踪：span、采样与定位

> [!ABSTRACT] 一句话版本
> - 1% 的头部采样，对「偶尔超时」这类问题基本没用——慢请求有 99% 的概率被丢掉。
> - 尾部采样能把错误和慢请求全留下，代价是收集端要缓存完整 trace。
> - 看 trace 的正确姿势是看一批 span 的耗时分布，不是盯着一条看。

> [!NOTE] 分工
> 本页讲**跨服务怎么串、怎么采样**；单服务内的日志串联在 [日志体系](#/observe/logging)；指标与链路的分工在 [Micrometer 埋点与指标基数](#/observe/micrometer)。

## 一、一条 trace 是什么

- **trace**：一次完整的请求，有一个全局唯一的 `traceId`。
- **span**：trace 里的一个操作——一次 HTTP 调用、一次数据库查询、一段本地计算。每个 span 有自己的 `spanId` 和一个 `parentSpanId`。
- **上下文传播**：跨进程时靠 HTTP 头把 `traceId` 和当前 `spanId` 带过去。W3C 标准的头是 `traceparent`。

把一条 trace 的所有 span 按时间轴摊开，就是一张甘特图：

<figure class="fig">
<svg viewBox="0 0 760 280" class="dg" role="img" aria-label="图 1：一条 trace 的各个 span 按时间轴展开后的耗时分布">
<text class="th" x="380" y="28" text-anchor="middle">一条 trace 摊开，慢在哪一段一目了然</text>
<text class="ts" x="24" y="73" dominant-baseline="middle">HTTP 入口</text>
<rect class="b1" x="160" y="60" width="550" height="26" rx="5"/>
<text class="ts" x="435" y="73" text-anchor="middle" dominant-baseline="middle">1000 ms</text>
<text class="ts" x="24" y="107" dominant-baseline="middle">查用户服务</text>
<rect class="b2" x="171" y="94" width="55" height="26" rx="5"/>
<text class="ts" x="236" y="107" dominant-baseline="middle">100 ms</text>
<text class="ts" x="24" y="141" dominant-baseline="middle">查订单库</text>
<rect class="b4" x="231" y="128" width="413" height="26" rx="5"/>
<text class="ts" x="437" y="141" text-anchor="middle" dominant-baseline="middle">750 ms</text>
<text class="ts" x="24" y="175" dominant-baseline="middle">渲染返回</text>
<rect class="b2" x="649" y="162" width="55" height="26" rx="5"/>
<text class="ts" x="712" y="175" dominant-baseline="middle">100 ms</text>
<text class="ta" x="380" y="212" text-anchor="middle">750 毫秒花在订单库上，另外三段加起来只有 220</text>
<rect class="bg" x="40" y="226" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="244" text-anchor="middle" dominant-baseline="middle">单条 trace 定位个例，span 耗时的分布才定位系统性问题</text>
<text class="ts" x="380" y="264" text-anchor="middle" dominant-baseline="middle">所以看 trace 的正确姿势是看一批，而不是盯着一条</text>
</svg>
<figcaption>图 1：图上那根最长的条，就是这次请求该优化的地方</figcaption>
</figure>

Java 侧接入的两种方式：**探针**（启动时加 `-javaagent:opentelemetry-javaagent.jar`，零代码改动，自动给 HTTP、JDBC、Redis、消息中间件埋点）和 **SDK**（手工埋，灵活但工作量大）。绝大多数情况先上探针，只在需要给业务逻辑加自定义 span 时才补 SDK。

## 二、头部采样还是尾部采样

全量采集成本太高（trace 数据量通常比日志还大），所以必须采样。关键是**在哪一步决定采不采**。

<figure class="fig">
<svg viewBox="0 0 760 290" class="dg" role="img" aria-label="图 2：头部采样与尾部采样的决策时机与代价对比">
<text class="th" x="380" y="28" text-anchor="middle">决定在入口做，还是等 trace 跑完再做</text>
<rect class="bg" x="30" y="52" width="330" height="150" rx="10"/>
<text class="th" x="195" y="74" text-anchor="middle">头部采样</text>
<text class="ts" x="195" y="102" text-anchor="middle">入口掷一次骰子，1% 留下</text>
<text class="ts" x="195" y="126" text-anchor="middle">实现简单，开销最低</text>
<text class="ts" x="195" y="150" text-anchor="middle">慢请求有 99% 概率被丢掉</text>
<text class="ta" x="195" y="180" text-anchor="middle">偶发问题查不到</text>
<rect class="bg" x="400" y="52" width="330" height="150" rx="10"/>
<text class="th" x="565" y="74" text-anchor="middle">尾部采样</text>
<text class="ts" x="565" y="102" text-anchor="middle">先全收，trace 结束后再决定</text>
<text class="ts" x="565" y="126" text-anchor="middle">错误和慢的全留，正常的采样</text>
<text class="ts" x="565" y="150" text-anchor="middle">收集端要缓存完整 trace</text>
<text class="ta" x="565" y="180" text-anchor="middle">成本高，但查得到</text>
<text class="ta" x="380" y="234" text-anchor="middle">1% 的头部采样，对「偶尔超时」这类问题基本没用</text>
<rect class="bg" x="40" y="248" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="265" text-anchor="middle" dominant-baseline="middle">折中：错误和超过 P99 的请求全采，其余按 1% 抽</text>
</svg>
<figcaption>图 2：想查的恰恰是罕见请求，而头部采样对罕见最不友好</figcaption>
</figure>

算一下就知道头部采样的问题在哪：一千次请求里有三次超时，按 1% 采样，这三次被采中的概率各是 1%——**三次全被丢掉的概率是 97%**。而你想查的恰恰是这三次。

尾部采样把决策推迟到 trace 结束：收集器先把所有 span 缓存起来，等这条 trace 完整了，再按规则决定留不留。规则可以是「有错误就留」「总耗时超过 P99 就留」「正常的按 1% 抽」。

它的代价很具体：收集器要为每条在途 trace 维护内存缓冲（通常设几十秒的等待窗口），而且同一条 trace 的所有 span 必须路由到同一个收集器实例——所以收集层要按 `traceId` 做一致性哈希，部署复杂度上了一个台阶。

**什么时候值得上尾部采样？** 当你发现自己反复说「这个问题偶尔出现，但 trace 里找不到」的时候。在那之前，头部采样加上「错误请求强制采样」通常够用。

## 三、怎么用 trace 定位问题

常见的误用是出了问题就去翻单条 trace。单条 trace 只能告诉你「**这一次**慢在哪」，而它可能只是一个离群点。

更有用的做法是看聚合：

1. **先看 span 耗时的分布。** 按 span 名称分组，看每类 span 的 P50 / P99。系统性变慢会体现为某一类 span 的整体右移；个例问题只影响少数几条。
2. **再看拓扑。** 大部分 APM 能从 trace 自动画出服务依赖图，上面标着调用量和错误率。有时候问题是「多了一个本来不该有的调用」——比如 N+1 查询，在拓扑上表现为某条边的调用量比上游大了一百倍。
3. **最后才看单条。** 已经知道是哪类 span、哪个时间段之后，挑几条具体的 trace 看细节。

> [!TIP] N+1 查询在 trace 上一眼可见
> 一条 trace 里出现几十上百个同名的数据库 span，每个都只有几毫秒——这就是典型的 N+1。指标上它只表现为「接口有点慢」，日志里也看不出来，但在 trace 的甘特图上是一排密密麻麻的小条，非常显眼。

## 深化：链路断在哪，比链路本身更值得关注

接入 trace 之后最常见的抱怨是「链路断了，只能看到一半」。断点的位置其实很有规律：

**异步与线程池。** 和 MDC 一样的问题：上下文存在 ThreadLocal 里，换线程就丢。OpenTelemetry 的 javaagent 能自动处理常见的线程池和 `CompletableFuture`，但自建的线程池、自己实现的 `Executor` 包装器往往覆盖不到。

**消息队列。** 生产和消费是两次独立的处理，要靠消息头传播 `traceparent`。探针对主流客户端有支持，但自研的消息封装层通常会把头丢掉。

**定时任务与批处理。** 它们没有入口请求，所以要自己起一个新 trace。不处理的话这部分完全在链路之外——而定时任务恰恰是很多故障的源头。

**跨团队边界。** 对方服务没接入，或者接入的是另一套协议（老的 `b3` 头 vs 新的 `traceparent`）。这种时候链路会在边界处断成两截，两边各看各的。

值得注意的是：**断链本身就是一条有用的信息**。如果一个服务的 trace 总是断在某个调用之后，那说明那个下游要么没接入、要么上下文传播有问题——这是架构可观测性的一张地图，比「某条 trace 慢了」更有长期价值。

## 进阶：采样率和「能发现什么」之间的换算

这一点和金丝雀的样本量计算是同一类问题，可以直接算：

```text
想观察的事件：某接口 P99 超时，发生率 0.3%
采样率：1%
QPS：500

每秒被采样的请求数     = 500 × 1% = 5
其中超时的期望        = 5 × 0.3% = 0.015 条/秒
平均多久能采到一条超时 = 1 / 0.015 ≈ 67 秒
```

67 秒采到一条，看起来还行。但如果发生率降到 0.01%（万分之一），同样的采样率要 **33 分钟**才能采到一条——而你通常是在故障已经结束之后才去查的，那时候回溯窗口里可能一条都没有。

由此得出三条可操作的规则：

- **错误请求永远 100% 采样。** 它们本来就稀少，采样的意义不大，而它们的信息密度最高。OpenTelemetry 的 `ParentBased` + 自定义 sampler 可以做到。
- **按接口分别设采样率。** 核心接口 10%，高频次要接口 0.1%。统一一个采样率必然在某一头浪费。
- **先算再定。** 定采样率之前先问「我想发现的事件发生率是多少、能接受多久采到一条」，倒推出采样率。拍一个 1% 然后抱怨查不到问题，是最常见的浪费。

## 常见坑

1. **1% 头部采样然后指望查偶发问题。** 千分之三的超时，三次全丢的概率是 97%。错误请求要强制采样。
2. **自建线程池让链路断掉。** 探针覆盖不到的线程池要手工传播上下文。
3. **定时任务完全在链路之外。** 它们没有入口请求，需要主动创建 trace。
4. **出问题就翻单条 trace。** 单条只能说明个例，系统性问题要看 span 耗时的分布。
5. **给所有 span 加大量属性。** trace 的存储成本和属性量成正比，而且高基数属性同样会拖垮后端。
6. **新旧传播协议混用。** 一半服务用 `b3`、一半用 `traceparent`，链路在边界处断成两截。
7. **拍脑袋定采样率。** 先算「想发现的事件发生率」和「能接受多久采到一条」，再倒推采样率。

## 自测题

> [!QUESTION] 千分之三的请求超时，采样率 1%，大概率能在 trace 里找到吗？
> 不能。三次超时各有 1% 的概率被采中，三次全被丢掉的概率约 97%。头部采样对罕见事件最不友好，而罕见事件恰恰是最想查的。要对错误和慢请求强制采样。

> [!QUESTION] 尾部采样的代价是什么？
> 收集器要缓存每条在途 trace 直到它结束（通常设几十秒窗口），内存开销大；而且同一条 trace 的所有 span 必须路由到同一个收集器实例，收集层要按 traceId 做一致性哈希，部署复杂度明显上升。

> [!QUESTION] 链路最容易在哪些地方断？
> 自建线程池和异步调用（上下文在 ThreadLocal 里）、消息队列（要靠消息头传播）、定时任务（没有入口请求）、跨团队边界（对方未接入或用了不同的传播协议）。

> [!QUESTION] N+1 查询在指标、日志、trace 里分别是什么样子？
> 指标上只表现为「接口有点慢」，日志里基本看不出来，但在 trace 的甘特图上是一排几十上百个同名的数据库 span，每个只有几毫秒——非常显眼。这是 trace 相对另外两者的典型优势场景。
