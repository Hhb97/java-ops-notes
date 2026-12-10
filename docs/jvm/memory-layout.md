---
level: 进阶
tags: [JVM, 内存, 容器, OOMKilled]
summary: 堆只是其中一块：元空间、代码缓存、线程栈、直接内存各占多少，以及 2 GB 的容器为什么只能给 1 GB 堆
---

# JVM 内存都花在哪

> [!ABSTRACT] 一句话版本
> - 容器被 OOMKilled 时，Java 进程往往**没有**抛 OutOfMemoryError——因为超的不是堆。
> - JVM 至少占六块内存：堆、元空间、代码缓存、线程栈、直接内存，以及 JVM 自身与 GC 结构。
> - 定容器 limit 的正确方式是六块相加再留余量，不是「堆加一点」。

> [!NOTE] 分工
> 本页讲**内存由哪些部分构成、怎么算**；具体每个参数怎么写在 [启动参数怎么定](#/jvm/params)；内存不够时报什么错、怎么查在 [八种 OutOfMemoryError](#/jvm/oom)。

## 一、六块内存，各管什么

| 区域 | 装什么 | 受谁控制 | 一个典型 Spring Boot 服务 |
| --- | --- | --- | --- |
| 堆 | Java 对象 | `-Xmx` | 服务主体，几百 MB 到几十 GB |
| 元空间 | 类元数据、方法字节码 | `-XX:MaxMetaspaceSize` | 128 ~ 300 MB |
| 代码缓存 | JIT 编译出的机器码 | `-XX:ReservedCodeCacheSize` | 几十 MB，上限默认 240 MB |
| 线程栈 | 每个线程一份调用栈 | `-Xss` × 线程数 | 1 MB × 200 线程 = 200 MB |
| 直接内存 | NIO / Netty 的堆外缓冲 | `-XX:MaxDirectMemorySize` | **默认等于 `-Xmx`** |
| JVM 自身与 GC 结构 | 卡表、记忆集、符号表、常量池 | 管不了 | 约为堆的 5% ~ 10% |

最容易被忽略的是最后两行。直接内存的默认上限等于堆上限，意味着一个 `-Xmx2g` 的服务，**理论上可以再额外吃掉 2 GB 堆外**；而 GC 自身的数据结构是随堆大小等比增长的，堆越大它越可观。

<figure class="fig">
<svg viewBox="0 0 760 254" class="dg" role="img" aria-label="图 1：2 GB 容器内存被六块区域分掉的构成">
<text class="th" x="380" y="28" text-anchor="middle">2 GB 的容器，堆最多只能给到 1 GB</text>
<rect class="b1" x="50" y="64" width="330" height="46" rx="8"/>
<text class="ts" x="215" y="87" text-anchor="middle" dominant-baseline="middle">堆 1024 MB</text>
<rect class="b2" x="380" y="64" width="83" height="46" rx="4"/>
<text class="ts" x="421" y="87" text-anchor="middle" dominant-baseline="middle">256</text>
<rect class="b3" x="463" y="64" width="41" height="46" rx="4"/>
<text class="ts" x="483" y="87" text-anchor="middle" dominant-baseline="middle">128</text>
<rect class="b5" x="504" y="64" width="65" height="46" rx="4"/>
<text class="ts" x="536" y="87" text-anchor="middle" dominant-baseline="middle">200</text>
<rect class="b4" x="569" y="64" width="82" height="46" rx="4"/>
<text class="ts" x="610" y="87" text-anchor="middle" dominant-baseline="middle">256</text>
<rect class="b" x="651" y="64" width="59" height="46" rx="4"/>
<text class="ts" x="680" y="87" text-anchor="middle" dominant-baseline="middle">184</text>
<rect class="b1" x="50" y="116" width="14" height="14" rx="3"/>
<text class="ts" x="70" y="123" dominant-baseline="middle">堆：-Xmx</text>
<rect class="b2" x="270" y="116" width="14" height="14" rx="3"/>
<text class="ts" x="290" y="123" dominant-baseline="middle">元空间：MaxMetaspaceSize</text>
<rect class="b3" x="490" y="116" width="14" height="14" rx="3"/>
<text class="ts" x="510" y="123" dominant-baseline="middle">代码缓存：ReservedCodeCache</text>
<rect class="b5" x="50" y="144" width="14" height="14" rx="3"/>
<text class="ts" x="70" y="151" dominant-baseline="middle">线程栈：-Xss 乘线程数</text>
<rect class="b4" x="270" y="144" width="14" height="14" rx="3"/>
<text class="ts" x="290" y="151" dominant-baseline="middle">直接内存：MaxDirectMemorySize</text>
<rect class="b" x="490" y="144" width="14" height="14" rx="3"/>
<text class="ts" x="510" y="151" dominant-baseline="middle">JVM 自身与 GC 结构：管不了</text>
<text class="ta" x="380" y="186" text-anchor="middle">容器被 OOMKilled 时，进程往往没抛 OutOfMemoryError</text>
<rect class="bg" x="40" y="200" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="218" text-anchor="middle" dominant-baseline="middle">因为超的不是堆：堆没满，JVM 不报错，是内核把整个容器杀了</text>
<text class="ts" x="380" y="238" text-anchor="middle" dominant-baseline="middle">定 limit 的方式是六块相加再留余量，不是「堆再加一点」</text>
</svg>
<figcaption>图 1：堆只占一半，另一半被五块零散区域分掉了</figcaption>
</figure>

## 二、把账算一遍：2 GB 的容器能给多大堆

逐项减，剩下的才是堆：

```text
容器 limit                              2048 MB
- 元空间上限                             256 MB
- 代码缓存                               128 MB
- 线程栈  1 MB × 200 线程                200 MB
- 直接内存                               256 MB
                                      --------
可分配给「堆 + GC 结构」                  1208 MB
÷ 1.08（GC 结构约占堆的 8%）        ≈   1118 MB
再留 10% 安全余量                   ≈   1006 MB
                                      --------
结论：-Xmx1g
```

2 GB 的容器只能给 1 GB 的堆，**另外 1 GB 不是浪费，是必须留的**。很多线上事故来自把这笔账反过来算：看到容器有 2 GB，就配 `-Xmx1800m`，然后服务在流量上来、线程变多时被内核悄悄杀掉。

> [!TIP] 线程数是最容易失控的一项
> Tomcat 默认最大线程 200，再加上各种连接池、定时任务、Netty 的 IO 线程、日志异步 appender，一个中等服务跑到 300 ~ 500 个线程很常见。按 1 MB 栈算就是 300 ~ 500 MB——和元空间一个量级，但几乎没人把它算进预算。

## 三、怎么量出真实占用

不要凭感觉，三条命令就能拿到实数：

```bash
# 1）JVM 自己报的各区域占用（需启动时加 -XX:NativeMemoryTracking=summary）
jcmd <pid> VM.native_memory summary

# 2）只看堆
jcmd <pid> GC.heap_info

# 3）容器实际用了多少（cgroup v2；v1 换成 memory.usage_in_bytes）
cat /sys/fs/cgroup/memory.current
cat /sys/fs/cgroup/memory.max
```

关键是做一次减法：**`RSS − 堆占用 = 堆外占用**。这个差值如果持续上涨，而堆占用平稳，那就是堆外在泄漏——这时候做堆转储一无所获，因为问题根本不在堆里。

<figure class="fig">
<svg viewBox="0 0 760 326" class="dg" role="img" aria-label="图 2：进程消失时区分 OOMKilled 与 OutOfMemoryError 两条排查路径">
<text class="th" x="380" y="28" text-anchor="middle">进程没了，先分清是谁杀的</text>
<rect class="b1" x="270" y="56" width="220" height="36" rx="8"/>
<text class="ts" x="380" y="74" text-anchor="middle" dominant-baseline="middle">Java 进程不见了</text>
<line class="la" x1="340" y1="92" x2="200" y2="124" marker-end="url(#arr-a)"/>
<line class="la" x1="420" y1="92" x2="560" y2="124" marker-end="url(#arr-a)"/>
<rect class="b4" x="60" y="128" width="280" height="40" rx="8"/>
<text class="ts" x="200" y="148" text-anchor="middle" dominant-baseline="middle">退出码 137，dmesg 有 oom-kill</text>
<rect class="b3" x="420" y="128" width="280" height="40" rx="8"/>
<text class="ts" x="560" y="148" text-anchor="middle" dominant-baseline="middle">日志里有 OutOfMemoryError</text>
<rect class="bg" x="60" y="182" width="280" height="58" rx="9"/>
<text class="ts" x="200" y="200" text-anchor="middle">内核干的：整个容器超了 limit</text>
<text class="ts" x="200" y="222" text-anchor="middle">要查的是堆外，不是堆</text>
<rect class="bg" x="420" y="182" width="280" height="58" rx="9"/>
<text class="ts" x="560" y="200" text-anchor="middle">JVM 自己抛的：某块区域满了</text>
<text class="ts" x="560" y="222" text-anchor="middle">看是哪一种 OOM，再定方向</text>
<text class="ta" x="380" y="258" text-anchor="middle">两边的排查方向完全相反，先分清再动手</text>
<rect class="bg" x="40" y="272" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="290" text-anchor="middle" dominant-baseline="middle">退出码 137 等于 128 加 9：被 SIGKILL 杀掉，JVM 来不及写任何日志</text>
<text class="ts" x="380" y="310" text-anchor="middle" dominant-baseline="middle">所以堆转储参数救不了 137，那种场景要靠事前的内存账</text>
</svg>
<figcaption>图 2：137 和 OutOfMemoryError 是两种事故，查错方向会白费一整天</figcaption>
</figure>

## 深化：RSS 既不等于堆，也不等于 limit

三个数常被混着用，但它们量的是不同东西：

- **堆占用**（`GC.heap_info`）：Java 对象占了多少。GC 一跑就会降下来。
- **RSS**（`ps` / `top` 看到的常驻内存）：进程实际占用的物理页，包含上面六块的全部，还包含已经被 GC 回收但**还没还给操作系统**的那部分。
- **cgroup usage**：容器视角的用量，还包含页缓存（page cache）——读写文件会把它推高，而这部分在内存紧张时可以被回收。

最常见的误判是「RSS 比 `-Xmx` 大很多，是不是内存泄漏了」。多数情况下不是：`-Xmx2g` 的服务 RSS 到 3 GB 完全正常，那 1 GB 是元空间、线程栈、直接内存和 GC 结构。真正值得警惕的是**趋势**：RSS 持续上涨且 GC 之后不回落，才是信号。

还有一个容易踩的细节：G1 默认在某些条件下会把空闲堆**归还**给操作系统，而 ZGC 和老版本的收集器往往不会。所以同一个服务换收集器之后，RSS 曲线的形状可能完全不同，这不是泄漏。

## 进阶：堆外泄漏为什么最难查

堆内泄漏有完整的工具链：堆转储 + MAT，顺着支配树就能找到是谁拿着不放。堆外没有这一套，原因是**堆外内存对 JVM 来说只是一块字节数组，它不知道里面装的是什么**。

实际能用的手段只有三条，按顺序试：

**一、先排除最常见的两个来源。** 绝大多数堆外泄漏出自 `ByteBuffer.allocateDirect()`（直接或经由 Netty）和未关闭的本地资源（压缩流、加密库、JNI 调用）。先给 `-XX:MaxDirectMemorySize` 设一个明确的、小于剩余预算的值：如果泄漏来自直接内存，它会在打满容器之前先抛 `OutOfMemoryError: Direct buffer memory`，于是堆外问题被转换成了一个**有堆栈的**问题。这一招的价值不是修复，是让问题现形。

**二、开 NMT 比较基线。** 启动加 `-XX:NativeMemoryTracking=detail`，稳定后 `jcmd <pid> VM.native_memory baseline`，跑一段时间再 `jcmd <pid> VM.native_memory summary.diff`。它会按类别（Class、Thread、Code、GC、Internal、Other）告诉你哪一类在涨。注意 NMT 只覆盖 JVM 自己申请的内存，第三方本地库的 malloc 它看不到。

**三、还查不到就上 `jemalloc` / `pmap`。** 换成 jemalloc 并开 profiling，能拿到本地分配的调用栈。这一步成本高，但对 JNI 和本地库导致的泄漏是唯一办法。

> [!WARNING] 别用重启掩盖
> 堆外泄漏的典型表现是「每隔三四天被 OOMKilled 一次」，于是有人配一个每天凌晨重启的定时任务。这确实能让告警安静，但泄漏速率只要随流量增长，某天它就会在白天高峰触发——而那时候谁都不记得三个月前为什么加了这个定时任务。

## 常见坑

1. **只给容器设 limit，不给 JVM 设堆。** JDK 10 之前 JVM 按宿主机内存算默认堆，必然被杀；JDK 10 之后虽然能识别 cgroup，但默认只取 25%，又浪费大半。两头都不对，必须显式配。
2. **把直接内存忘在预算外。** 它默认等于 `-Xmx`，Netty、Kafka 客户端、Lettuce 都会用。不显式设上限，等于给容器开了一张空白支票。
3. **线程数不设上限。** 业务代码里 `new Thread()` 或创建无界线程池，线程一多栈内存就上去了，而且这部分不受 `-Xmx` 约束。
4. **把 RSS 增长当成泄漏。** 启动后 RSS 爬升几十分钟是正常的（JIT 编译、类加载、连接池预热），要看稳定之后的趋势。
5. **堆转储写在容器内部。** 容器被杀之后文件跟着没了，参数等于白配——必须挂一个持久卷。

## 自测题

> [!QUESTION] 容器被 OOMKilled，但应用日志里没有任何 OutOfMemoryError，为什么？
> 因为超的不是 JVM 管理的某一块区域，而是容器整体的内存 limit。内核直接发 SIGKILL（退出码 137），JVM 没有机会抛异常或写日志。这类问题要查堆外：元空间、线程栈、直接内存。

> [!QUESTION] 一个 2 GB limit 的容器，`-Xmx` 应该配多大？怎么算出来的？
> 大约 1 GB。用 limit 依次减去元空间上限、代码缓存、线程栈（`-Xss` × 线程数）、直接内存上限，再除以 1.08 扣掉 GC 自身结构，最后留约 10% 余量。

> [!QUESTION] RSS 比 `-Xmx` 大很多，一定是内存泄漏吗？
> 不一定。RSS 包含元空间、代码缓存、线程栈、直接内存和 GC 结构，比堆大是正常的。判断泄漏要看趋势：RSS 持续上涨且 GC 之后不回落，才值得怀疑。

> [!QUESTION] 怀疑堆外泄漏，第一步该做什么？
> 先给 `-XX:MaxDirectMemorySize` 设一个明确且小于剩余预算的值。如果泄漏来自直接内存，它会在打满容器之前抛出带堆栈的 `Direct buffer memory` 错误——把一个没有线索的问题变成一个有线索的问题。再不行才上 NMT 基线比较。
