---
level: 进阶
tags: [JVM, GC, G1, ZGC, GC 日志]
summary: G1 / ZGC / Parallel 怎么选，GC 日志里只需要看四个数，以及什么时候该调 GC、什么时候该改代码
---

# GC 选型与 GC 日志怎么读

> [!ABSTRACT] 一句话版本
> - 选收集器只看两件事：堆多大、能接受多长的停顿。其余都是细节。
> - GC 日志里真正要看的只有四个数：单次停顿、停顿频率、回收效果、老年代趋势。
> - 回收之后老年代占用仍在持续上升，就是泄漏——这时候调 GC 参数一点用都没有。

> [!NOTE] 分工
> 本页讲**选型与日志判读**；堆该配多大在 [JVM 内存都花在哪](#/jvm/memory-layout)；内存真的不够用时的报错与堆转储分析在 [八种 OutOfMemoryError](#/jvm/oom)。

## 一、三个收集器，按两个维度选

| 收集器 | 停顿量级 | 合适的堆 | 代价 | 适用 |
| --- | --- | --- | --- | --- |
| **G1** | 几十到几百毫秒，可设目标 | 4 ~ 32 GB | 吞吐略低于 Parallel | 绝大多数在线业务，默认选它 |
| **ZGC** | 亚毫秒，且几乎不随堆增长 | 8 GB 到 TB 级 | 额外 CPU 与内存开销 | 延迟敏感、大堆 |
| **Parallel** | 随堆线性增长，大堆会很长 | 不限，但停顿不可控 | 停顿长 | 离线批处理，吞吐优先 |

判断只需要两步：

1. **要求停顿小于 10 毫秒吗？** 是 → ZGC。注意「要求」指的是业务真的会因此出问题，不是「越小越好」。
2. **用户在等结果吗？** 等 → G1；不等（跑批、离线任务）→ Parallel，它的吞吐最高。

<figure class="fig">
<svg viewBox="0 0 760 276" class="dg" role="img" aria-label="图 1：按堆大小与停顿要求划分的收集器选型区间">
<text class="th" x="380" y="28" text-anchor="middle">选收集器只看两个维度</text>
<text class="ts" x="24" y="82" dominant-baseline="middle">停顿要求</text>
<rect class="b5" x="130" y="60" width="200" height="44" rx="8"/>
<text class="ts" x="230" y="74" text-anchor="middle" dominant-baseline="middle">小于 10 毫秒</text>
<text class="ts" x="230" y="92" text-anchor="middle" dominant-baseline="middle">ZGC</text>
<rect class="b1" x="350" y="60" width="200" height="44" rx="8"/>
<text class="ts" x="450" y="74" text-anchor="middle" dominant-baseline="middle">几十到几百毫秒</text>
<text class="ts" x="450" y="92" text-anchor="middle" dominant-baseline="middle">G1</text>
<rect class="b3" x="570" y="60" width="160" height="44" rx="8"/>
<text class="ts" x="650" y="74" text-anchor="middle" dominant-baseline="middle">无所谓</text>
<text class="ts" x="650" y="92" text-anchor="middle" dominant-baseline="middle">Parallel</text>
<text class="ts" x="24" y="142" dominant-baseline="middle">合适堆</text>
<rect class="bg" x="130" y="120" width="200" height="44" rx="8"/>
<text class="ts" x="230" y="142" text-anchor="middle" dominant-baseline="middle">8 GB 到 TB 级</text>
<rect class="bg" x="350" y="120" width="200" height="44" rx="8"/>
<text class="ts" x="450" y="142" text-anchor="middle" dominant-baseline="middle">4 到 32 GB</text>
<rect class="bg" x="570" y="120" width="160" height="44" rx="8"/>
<text class="ts" x="650" y="142" text-anchor="middle" dominant-baseline="middle">不限</text>
<text class="ta" x="380" y="186" text-anchor="middle">问题不是「哪个最先进」，是「用户在不在等结果」</text>
<rect class="bg" x="40" y="200" width="680" height="64" rx="9"/>
<text class="ts" x="380" y="218" text-anchor="middle" dominant-baseline="middle">在线业务默认 G1，它的调参成本最低，出问题的资料也最多</text>
<text class="ts" x="380" y="236" text-anchor="middle" dominant-baseline="middle">跑批换 Parallel，同样的机器能多跑出一成吞吐</text>
<text class="ts" x="380" y="254" text-anchor="middle" dominant-baseline="middle">ZGC 省的是停顿，花的是 CPU 和内存，小堆上不划算</text>
</svg>
<figcaption>图 1：两个问题就能定下来，剩下的都是参数微调</figcaption>
</figure>

> [!TIP] 不要为了「更先进」换 ZGC
> ZGC 的并发标记和转移要占用额外 CPU，堆里还要留出转移用的空间。堆只有 2 ~ 4 GB、停顿 200 毫秒也没人投诉的服务换过去，往往是吞吐降了而延迟没改善——因为原来的停顿本来就不是瓶颈。

## 二、GC 日志里只看四个数

先把日志打出来并轮转：

```bash
-Xlog:gc*:file=/data/log/gc.log:time,uptime,level:filecount=10,filesize=50M
```

然后看这四个：

**一、单次停顿时长。** 日志里的 `Pause Young` / `Pause Full` 后面那个毫秒数。关注的是 P99 而不是平均——平均 30 毫秒但偶尔 2 秒，用户感知到的是那 2 秒。

**二、停顿频率。** 相邻两次 GC 的时间间隔。这个数单独看没有意义，要和上一个相乘。

**三、GC 总开销。** 这是真正的结论指标：

```text
GC 开销 = 单次停顿 × 单位时间内次数

200 ms × 每 10 秒一次  = 2%    可以接受
200 ms × 每 2  秒一次  = 10%   需要处理
```

经验线是 **5%**。超过它说明有十分之一的时间服务在停着，而这部分延迟会完整地加在 P99 上。

**四、回收前后的堆占用。** 日志里 `1024M->256M(2048M)` 这种格式，意思是从 1024 MB 回收到 256 MB，堆总共 2048 MB。要看的是**箭头右边那个数的长期趋势**：

- 右边稳定在某个水位：正常，这是服务的常驻对象。
- 右边持续抬升：老年代里有东西回收不掉，这是泄漏的信号。

> [!WARNING] Full GC 是红线，不是指标
> 在线服务的 G1 日志里出现 `Pause Full` 就该当事故看。它意味着并发标记没跟上分配速度（「并发模式失败」），或者有大对象分配不下。这时候要查的是分配速率和大对象，不是去调 `MaxGCPauseMillis`。

## 三、什么时候调 GC，什么时候改代码

这是最值得分清的一条边界，因为调错方向会浪费很多天。

<figure class="fig">
<svg viewBox="0 0 760 300" class="dg" role="img" aria-label="图 2：按 GC 后老年代趋势判断该调参数还是该改代码">
<text class="th" x="380" y="28" text-anchor="middle">看 GC 之后的老年代，而不是 GC 之前</text>
<rect class="b1" x="250" y="56" width="260" height="36" rx="8"/>
<text class="ts" x="380" y="74" text-anchor="middle" dominant-baseline="middle">回收之后，老年代占用怎么走</text>
<line class="la" x1="330" y1="92" x2="190" y2="124" marker-end="url(#arr-a)"/>
<line class="la" x1="430" y1="92" x2="570" y2="124" marker-end="url(#arr-a)"/>
<rect class="b2" x="50" y="128" width="280" height="36" rx="8"/>
<text class="ts" x="190" y="146" text-anchor="middle" dominant-baseline="middle">稳定在某个水位</text>
<rect class="b4" x="430" y="128" width="280" height="36" rx="8"/>
<text class="ts" x="570" y="146" text-anchor="middle" dominant-baseline="middle">一路抬升，回不去</text>
<rect class="bg" x="50" y="178" width="280" height="80" rx="9"/>
<text class="ts" x="190" y="198" text-anchor="middle">内存是够的，问题在 GC 本身</text>
<text class="ts" x="190" y="220" text-anchor="middle">调停顿目标、调堆大小</text>
<text class="ts" x="190" y="242" text-anchor="middle">换收集器也可能有用</text>
<rect class="bg" x="430" y="178" width="280" height="80" rx="9"/>
<text class="ts" x="570" y="198" text-anchor="middle">有东西回收不掉，是泄漏</text>
<text class="ts" x="570" y="220" text-anchor="middle">调 GC 参数毫无意义</text>
<text class="ts" x="570" y="242" text-anchor="middle">去做堆转储，找持有者</text>
<text class="ta" x="380" y="278" text-anchor="middle">调参只能让「够用的内存」用得更好，不能变出内存</text>
</svg>
<figcaption>图 2：分叉点只有一个问题——回收完之后，老年代回不回得去</figcaption>
</figure>

**该调 GC 的情况**：回收后老年代稳定，但停顿太长或太频繁。可以试：

- 停顿长 → 调小 `-XX:MaxGCPauseMillis`（G1 会用更小的回收集来凑目标，代价是更频繁）。
- 太频繁 → 多半是年轻代太小导致对象过早晋升，可以适当加堆，或者检查是不是显式设了 `-Xmn` 把 G1 的自适应给关掉了。
- `Humongous` 分配很多 → 有超过 region 一半大小的大对象，考虑调大 `-XX:G1HeapRegionSize` 或者从代码上拆小对象。

**该改代码的情况**：回收后老年代持续抬升，或者分配速率高得离谱（日志里年轻代回收间隔只有一两秒）。前者是泄漏，后者是在热点路径上疯狂创建临时对象。这两类问题调什么参数都是拖时间。

## 深化：停顿目标不是承诺，是预算

`-XX:MaxGCPauseMillis=200` 常被理解成「保证停顿不超过 200 毫秒」，但它实际是一个**软目标**：G1 用它来反推这次回收应该选多少个 region 进回收集。选得少，这次停顿短但回收的内存也少，于是下次来得更快。

这就带来一个直觉之外的结果：**把目标从 200 调到 50，总停顿时间通常会变长**。每次停顿短了，但次数多了，而每次 GC 都有固定开销（根扫描、线程暂停与恢复）。总开销是「次数 × 固定开销 + 实际回收工作」，次数一多，固定开销那部分就被放大。

所以调这个参数的正确姿势是：**先量出当前的总开销和 P99 停顿，改完再量一次，看两个数一起变好了没有**。只盯单次停顿去调，很容易调出一个「每次都很快但一直在 GC」的配置。

还有一个边界：当目标设得低于 G1 物理上能做到的下限（大堆、存活对象多时），G1 就会一直达不到目标并持续缩小回收集，最终可能导致并发标记跟不上分配——然后是 Full GC。这时候日志里会看到停顿目标长期不达标，那是在提示你这个目标不现实。

## 进阶：分配速率比堆大小更能解释 GC 频率

很多人调 GC 的第一反应是加堆，但对**年轻代回收频率**来说，更直接的因子是分配速率。

```text
年轻代回收间隔 ≈ 年轻代大小 ÷ 分配速率
```

一个每秒分配 500 MB 的服务，年轻代 1 GB，大约 2 秒一次回收；加堆到年轻代 2 GB，变成 4 秒一次——频率减半，但每次要扫的存活对象更多，单次停顿变长。总开销未必降。

反过来，把分配速率从 500 MB/s 降到 100 MB/s，频率直接降到五分之一，而单次停顿不变。**降分配速率是唯一能同时改善频率和停顿的手段**，它在代码侧：

- 日志里的字符串拼接。`log.debug("x=" + obj)` 在 debug 关闭时仍然会拼接字符串，换成占位符 `log.debug("x={}", obj)` 就没有这次分配。
- 循环里创建的临时集合、每次请求 new 一遍的 `SimpleDateFormat`、反复装箱的包装类型。
- 大 JSON 的反复序列化与反序列化——这往往是分配速率榜首，而它在监控上只表现为「GC 有点频繁」。

怎么量分配速率？GC 日志里相邻两次年轻代回收之间，年轻代从回收后的大小涨回触发阈值，这个增量除以时间就是。很多 APM 也直接给 `allocation rate` 这个指标。

> [!TIP] 一个经验量级
> 普通业务服务的分配速率在几十到几百 MB/s 是正常的，到 GB/s 量级就该去看代码了——那通常意味着热点路径上有一个不必要的大对象在反复创建。

## 常见坑

1. **在 G1 上显式设 `-Xmn`。** 这会关掉 G1 对年轻代大小的自适应调整，等于手动接管了它最擅长的部分，通常只会变差。
2. **只看平均停顿。** 平均 30 毫秒、P99 两秒的服务，用户体验由后者决定。GC 指标一律看分位数。
3. **把 Full GC 当成「偶尔发生很正常」。** 在线服务的 G1 出现 Full GC 就是异常信号，要查分配速率、大对象和并发标记是否跟得上。
4. **换收集器当作性能优化。** 先确认瓶颈真的在 GC（总开销超过 5%），否则换了也白换，还引入一堆陌生参数。
5. **GC 日志不轮转。** 跑几个月把磁盘写满，或者出事时发现日志早被覆盖了。`filecount` 和 `filesize` 必须配。

## 自测题

> [!QUESTION] 选 G1 还是 ZGC，判断依据是什么？
> 两个问题：业务是否真的要求停顿小于 10 毫秒，以及堆有多大。要求亚毫秒停顿或堆在 8 GB 以上选 ZGC；绝大多数在线业务选 G1，它调参成本最低。离线跑批用 Parallel，吞吐最高。

> [!QUESTION] GC 日志里 `1024M->256M(2048M)`，哪个数最值得长期盯？
> 箭头右边的 256M，也就是回收之后的占用。它稳定说明内存够用；它持续抬升说明有对象回收不掉，是泄漏信号。左边那个数和堆总量都不说明问题。

> [!QUESTION] 把 `MaxGCPauseMillis` 从 200 调到 50，总停顿时间一定变短吗？
> 通常反而变长。目标变小后 G1 每次选更少的 region，单次停顿短了但次数多了，而每次 GC 都有固定开销。要同时量总开销和 P99 停顿，看两个数一起变好了没有。

> [!QUESTION] GC 很频繁，加堆和降分配速率哪个更有效？
> 降分配速率。加堆只是把回收间隔拉长，单次要扫的存活对象反而更多，总开销未必降；降分配速率同时改善频率和停顿。常见来源是日志字符串拼接、循环里的临时对象、大 JSON 的反复序列化。
