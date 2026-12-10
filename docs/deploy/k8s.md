---
level: 进阶
tags: [Kubernetes, 探针, 优雅停机, QoS, 资源配额]
summary: 三种探针失败后的后果完全不同，摘流量和 SIGTERM 是并行发生的，以及 request 与 limit 怎么给
---

# K8s 上的 Java 服务

> [!ABSTRACT] 一句话版本
> - 摘流量和发 `SIGTERM` 是**同时**发生的，所以 `preStop` 里要先 sleep 几秒。
> - `liveness` 里查数据库，等于让依赖抖动一次就全体重启。
> - Java 启动慢，该用 `startupProbe` 顶住，而不是把 `liveness` 的初始延迟调到几分钟。

> [!NOTE] 分工
> 本页讲**在 K8s 上怎么配**；镜像本身怎么打、信号怎么传在 [容器镜像怎么打](#/deploy/container)；CPU limit 带来的节流在 [启动参数怎么定](#/jvm/params)。

## 一、三种探针各管什么

| 探针 | 回答什么问题 | 失败后果 |
| --- | --- | --- |
| `startupProbe` | 启动完了吗 | 只是继续等；成功之前另外两个探针不生效 |
| `readinessProbe` | 现在能接流量吗 | 从 Endpoints 摘除，**不重启** |
| `livenessProbe` | 是不是卡死了 | **直接重启容器** |

<figure class="fig">
<svg viewBox="0 0 760 280" class="dg" role="img" aria-label="图 1：三种探针失败后的不同后果">
<text class="th" x="380" y="28" text-anchor="middle">三种探针，失败后的后果完全不同</text>
<rect class="b1" x="40" y="62" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="79" text-anchor="middle" dominant-baseline="middle">startupProbe</text>
<text class="ta" x="230" y="84">还没起来吗，失败只是继续等</text>
<rect class="b2" x="40" y="108" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="125" text-anchor="middle" dominant-baseline="middle">readinessProbe</text>
<text class="ta" x="230" y="130">能接流量吗，失败就摘流量，不重启</text>
<rect class="b4" x="40" y="154" width="170" height="34" rx="8"/>
<text class="ts" x="125" y="171" text-anchor="middle" dominant-baseline="middle">livenessProbe</text>
<text class="ta" x="230" y="176">是不是卡死了，失败直接重启容器</text>
<text class="ta" x="380" y="212" text-anchor="middle">最危险的是 liveness 里查数据库：依赖一抖，全体重启</text>
<rect class="bg" x="40" y="226" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="244" text-anchor="middle" dominant-baseline="middle">liveness 只判断进程有没有卡死，不要在里面碰任何外部依赖</text>
<text class="ts" x="380" y="264" text-anchor="middle" dominant-baseline="middle">Java 启动慢，用 startupProbe 顶住，别把初始延迟调成几分钟</text>
</svg>
<figcaption>图 1：一个摘流量，一个重启——配错位置后果差很远</figcaption>
</figure>

最常见的事故长这样：`livenessProbe` 配成了 `/actuator/health`，而这个端点会检查数据库连通性。数据库抖了 30 秒，**所有** Pod 的 liveness 同时失败，于是全部重启；重启后又一起去连数据库，把刚缓过来的数据库再压垮一次。

正确的分工是：

```yaml
startupProbe:                 # 给启动留足时间
  httpGet: { path: /actuator/health/liveness, port: 8080 }
  failureThreshold: 30
  periodSeconds: 5            # 最多等 150 秒
livenessProbe:                # 只问进程活没活
  httpGet: { path: /actuator/health/liveness, port: 8080 }
  periodSeconds: 10
  failureThreshold: 3
readinessProbe:               # 这里才检查依赖
  httpGet: { path: /actuator/health/readiness, port: 8080 }
  periodSeconds: 5
  failureThreshold: 2
```

Spring Boot 的 `management.endpoint.health.probes.enabled=true` 会把 `liveness` 和 `readiness` 拆成两个端点，刚好对应这套分工。

## 二、优雅停机的真实时序

这是 Java 服务在 K8s 上最容易出问题的地方，因为**两件事是并行的**：

<figure class="fig">
<svg viewBox="0 0 760 328" class="dg" role="img" aria-label="图 2：删除 Pod 时摘除 Endpoint 与发送 SIGTERM 并行发生">
<text class="th" x="380" y="26" text-anchor="middle">删 Pod 时，摘流量和发信号是同时开始的</text>
<text class="ts" x="24" y="80" dominant-baseline="middle">控制面</text>
<rect class="b1" x="90" y="60" width="180" height="40" rx="8"/>
<text class="ts" x="180" y="80" text-anchor="middle" dominant-baseline="middle">从 Endpoints 摘除</text>
<line class="l" x1="270" y1="80" x2="288" y2="80" marker-end="url(#arr)"/>
<rect class="b1" x="290" y="60" width="190" height="40" rx="8"/>
<text class="ts" x="385" y="80" text-anchor="middle" dominant-baseline="middle">kube-proxy 同步规则</text>
<line class="l" x1="480" y1="80" x2="498" y2="80" marker-end="url(#arr)"/>
<rect class="b2" x="500" y="60" width="210" height="40" rx="8"/>
<text class="ts" x="605" y="80" text-anchor="middle" dominant-baseline="middle">新流量才真正停下</text>
<text class="ts" x="24" y="150" dominant-baseline="middle">kubelet</text>
<rect class="b4" x="90" y="130" width="180" height="40" rx="8"/>
<text class="ts" x="180" y="150" text-anchor="middle" dominant-baseline="middle">同时发出 SIGTERM</text>
<line class="l" x1="270" y1="150" x2="288" y2="150" marker-end="url(#arr)"/>
<rect class="b4" x="290" y="130" width="190" height="40" rx="8"/>
<text class="ts" x="385" y="150" text-anchor="middle" dominant-baseline="middle">应用立刻开始关闭</text>
<line class="l" x1="480" y1="150" x2="498" y2="150" marker-end="url(#arr)"/>
<rect class="b4" x="500" y="130" width="210" height="40" rx="8"/>
<text class="ts" x="605" y="150" text-anchor="middle" dominant-baseline="middle">可是流量还在进来</text>
<text class="ta" x="380" y="198" text-anchor="middle">中间这段时间，请求会打到一个正在关闭的实例上</text>
<rect class="bg" x="100" y="212" width="560" height="62" rx="10"/>
<text class="th" x="380" y="232" text-anchor="middle">修法：preStop 里先睡一会儿</text>
<text class="ts" x="380" y="256" text-anchor="middle">睡 5 到 10 秒，等摘流量真正生效，应用再开始关闭</text>
<rect class="bg" x="40" y="286" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="303" text-anchor="middle" dominant-baseline="middle">宽限期要大于 preStop 的睡眠加上应用自身的关闭耗时</text>
</svg>
<figcaption>图 2：那批 502 就出在两条线的时间差里</figcaption>
</figure>

一份能用的配置：

```yaml
terminationGracePeriodSeconds: 45      # 10（preStop）+ 30（关闭）+ 余量
lifecycle:
  preStop:
    exec:
      command: ["sh", "-c", "sleep 10"]
```

```properties
# Spring Boot 侧
server.shutdown=graceful
spring.lifecycle.timeout-per-shutdown-phase=30s
```

三个数字必须对得上：`terminationGracePeriodSeconds` > `preStop` 睡眠 + 应用关闭超时。配反了的后果是应用还没处理完在途请求就被 `SIGKILL`。

> [!TIP] 为什么 preStop 是 sleep 而不是别的
> 直觉上应该在 `preStop` 里调一个「开始下线」的接口，但那其实不必要——`SIGTERM` 已经会触发应用关闭。`preStop` 要解决的是另一个问题：**让应用晚一点开始关闭**，等控制面把流量摘干净。所以一个什么都不做的 `sleep` 恰恰是对的。

## 三、request 和 limit 怎么给

| | 建议 | 理由 |
| --- | --- | --- |
| memory request | = limit | 拿到 Guaranteed QoS，节点内存紧张时最后才被驱逐 |
| memory limit | 按内存账算 | 见 [JVM 内存都花在哪](#/jvm/memory-layout) |
| cpu request | 按日常水位给 | 它决定调度和 CPU 份额 |
| cpu limit | 给足，或者不设 | 设小了会被 CFS 节流，表现为 P99 周期性抖动 |

memory 的 request 和 limit 设成相等，Pod 就是 Guaranteed 级别。这对 Java 服务很重要：Burstable 的 Pod 在节点内存紧张时会先被驱逐，而 Java 进程的 RSS 本来就偏高，很容易成为第一个被挑中的。

CPU 这边的权衡反过来。`cpu.limit` 是硬节流：配额用完就强制让出，直到下个 100 毫秒周期。JIT 编译、GC、序列化都是突发性的 CPU 需求，最容易撞上节流，症状是**平均 CPU 使用率不高，但 P99 延迟周期性地跳**。遇到这种曲线，先看 `cat /sys/fs/cgroup/cpu.stat` 里的 `nr_throttled` 是不是在涨。

## 深化：探针的超时时间比阈值更关键

探针配置里最常被忽略的是 `timeoutSeconds`，它的默认值是 **1 秒**。

一个 HTTP 探针，如果应用正好在 GC 停顿里、或者线程池刚好被占满，1 秒内返回不了就算失败。`failureThreshold: 3` + `periodSeconds: 10` 看着很宽容（要连续失败 30 秒），但如果每次探测都因为 1 秒超时而失败，这个「宽容」就不存在了。

更糟的组合是：服务在高负载下响应变慢 → 探针超时 → liveness 失败 → 重启 → 剩下的实例承担更多流量 → 它们也变慢 → 也被重启。**一个本来只是「有点慢」的服务，被探针配置变成了雪崩。**

所以探针的超时要按最坏情况给，而不是按平均响应时间给：

```yaml
livenessProbe:
  timeoutSeconds: 5        # 不是默认的 1
  periodSeconds: 10
  failureThreshold: 3      # 真正卡死 35 秒才重启
```

还有一条：**探针端点要足够轻**。它不该经过任何业务线程池——否则线程池一满，探针自己也被排队挡在外面，于是「线程池满」立刻升级成「全体重启」。Spring Boot 的 Actuator 端点默认和业务共用线程池，流量大的服务可以用 `management.server.port` 把管理端点挪到独立端口。

## 进阶：滚动发布时的副本数与中断预算

`maxSurge` 和 `maxUnavailable` 这两个参数决定了发布过程中的容量曲线，而默认值（各 25%）在小副本数下会出问题。

副本数 4、`maxUnavailable: 25%` 时，允许同时有 1 个不可用——看着没问题。但副本数如果是 2，25% 向下取整是 0，K8s 会强制至少为 1，于是发布期间**一半容量消失**。如果这个服务平时水位就在 60%，发布时剩下的那一个要扛 120%，于是超时、熔断、告警一起来。

稳妥的配法是显式写死而不是用百分比：

```yaml
strategy:
  rollingUpdate:
    maxSurge: 1
    maxUnavailable: 0      # 先起新的，再停旧的，容量不下降
```

`maxUnavailable: 0` 要求集群有富余资源来多跑一个 Pod，代价是发布慢一点。对在线服务这笔交易通常划算。

另一半是 `PodDisruptionBudget`。它管的不是发布，而是**节点维护、驱逐、集群升级**这类自愿中断：

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
spec:
  minAvailable: 2
  selector:
    matchLabels: { app: my-service }
```

没有 PDB 时，运维排空一个节点可能把你仅有的两个副本同时赶走。这类事故和发布无关，所以在发布流程里怎么演练都发现不了——它只在某个周四下午集群升级时出现一次。

## 常见坑

1. **`livenessProbe` 检查外部依赖。** 数据库抖一下，全体 Pod 同时重启，还会把恢复中的数据库再压垮。依赖检查属于 readiness。
2. **没有 `preStop`。** 摘流量和 `SIGTERM` 并行，发布时必然有一批请求打到正在关闭的实例上。
3. **宽限期小于关闭耗时。** 应用还在处理在途请求就被 `SIGKILL`，优雅停机等于没配。
4. **`timeoutSeconds` 留默认的 1 秒。** 一次 GC 停顿就能让探针失败，高负载下会演变成重启雪崩。
5. **memory request 和 limit 不相等。** Pod 变成 Burstable，节点内存紧张时优先被驱逐，而 Java 的 RSS 偏高最容易被挑中。
6. **副本数 2 还用默认的 `maxUnavailable: 25%`。** 发布期间一半容量消失。显式写 `maxUnavailable: 0` 更安全。
7. **只配 Deployment 不配 PDB。** 节点维护时副本可能被一次性赶空，而这在发布演练里永远测不出来。

## 自测题

> [!QUESTION] `livenessProbe` 和 `readinessProbe` 最本质的区别是什么？
> 失败后果不同：readiness 失败只是从 Endpoints 摘除、不重启，适合检查外部依赖；liveness 失败会重启容器，所以只能判断进程本身是否卡死。把依赖检查放进 liveness，会让依赖抖动变成全体重启。

> [!QUESTION] 配了优雅停机，发布时仍有少量 502，最可能的原因是什么？
> 摘除 Endpoint 和发送 `SIGTERM` 是并行的，而摘流量要经过 kube-proxy、Ingress 同步才生效。应用收到信号开始关闭时，流量还在进来。解法是在 `preStop` 里 sleep 5 到 10 秒。

> [!QUESTION] 平均 CPU 不高但 P99 延迟周期性跳动，查什么？
> 查 CPU 节流。`cpu.limit` 通过 CFS 配额实现，每 100 毫秒一个周期，用完就强制让出。看容器内 `cpu.stat` 的 `nr_throttled` 是否在增长。GC 和 JIT 这类突发需求最容易撞上。

> [!QUESTION] 为什么 memory 的 request 和 limit 建议设成相等？
> 相等时 Pod 是 Guaranteed QoS，节点内存紧张时最后才被驱逐。不相等则是 Burstable，会被优先驱逐——而 Java 进程的 RSS 本来就偏高，最容易被挑中。
