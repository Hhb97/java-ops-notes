---
level: 进阶
tags: [CPU, 排障, jstack, Arthas, GC]
summary: top 里 us/sy/wa/si 各指一个方向，从百分比走到代码行的四步，以及为什么第一件事是排除 GC
---

# CPU 飙高：从百分比到那一行代码

> [!ABSTRACT] 一句话版本
> - `us` 高和 `sy` 高指向完全不同的方向，先分清再动手。
> - `us` 高时第一件事是**排除 GC**——GC 在烧 CPU 时，业务线程栈个个看起来人畜无害。
> - 从进程到线程到代码行只有四步，Arthas 能把前三步合成一条命令。

> [!NOTE] 分工
> 本页讲**定位路径**；命令细节见 [Arthas 命令与排障场景速查](#/ops/arthas-cheatsheet)；线程栈怎么读在 [线程栈怎么读](#/jvm/thread-dump)。

## 一、先分清是谁在用 CPU

`top` 第三行那几个百分比各指一个方向：

<figure class="fig">
<svg viewBox="0 0 760 314" class="dg" role="img" aria-label="图 1：top 中 us/sy/wa/si 四类 CPU 占用各自指向的排查方向">
<text class="th" x="380" y="28" text-anchor="middle">top 里那几个百分比，各指一个方向</text>
<rect class="b1" x="40" y="62" width="130" height="34" rx="8"/>
<text class="ts" x="105" y="79" text-anchor="middle" dominant-baseline="middle">us 用户态</text>
<text class="ta" x="190" y="84">业务代码或 GC 在烧，去抓线程栈</text>
<rect class="b2" x="40" y="108" width="130" height="34" rx="8"/>
<text class="ts" x="105" y="125" text-anchor="middle" dominant-baseline="middle">sy 内核态</text>
<text class="ta" x="190" y="130">系统调用太频繁，大量小 IO 或上下文切换</text>
<rect class="b3" x="40" y="154" width="130" height="34" rx="8"/>
<text class="ts" x="105" y="171" text-anchor="middle" dominant-baseline="middle">wa 等 IO</text>
<text class="ta" x="190" y="176">磁盘跟不上，去看 iostat</text>
<rect class="b5" x="40" y="200" width="130" height="34" rx="8"/>
<text class="ts" x="105" y="217" text-anchor="middle" dominant-baseline="middle">si 软中断</text>
<text class="ta" x="190" y="222">网络包处理，看网卡队列与连接数</text>
<text class="ta" x="380" y="258" text-anchor="middle">先看是哪一类高，再决定抓线程栈还是看磁盘</text>
<rect class="bg" x="40" y="272" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="289" text-anchor="middle" dominant-baseline="middle">us 高时第一件事是排除 GC，否则业务线程栈会显得人畜无害</text>
</svg>
<figcaption>图 1：四个百分比对应四条完全不同的路，走错一条就要从头来</figcaption>
</figure>

容器里有个额外的坑：**`top` 看到的是宿主机的 CPU**，不是容器的配额。容器里 `us` 显示 20% 可能已经把 2 核配额跑满了。要看真实情况得读 cgroup：

```bash
cat /sys/fs/cgroup/cpu.stat
# nr_throttled 在涨，说明已经被配额限住了
```

## 二、从百分比到代码行的四步

<figure class="fig">
<svg viewBox="0 0 760 270" class="dg" role="img" aria-label="图 2：从 top 定位到具体线程栈的四个步骤">
<text class="th" x="380" y="28" text-anchor="middle">从一个百分比，走到那一行代码</text>
<rect class="b1" x="20" y="62" width="165" height="56" rx="8"/>
<text class="ts" x="102" y="80" text-anchor="middle" dominant-baseline="middle">top</text>
<text class="ts" x="102" y="100" text-anchor="middle" dominant-baseline="middle">找到吃 CPU 的进程</text>
<line class="l" x1="185" y1="90" x2="203" y2="90" marker-end="url(#arr)"/>
<rect class="b2" x="205" y="62" width="165" height="56" rx="8"/>
<text class="ts" x="287" y="80" text-anchor="middle" dominant-baseline="middle">top -H -p pid</text>
<text class="ts" x="287" y="100" text-anchor="middle" dominant-baseline="middle">找到那个线程</text>
<line class="l" x1="370" y1="90" x2="388" y2="90" marker-end="url(#arr)"/>
<rect class="b3" x="390" y="62" width="165" height="56" rx="8"/>
<text class="ts" x="472" y="80" text-anchor="middle" dominant-baseline="middle">printf %x tid</text>
<text class="ts" x="472" y="100" text-anchor="middle" dominant-baseline="middle">转成十六进制</text>
<line class="l" x1="555" y1="90" x2="573" y2="90" marker-end="url(#arr)"/>
<rect class="b5" x="575" y="62" width="165" height="56" rx="8"/>
<text class="ts" x="657" y="80" text-anchor="middle" dominant-baseline="middle">jstack 搜 nid</text>
<text class="ts" x="657" y="100" text-anchor="middle" dominant-baseline="middle">拿到那段栈</text>
<text class="ta" x="380" y="146" text-anchor="middle">Arthas 一条命令顶掉前三步：thread -n 3</text>
<rect class="bg" x="40" y="164" width="680" height="76" rx="9"/>
<text class="th" x="380" y="184" text-anchor="middle">us 高的四类成因，按排查顺序</text>
<text class="ts" x="380" y="208" text-anchor="middle">GC、死循环、正则回溯、序列化或加密</text>
<text class="ts" x="380" y="228" text-anchor="middle">顺序不能乱：GC 在烧 CPU 时，业务线程栈看起来个个清白</text>
<text class="ta" x="380" y="258" text-anchor="middle">所以第一步永远是先看一眼 GC 日志</text>
</svg>
<figcaption>图 2：十六进制那一步是最容易卡住的地方，也是 Arthas 最省事的地方</figcaption>
</figure>

手工版本：

```bash
top                               # 1）哪个进程
top -H -p 12345                   # 2）哪个线程，记下 tid
printf '%x\n' 23456               # 3）转十六进制，得到 5ba0
jstack 12345 | grep -A 30 'nid=0x5ba0'   # 4）拿到这个线程的栈
```

Arthas 版本：

```bash
thread -n 3        # 直接列出 CPU 占用最高的 3 个线程及其栈
```

## 三、四类成因，按排查顺序

**一、GC。** 必须第一个排除，因为它会误导后面所有步骤。GC 线程烧 CPU 时，你抓业务线程栈会发现它们都在做很正常的事——于是怀疑方向彻底跑偏。先看一眼 GC 日志：如果停顿频繁或者出现 Full GC，先去 [GC 选型与 GC 日志](#/jvm/gc)。

**二、死循环。** 特征是**某一个线程持续 100% 占一个核**，而且连抓三次栈位置几乎不变。常见于条件写错的 `while`、`HashMap` 在并发下形成环（JDK 7 的老问题）、以及某些重试逻辑没有退出条件。

**三、正则回溯。** 一个看起来无害的正则，遇到特定输入会指数级回溯。栈顶停在 `java.util.regex.Pattern$...match` 上就是它。典型的危险模式是嵌套量词 `(a+)+` 这类。它的隐蔽之处在于：**99.9% 的输入都正常，只有特定构造的输入会触发**——所以它经常是被外部请求打进来的。

**四、序列化与加密。** JSON 序列化大对象、反复做 RSA、频繁压缩解压。这类的特征是栈顶在对应的库里，而且和请求量成正比。它通常不是 bug 而是设计问题，解法是减少调用次数或换更快的实现。

> [!TIP] 一个快速判断
> 把 `top -H` 的结果看一眼：**是一个线程吃满一个核，还是几十个线程各占一点？** 前者多半是死循环或正则回溯，后者多半是正常负载或者 GC。这个分叉能省掉一半的排查时间。

## 深化：CPU 使用率这个指标本身就不可靠

「CPU 使用率 60%」听起来很安全，但这个数在三种情况下会骗人。

**一、容器里它是宿主机的数。** 前面提过。要看配额用了多少，得算 `cpu.stat` 里的 `usage_usec` 相对配额的比例，或者直接看 `nr_throttled`。

**二、它是时间平均，不是瞬时。** 监控每 15 秒采一次、展示的还是 1 分钟平均，那么一次 3 秒的 100% 尖峰在图上只是一个小鼓包。而对延迟敏感的服务来说，那 3 秒里所有请求都变慢了。

**三、超线程让 100% 不是 100%。** 一台 8 物理核 16 逻辑核的机器，`top` 显示 50% 时物理核其实已经接近饱和了——因为两个超线程共享同一个物理核的执行单元。所以在超线程机器上，CPU 使用率到 60% 左右就该当成高水位看。

更可靠的替代指标是**运行队列长度**（`vmstat` 的 `r` 列）：它表示有多少线程在等 CPU。这个数持续大于核数，就是真的 CPU 不够，和使用率怎么算都无关。

## 进阶：火焰图比线程栈更适合找「分散的慢」

`jstack` 加人工比对适合找「某一个线程卡在某一行」。但有一类问题它很难办：CPU 被几十个线程均匀地消耗掉，每个线程的栈都不一样，看一百份栈也归纳不出什么。

这类问题要用**采样剖析**：高频率（比如每秒 99 次）抓所有线程的栈，统计每个方法出现的次数，再画成火焰图。出现次数最多的方法，就是 CPU 花得最多的地方——哪怕它分散在几十个线程里。

两个常用工具：

- **async-profiler**：开销很低（通常个位数百分比），能同时采 Java 栈和本地栈，不受安全点偏差影响。`./profiler.sh -d 30 -f out.html <pid>` 跑 30 秒出一张图。
- **JFR（Java Flight Recorder）**：JDK 自带，`jcmd <pid> JFR.start duration=60s filename=rec.jfr`，用 JDK Mission Control 打开。

火焰图的读法只有一条：**看横向宽度，不看纵向高度**。宽度代表该方法占用的采样比例，越宽越值得优化；纵向只是调用深度，深不代表慢。

什么时候用哪个：**一个线程吃满一个核 → jstack 就够，几秒钟出结果；CPU 整体偏高而分布分散 → 火焰图。** 前者是定位，后者是剖析，用反了都会很费劲。

## 常见坑

1. **`us` 高就直接抓业务线程栈。** 没先排除 GC，于是看到的栈都很正常，方向跑偏。
2. **在容器里信 `top` 的 CPU 百分比。** 那是宿主机的数，要看 cgroup 的配额和 `nr_throttled`。
3. **只抓一次线程栈。** 分不清「正在跑」和「卡死」，要连抓三次比对。
4. **忘了 tid 要转十六进制。** `jstack` 里的 `nid` 是十六进制，直接拿十进制 tid 搜什么都搜不到。
5. **用 jstack 找分散的 CPU 消耗。** 几十个线程各占一点时，人工归纳一百份栈不现实，该上火焰图。
6. **在超线程机器上按 100% 算容量。** 逻辑核的使用率到 60% 时物理核往往已接近饱和。

## 自测题

> [!QUESTION] `top` 显示 `us` 很高，第一步该做什么？
> 先看 GC 日志排除 GC。GC 线程烧 CPU 时，抓到的业务线程栈都在做很正常的事，会把排查方向彻底带偏。确认不是 GC 之后，再走 `top -H` 定位线程。

> [!QUESTION] 从 `top` 到线程栈的四步里，哪一步最容易出错？
> 把线程 tid 转成十六进制。`jstack` 输出里的 `nid` 是十六进制，拿十进制 tid 去搜什么都搜不到。Arthas 的 `thread -n 3` 能把前三步合成一条命令。

> [!QUESTION] 什么时候该用火焰图而不是 `jstack`？
> 一个线程吃满一个核时用 `jstack`，几秒出结果。CPU 整体偏高但分散在几十个线程、每个栈都不同时，人工归纳不现实，要用 async-profiler 或 JFR 做采样剖析。

> [!QUESTION] 为什么说容器里的 CPU 使用率不可靠？
> `top` 读的是宿主机数据，不是容器配额；它是时间平均，短尖峰会被平滑掉；超线程机器上 50% 就可能意味着物理核接近饱和。更可靠的是看 cgroup 的 `nr_throttled` 和 `vmstat` 的运行队列长度。
