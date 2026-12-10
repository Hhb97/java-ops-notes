---
level: 进阶
tags: [运维, 部署, 监控, Arthas, Grafana, Prometheus]
summary: Java 服务从构建部署到监控告警的完整链路，含 Arthas 排障场景、Grafana 可视化思路、常见问题与最佳实践
---

# Java 服务运维部署监控全景笔记

> [!ABSTRACT] 一句话版本
> - **部署**解决「怎么把代码稳定送上线」，核心是制品不可变、配置外置、优雅上下线。
> - **监控**解决「上线后怎么知道它好不好」，核心是指标（Metrics）、日志（Logs）、链路（Traces）三支柱。
> - **排障**解决「出问题怎么快速定位」，Arthas 是 JVM 内的手术刀，Grafana 是全局的仪表盘。
> - 三者用**同一个服务标识（service / instance）**串起来，才不会在故障时手忙脚乱。

> [!NOTE] 这一篇是地图，不是全部
> 本页按「部署 → 监控 → 告警 → 排障 → 可视化」给出全景和判断依据，每一节都点到为止。需要往下挖时：内存与 GC 看 [JVM 与内存](#/jvm/memory-layout) 五篇，镜像与发布看 [部署与发布](#/deploy/container) 三篇，指标日志链路看 [监控与告警](#/observe/micrometer) 四篇，现场排查与容量看 [排障与容量](#/trouble/cpu) 三篇。

## 一、仓库说明与阅读方式

### 1.1 这份笔记解决什么问题

很多 Java 工程师会写业务代码，但一到线上就卡住：镜像怎么打、JVM 参数怎么给、CPU 飙高怎么看、告警怎么配才不吵、Grafana 面板怎么搭才有意义。本笔记把这条链路按「**部署 → 监控 → 告警 → 排障 → 可视化 → 最佳实践**」串成一条主线，每节给出可直接照做的做法和判断依据。

### 1.2 仓库目录结构

| 路径 | 作用 |
| --- | --- |
| `docs/ops/java-ops-monitoring.md` | 本笔记：全景主线，覆盖部署、监控、告警、排障、可视化、最佳实践 |
| `docs/ops/arthas-cheatsheet.md` | 速查：Arthas 命令与典型排障场景的对应关系 |
| `docs/ops/grafana-promql.md` | 速查：Grafana 面板设计与常用 PromQL |
| `assets/nav.js` | 目录登记：新增笔记后在这里加一行 `path` |
| `assets/app.js` / `assets/style.css` | 站点模板：搜索、主题、自测题掌握度跟踪 |
| `tools/build_index.py` | 重建搜索索引（新增/修改笔记后运行） |
| `tools/check.py` / `tools/svgcheck.py` | 结构与图解校验 |
| `index.html` | 站点入口与首页 |

> [!TIP] 如何持续补充
> 新增一篇笔记：`docs/ops/` 下建 `.md`（照抄现有 front matter）→ 在 `assets/nav.js` 登记 → 依次运行 `python tools/build_index.py && python tools/check.py && python tools/svgcheck.py` → 推送即可。全站搜索会自动收录，无需改前端代码。

### 1.3 三个贯穿全篇的概念

- **不可变制品**：同一个镜像/包，从测试到生产不重新构建，只改配置。
- **可观测性三支柱**：Metrics（可聚合的数字）、Logs（离散事件）、Traces（一次请求的跨服务路径）。
- **SLO 驱动**：告警不是「指标超了就报」，而是「影响用户体验时才报」。

## 二、Java 服务部署与运维要点

### 2.1 一条可靠的发布链路

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="Java 服务发布链路：提交、构建、制品、部署、健康检查、流量接入">
<text class="ts" x="380" y="24" text-anchor="middle">一次发布，产物只有一份，配置随环境变化</text>
<rect class="b1" x="20" y="60" width="120" height="48" rx="9"/><rect class="b2" x="165" y="60" width="120" height="48" rx="9"/><rect class="b3" x="310" y="60" width="120" height="48" rx="9"/><rect class="b5" x="455" y="60" width="120" height="48" rx="9"/><rect class="b1" x="600" y="60" width="140" height="48" rx="9"/>
<line class="l" x1="140" y1="84" x2="165" y2="84" marker-end="url(#arr)"/><line class="l" x1="285" y1="84" x2="310" y2="84" marker-end="url(#arr)"/><line class="l" x1="430" y1="84" x2="455" y2="84" marker-end="url(#arr)"/><line class="l" x1="575" y1="84" x2="600" y2="84" marker-end="url(#arr)"/>
<text class="ts" x="80" y="84" text-anchor="middle" dominant-baseline="middle">提交</text><text class="ts" x="225" y="84" text-anchor="middle" dominant-baseline="middle">构建镜像</text><text class="ts" x="370" y="84" text-anchor="middle" dominant-baseline="middle">推制品库</text><text class="ts" x="515" y="84" text-anchor="middle" dominant-baseline="middle">部署</text><text class="ts" x="670" y="84" text-anchor="middle" dominant-baseline="middle">健康检查</text>
<rect class="bg" x="20" y="132" width="720" height="56" rx="10"/>
<text class="ts" x="380" y="152" text-anchor="middle" dominant-baseline="middle">检查通过后，才把流量从旧版本切到新版本；失败则自动回滚</text>
<text class="ts" x="380" y="174" text-anchor="middle" dominant-baseline="middle">配置通过环境变量 / 配置中心注入，不进镜像</text>
</svg>
<figcaption>图 1：不可变制品 + 健康检查 + 自动回滚，是稳定发布的三件套</figcaption>
</figure>

### 2.2 制品与镜像

- **构建一次，多处运行**：CI 打出带 commit hash 的镜像 tag（如 `app:1.4.0-9f3c2a1`），测试、预发、生产拉同一个 tag。
- **镜像瘦身**：用多阶段构建，运行阶段只保留 JRE 和 jar；非 root 用户运行；固定时区与字符集（`TZ=Asia/Shanghai`、`LANG=C.UTF-8`）。
- **依赖锁定**：Maven/Gradle 锁文件入库，避免「本地能跑线上挂」。

### 2.3 配置与 JVM 参数

| 配置项 | 做法 | 原因 |
| --- | --- | --- |
| 端口 / 数据源 / 开关 | 环境变量或配置中心注入 | 同一制品适配多环境 |
| 堆大小 | `-Xms` 与 `-Xmx` 设相同值 | 避免运行时反复扩缩堆带来的抖动 |
| GC | JDK 17+ 优先 G1，超大堆再评估 ZGC | 停顿可控，调参成本低 |
| 元空间 | 设 `-XX:MaxMetaspaceSize` 上限 | 防止类加载泄漏打满内存 |
| OOM | 加 `-XX:+HeapDumpOnOutOfMemoryError` 并指定路径 | 留出事后分析现场 |
| 容器 | 显式设堆，别只依赖 MaxRAMPercentage | cgroup 限制与 JVM 识别可能不一致 |

> [!WARNING] 容器里最常踩的坑
> 只给容器设了内存 limit，没给 JVM 设堆。JVM 按宿主机内存算默认堆，结果容器先被 OOMKilled。务必**容器 limit > 堆上限 + 元空间 + 直接内存 + 线程栈余量**。

### 2.4 发布策略对比

| 策略 | 做法 | 优点 | 代价 / 适用 |
| --- | --- | --- | --- |
| 滚动发布 | 逐个替换实例 | 资源占用低 | 新旧版本短暂共存，需兼容 |
| 蓝绿发布 | 两套环境整体切换 | 回滚快 | 资源翻倍 |
| 金丝雀 | 先放 1~5% 流量观察 | 影响面小 | 需要流量调度与指标对比 |
| 影子流量 | 复制生产流量到新版本验证 | 不影响真实用户 | 链路复杂，写操作需隔离 |

### 2.5 健康检查与优雅上下线

- **存活探针（liveness）**：只判断「进程是否卡死」，别在此查数据库，否则依赖抖动会导致全体重启。
- **就绪探针（readiness）**：确认依赖可用后接入流量；失败时从负载均衡摘除但不重启。
- **优雅停机**：收到 TERM 后停止接新请求 → 等待在途请求完成 → 关闭线程池与连接池 → 再退出。Spring Boot 开启 `spring.lifecycle.timeout-per-shutdown-phase`，K8s 配 `terminationGracePeriodSeconds` 与 preStop 钩子留出摘流量时间。

## 三、监控指标与告警设计

### 3.1 三支柱与指标分层

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="可观测性三支柱：指标、日志、链路，由服务标识串联">
<text class="ts" x="380" y="24" text-anchor="middle">三支柱各司其职，用 service / instance 标识串联</text>
<rect class="b1" x="40" y="60" width="190" height="60" rx="9"/><rect class="b2" x="285" y="60" width="190" height="60" rx="9"/><rect class="b3" x="530" y="60" width="190" height="60" rx="9"/>
<text class="ts" x="135" y="84" text-anchor="middle" dominant-baseline="middle">Metrics 指标</text><text class="ts" x="135" y="104" text-anchor="middle" dominant-baseline="middle">趋势与告警</text>
<text class="ts" x="380" y="84" text-anchor="middle" dominant-baseline="middle">Logs 日志</text><text class="ts" x="380" y="104" text-anchor="middle" dominant-baseline="middle">细节与取证</text>
<text class="ts" x="625" y="84" text-anchor="middle" dominant-baseline="middle">Traces 链路</text><text class="ts" x="625" y="104" text-anchor="middle" dominant-baseline="middle">跨服务定位</text>
<rect class="bg" x="40" y="140" width="680" height="48" rx="10"/>
<text class="ts" x="380" y="164" text-anchor="middle" dominant-baseline="middle">统一标签：service、instance、env、version —— 告警点进去就能定位到具体实例</text>
</svg>
<figcaption>图 2：指标发现「什么时候坏」，链路定位「哪里坏」，日志还原「为什么坏」</figcaption>
</figure>

### 3.2 该采集哪些指标

按 **RED 方法**（面向服务）和 **USE 方法**（面向资源）组合采集：

- **RED**：Rate（请求速率）、Errors（错误率）、Duration（耗时分布，关注 P95/P99 而非平均值）。
- **USE**：Utilization（利用率）、Saturation（饱和度，如队列长度）、Errors（错误数）。
- **JVM 必采**：堆内存与各分区、GC 次数与耗时、线程数、类加载数、直接内存。
- **业务必采**：核心交易量、成功率、关键队列积压。业务指标往往比技术指标更早发现问题。

> [!TIP] 平均值会骗人
> 100 个请求里 99 个 10ms、1 个 10s，平均 110ms 看起来还行，但那个 10s 的用户已经投诉了。看分位数（histogram）或直接用 `le` 桶算 P99。

### 3.3 告警设计原则

1. **按症状报警，不按原因报警**：用户感受到的「错误率高 / 延迟高」优先于「CPU 80%」。原因是排查线索，不是告警本身。
2. **每条告警要有行动指南**：告警信息里写清「去哪个面板看、可能是什么原因、第一步做什么」。
3. **区分等级**：P1 电话（核心链路不可用）、P2 即时消息（指标劣化）、P3 工单（可次日处理）。
4. **抑制与去重**：同一根因引发的几十条告警要聚合；相关告警设抑制规则，避免告警风暴。
5. **持续调噪**：每周回顾「误报 / 漏报 / 无人响应」的告警，该删就删，该调阈值就调。

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="告警设计流程：症状触发、分级、附带行动指南、抑制去重、复盘调噪">
<text class="ts" x="380" y="24" text-anchor="middle">好告警 = 用户有感知 + 有人要行动 + 有处置路径</text>
<rect class="b1" x="25" y="60" width="135" height="48" rx="9"/><rect class="b2" x="180" y="60" width="135" height="48" rx="9"/><rect class="b3" x="335" y="60" width="135" height="48" rx="9"/><rect class="b5" x="490" y="60" width="135" height="48" rx="9"/><rect class="b1" x="645" y="60" width="110" height="48" rx="9"/>
<line class="l" x1="160" y1="84" x2="180" y2="84" marker-end="url(#arr)"/><line class="l" x1="315" y1="84" x2="335" y2="84" marker-end="url(#arr)"/><line class="l" x1="470" y1="84" x2="490" y2="84" marker-end="url(#arr)"/><line class="l" x1="625" y1="84" x2="645" y2="84" marker-end="url(#arr)"/>
<text class="ts" x="92" y="84" text-anchor="middle" dominant-baseline="middle">症状触发</text><text class="ts" x="247" y="84" text-anchor="middle" dominant-baseline="middle">分级路由</text><text class="ts" x="402" y="84" text-anchor="middle" dominant-baseline="middle">附行动指南</text><text class="ts" x="557" y="84" text-anchor="middle" dominant-baseline="middle">抑制去重</text><text class="ts" x="700" y="84" text-anchor="middle" dominant-baseline="middle">复盘调噪</text>
<rect class="bg" x="25" y="132" width="730" height="56" rx="10"/>
<text class="ts" x="380" y="152" text-anchor="middle" dominant-baseline="middle">用 SLO / 错误预算决定告警阈值，而不是拍脑袋定死数值</text>
<text class="ts" x="380" y="174" text-anchor="middle" dominant-baseline="middle">没有行动项的告警，最终都会被静音 —— 不如一开始就不发</text>
</svg>
<figcaption>图 3：告警不是越多越好，能被响应并驱动的告警才有价值</figcaption>
</figure>

### 3.4 一个可用的告警规则示例

以「5 分钟错误率超过 1% 且持续 3 分钟」为例（Prometheus 规则思路）：

```yaml
alert: HighErrorRate
expr: |
  sum(rate(http_requests_total{status=~"5..",job="order-service"}[5m]))
  / sum(rate(http_requests_total{job="order-service"}[5m])) > 0.01
for: 3m
labels:
  severity: critical
annotations:
  summary: "订单服务 5xx 错误率过高"
  runbook: "查看 order-service 面板 → 按 instance 下钻 → Arthas trace 慢调用"
```

- `for: 3m` 过滤瞬时抖动；分母用总请求量避免低流量误判。
- `annotations.runbook` 把处置路径直接写进告警，值班同学不用临时找文档。

## 四、Arthas 排查问题的常见场景

### 4.1 使用前提与基本流程

Arthas 是阿里开源的 Java 诊断工具，通过 attach 到目标 JVM，**无需改代码、无需重启**即可观测方法调用、线程、类加载等。基本流程：

1. 确认能登录目标机器，且有对应权限（建议用同一 JDK 用户）。
2. 下载并启动：`java -jar arthas-boot.jar`，选择目标进程编号。
3. 先用 `dashboard` 看全局，再按症状选命令，排查完 `quit` 退出（Session 关闭后 attach 会释放）。

> [!WARNING] 生产使用注意
> Arthas 会占用额外线程和内存，且 `trace`/`watch` 有探针开销。定位问题后及时退出；高并发接口上避免长时间开启高频采样命令。

### 4.2 场景与命令对照

| 症状 | 首选命令 | 判断依据 |
| --- | --- | --- |
| CPU 突然飙高 | `thread -n 3` / `thread --state RUNNABLE` | 找出占 CPU 最多的线程及其栈，定位死循环或密集计算 |
| 线程卡住 / 疑似死锁 | `thread -b` | 直接显示阻塞其他线程的「罪魁祸首」 |
| 某个接口很慢 | `trace 类名 方法名` | 打印方法内部各调用路径耗时，找到耗时热点 |
| 想知道参数与返回值 | `watch 类名 方法名 '{params, returnObj}' -x 3` | 观察真实入参/出参，复现偶发问题 |
| 方法被调了多少次 | `monitor 类名 方法名 -c 5` | 按周期统计调用次数、成功率、平均耗时 |
| 类版本不对 / 怀疑加载了旧类 | `sc -d 类名` / `jad 类名` | 查看类来源与反编译代码，确认线上跑的是哪份 |
| 需要临时验证修复 | `redefine` / `ognl` | 热替换 class 或执行表达式（谨慎，需回滚方案） |
| 内存泄漏 | `dashboard` + `heapdump` + MAT 分析 | 先看内存趋势，再 dump 堆找支配树与引用链 |
| 方法执行抛异常但无日志 | `stack 类名 方法名` | 打印调用栈，看是谁在什么路径上调用 |

### 4.3 一个典型排障流程（CPU 飙高）

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="CPU 飙高的 Arthas 排障流程：确认、找线程、看栈、定位代码、验证">
<text class="ts" x="380" y="24" text-anchor="middle">从现象到代码行，每一步都有命令对应</text>
<rect class="b1" x="20" y="58" width="130" height="48" rx="9"/><rect class="b2" x="170" y="58" width="130" height="48" rx="9"/><rect class="b3" x="320" y="58" width="130" height="48" rx="9"/><rect class="b5" x="470" y="58" width="130" height="48" rx="9"/><rect class="b1" x="620" y="58" width="120" height="48" rx="9"/>
<line class="l" x1="150" y1="82" x2="170" y2="82" marker-end="url(#arr)"/><line class="l" x1="300" y1="82" x2="320" y2="82" marker-end="url(#arr)"/><line class="l" x1="450" y1="82" x2="470" y2="82" marker-end="url(#arr)"/><line class="l" x1="600" y1="82" x2="620" y2="82" marker-end="url(#arr)"/>
<text class="ts" x="85" y="82" text-anchor="middle" dominant-baseline="middle">dashboard</text><text class="ts" x="235" y="82" text-anchor="middle" dominant-baseline="middle">thread -n 3</text><text class="ts" x="385" y="82" text-anchor="middle" dominant-baseline="middle">看线程栈</text><text class="ts" x="535" y="82" text-anchor="middle" dominant-baseline="middle">定位代码行</text><text class="ts" x="680" y="82" text-anchor="middle" dominant-baseline="middle">修复验证</text>
<rect class="bg" x="20" y="130" width="720" height="58" rx="10"/>
<text class="ts" x="380" y="150" text-anchor="middle" dominant-baseline="middle">先看是不是 GC 线程 / JVM 线程，再看业务线程：</text>
<text class="ts" x="380" y="172" text-anchor="middle" dominant-baseline="middle">GC 线程高 → 查内存与 GC 日志；业务线程高 → 看栈顶业务方法</text>
</svg>
<figcaption>图 4：不要把「CPU 高」直接等同于「代码有 bug」，先分清线程类别</figcaption>
</figure>

```bash
# 1）全局确认：CPU / 内存 / GC / 线程概况
dashboard

# 2）找出最耗 CPU 的 3 个线程及其栈
thread -n 3

# 3）如果是业务线程，针对可疑方法看耗时分布
trace com.example.OrderService placeOrder

# 4）需要看真实入参时（限制展开深度，避免输出爆炸）
watch com.example.OrderService placeOrder '{params, returnObj}' -x 2

# 5）排查完退出，释放 attach
quit
```

## 五、Grafana 展示监控数据的思路

### 5.1 先设计面板层级，再画图

Grafana 只是展示层，价值来自「**谁在什么场景下看哪块图**」。建议分三层：

| 层级 | 面向 | 内容 | 特点 |
| --- | --- | --- | --- |
| 概览大盘 | 全员 / 值班 | 核心 SLO、QPS、错误率、P99、实例健康 | 一屏看全局，少而精 |
| 服务详情 | 开发 / SRE | 单服务的 RED 指标、JVM、依赖调用 | 可下钻到实例 |
| 排障视图 | 处理故障的人 | 按 instance / version 对比、关联日志与链路 | 高基数标签、临时查询 |

### 5.2 面板设计的四条经验

1. **先问「这个图要支撑什么决策」**：不能驱动行动的图就删掉，避免面板变成壁纸。
2. **统一变量**：用 `$service`、`$instance`、`$env` 模板变量，让一个面板复用到所有服务。
3. **阈值与注释**：在图上标出 SLO 线，并把发布/故障事件作为 annotation 叠加，便于关联因果。
4. **关联下钻**：从指标面板点进对应日志（Loki/ES）和链路（Tempo/Jaeger），缩短排障路径。

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="Grafana 面板分层：概览大盘、服务详情、排障视图，并可下钻到日志与链路">
<text class="ts" x="380" y="24" text-anchor="middle">从「发现异常」到「定位根因」，面板要能一层层下钻</text>
<rect class="b1" x="245" y="52" width="270" height="42" rx="9"/><text class="ts" x="380" y="73" text-anchor="middle" dominant-baseline="middle">概览大盘：SLO / QPS / 错误率 / P99</text>
<line class="l" x1="380" y1="94" x2="380" y2="112" marker-end="url(#arr)"/>
<rect class="b2" x="180" y="112" width="400" height="40" rx="9"/><text class="ts" x="380" y="132" text-anchor="middle" dominant-baseline="middle">服务详情：RED + JVM + 依赖调用（按 instance 下钻）</text>
<line class="l" x1="270" y1="152" x2="200" y2="176" marker-end="url(#arr-a)"/><line class="l" x1="490" y1="152" x2="560" y2="176" marker-end="url(#arr-a)"/>
<rect class="b3" x="80" y="176" width="240" height="30" rx="9"/><text class="ts" x="200" y="191" text-anchor="middle" dominant-baseline="middle">日志面板：Loki / ES</text>
<rect class="b5" x="440" y="176" width="240" height="30" rx="9"/><text class="ts" x="560" y="191" text-anchor="middle" dominant-baseline="middle">链路面板：Tempo / Jaeger</text>
</svg>
<figcaption>图 5：面板分层 + 变量复用 + 关联下钻，是 Grafana 发挥价值的关键</figcaption>
</figure>

### 5.3 PromQL 常用套路

```promql
# QPS：按 1 分钟速率
sum(rate(http_requests_total{service="$service"}[1m]))

# P99 延迟：用直方图桶估算
histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket{service="$service"}[5m])))

# JVM 堆使用率
jvm_memory_used_bytes{area="heap"} / jvm_memory_max_bytes{area="heap"}

# 按实例的错误率（定位是哪台机器）
sum by (instance) (rate(http_requests_total{status=~"5.."}[5m]))
```

> [!TIP]  Cardinality 控制
> 不要在标签里放 userId、订单号这类高基数值，否则时序数量爆炸、查询变慢、存储成本飙升。高维信息放日志和链路里。

## 六、常见问题与最佳实践

### 6.1 常见问题（FAQ）

| 问题 | 典型原因 | 处理思路 |
| --- | --- | --- |
| 服务启动后一会儿被 OOMKilled | 容器内存 limit 小于 JVM 总占用 | 核算堆 + 元空间 + 直接内存 + 线程栈，留 20~30% 余量 |
| CPU 不高但接口很慢 | 下游依赖慢、锁竞争、GC 停顿 | 用 `trace` 看耗时分布，查依赖与 GC 日志 |
| GC 频繁但堆不大 | 短生命周期对象过多、缓存未命中 | 看对象分配速率，优化热点路径，检查缓存策略 |
| 告警太多没人看 | 按原因报警、阈值过敏感、无行动指南 | 改为按症状报警、加 `for`、合并去重、删无效告警 |
| 面板数据对不上 | 指标标签口径不一致、采集间隔不同 | 统一 service/instance 标签，明确聚合方式 |
| 发布后偶发异常 | 新旧版本共存、配置未生效 | 金丝雀验证，检查配置中心推送结果 |
| Arthas 一 attach 服务就抖 | 高频探针开销、采样过密 | 缩短观测时间，避免在高 QPS 方法上长时间 watch |

### 6.2 最佳实践清单

- **部署**：制品不可变、配置外置、固定 JDK 与字符集、非 root 运行、镜像带版本与 commit。
- **JVM**：堆上限显式设置并留容器余量、开启 OOM dump、JDK 17+ 用 G1、记录 GC 日志。
- **监控**：RED + USE 组合、看分位数而非平均、业务指标与技术指标都要、统一标签体系。
- **告警**：按症状、分级路由、附 runbook、抑制去重、定期调噪、以 SLO 为准。
- **排障**：先全局（dashboard）再局部（trace/watch）、先分清线程类别、定位后及时退出 Arthas。
- **可视化**：面板分层、模板变量复用、叠加发布注释、关联日志与链路、控制标签基数。
- **流程**：每次故障后写复盘，把「发现了什么、怎么定位的、如何防止复发」沉淀回本仓库。

## 深化：把三段链路拧成一根绳

- **统一标识是前提**：部署的 version、监控的标签、日志的 traceId、链路的 service 名必须一致，否则故障时无法把「哪次发布导致哪个实例哪类请求变慢」串起来。
- **可观测性有成本**：指标基数、日志量、链路采样率都直接影响存储与查询成本。采多少、留多久，本质是「故障定位速度」与「预算」的取舍，没有万能值。
- **工具会变，方法不变**：Arthas/Grafana/Prometheus 版本会迭代，但「先症状后原因、先全局后局部、按 SLO 驱动」的思路长期有效。

> [!TIP] 复盘三问
> 监控有没有提前发现？告警有没有让人立刻行动？排障有没有在分钟级定位到根因？三问的答案，就是下一轮优化的方向。

## 进阶：从「能救火」到「少失火」

- **稳态能力**：把高频故障的处置固化成 runbook 与自动预案（自动扩容、自动摘流量、自动回滚），减少人工判断。
- **变更管理**：大部分故障由变更引入，控制变更频率与批次、保留快速回滚能力，比堆监控更治本。
- **混沌与演练**：定期做故障演练（ killing 实例、注入延迟），验证告警是否真的会响、回滚是否真的可用。
- **指标驱动改进**：用 SLO 达标率、MTTR（平均恢复时间）、变更失败率衡量运维质量，而不是只看「有没有出事」。

## 常见坑

1. **只设容器内存限制不设 JVM 堆**：JVM 按宿主机内存算默认堆，容器先被 OOMKilled。
2. **liveness 探针查数据库**：依赖抖动导致实例被反复重启，故障被放大。
3. **告警按原因不按症状**：CPU 高就报警，但用户无感；真正影响体验的错误率反而没覆盖。
4. **用平均值看延迟**：把个别超长请求抹平，P99 爆炸却毫无察觉。
5. **生产长时间挂 Arthas 探针**：`trace`/`watch` 有开销，导致服务抖动，排查完务必 `quit`。
6. **Grafana 标签放高基数值**：userId/订单号进标签，时序数量爆炸、查询变慢。
7. **忽略优雅停机**：发布时直接杀进程，在途请求失败，用户看到 502。
8. **多个环境共用一份配置**：测试环境连到生产库，属于高危事故，配置必须随环境隔离。

## 自测题

> [!QUESTION] 为什么建议 -Xms 与 -Xmx 设成相同值？容器部署时还要额外注意什么？
> 相同值可避免运行时反复扩缩堆带来的抖动与额外 GC。容器部署时必须显式设置堆上限，并保证「容器 limit > 堆 + 元空间 + 直接内存 + 线程栈」之和，留 20~30% 余量，否则会被 OOMKilled。

> [!QUESTION] RED 方法和 USE 方法分别解决什么问题？为什么延迟要看 P99 而不是平均值？
> RED（Rate/Errors/Duration）面向服务，描述用户感受到的请求质量；USE（Utilization/Saturation/Errors）面向资源，用于定位瓶颈。平均值会被大量正常请求掩盖少数超长请求，P99 才能反映长尾用户体验。

> [!QUESTION]  service CPU 飙高，用 Arthas 怎么一步步定位？为什么要先区分 GC 线程和业务线程？
> `dashboard` 看全局 → `thread -n 3` 找占 CPU 的线程 → 看其栈定位业务方法 → 必要时用 `trace`/`watch` 深挖 → 修复后用 `dashboard` 验证。先区分线程类别是因为 GC 线程高说明是内存/GC 问题，业务线程高才是代码热点，方向不同。

> [!QUESTION] 一条「好告警」应该具备哪些要素？如何避免告警风暴？
> 按用户可感知的症状触发、分级路由、附带 runbook 行动指南、有合理的 `for` 持续时间与阈值（最好基于 SLO）。避免风暴靠：按根因聚合去重、对相关告警设抑制、定期回顾并删除无效告警。

> [!QUESTION] Grafana 面板为什么要分层并用模板变量？高基数标签为什么危险？
> 分层让不同角色（值班/开发/排障）各看所需、逐层下钻；模板变量让一套面板复用到所有服务，降低维护成本。高基数标签（userId、订单号）会产生海量时序，导致存储膨胀、查询变慢，应把高维信息放日志和链路。
