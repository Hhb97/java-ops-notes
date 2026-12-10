---
level: 进阶
tags: [Arthas, 排障, JVM, 命令速查]
summary: Arthas 常用命令按用途分类速查，附典型排障场景与命令组合，便于故障现场快速取用
---

# Arthas 命令与排障场景速查

> [!ABSTRACT] 一句话版本
> - 先 `dashboard` 看全局，再按症状选命令，排查完 `quit` 释放 attach。
> - 命令记不住没关系，记住「症状 → 命令」的映射，现场查本页即可。

## 一、启动与全局

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="Arthas 使用流程：启动选择进程、dashboard 全局、按症状选命令、退出释放">
<text class="ts" x="380" y="24" text-anchor="middle">Arthas 是无侵入诊断：attach 进程，用完退出</text>
<rect class="b1" x="25" y="60" width="150" height="48" rx="9"/><rect class="b2" x="200" y="60" width="150" height="48" rx="9"/><rect class="b3" x="375" y="60" width="150" height="48" rx="9"/><rect class="b5" x="550" y="60" width="185" height="48" rx="9"/>
<line class="l" x1="175" y1="84" x2="200" y2="84" marker-end="url(#arr)"/><line class="l" x1="350" y1="84" x2="375" y2="84" marker-end="url(#arr)"/><line class="l" x1="525" y1="84" x2="550" y2="84" marker-end="url(#arr)"/>
<text class="ts" x="100" y="84" text-anchor="middle" dominant-baseline="middle">arthas-boot</text><text class="ts" x="275" y="84" text-anchor="middle" dominant-baseline="middle">选目标进程</text><text class="ts" x="450" y="84" text-anchor="middle" dominant-baseline="middle">dashboard</text><text class="ts" x="642" y="84" text-anchor="middle" dominant-baseline="middle">按症状选命令 → quit</text>
<rect class="bg" x="25" y="132" width="710" height="56" rx="10"/>
<text class="ts" x="380" y="152" text-anchor="middle" dominant-baseline="middle">启动：java -jar arthas-boot.jar　·　退出：quit / stop（stop 会重置增强的类）</text>
<text class="ts" x="380" y="174" text-anchor="middle" dominant-baseline="middle">生产环境定位后及时退出，避免探针常驻带来开销</text>
</svg>
<figcaption>图 1：标准使用流程，四步闭环</figcaption>
</figure>

```bash
java -jar arthas-boot.jar          # 启动并列出 Java 进程
java -jar arthas-boot.jar --telnet-port 9999   # 指定端口（多人协作时）
```

## 二、命令按用途速查

| 类别 | 命令 | 用途 |
| --- | --- | --- |
| 全局 | `dashboard` | 实时看内存、GC、线程、JVM 信息 |
| 全局 | `jvm` | 查看 JVM 详细参数与运行时信息 |
| 线程 | `thread` | 列出所有线程；`thread -n 5` 显示最忙的 5 个 |
| 线程 | `thread -b` | 找出阻塞其他线程的线程（死锁/锁竞争） |
| 线程 | `thread --state WAITING` | 按状态过滤线程 |
| 方法观测 | `watch` | 观察方法入参/返回值/抛异常 |
| 方法观测 | `trace` | 打印方法内部调用路径与各节点耗时 |
| 方法观测 | `stack` | 打印方法被调用的调用栈 |
| 方法观测 | `monitor` | 按周期统计方法调用次数与成功率 |
| 方法观测 | `tt` | 记录方法每次调用，可重放（时间隧道） |
| 类相关 | `sc` / `sm` | 查已加载的类 / 方法 |
| 类相关 | `jad` | 反编译已加载的类，确认线上真实代码 |
| 类相关 | `classloader` | 查看类加载器层级与加载来源 |
| 热更新 | `redefine` / `ognl` | 热替换 class / 执行表达式（谨慎） |
| 内存 | `heapdump` | dump 堆快照给 MAT 分析 |
| 性能 | `profiler` | 生成火焰图（CPU / 分配） |

## 三、典型场景与命令组合

### 场景 1：CPU 飙高

```bash
dashboard                 # 确认 CPU 与线程状态
thread -n 3               # 找最忙的线程与栈
thread --state RUNNABLE   # 看可运行线程在做什么
profiler start --event cpu  # 需要更细粒度时抓火焰图
profiler stop
```

判断顺序：先分清是 GC 线程还是业务线程 —— GC 线程高查内存，业务线程高看栈顶方法。

### 场景 2：接口慢但 CPU 不高

```bash
trace com.example.OrderService placeOrder        # 看方法内部耗时分布
watch com.example.OrderService placeOrder '{params, returnObj}' -x 2  # 看真实入参
```

常见于：下游依赖慢、锁等待、GC 停顿、缓存未命中。

### 场景 3：疑似死锁 / 线程卡住

```bash
thread -b                 # 直接显示阻塞源头
thread | grep -i BLOCKED  # 汇总阻塞线程
```

### 场景 4：内存泄漏

```bash
dashboard                 # 看堆是否持续增长
jvm                       # 看 GC 与内存池
heapdump --live /tmp/dump.hprof   # 只 dump 存活对象
```

dump 出来用 MAT 看支配树（dominator tree）与 GC Roots 引用链，找出「谁在持有这些对象」。

### 场景 5：怀疑线上跑的是旧代码

```bash
sc -d com.example.OrderService    # 查看类加载信息、来源路径、时间戳
jad com.example.OrderService      # 反编译核对逻辑
```

## 四、常用参数速记

| 参数 | 含义 |
| --- | --- |
| `-n 5` | 显示前 N 个结果（`thread`） |
| `-c 5` | 采样周期秒数（`monitor`） |
| `-x 3` | 结果展开深度（`watch`/`tt`） |
| `--live` | 只 dump 存活对象（`heapdump`） |
| `-b` | 显示阻塞源头（`thread`） |
| `--event cpu/alloc` | 火焰图事件类型（`profiler`） |

## 五、命令的开销分级

同样是 Arthas 的命令，对线上服务的影响差很远：

<figure class="fig">
<svg viewBox="0 0 760 282" class="dg" role="img" aria-label="图 2：Arthas 命令按对线上服务的开销分成三级">
<text class="th" x="380" y="28" text-anchor="middle">Arthas 的命令不是都一样便宜</text>
<rect class="b2" x="40" y="62" width="170" height="38" rx="8"/>
<text class="ts" x="125" y="81" text-anchor="middle" dominant-baseline="middle">只读类</text>
<text class="ta" x="230" y="86">dashboard、thread、jvm，几乎没开销</text>
<rect class="b3" x="40" y="108" width="170" height="38" rx="8"/>
<text class="ts" x="125" y="127" text-anchor="middle" dominant-baseline="middle">字节码增强类</text>
<text class="ta" x="230" y="132">watch、trace、tt，会改字节码，有开销</text>
<rect class="b4" x="40" y="154" width="170" height="38" rx="8"/>
<text class="ts" x="125" y="173" text-anchor="middle" dominant-baseline="middle">高开销类</text>
<text class="ta" x="230" y="178">profiler、heapdump，会明显影响服务</text>
<text class="ta" x="380" y="214" text-anchor="middle">watch 加在高频方法上，等于给每次调用都加一道拦截</text>
<rect class="bg" x="40" y="228" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="246" text-anchor="middle" dominant-baseline="middle">所以 watch 和 trace 一定要带条件和次数限制，查完立刻停</text>
<text class="ts" x="380" y="266" text-anchor="middle" dominant-baseline="middle">退出时记得 stop 或 shutdown，否则增强过的字节码会一直留着</text>
</svg>
<figcaption>图 2：只读的随便用，增强的要带限制，高开销的先摘流量</figcaption>
</figure>

三条配套习惯：

- **增强类命令永远带 `-n` 限次数**。`watch Foo bar '{params,returnObj}' -n 5` 抓 5 次就自动停，比靠手动 `Ctrl+C` 可靠。
- **带条件过滤**。`-e` 只看异常、`'params[0] > 100'` 只看特定入参，能把触发次数降几个数量级。
- **退出前 `stop`**。只关终端不等于卸载增强，`stop` 才会把改过的字节码还原。

## 深化：命令开销与观测的边界

- `trace`、`watch`、`tt` 通过字节码增强插入探针，高频方法上会有额外开销；**定位问题后立刻停止**。
- `redefine` 热更新有类加载器与结构限制，且不可回退到原 class（除非重新加载），生产使用需有回滚预案。
- 偶发问题用 `tt` 记录调用现场再重放，比反复 `watch` 等待复现更高效。

> [!TIP] 现场口诀
> 全局 dashboard → 症状选命令 → 看栈看参看耗时 → 定位后 quit。别在没看清全局时就乱下命令。

## 常见坑

1. 用错 JDK 用户导致 attach 失败或看不到目标进程。
2. `watch` 展开深度 `-x` 设太大，输出爆屏且拖慢服务。
3. 生产长时间开 `trace`/`monitor`，探针开销放大故障。
4. dump 完整堆（含大量可回收对象）导致文件巨大、分析缓慢，应加 `--live`。
5. 把 `redefine` 当常规修复手段，忽略其不可回退的限制。

## 自测题

> [!QUESTION] 想找出「阻塞其他线程的那个线程」，用哪条命令？
> `thread -b`，它会显示阻塞源头（持有锁且让其他线程等待的线程）。

> [!QUESTION] `trace` 和 `watch` 分别适合解决什么问题？
> `trace` 打印方法内部调用路径与各节点耗时，适合定位「慢在哪一段」；`watch` 观察真实入参与返回值，适合定位「传了什么参数导致异常/错误结果」。

> [!QUESTION] 为什么 dump 堆时建议加 --live？
> 只 dump 存活对象，排除可回收对象，文件更小、分析更快，更容易聚焦真正的泄漏持有链。

> [!QUESTION] 排查完为什么建议执行 quit 而不是把 Arthas 留着？
> Arthas 的观测命令通过字节码增强插入探针，常驻会带来额外开销与线程占用；退出可释放 attach 并（stop 时）恢复被增强的类，避免影响生产服务。
