---
level: 进阶
tags: [JVM, 线程栈, jstack, 死锁, 线程池]
summary: RUNNABLE 不等于在跑 CPU，四种典型栈形态怎么认，以及为什么要连抓三次对比
---

# 线程栈怎么读

> [!ABSTRACT] 一句话版本
> - `RUNNABLE` 包含了正在等网络响应的线程——线程状态说明不了 CPU 忙不忙。
> - 一份线程栈是一张照片，**连抓三次对比**才能看出谁卡住了。
> - 四种形态一眼可认：死锁、线程池耗尽、锁竞争、全在等 IO。

> [!NOTE] 分工
> 本页讲**怎么读线程栈**；具体命令速查见 [Arthas 命令与排障场景速查](#/ops/arthas-cheatsheet)；CPU 飙高时从系统指标到线程栈的完整路径在排障分类里。

## 一、三种拿法，差别在于有没有副作用

| 方式 | 命令 | 特点 |
| --- | --- | --- |
| `jstack` | `jstack <pid> > t1.txt` | 最常用。会触发一次安全点暂停，通常几十毫秒 |
| 信号 | `kill -3 <pid>` | 栈打到**标准输出**，容器里可能被日志采集吞掉或撑爆日志 |
| Arthas | `thread -n 3` | 能直接按 CPU 占用排序，省掉手工换算的步骤 |

生产上首选 `jstack` 重定向到文件。`kill -3` 的问题是输出位置不可控：有些部署把 stdout 接到了日志采集，一份几兆的栈会在采集链路里转一圈。

> [!TIP] 抓之前先确认进程还活着
> `jstack` 对已经卡在 GC 里的进程可能长时间无响应（安全点到不了）。这种情况加 `-F` 强制抓，但得到的栈信息会少一些。更好的办法是先看 GC 日志确认是不是 Full GC 卡住了。

## 二、线程状态的真实含义

这是最容易误读的一块：

| 状态 | 字面意思 | 实际含义 |
| --- | --- | --- |
| `RUNNABLE` | 可运行 | **可能在跑 CPU，也可能在等网络响应**。JVM 看不见内核态阻塞 |
| `BLOCKED` | 阻塞 | 明确在等一把 `synchronized` 锁 |
| `WAITING` | 等待 | 在 `Object.wait()` / `LockSupport.park()` 上无限期等 |
| `TIMED_WAITING` | 限时等待 | 同上，但有超时。线程池里的空闲线程都在这个状态 |

`RUNNABLE` 的坑最大。一个线程停在 `socketRead0` 等数据库返回，状态显示 `RUNNABLE`，但它一点 CPU 都没用。原因是 JVM 只知道这个线程没有被 Java 层面的锁挡住，至于它在内核里 `read` 阻塞着，JVM 并不知情。

**所以「RUNNABLE 线程很多」不能推出「CPU 忙」。** 判断 CPU 是谁在用，要看线程的实际 CPU 时间（`top -H -p <pid>` 或 Arthas 的 `thread` 排序），而不是状态。

<figure class="fig">
<svg viewBox="0 0 760 282" class="dg" role="img" aria-label="图 1：RUNNABLE 状态同时包含真正占用 CPU 和等待网络的两类线程">
<text class="th" x="380" y="28" text-anchor="middle">RUNNABLE 里混着两类完全不同的线程</text>
<rect class="bg" x="40" y="54" width="680" height="106" rx="10"/>
<text class="th" x="380" y="76" text-anchor="middle">状态都是 RUNNABLE</text>
<rect class="b4" x="70" y="92" width="300" height="52" rx="8"/>
<text class="ts" x="220" y="110" text-anchor="middle" dominant-baseline="middle">真的在烧 CPU</text>
<text class="ts" x="220" y="130" text-anchor="middle" dominant-baseline="middle">栈顶是业务方法、正则、序列化</text>
<rect class="b2" x="390" y="92" width="300" height="52" rx="8"/>
<text class="ts" x="540" y="110" text-anchor="middle" dominant-baseline="middle">一点 CPU 都没用</text>
<text class="ts" x="540" y="130" text-anchor="middle" dominant-baseline="middle">栈顶是 socketRead0 等网络返回</text>
<text class="ta" x="380" y="186" text-anchor="middle">JVM 看不见内核态阻塞，所以把它们归成同一类</text>
<rect class="bg" x="40" y="200" width="680" height="64" rx="9"/>
<text class="ts" x="380" y="218" text-anchor="middle" dominant-baseline="middle">要分清只有一个办法：看线程的实际 CPU 时间，不是看状态</text>
<text class="ts" x="380" y="236" text-anchor="middle" dominant-baseline="middle">top -H -p &lt;pid&gt; 按 CPU 排序，或者 Arthas 的 thread -n 3</text>
<text class="ts" x="380" y="254" text-anchor="middle" dominant-baseline="middle">「RUNNABLE 很多」推不出「CPU 忙」，这是最常见的误读</text>
</svg>
<figcaption>图 1：同一个状态，一个要查算法，一个要查下游——方向正好相反</figcaption>
</figure>

## 三、四种一眼可认的栈形态

**一、死锁。** 不用自己找，`jstack` 会直接在末尾打印：

```text
Found one Java-level deadlock:
=============================
"thread-A":
  waiting to lock monitor 0x..., which is held by "thread-B"
"thread-B":
  waiting to lock monitor 0x..., which is held by "thread-A"
```

看到这段就结束了，顺着两个栈找到加锁顺序不一致的地方。真正的死锁在生产里其实不常见，更常见的是下面三种。

**二、线程池耗尽。** 特征非常好认：**几十个线程的栈完全相同**，都停在同一个下游调用上。

```text
"http-nio-8080-exec-1" ... RUNNABLE
  at java.net.SocketInputStream.socketRead0(Native Method)
  at ...JdbcTemplate.query(...)
  at com.example.OrderService.list(OrderService.java:88)
"http-nio-8080-exec-2" ... RUNNABLE
  （一模一样）
... 重复 198 次
```

这不是 Tomcat 的问题，是**下游慢导致线程全被占住**。处理方向是给下游调用加超时、加熔断，而不是把线程池调大——调大只是让雪崩来得晚一点、崩得更彻底一点。

**三、锁竞争。** 一个线程 `RUNNABLE` 持有锁，一堆线程 `BLOCKED` 在同一个 monitor 上：

```text
"worker-7"  BLOCKED
  waiting to lock <0x00000007a1b2c3d4> (a com.example.Cache)
"worker-8"  BLOCKED
  waiting to lock <0x00000007a1b2c3d4>   ← 同一个地址
```

地址相同是关键线索。找到持有者那个线程的栈，看它在锁里干了什么耗时的事。

**四、全在等 IO。** 所有业务线程都停在 `socketRead0` / `epollWait`，而 CPU 使用率很低。这说明服务本身没问题，瓶颈在外部依赖。

<figure class="fig">
<svg viewBox="0 0 760 300" class="dg" role="img" aria-label="图 2：线程池耗尽时上百个线程停在同一行的栈形态">
<text class="th" x="380" y="28" text-anchor="middle">线程池耗尽：几十份一模一样的栈</text>
<rect class="b4" x="40" y="56" width="300" height="26" rx="5"/>
<text class="ts" x="190" y="69" text-anchor="middle" dominant-baseline="middle">exec-1  停在 OrderService:88</text>
<rect class="b4" x="40" y="88" width="300" height="26" rx="5"/>
<text class="ts" x="190" y="101" text-anchor="middle" dominant-baseline="middle">exec-2  停在 OrderService:88</text>
<rect class="b4" x="40" y="120" width="300" height="26" rx="5"/>
<text class="ts" x="190" y="133" text-anchor="middle" dominant-baseline="middle">exec-3  停在 OrderService:88</text>
<text class="ts" x="190" y="162" text-anchor="middle">一直重复到 exec-200</text>
<line class="la" x1="340" y1="110" x2="396" y2="110" marker-end="url(#arr-a)"/>
<rect class="b2" x="400" y="86" width="300" height="48" rx="8"/>
<text class="ts" x="550" y="110" text-anchor="middle" dominant-baseline="middle">下游一个慢查询，占住了全部线程</text>
<text class="ta" x="380" y="196" text-anchor="middle">这不是线程池的问题，是下游没有超时</text>
<rect class="bg" x="40" y="210" width="680" height="82" rx="9"/>
<text class="ts" x="380" y="228" text-anchor="middle" dominant-baseline="middle">调大线程池只是让雪崩晚一点来，崩的时候更彻底</text>
<text class="ts" x="380" y="248" text-anchor="middle" dominant-baseline="middle">正确方向：给下游调用配超时、配熔断、把慢依赖隔到独立线程池</text>
<text class="ts" x="380" y="268" text-anchor="middle" dominant-baseline="middle">判断依据：栈里重复出现的那一行，就是要加超时的那个调用</text>
<text class="ts" x="380" y="286" text-anchor="middle" dominant-baseline="middle">它几乎总是一个跨网络的调用，而不是本地计算</text>
</svg>
<figcaption>图 2：重复出现的那一行代码，直接指出了该加超时的位置</figcaption>
</figure>

## 深化：一份栈是照片，三份栈才是视频

单看一份线程栈，最容易犯的错是**把正常的瞬间状态当成问题**。任何时刻去抓，都会看到一堆线程在 `socketRead0` 上——因为服务本来就在跟数据库和下游说话，这是工作状态，不是卡住。

区分「正在工作」和「卡住了」只有一个办法：**间隔 5 到 10 秒连抓三次，然后对比**。

```bash
for i in 1 2 3; do jstack <pid> > t$i.txt; sleep 5; done
```

对比时只问一个问题：**哪些线程的栈三次都一模一样？**

- 栈在变 → 这个线程在正常推进，只是每次抓到的位置不同。
- 栈三次完全相同，包括行号 → 它这 10 秒都卡在同一个地方。这才是嫌疑对象。

这个方法对「接口偶尔超时」这类问题特别有效，因为它能把「这一刻慢」和「一直卡着」区分开。顺带还能看出线程数的变化趋势：三次之间线程总数在涨，说明有地方在不停创建线程。

> [!TIP] 对比可以很粗暴
> 不需要专门的工具。把三份栈里每个线程的栈顶几行抽出来排序去重，数量最多的那几组就是最值得看的。`grep -A 3 '"http-nio'` 配 `sort | uniq -c | sort -rn` 就够用了。

## 进阶：从「线程栈」到「该改哪一行」

线程栈能告诉你卡在哪，但不能直接告诉你怎么改。中间还有一步判断：**这是容量问题，还是单次慢的问题。**

同样是 200 个线程都停在 `OrderService:88`，有两种完全不同的成因：

**单次调用变慢了。** 原来 10 毫秒的查询变成 2 秒，于是同样的 QPS 下，在途请求数翻了 200 倍，线程被占满。这类的根因在下游：索引失效、下游 GC、网络抖动。

**流量涨上来了。** 单次还是 10 毫秒，但 QPS 从 1000 涨到 20000。按 Little's Law，并发数 = QPS × RT = 20000 × 0.01 = 200，刚好把线程池占满。这类不是故障，是容量不够。

两者的区分方式很简单：**看这个调用的 RT 曲线**。RT 涨了是第一种，RT 平稳而 QPS 涨了是第二种。改法也完全不同——第一种去修下游，第二种去扩容或限流。

拿到线程栈之后多问这一句，能避免一类很常见的误判：看到线程池满了就去扩线程池，而实际上单次调用已经从 10 毫秒变成 2 秒，扩到 2000 个线程也只是把数据库压得更死。

## 常见坑

1. **把 `RUNNABLE` 当成「在用 CPU」。** 等网络的线程也是 `RUNNABLE`。要判断 CPU 归属得看线程的 CPU 时间。
2. **只抓一份栈就下结论。** 必须连抓三次对比，否则分不清「正在工作」和「卡住了」。
3. **容器里用 `kill -3`。** 栈打到 stdout，可能被日志采集吞掉，或者几兆的输出把日志打爆。
4. **看到线程池满就调大线程池。** 先确认是单次变慢还是流量上涨，前者扩线程池只会把下游压得更死。
5. **忽略 `BLOCKED` 线程等的是哪个 monitor 地址。** 地址相同才说明是同一把锁的竞争，这是找持有者的关键线索。
6. **在卡死的进程上死等 `jstack`。** 进程到不了安全点时 `jstack` 会一直挂着。先去看 GC 日志，确认是不是 Full GC 把它卡住了。

## 自测题

> [!QUESTION] 线程栈里有 150 个 `RUNNABLE` 线程，能说明 CPU 很忙吗？
> 不能。`RUNNABLE` 包含正在等网络响应的线程——JVM 看不见内核态的阻塞，所以停在 `socketRead0` 的线程也显示为 `RUNNABLE`。判断 CPU 归属要看线程的实际 CPU 时间，比如 `top -H -p <pid>` 或 Arthas 的 `thread -n 3`。

> [!QUESTION] 为什么要连抓三次线程栈？
> 一份栈是某一瞬间的照片，分不清「正在正常工作」和「卡住了」。间隔 5 到 10 秒抓三次，栈三次完全相同（包括行号）的线程才是真正卡住的。顺带还能看出线程总数的变化趋势。

> [!QUESTION] 200 个 Tomcat 线程栈完全相同，都停在某个下游调用上，该怎么处理？
> 这是线程池被下游占满，不是线程池配小了。方向是给那个调用加超时和熔断，把慢依赖隔到独立线程池。调大线程池只会让雪崩来得晚一点、崩得更彻底。

> [!QUESTION] 线程池满了，怎么判断是「单次变慢」还是「流量上涨」？
> 看那个调用的 RT 曲线。RT 涨了是单次变慢，根因在下游（索引、GC、网络）；RT 平稳而 QPS 涨了是容量不够，按 Little's Law 并发数等于 QPS 乘 RT。两者的改法完全不同。
