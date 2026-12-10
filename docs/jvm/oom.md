---
level: 进阶
tags: [JVM, OOM, 堆转储, 内存泄漏, MAT]
summary: 报错信息就是排查方向：八种 OutOfMemoryError 各自指向哪里，堆转储怎么拿、怎么看，三类最常见的泄漏形态
---

# 八种 OutOfMemoryError 与堆转储分析

> [!ABSTRACT] 一句话版本
> - `OutOfMemoryError` 后面那半句话决定了全部排查方向，先把它读完整再动手。
> - 堆转储要在**事发时**自动产生，事后补抓到的是另一个现场。
> - 九成的堆内泄漏是三种形态：静态集合只进不出、ThreadLocal 没清、类加载器没释放。

> [!NOTE] 分工
> 本页讲**报错分类与堆内泄漏分析**；堆外泄漏的查法在 [JVM 内存都花在哪](#/jvm/memory-layout)；参数怎么配在 [启动参数怎么定](#/jvm/params)。

## 一、报错信息决定排查方向

| 报错 | 哪块满了 | 第一步查什么 |
| --- | --- | --- |
| `Java heap space` | 堆 | 堆转储，找支配树上最大的那个对象 |
| `GC overhead limit exceeded` | 堆（濒临） | 同上。它的含义是「GC 占了 98% 的时间却只回收出 2%」 |
| `Metaspace` | 元空间 | 类加载器泄漏，或者就是上限给小了 |
| `Compressed class space` | 压缩类空间 | 类太多（默认上限 1 GB），常和上一条同源 |
| `Direct buffer memory` | 直接内存 | NIO / Netty 缓冲没释放，查 `MaxDirectMemorySize` 与持有方 |
| `unable to create new native thread` | 线程 | 线程数触到系统或容器上限，查线程池配置 |
| `Requested array size exceeds VM limit` | 单个数组 | 代码要分配一个超过 `Integer.MAX_VALUE` 附近的数组，是 bug |
| `Out of swap space` | 操作系统 | 本地内存申请失败，多半是堆外泄漏或机器真的满了 |

把这张表背下来不如记住一条规律：**前两行查堆，中间四行查堆外，后两行查代码和机器**。这三类的工具链完全不同，分错类就等于从头来过。

<figure class="fig">
<svg viewBox="0 0 760 292" class="dg" role="img" aria-label="图 1：按 OutOfMemoryError 的后半句分流到三条排查路径">
<text class="th" x="380" y="28" text-anchor="middle">后半句话决定去哪条路</text>
<rect class="b1" x="260" y="54" width="240" height="36" rx="8"/>
<text class="ts" x="380" y="72" text-anchor="middle" dominant-baseline="middle">OutOfMemoryError: ___</text>
<line class="la" x1="320" y1="90" x2="150" y2="120" marker-end="url(#arr-a)"/>
<line class="la" x1="380" y1="90" x2="380" y2="120" marker-end="url(#arr-a)"/>
<line class="la" x1="440" y1="90" x2="610" y2="120" marker-end="url(#arr-a)"/>
<rect class="b2" x="30" y="124" width="240" height="36" rx="8"/>
<text class="ts" x="150" y="142" text-anchor="middle" dominant-baseline="middle">heap space / GC overhead</text>
<rect class="b3" x="290" y="124" width="180" height="36" rx="8"/>
<text class="ts" x="380" y="142" text-anchor="middle" dominant-baseline="middle">Metaspace / Direct</text>
<rect class="b4" x="490" y="124" width="240" height="36" rx="8"/>
<text class="ts" x="610" y="142" text-anchor="middle" dominant-baseline="middle">native thread / swap</text>
<rect class="bg" x="30" y="174" width="240" height="76" rx="9"/>
<text class="ts" x="150" y="194" text-anchor="middle">查堆</text>
<text class="ts" x="150" y="216" text-anchor="middle">堆转储加 MAT</text>
<text class="ts" x="150" y="238" text-anchor="middle">顺支配树找持有者</text>
<rect class="bg" x="290" y="174" width="180" height="76" rx="9"/>
<text class="ts" x="380" y="194" text-anchor="middle">查堆外</text>
<text class="ts" x="380" y="216" text-anchor="middle">NMT 比较基线</text>
<text class="ts" x="380" y="238" text-anchor="middle">堆转储帮不上忙</text>
<rect class="bg" x="490" y="174" width="240" height="76" rx="9"/>
<text class="ts" x="610" y="194" text-anchor="middle">查系统与代码</text>
<text class="ts" x="610" y="216" text-anchor="middle">线程数、ulimit</text>
<text class="ts" x="610" y="238" text-anchor="middle">机器是不是真满了</text>
<text class="ta" x="380" y="276" text-anchor="middle">三条路的工具完全不同，分错类等于从头来过</text>
</svg>
<figcaption>图 1：只读「OutOfMemoryError」六个字就开始查，有三分之二的概率走错路</figcaption>
</figure>

## 二、堆转储怎么拿、怎么看

**最重要的是让它自动产生**：

```bash
-XX:+HeapDumpOnOutOfMemoryError
-XX:HeapDumpPath=/data/dump          # 必须是挂载卷
```

事后用 `jmap` 补抓的是**另一个时刻**的现场。OOM 之后服务可能已经被重启、被拉起、被摘流量，那一刻把内存撑爆的对象早就不在了。

手动抓的写法（压测或可复现场景下用）：

```bash
# live 会先触发一次 Full GC，只转储存活对象；文件小，但会 STW
jmap -dump:live,format=b,file=/data/dump/heap.hprof <pid>
```

> [!CAUTION] 转储会把服务停住
> 转储期间 JVM 完全暂停，时长大致和堆占用成正比：4 GB 的堆通常要十几秒到几十秒。在线上对一个正在服务的实例执行，等于主动制造一次故障。正确做法是先摘流量再抓，或者只对已经不健康的那个实例抓。

拿到文件之后用 Eclipse MAT 打开，三步就能定位绝大多数问题：

1. **Leak Suspects 报告。** MAT 会直接告诉你「某个对象及其引用链占了堆的 73%」。多数时候看到这一步就结束了。
2. **支配树（Dominator Tree）。** 按「如果释放这个对象，能连带释放多少内存」排序。它比「浅堆大小」有用得多——一个 `HashMap` 本身只有几十字节，但它支配着几百 MB。
3. **Path to GC Roots。** 选中那个大对象，看谁拿着它不放。排除掉弱引用和软引用，剩下的强引用链就是泄漏路径。

## 三、三类最常见的泄漏形态

**一、静态集合只进不出。** 一个 `static Map` 当缓存用，写了 `put` 没写淘汰。它会随着 key 的基数无限增长，而且因为是静态的，GC Roots 直接可达，永远回收不掉。表现是老年代稳步抬升、重启就好。

修法是换成有容量上限和过期策略的缓存（Caffeine、Guava Cache），而不是「定期清一下」——定期清理的周期永远会在某次流量变化后变得不够。

**二、ThreadLocal 没清。** 线程池里的线程是复用的，`ThreadLocal` 设了值不 `remove()`，这个值就跟着线程活到线程池销毁为止。更隐蔽的是：`ThreadLocalMap` 的 key 是弱引用而 **value 是强引用**，key 被回收后留下一个 key 为 null 的 entry，value 仍然可达。

修法只有一条：`try { ... } finally { threadLocal.remove(); }`。拦截器、MDC、租户上下文是重灾区。

**三、类加载器泄漏。** 典型场景是反复热部署、动态生成类（某些代理、脚本引擎、JSON 框架的字节码增强）。一个类加载器只要还有一个实例被引用，它加载过的所有类都回收不掉，元空间就只涨不落。

表现是 `Metaspace` 或 `Compressed class space` 报错，而堆看起来很正常。排查要看加载的类数量（`jcmd <pid> GC.class_stats` 或 `-verbose:class`）是不是在持续增长。

<figure class="fig">
<svg viewBox="0 0 760 290" class="dg" role="img" aria-label="图 2：三类堆内泄漏形态的持有链与表现">
<text class="th" x="380" y="28" text-anchor="middle">九成堆内泄漏是这三种</text>
<rect class="b1" x="30" y="56" width="225" height="40" rx="8"/>
<text class="ts" x="142" y="70" text-anchor="middle" dominant-baseline="middle">静态集合只进不出</text>
<text class="ts" x="142" y="86" text-anchor="middle" dominant-baseline="middle">static Map 当缓存</text>
<rect class="b3" x="267" y="56" width="225" height="40" rx="8"/>
<text class="ts" x="380" y="70" text-anchor="middle" dominant-baseline="middle">ThreadLocal 没清</text>
<text class="ts" x="380" y="86" text-anchor="middle" dominant-baseline="middle">线程池复用线程</text>
<rect class="b5" x="504" y="56" width="225" height="40" rx="8"/>
<text class="ts" x="616" y="70" text-anchor="middle" dominant-baseline="middle">类加载器没释放</text>
<text class="ts" x="616" y="86" text-anchor="middle" dominant-baseline="middle">热部署、动态生成类</text>
<rect class="bg" x="30" y="112" width="225" height="92" rx="9"/>
<text class="ts" x="142" y="132" text-anchor="middle">持有链：GC Roots 直达</text>
<text class="ts" x="142" y="154" text-anchor="middle">表现：老年代稳步抬升</text>
<text class="ts" x="142" y="176" text-anchor="middle">修法：换带上限的缓存</text>
<text class="ts" x="142" y="196" text-anchor="middle">别指望「定期清一下」</text>
<rect class="bg" x="267" y="112" width="225" height="92" rx="9"/>
<text class="ts" x="380" y="132" text-anchor="middle">持有链：线程持有 Map</text>
<text class="ts" x="380" y="154" text-anchor="middle">key 弱引用，value 强引用</text>
<text class="ts" x="380" y="176" text-anchor="middle">修法：finally 里 remove</text>
<text class="ts" x="380" y="196" text-anchor="middle">拦截器与 MDC 是重灾区</text>
<rect class="bg" x="504" y="112" width="225" height="92" rx="9"/>
<text class="ts" x="616" y="132" text-anchor="middle">持有链：加载器被引用</text>
<text class="ts" x="616" y="154" text-anchor="middle">表现：元空间只涨不落</text>
<text class="ts" x="616" y="176" text-anchor="middle">堆看起来完全正常</text>
<text class="ts" x="616" y="196" text-anchor="middle">查加载类数是否在涨</text>
<text class="ta" x="380" y="232" text-anchor="middle">前两种在堆转储里一眼可见，第三种要看类的数量</text>
<rect class="bg" x="40" y="246" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="263" text-anchor="middle" dominant-baseline="middle">共同点：都是「有人一直拿着」，而不是「内存不够大」</text>
</svg>
<figcaption>图 2：三种形态的持有者不同，但症状都是「重启就好，过几天又犯」</figcaption>
</figure>

## 深化：OOM 之后的 JVM 不值得信任

`OutOfMemoryError` 是 `Error` 不是 `Exception`，但 Java 允许你 catch 它，于是不少代码里真的有 `catch (Throwable t)` 把它吞掉继续跑。这件事比看起来危险得多。

关键在于 **OOM 发生的位置是随机的**。它可能抛在一个业务线程里，也可能抛在某个框架初始化到一半的时候、某个连接池扩容的时候、某个锁已经拿到但还没释放的时候。被吞掉之后，这些对象就处在一个**部分构造完成**的状态：锁没释放、缓存半空、连接池计数器对不上。

接下来发生的事就很难归因了：几小时后出现一个和内存毫无关系的死锁、一个诡异的 `NullPointerException`、一批数据不一致。排查时谁都不会想到根因是几小时前被吞掉的那个 OOM。

所以无状态服务的正确做法是**让它死**：

```bash
-XX:+HeapDumpOnOutOfMemoryError   # 先留证据
-XX:+ExitOnOutOfMemoryError       # 再退出，让编排系统拉起干净实例
```

这两个参数的顺序关系是确定的：JVM 会先写完堆转储再退出。代价是一次短暂的实例替换，换来的是不会有一个状态可疑的进程继续对外服务。

有状态服务要谨慎——直接退出可能丢掉内存中的未持久化数据。但即便如此，更好的方案也是「优雅地停止接收新请求 + 落盘 + 退出」，而不是装作没事继续跑。

## 进阶：怎么在泄漏变成事故之前发现它

等到 OOM 才排查，已经是最被动的位置。三个成本递增的提前量：

**一、监控 GC 后的老年代占用，而不是堆使用率。** 堆使用率是锯齿波，没法设阈值；GC 之后的占用是一条平滑的线，它稳步抬升就是信号。Micrometer 的 `jvm_memory_used_bytes{area="heap", id="G1 Old Gen"}` 在每次 GC 后采样，配一条「七天增长超过 30%」的告警，能在真正 OOM 前几周发现。

**二、定期做堆转储对比。** 在预发或低峰期，间隔几小时抓两份转储，用 MAT 的对比功能看哪类对象的实例数在涨。这招对「涨得很慢的泄漏」特别有效——那种一个月才 OOM 一次、现场永远抓不到的。

**三、压测时就盯内存。** 泄漏的速率和流量成正比，压测是把一个月压缩成一小时的机会。压测报告里除了 QPS 和 RT，应该固定包含一条「GC 后老年代占用曲线」；它如果在恒定压力下持续抬升，就不要上线。

> [!TIP] 一个便宜的习惯
> 把 `-XX:+HeapDumpOnOutOfMemoryError` 和挂载卷做成所有 Java 服务的基础模板，而不是「出过事的服务才配」。它平时一点开销都没有，但缺了它的那一次，排查成本是几天起步。

## 常见坑

1. **只读报错的前半句。** 看到 `OutOfMemoryError` 就去查堆，而实际是 `Metaspace` 或 `Direct buffer memory`——方向完全错了。
2. **堆转储路径没挂卷。** 文件写进容器文件系统，容器一重建就没了。配了参数却永远拿不到文件。
3. **线上对健康实例执行 `jmap -dump`。** 转储期间 STW，几十秒的停顿等于自己制造一次故障。要先摘流量。
4. **catch 住 OOM 继续运行。** 把一个有明确根因的崩溃，变成几小时后一堆无法归因的诡异故障。
5. **用「定期清理」修静态集合泄漏。** 清理周期总会在某次流量变化后变得不够。应该换成有容量上限和淘汰策略的缓存。
6. **`ThreadLocal` 在普通线程里测试没问题就以为没事。** 问题只在线程池复用时出现，单测和手工测试都碰不到。

## 自测题

> [!QUESTION] 看到 `OutOfMemoryError: Metaspace`，该不该做堆转储？
> 作用不大。元空间装的是类元数据，不在堆里，堆转储看不到它涨在哪。应该查加载的类数量是不是在持续增长（`GC.class_stats` 或 `-verbose:class`），方向是类加载器泄漏，或者只是上限给小了。

> [!QUESTION] 为什么说事后用 `jmap` 补抓的堆转储价值有限？
> 因为那是另一个时刻的现场。OOM 之后服务可能已被重启或摘流量，把内存撑爆的那批对象早就不在了。必须靠 `-XX:+HeapDumpOnOutOfMemoryError` 在事发瞬间自动产生。

> [!QUESTION] MAT 里为什么要看支配树而不是对象大小排序？
> 支配树按「释放这个对象能连带释放多少内存」排序。一个 HashMap 本身只有几十字节（浅堆很小），但它支配着几百 MB 的 entry。按浅堆排序会完全错过它。

> [!QUESTION] `ThreadLocal` 泄漏为什么只在线程池里出现？
> 因为线程池的线程是复用的，设进去的值会跟着线程一直活着。普通线程用完就销毁，`ThreadLocalMap` 跟着消失，所以单测和手工测试都碰不到。修法是在 `finally` 里 `remove()`。
