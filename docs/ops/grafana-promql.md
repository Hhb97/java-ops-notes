---
level: 进阶
tags: [Grafana, Prometheus, PromQL, 面板, 可视化]
summary: Grafana 数据源与面板设计要点、常用 PromQL 速查、变量与告警可视化实践
---

# Grafana 面板与 PromQL 速查

> [!ABSTRACT] 一句话版本
> - Grafana 是展示层，数据质量取决于 Prometheus 的指标设计。
> - 面板要支撑决策：能看出趋势、能下钻定位、能和告警对得上。
> - PromQL 记住三类套路：速率 `rate`、分位数 `histogram_quantile`、按标签聚合 `sum by`。

## 一、数据源与面板类型

<figure class="fig">
<svg viewBox="0 0 760 210" class="dg" role="img" aria-label="Grafana 数据流：Prometheus 等指标源到面板、变量、告警">
<text class="ts" x="380" y="24" text-anchor="middle">指标进 Prometheus，Grafana 负责查询与呈现</text>
<rect class="b1" x="25" y="62" width="160" height="48" rx="9"/><rect class="b2" x="215" y="62" width="160" height="48" rx="9"/><rect class="b3" x="405" y="62" width="160" height="48" rx="9"/><rect class="b5" x="595" y="62" width="140" height="48" rx="9"/>
<line class="l" x1="185" y1="86" x2="215" y2="86" marker-end="url(#arr)"/><line class="l" x1="375" y1="86" x2="405" y2="86" marker-end="url(#arr)"/><line class="l" x1="565" y1="86" x2="595" y2="86" marker-end="url(#arr)"/>
<text class="ts" x="105" y="86" text-anchor="middle" dominant-baseline="middle">应用 / Exporter</text><text class="ts" x="295" y="86" text-anchor="middle" dominant-baseline="middle">Prometheus</text><text class="ts" x="485" y="86" text-anchor="middle" dominant-baseline="middle">PromQL 查询</text><text class="ts" x="665" y="86" text-anchor="middle" dominant-baseline="middle">面板 / 告警</text>
<rect class="bg" x="25" y="134" width="710" height="54" rx="10"/>
<text class="ts" x="380" y="154" text-anchor="middle" dominant-baseline="middle">常用源：Prometheus（指标）、Loki（日志）、Tempo/Jaeger（链路）</text>
<text class="ts" x="380" y="176" text-anchor="middle" dominant-baseline="middle">日志与链路面板通过 traceId / service 与指标面板互跳</text>
</svg>
<figcaption>图 1：三支柱数据源在 Grafana 中的汇合</figcaption>
</figure>

| 面板类型 | 适合展示 | 示例 |
| --- | --- | --- |
| Time series | 随时间变化的趋势 | QPS、错误率、堆内存 |
| Stat / Gauge | 单个当前值 | 在线实例数、当前 SLO 达标率 |
| Bar gauge | 多实例对比 | 各实例 CPU / 内存 |
| Heatmap | 分布随时间变化 | 延迟分布、GC 耗时分布 |
| Table | 明细列表 | 按实例的错误数排序 |

## 二、PromQL 常用套路

### 2.1 速率与增量

```promql
# 每秒请求数（QPS）
sum(rate(http_requests_total{service="$service"}[5m]))

# 错误率：5xx 速率 / 总速率
sum(rate(http_requests_total{status=~"5.."}[5m]))
/ sum(rate(http_requests_total[5m]))

# 计数器在 1 小时内的增量
increase(http_requests_total[1h])
```

`rate` 适合看持续速率并平滑瞬时抖动；`increase` 适合看一段时间内的累计量。

### 2.2 分位数（延迟）

```promql
# P99 延迟（基于直方图桶）
histogram_quantile(0.99,
  sum by (le) (rate(http_request_duration_seconds_bucket{service="$service"}[5m])))

# P50 / P95 改第一个参数即可：0.5 / 0.95
```

前提：应用暴露了 `_bucket` 直方图指标。分位数要用 `sum by (le)` 聚合后再算。

### 2.3 JVM 指标

```promql
# 堆内存使用率
jvm_memory_used_bytes{area="heap"} / jvm_memory_max_bytes{area="heap"}

# GC 暂停时间速率
rate(jvm_gc_pause_seconds_sum[5m])

# 线程数
jvm_threads_live_threads
```

### 2.4 按标签下钻

```promql
# 按实例看错误数，定位是哪台机器
sum by (instance) (rate(http_requests_total{status=~"5.."}[5m]))

# 按版本对比，验证金丝雀是否异常
sum by (version) (rate(http_request_duration_seconds_sum[5m]))
```

## 三、变量与复用

| 变量 | 定义方式 | 用途 |
| --- | --- | --- |
| `$service` | `label_values(http_requests_total, service)` | 选服务 |
| `$instance` | `label_values(http_requests_total{service="$service"}, instance)` | 选实例（级联） |
| `$env` | 固定值或 label_values | 区分环境 |
| `$interval` | 自定义间隔 | 统一时间窗口 |

> [!TIP] 一个面板服务全团队
> 用模板变量把服务/实例做成下拉选择，面板就不需要为每个服务复制一份。级联变量（先选服务再选实例）能让查询更精准。

## 四、告警可视化

- 在面板上叠加 **SLO 阈值线**（Thresholds），一眼看出是否越界。
- 用 **Annotations** 标注发布、配置变更、故障事件，便于把指标波动和变更关联。
- Grafana Alert 的规则与 Prometheus 规则二选一即可，避免双份告警重复触发。
- 告警面板展示「当前触发中」的告警列表，并链接到 runbook。

## 五、性能与规范

- 查询时间范围别默认拉太大（如 30 天），面板打开慢；用变量让用户按需选。
- 高基数标签（userId、订单号）不要进指标，放日志/链路，通过 traceId 关联。
- 面板命名统一规范：`[层级] 服务名 - 主题`，如 `L2 order-service JVM`。
- 给每个面板写一段说明（Description），解释指标含义与正常范围，降低新人理解成本。

## 六、rate、increase 与 irate 的区别

三个函数看着像，用错了图就不对：

<figure class="fig">
<svg viewBox="0 0 760 282" class="dg" role="img" aria-label="图 2：rate、increase、irate 三个函数的差别与适用场景">
<text class="th" x="380" y="28" text-anchor="middle">三个函数看着像，用错了图就不对</text>
<rect class="b1" x="40" y="62" width="170" height="38" rx="8"/>
<text class="ts" x="125" y="81" text-anchor="middle" dominant-baseline="middle">rate</text>
<text class="ta" x="230" y="86">窗口内的平均每秒增量，日常都用它</text>
<rect class="b2" x="40" y="108" width="170" height="38" rx="8"/>
<text class="ts" x="125" y="127" text-anchor="middle" dominant-baseline="middle">increase</text>
<text class="ta" x="230" y="132">窗口内的总增量，算「这一小时出了多少错」</text>
<rect class="b3" x="40" y="154" width="170" height="38" rx="8"/>
<text class="ts" x="125" y="173" text-anchor="middle" dominant-baseline="middle">irate</text>
<text class="ta" x="230" y="178">只看最后两个点，毛刺多，不适合告警</text>
<text class="ta" x="380" y="214" text-anchor="middle">三个都要求窗口至少是抓取间隔的四倍，否则点数不够</text>
<rect class="bg" x="40" y="228" width="680" height="46" rx="9"/>
<text class="ts" x="380" y="246" text-anchor="middle" dominant-baseline="middle">计数器重置时 rate 和 increase 会自动补偿，irate 不会</text>
<text class="ts" x="380" y="266" text-anchor="middle" dominant-baseline="middle">看「有没有在涨」用 rate，看「一共多少」用 increase</text>
</svg>
<figcaption>图 2：告警一律用 rate，报表用 increase，irate 只适合看瞬时形状</figcaption>
</figure>

```promql
# 看趋势、配告警：平滑，窗口取抓取间隔的四倍以上
rate(http_server_requests_seconds_count[5m])

# 看总量、出报表：这一小时一共多少次
increase(http_server_requests_seconds_count[1h])

# 看瞬时形状：毛刺多，只适合排查时肉眼看
irate(http_server_requests_seconds_count[5m])
```

## 深化：指标不是越多越好

- 每块面板都应回答一个具体问题；无法驱动行动的图会稀释注意力，最终没人看。
- 指标口径一旦改变（标签、采集间隔），历史数据会断层，变更要在 annotation 里记录。
- 面板的「可读性」比「炫技」重要：值班同学在压力下只看得懂简单直观的图。

> [!TIP] 排障三连问
> 异常从什么时候开始？影响哪些实例/版本？和哪次变更相关？面板设计应让这三个问题都能快速回答。

## 常见坑

1. 用平均值指标代替分位数，长尾延迟被掩盖。
2. `histogram_quantile` 忘了 `sum by (le)`，结果错误或无数据。
3. 面板面板变量没做级联，选了服务还显示全部实例。
4. 指标标签放高基数值，导致 Prometheus 存储膨胀、查询超时。
5. Prometheus 与 Grafana 双份告警同时触发，值班收到重复通知。
6. 面板查询范围过大、刷新过频，拖垮 Prometheus。

## 自测题

> [!QUESTION] rate 和 increase 有什么区别？分别适合什么场景？
> `rate` 计算每秒速率并平滑抖动，适合看 QPS、错误率等趋势；`increase` 算区间内累计增量，适合看一段时间内的总量。

> [!QUESTION] 用直方图算 P99 的正确 PromQL 结构是什么？前提是什么？
> `histogram_quantile(0.99, sum by (le) (rate(xxx_bucket[5m])))`。前提应用暴露了 `_bucket` 直方图指标，且必须按 `le` 聚合。

> [!QUESTION] 为什么不建议在指标标签里放 userId / 订单号？
> 会产生海量时序（高基数），导致 Prometheus 存储膨胀、查询变慢甚至超时。这类高维信息应放日志和链路，用 traceId 关联。

> [!QUESTION] 模板变量级联（$service → $instance）有什么好处？
> 让查询随选择逐级收窄，面板可复用到所有服务而不必复制多份，同时避免同时看到无关实例的数据。
