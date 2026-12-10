---
level: 进阶
tags: [日志, 结构化, MDC, TraceId, 日志量]
summary: 为什么要输出 JSON、TraceId 在线程池里是怎么丢的，以及日志量和成本是算得出来的
---

# 日志体系：结构化、串联与成本

> [!ABSTRACT] 一句话版本
> - MDC 存在 ThreadLocal 里，换线程就丢——而最关键的那条日志往往就在异步线程里。
> - 日志量是算得出来的：1000 QPS 的服务一天轻松上百 GB。
> - 错误日志全留、高频成功日志采样，是性价比最高的一刀。

> [!NOTE] 分工
> 本页讲**日志本身**；跨服务怎么串起来在 [链路追踪](#/observe/tracing)；指标与日志的分工在 [Micrometer 埋点与指标基数](#/observe/micrometer)。

## 一、结构化日志：为什么要输出 JSON

传统的日志行是给人看的：

```text
2024-06-01 10:23:45.123 INFO [order-service] 用户 10086 下单成功，金额 299.00，耗时 45ms
```

采集端要用正则把字段抠出来。这件事有三个麻烦：正则写起来脆弱（消息改一个字就失配）、解析本身消耗 CPU、而且不同人写的日志格式各不相同，每种都要配一条正则。

结构化日志直接输出字段：

```json
{"ts":"2024-06-01T10:23:45.123+08:00","level":"INFO","service":"order-service",
 "traceId":"4bf92f...","userId":10086,"amount":299.00,"costMs":45,"msg":"下单成功"}
```

采集端零解析，查询时可以直接 `costMs > 1000` 这样过滤——而不是对一行文本做全文匹配。Logback 配 `LogstashEncoder` 或 `JsonEncoder` 几行就能开。

> [!TIP] 保留一个人读的格式
> 本地开发和容器日志用 JSON 很难读。常见做法是按环境切换：本地用 pattern 格式，线上用 JSON。Spring Boot 里用 `logback-spring.xml` 的 `<springProfile>` 区分即可。

## 二、TraceId 在哪里会断

MDC（Mapped Diagnostic Context）的实现是 `ThreadLocal`。这决定了它的边界：**只要换了线程，它就不在了。**

<figure class="fig">
<svg viewBox="0 0 760 274" class="dg" role="img" aria-label="图 1：MDC 在同线程内有效，提交到线程池后 traceId 丢失">
<text class="th" x="380" y="28" text-anchor="middle">换了线程，traceId 就丢了</text>
<text class="ts" x="24" y="80" dominant-baseline="middle">同一线程</text>
<rect class="b2" x="90" y="62" width="170" height="36" rx="8"/>
<text class="ts" x="175" y="80" text-anchor="middle" dominant-baseline="middle">入口设置 MDC</text>
<line class="l" x1="260" y1="80" x2="278" y2="80" marker-end="url(#arr)"/>
<rect class="b2" x="280" y="62" width="170" height="36" rx="8"/>
<text class="ts" x="365" y="80" text-anchor="middle" dominant-baseline="middle">业务方法</text>
<line class="l" x1="450" y1="80" x2="468" y2="80" marker-end="url(#arr)"/>
<rect class="b2" x="470" y="62" width="170" height="36" rx="8"/>
<text class="ts" x="555" y="80" text-anchor="middle" dominant-baseline="middle">日志带 traceId</text>
<text class="ta" x="660" y="85">正常</text>
<line class="ld" x1="24" y1="114" x2="736" y2="114"/>
<text class="ts" x="24" y="160" dominant-baseline="middle">异步线程</text>
<rect class="b2" x="90" y="142" width="170" height="36" rx="8"/>
<text class="ts" x="175" y="160" text-anchor="middle" dominant-baseline="middle">入口设置 MDC</text>
<line class="l" x1="260" y1="160" x2="278" y2="160" marker-end="url(#arr)"/>
<rect class="b4" x="280" y="142" width="170" height="36" rx="8"/>
<text class="ts" x="365" y="160" text-anchor="middle" dominant-baseline="middle">提交到线程池</text>
<line class="l" x1="450" y1="160" x2="468" y2="160" marker-end="url(#arr)"/>
<rect class="b4" x="470" y="142" width="170" height="36" rx="8"/>
<text class="ts" x="555" y="160" text-anchor="middle" dominant-baseline="middle">traceId 是空的</text>
<text class="ta" x="660" y="165">断了</text>
<text class="ta" x="380" y="202" text-anchor="middle">MDC 存在 ThreadLocal 里，换线程就不在了</text>
<rect class="bg" x="40" y="216" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="234" text-anchor="middle" dominant-baseline="middle">解法：用 TaskDecorator 或能传递上下文的线程池包装器</text>
<text class="ts" x="380" y="254" text-anchor="middle" dominant-baseline="middle">没有 traceId 的那条日志，往往恰好是最关键的那条</text>
</svg>
<figcaption>图 1：断链的位置很固定，但症状是「偏偏查不到那一段」</figcaption>
</figure>

会断的地方有四类，按出现频率排：

1. **`@Async` 和自建线程池。** 最常见。
2. **`CompletableFuture.supplyAsync()`** 默认走 `ForkJoinPool.commonPool`。
3. **响应式链路**（WebFlux、Reactor）——线程切换由调度器决定，不止一次。
4. **消息消费端。** 生产和消费是两个进程，MDC 当然不会跟过去，要靠消息头传。

前两类的修法是给线程池包一层：

```java
// Spring 的 TaskDecorator：提交任务时复制 MDC，执行完清理
executor.setTaskDecorator(runnable -> {
    Map<String, String> ctx = MDC.getCopyOfContextMap();
    return () -> {
        if (ctx != null) MDC.setContextMap(ctx);
        try { runnable.run(); } finally { MDC.clear(); }
    };
});
```

注意 `finally` 里的 `MDC.clear()`：线程池的线程是复用的，不清理就会把上一个请求的 traceId 带给下一个请求——这比丢了更糟，因为它会让两个不相关的请求在日志里看起来是同一条链路。

消息队列那类只能手工传：生产时把 traceId 放进消息头，消费时取出来塞回 MDC。

## 三、日志量是算得出来的

<figure class="fig">
<svg viewBox="0 0 760 282" class="dg" role="img" aria-label="图 2：按 QPS 推算日志量与实际存储成本">
<text class="th" x="380" y="28" text-anchor="middle">日志量是算出来的，不是「看着挺多」</text>
<rect class="b1" x="40" y="62" width="140" height="44" rx="8"/>
<text class="ts" x="110" y="78" text-anchor="middle" dominant-baseline="middle">1000 QPS</text>
<text class="ts" x="110" y="96" text-anchor="middle" dominant-baseline="middle">请求量</text>
<text class="ts" x="195" y="84" text-anchor="middle" dominant-baseline="middle">×</text>
<rect class="b2" x="210" y="62" width="140" height="44" rx="8"/>
<text class="ts" x="280" y="78" text-anchor="middle" dominant-baseline="middle">3 条</text>
<text class="ts" x="280" y="96" text-anchor="middle" dominant-baseline="middle">每请求日志数</text>
<text class="ts" x="365" y="84" text-anchor="middle" dominant-baseline="middle">×</text>
<rect class="b3" x="380" y="62" width="140" height="44" rx="8"/>
<text class="ts" x="450" y="78" text-anchor="middle" dominant-baseline="middle">500 字节</text>
<text class="ts" x="450" y="96" text-anchor="middle" dominant-baseline="middle">单条大小</text>
<text class="ts" x="535" y="84" text-anchor="middle" dominant-baseline="middle">=</text>
<rect class="b5" x="550" y="62" width="170" height="44" rx="8"/>
<text class="ts" x="635" y="78" text-anchor="middle" dominant-baseline="middle">1.5 MB/s</text>
<text class="ts" x="635" y="96" text-anchor="middle" dominant-baseline="middle">原始写入量</text>
<line class="la" x1="380" y1="110" x2="380" y2="132" marker-end="url(#arr-a)"/>
<rect class="b4" x="190" y="136" width="380" height="66" rx="9"/>
<text class="th" x="380" y="156" text-anchor="middle">一天 126 GB</text>
<text class="ts" x="380" y="180" text-anchor="middle">索引按 1.5 倍膨胀，再加一个副本，约 380 GB 每天</text>
<text class="ta" x="380" y="228" text-anchor="middle">能降的只有三个方向：少打、采样、缩短保留期</text>
<rect class="bg" x="40" y="242" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="259" text-anchor="middle" dominant-baseline="middle">错误日志全留，高频成功日志采样，这是性价比最高的一刀</text>
</svg>
<figcaption>图 2：一个中等服务一年的日志存储，常常比它的业务数据还贵</figcaption>
</figure>

算完这笔账之后，几条规则就变得很自然：

- **成功路径的 INFO 日志采样。** 一百条成功记录里留一条就够复现流程，错误和慢请求 100% 保留。
- **不要在循环里打日志。** 一次导入十万条数据，循环里一条 `log.info` 就是十万行。
- **用占位符而不是字符串拼接。** `log.debug("x={}", obj)` 在 DEBUG 关闭时不会做拼接；`log.debug("x=" + obj)` 会——这既是日志量问题，也是前面说过的分配速率问题。
- **保留期分层。** 热数据 7 天放在能快速查询的存储，之后转冷存或直接归档到对象存储。

> [!CAUTION] 日志里不要出现这些
> 手机号、身份证、银行卡、完整 token、密码、密钥、完整请求体。日志的访问面比数据库宽得多（开发、运维、采集系统、备份），一旦写进去就很难收回。需要排查时打脱敏后的值或哈希。

## 深化：动态调日志级别，比加日志有用

线上出问题时最想要的是 DEBUG 日志，但平时开着 DEBUG 不现实——量能翻十倍。于是常见的做法是「改配置、重新发布、复现问题」，而重启本身往往就让现场消失了。

Spring Boot Actuator 自带一个端点可以**运行时**改级别，不用重启：

```bash
# 只把某个包调到 DEBUG
curl -X POST http://localhost:8080/actuator/loggers/com.example.order \
  -H 'Content-Type: application/json' \
  -d '{"configuredLevel":"DEBUG"}'

# 查完改回去
curl -X POST http://localhost:8080/actuator/loggers/com.example.order \
  -H 'Content-Type: application/json' \
  -d '{"configuredLevel":null}'
```

Arthas 的 `logger --name com.example.order --level debug` 效果一样，适合 Actuator 端点没开的场景。

两条注意：**调完要记得改回来**（否则几天后发现日志费涨了一倍），以及**尽量只调到包级别**而不是 root（root 调 DEBUG 会把所有框架的日志全部打开，量大到自己把自己淹没）。

这个能力改变了日志的设计取舍：既然 DEBUG 可以随时打开，就不必把大量细节塞进 INFO。**INFO 只记状态变化和关键分支，细节留给 DEBUG**，平时的量就能压下来。

## 进阶：日志采集链路本身也会丢日志

把日志写出去只是第一步，它还要经过采集、传输、索引才能被查到。这条链路上每一跳都可能丢，而且丢得很安静。

**第一跳，应用到文件。** 异步 appender 有队列，队列满了的默认行为是**丢弃**。Logback 的 `AsyncAppender` 默认 `discardingThreshold` 是队列容量的 20%——队列用到 80% 时就开始丢 TRACE / DEBUG / INFO，只保留 WARN 和 ERROR。这个设计是对的（保护应用不被日志拖垮），但要知道它存在，否则会困惑「这条 INFO 明明打了为什么没有」。

配置时的权衡：`neverBlock=true` 永不阻塞业务线程但会丢；`false` 保证不丢但日志卡住时业务线程也跟着卡。在线服务通常选前者。

**第二跳，文件到采集器。** 文件轮转时如果采集器还没读完旧文件，剩下的就丢了。轮转策略要留足余量，别配成「超过 10 MB 立刻切、只保留 2 个」。

**第三跳，采集器到存储。** 后端写入压力大时会反压或丢弃。这一跳通常有缓冲和重试，但缓冲是有上限的。

所以有一条很实际的建议：**不要把日志当成可靠的事实来源**。对账、计费、审计这类不能丢的事情要走数据库或消息队列，日志只用来排查。把「用日志统计订单量」这种做法当成警告信号——它既贵，又不可靠。

## 常见坑

1. **`@Async` 之后 traceId 丢了。** MDC 基于 ThreadLocal，换线程就没了。要给线程池配 `TaskDecorator`。
2. **复制 MDC 之后不清理。** 线程复用会把上一个请求的 traceId 带给下一个，两条不相关的链路在日志里混成一条。
3. **用字符串拼接而不是占位符。** DEBUG 关闭时仍然执行拼接，既浪费 CPU 又推高分配速率。
4. **循环里打日志。** 一次批处理能产生几十万行。
5. **日志里打敏感信息。** 日志的访问面比数据库宽得多，写进去就很难收回。
6. **以为日志不会丢。** 异步队列满了会丢低级别日志，文件轮转、采集缓冲都可能丢。别拿日志做对账。
7. **临时调成 DEBUG 之后忘了改回来。** 几天后日志量和费用一起翻倍。

## 自测题

> [!QUESTION] 为什么 `@Async` 方法里的日志没有 traceId？
> MDC 基于 ThreadLocal，异步执行换了线程，上下文就不在了。解法是给线程池配 `TaskDecorator`，提交时复制 MDC、执行完在 `finally` 里清理——不清理会把上一个请求的 traceId 带给下一个。

> [!QUESTION] 1000 QPS、每请求 3 条日志、每条 500 字节，一天多少日志？实际存储呢？
> 原始 1.5 MB/s，一天约 126 GB。再算上索引膨胀（约 1.5 倍）和副本，实际占用约 380 GB 每天。这个量级决定了采样和分层保留不是可选项。

> [!QUESTION] 线上要看 DEBUG 日志，又不能重启，怎么办？
> 用 Actuator 的 `/actuator/loggers/{包名}` 端点运行时改级别，或者 Arthas 的 `logger` 命令。只调到包级别而不是 root，查完记得改回去。

> [!QUESTION] 为什么说不能拿日志做对账？
> 采集链路上每一跳都可能丢：异步 appender 队列满了会主动丢弃低级别日志、文件轮转可能让采集器读不完、采集器到存储的缓冲也有上限。不能丢的数据要走数据库或消息队列。
