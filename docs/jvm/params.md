---
level: 进阶
tags: [JVM, 启动参数, 容器, MaxRAMPercentage]
summary: 容器里配堆的三种方式及其区别、必配的七个参数，以及一份可以直接抄的启动模板
---

# 启动参数怎么定

> [!ABSTRACT] 一句话版本
> - 容器里什么都不配，JDK 默认只拿 25% 的内存做堆——2 GB 的容器堆只有 512 MB。
> - `-Xmx` 固定值和 `MaxRAMPercentage` 百分比各有适用场景，区别在于「改 limit 时跟不跟着变」。
> - JVM 的内存上限必须**先于**容器 limit 触发，否则你永远拿不到现场。

> [!NOTE] 分工
> 本页讲**参数怎么写**；每块内存有多大、怎么算在 [JVM 内存都花在哪](#/jvm/memory-layout)；GC 相关参数在 [GC 选型与 GC 日志](#/jvm/gc)。

## 一、容器里配堆的三种方式

JDK 10 起 `UseContainerSupport` 默认开启，JVM 会读 cgroup 的 limit 而不是宿主机内存。但「能读到」不等于「配好了」：

<figure class="fig">
<svg viewBox="0 0 760 286" class="dg" role="img" aria-label="图 1：2 GB 容器下三种堆配置方式得到的堆大小对比">
<text class="th" x="380" y="28" text-anchor="middle">同样 2 GB 的容器，三种配法差一倍</text>
<text class="ts" x="24" y="79" dominant-baseline="middle">什么都不配</text>
<rect class="b4" x="150" y="62" width="140" height="34" rx="7"/>
<text class="ts" x="220" y="79" text-anchor="middle" dominant-baseline="middle">堆 512 MB</text>
<text class="ta" x="310" y="84">默认只取 25%，浪费一大半</text>
<text class="ts" x="24" y="123" dominant-baseline="middle">MaxRAMPercentage=50</text>
<rect class="b2" x="150" y="106" width="280" height="34" rx="7"/>
<text class="ts" x="290" y="123" text-anchor="middle" dominant-baseline="middle">堆 1024 MB</text>
<text class="ta" x="450" y="128">改 limit 会自动跟着变</text>
<text class="ts" x="24" y="167" dominant-baseline="middle">-Xmx1g</text>
<rect class="b1" x="150" y="150" width="280" height="34" rx="7"/>
<text class="ts" x="290" y="167" text-anchor="middle" dominant-baseline="middle">堆 1024 MB</text>
<text class="ta" x="450" y="172">固定值，改 limit 不会变</text>
<text class="ta" x="380" y="208" text-anchor="middle">两种配法都对，差别在「改容器规格时要不要改启动参数」</text>
<rect class="bg" x="40" y="222" width="680" height="56" rx="9"/>
<text class="ts" x="380" y="240" text-anchor="middle" dominant-baseline="middle">同一份制品跑多种规格，用百分比；规格固定且要精确控制，用固定值</text>
<text class="ts" x="380" y="258" text-anchor="middle" dominant-baseline="middle">最怕的是第一种：没人配，也没人发现堆只用了四分之一</text>
<text class="ts" x="380" y="272" text-anchor="middle" dominant-baseline="middle">表现是「内存看着很空，GC 却很频繁」</text>
</svg>
<figcaption>图 1：默认值不是「合理值」，它只是一个保守的兜底</figcaption>
</figure>

**什么都不配。** `MaxRAMPercentage` 默认 25%，2 GB 的容器堆只有 512 MB。症状很隐蔽：监控上内存使用率看着不高，GC 却频繁，吞吐上不去。这是容器化 Java 服务最常见的「性能问题」，而它其实是配置问题。

**用百分比。** `-XX:MaxRAMPercentage=50.0`（注意要写成浮点数）。好处是同一份启动命令能跑在 1 核 2 G 和 4 核 8 G 两种规格上，扩规格时不用改参数。适合用 Helm / Deployment 模板统一管理的场景。

**用固定值。** `-Xms1g -Xmx1g`。好处是精确，而且 `-Xms` 和 `-Xmx` 相等能避免运行期反复扩缩堆。适合规格固定、要按前一页那套减法精确算过的服务。

> [!TIP] -Xms 为什么要等于 -Xmx
> 堆扩容本身要申请内存并可能触发 Full GC，缩容还要把页还给操作系统，这些都是运行期的抖动来源。更要命的是在容器里：堆慢慢长大，某天在高峰期长到超过 limit，于是在**最不该挂的时候**被杀。设成相等等于启动时就把账结清。

## 二、七个必配的参数

| 参数 | 建议值 | 不配会怎样 |
| --- | --- | --- |
| `-Xms` / `-Xmx` | 相等，按内存账算 | 运行期抖动；容器里可能在高峰被杀 |
| `-XX:MaxMetaspaceSize` | 256m 起步 | 元空间无上限，类加载泄漏能吃光整台机器 |
| `-XX:MaxDirectMemorySize` | 按预算给，别留默认 | 默认等于 `-Xmx`，相当于一张空白支票 |
| `-Xss` | 512k ~ 1m | 默认 1 MB，高线程服务里这是几百 MB |
| `-XX:+HeapDumpOnOutOfMemoryError` | 必开 | OOM 现场丢失，只能等下一次 |
| `-XX:HeapDumpPath` | 指向**挂载卷** | 写在容器内，容器一删文件就没了 |
| `-Xlog:gc*` | 输出到文件并轮转 | 事后无法判断 GC 是不是元凶 |

还有两个按场景选的：

- **`-XX:+ExitOnOutOfMemoryError`**：OOM 后直接退出，让编排系统拉起一个干净的实例。适合无状态服务——一个 OOM 之后的 JVM 通常已经不可信，继续跑只会产生难以解释的错误。
- **`-XX:+AlwaysPreTouch`**：启动时就把堆页全部 touch 一遍。启动变慢（大堆可能慢几十秒），换来运行期没有缺页抖动。延迟敏感的服务值得，启动频繁的不值得。

## 三、一份可以直接抄的模板

以 2 GB limit、JDK 17、Spring Boot 服务为例：

```bash
java \
  -Xms1g -Xmx1g \
  -Xss512k \
  -XX:MaxMetaspaceSize=256m \
  -XX:MaxDirectMemorySize=256m \
  -XX:+UseG1GC -XX:MaxGCPauseMillis=200 \
  -XX:+HeapDumpOnOutOfMemoryError \
  -XX:HeapDumpPath=/data/dump \
  -XX:+ExitOnOutOfMemoryError \
  -Xlog:gc*:file=/data/log/gc.log:time,uptime,level:filecount=10,filesize=50M \
  -Duser.timezone=Asia/Shanghai \
  -jar app.jar
```

`/data` 必须是挂载出来的卷，否则最后两项等于没配。

> [!WARNING] 不要把参数写进镜像
> 把 `-Xmx` 固化在 Dockerfile 的 `ENTRYPOINT` 里，意味着换规格就要重新构建镜像，而这破坏了「同一个制品跑所有环境」。正确做法是用 `JAVA_OPTS` 环境变量注入，Dockerfile 里只写 `ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar /app.jar"]`。

<figure class="fig">
<svg viewBox="0 0 760 290" class="dg" role="img" aria-label="图 2：JVM 内存上限必须先于容器 limit 触发">
<text class="th" x="380" y="28" text-anchor="middle">两道闸，内层那道必须先到</text>
<rect class="bg" x="110" y="52" width="540" height="150" rx="12"/>
<text class="ts" x="130" y="72" dominant-baseline="middle">容器 limit 2048 MB</text>
<rect class="b1" x="150" y="88" width="460" height="96" rx="10"/>
<text class="ts" x="170" y="106" dominant-baseline="middle">JVM 各区域上限合计约 1840 MB</text>
<rect class="b2" x="190" y="122" width="380" height="46" rx="8"/>
<text class="ts" x="380" y="145" text-anchor="middle" dominant-baseline="middle">实际占用</text>
<line class="la" x1="380" y1="202" x2="380" y2="224" marker-end="url(#arr-a)"/>
<text class="ta" x="380" y="242" text-anchor="middle">占用先碰到内层：抛 OutOfMemoryError，留下堆转储</text>
<rect class="bg" x="40" y="252" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="269" text-anchor="middle" dominant-baseline="middle">碰到外层才停：被 SIGKILL，什么都不剩，只有一个退出码 137</text>
</svg>
<figcaption>图 2：两道闸之间那 200 MB 余量，买的是「出事时有证据」</figcaption>
</figure>

## 深化：参数里最该花时间的不是 GC，是上限

调参的注意力经常被 GC 吸走——换收集器、调停顿目标、改分区大小。但对绝大多数业务服务，**GC 参数给个合理默认就够了，真正值得逐项确认的是各区域的上限**。

原因是这两类参数的失败形态完全不同。GC 参数配得不理想，代价是性能差一点，监控上能看见，可以慢慢调；上限参数配错，代价是某天凌晨进程消失而且不留证据，排查成本是前者的几十倍。

把上限配全还有一个被低估的好处：**它让问题在正确的地方爆炸**。设了 `MaxMetaspaceSize`，类加载泄漏会抛 `Metaspace` 错误并带上堆栈；不设，它就表现为容器被杀，而你会先去怀疑堆。设了 `MaxDirectMemorySize`，Netty 的缓冲泄漏会抛 `Direct buffer memory`；不设，同样变成一个没有线索的 137。

**每一个上限参数都是一个断言：「这块内存不该超过这么多」。** 断言不成立时你希望收到一条带堆栈的报错，而不是一具尸体。

## 进阶：CPU 相关的参数也别忘了

内存之外，容器里还有一组和 CPU 有关的参数容易被漏掉，表现是「扩了 CPU 但没变快」。

**`-XX:ActiveProcessorCount`。** JVM 用可用处理器数决定很多默认值：GC 线程数、JIT 编译线程数、`ForkJoinPool.commonPool` 的并行度、Netty 的默认 IO 线程数。在容器里它读的是 cgroup 的 CPU quota 换算出的核数，而**`cpu.limit` 为 500m（半核）时会被算成 1**。如果你给的是 `requests: 500m, limits: 4`，JVM 很可能按 1 核来配线程数，于是四个核用不上。显式设 `-XX:ActiveProcessorCount=4` 能解决。

**GC 线程数。** `-XX:ParallelGCThreads` 和 `-XX:ConcGCThreads` 默认由处理器数推算。小容器里默认值可能偏大，GC 线程互相抢 CPU 反而更慢；大容器里如果 `ActiveProcessorCount` 识别偏小，GC 又会不够用。

**CPU limit 带来的节流。** 这一条不是 JVM 参数的问题，但表现最像「JVM 变慢了」：cgroup 的 CFS 配额是按 100 ms 一个周期分配的，配额用完就强制让出，直到下个周期。JIT 编译、GC、序列化这些突发性的 CPU 需求最容易撞上节流，表现为**平均 CPU 使用率看着不高，但 P99 延迟周期性地抖**。遇到这种曲线，先看容器的 `cpu.stat` 里 `nr_throttled` 是不是在涨。

## 常见坑

1. **`MaxRAMPercentage` 写成整数。** `-XX:MaxRAMPercentage=50` 在部分版本上会被解析失败或不生效，要写 `50.0`。
2. **同时配了 `-Xmx` 和 `MaxRAMPercentage`。** `-Xmx` 优先，百分比被静默忽略，于是扩了容器规格却没有任何效果。
3. **堆转储路径写在容器内。** 最常见的「配了等于没配」。路径必须落在挂载卷上，而且要确认卷的剩余空间大于堆大小。
4. **`-Xss` 调得过小。** 512k 对普通业务没问题，但深递归（某些 JSON 库、正则回溯、Stream 嵌套）会直接 `StackOverflowError`。改完要跑一遍回归。
5. **只在生产配参数。** 测试环境用默认值，于是所有和内存上限有关的问题都要等上线才暴露。各环境参数应该同构，只有数值按规格缩放。

## 自测题

> [!QUESTION] 容器给了 2 GB，什么参数都不配，JVM 的堆是多大？
> 约 512 MB。JDK 10 起 `UseContainerSupport` 默认开启，JVM 读 cgroup 的 limit，但 `MaxRAMPercentage` 默认只取 25%。症状是内存看着很空而 GC 很频繁。

> [!QUESTION] `-Xmx` 固定值和 `MaxRAMPercentage` 各适合什么场景？
> 百分比适合同一份制品要跑多种规格的场景，扩规格时不用改参数；固定值适合规格确定、需要按内存账精确控制的服务。两者同时配时 `-Xmx` 优先，百分比被忽略。

> [!QUESTION] 为什么说 JVM 的内存上限必须先于容器 limit 触发？
> 先触发 JVM 上限，得到的是带堆栈的 OutOfMemoryError 和一份堆转储；先触发容器 limit，进程被 SIGKILL 杀掉，只留下一个退出码 137，没有任何现场。两者之间留出的余量，买的就是「出事时有证据」。

> [!QUESTION] 扩了 CPU 但服务没变快，可能和哪个 JVM 参数有关？
> `-XX:ActiveProcessorCount`。JVM 按它决定 GC 线程、JIT 线程、公共线程池的并行度，而容器里它由 cgroup 配额换算，可能识别偏小。另外还要查 `cpu.stat` 的 `nr_throttled`，确认不是被 CFS 节流。
