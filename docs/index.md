<div class="hero">
<div class="eyebrow">Java Ops Notes · 运维 · 部署 · 监控</div>
<h1>让 Java 服务上线后，睡得着觉</h1>
<p>从构建部署、监控告警，到用 Arthas 排障、用 Grafana 看清全局，沿一条主线串起 Java 服务运维的完整链路。一篇全景主线打底，四条分支深入 JVM、部署、监控与排障，另配两篇速查附录。</p>
<div class="hero-actions">
<a class="btn btn-primary" href="#/ops/java-ops-monitoring">从全景笔记开始</a>
<a class="btn btn-ghost" href="#/ops/arthas-cheatsheet">直接看 Arthas 速查</a>
</div>
</div>

<div id="reviewBox"></div>
<div id="home-stats"></div>

## 学习地图

<figure class="fig">
<svg viewBox="0 0 760 286" class="dg" role="img" aria-label="Java 运维部署监控学习地图：全景主线，以及 JVM、部署、监控、排障四条分支">
<text class="ts" x="380" y="26" text-anchor="middle">服务上线之后的工作，才是运维的主场</text>
<a href="#/ops/java-ops-monitoring"><rect class="b1" x="250" y="44" width="260" height="42" rx="9"/><text class="ts" x="380" y="65" text-anchor="middle" dominant-baseline="middle">全景主线笔记</text></a>
<line class="la" x1="320" y1="86" x2="110" y2="106" marker-end="url(#arr-a)"/>
<line class="la" x1="350" y1="86" x2="290" y2="106" marker-end="url(#arr-a)"/>
<line class="la" x1="410" y1="86" x2="470" y2="106" marker-end="url(#arr-a)"/>
<line class="la" x1="440" y1="86" x2="650" y2="106" marker-end="url(#arr-a)"/>
<a href="#/jvm/memory-layout"><rect class="b2" x="20" y="110" width="165" height="48" rx="9"/><text class="ts" x="102" y="126" text-anchor="middle" dominant-baseline="middle">JVM 与内存</text><text class="ts" x="102" y="144" text-anchor="middle" dominant-baseline="middle">内存、GC、OOM</text></a>
<a href="#/deploy/container"><rect class="b3" x="205" y="110" width="165" height="48" rx="9"/><text class="ts" x="287" y="126" text-anchor="middle" dominant-baseline="middle">部署与发布</text><text class="ts" x="287" y="144" text-anchor="middle" dominant-baseline="middle">镜像、K8s、灰度</text></a>
<a href="#/observe/micrometer"><rect class="b5" x="390" y="110" width="165" height="48" rx="9"/><text class="ts" x="472" y="126" text-anchor="middle" dominant-baseline="middle">监控与告警</text><text class="ts" x="472" y="144" text-anchor="middle" dominant-baseline="middle">指标、日志、链路</text></a>
<a href="#/trouble/cpu"><rect class="b4" x="575" y="110" width="165" height="48" rx="9"/><text class="ts" x="657" y="126" text-anchor="middle" dominant-baseline="middle">排障与容量</text><text class="ts" x="657" y="144" text-anchor="middle" dominant-baseline="middle">CPU、变慢、压测</text></a>
<text class="ts" x="24" y="201" dominant-baseline="middle">现场速查</text>
<a href="#/ops/arthas-cheatsheet"><rect class="b1" x="205" y="180" width="165" height="42" rx="9"/><text class="ts" x="287" y="201" text-anchor="middle" dominant-baseline="middle">Arthas 速查</text></a>
<a href="#/ops/grafana-promql"><rect class="b1" x="390" y="180" width="165" height="42" rx="9"/><text class="ts" x="472" y="201" text-anchor="middle" dominant-baseline="middle">Grafana 速查</text></a>
<rect class="bg" x="20" y="238" width="720" height="40" rx="10"/>
<text class="ts" x="380" y="258" text-anchor="middle" dominant-baseline="middle">统一 service / instance / version 标识，把指标、日志、链路拧成一根绳</text>
</svg>
<figcaption>图 1：主线给全景，四条分支往下挖，两篇速查随时取用</figcaption>
</figure>

## 阅读路线

| 目标 | 怎么读 |
| --- | --- |
| **第一次负责线上服务** | [全景主线](#/ops/java-ops-monitoring) 从头读一遍，建立判断依据 |
| **容器被 OOMKilled / 堆该配多大** | [JVM 内存都花在哪](#/jvm/memory-layout) → [启动参数怎么定](#/jvm/params) |
| **GC 频繁 / 出现 Full GC** | [GC 选型与 GC 日志](#/jvm/gc) → [八种 OutOfMemoryError](#/jvm/oom) |
| **发布有 502 / 优雅停机不生效** | [容器镜像怎么打](#/deploy/container) → [K8s 上的 Java 服务](#/deploy/k8s) |
| **要搭一套监控和告警** | [Micrometer 埋点](#/observe/micrometer) → [告警设计](#/observe/alerting) → [Grafana 速查](#/ops/grafana-promql) |
| **告警太吵没人看** | [告警设计：从阈值到燃烧率](#/observe/alerting) |
| **CPU 飙高 / 接口变慢** | [CPU 飙高](#/trouble/cpu) → [接口变慢](#/trouble/slow) → [Arthas 速查](#/ops/arthas-cheatsheet) |
| **扩容前算账 / 准备压测** | [容量规划与压测](#/trouble/capacity) |

<div id="home-cats"></div>

## 阅读约定

- **全景主线**：按「部署 → 监控 → 告警 → 排障 → 可视化 → 最佳实践」组织，给判断依据而不是细节。
- **四条分支**：每篇围绕一个具体问题，带可以跟着算一遍的数字。
- **速查附录**：命令与 PromQL 按用途分类，故障现场可直接检索。
- **深化 / 进阶**：讲边界条件与工程取舍，不是定义罗列。
- **自测题**：可标记掌握程度，按 1/3/7/14/30 天复习。
- 快捷键：<kbd>Ctrl</kbd> + <kbd>K</kbd> 或 <kbd>/</kbd> 打开搜索。

## 如何补充笔记

1. 在对应分类目录（`docs/jvm/`、`docs/deploy/`、`docs/observe/`、`docs/trouble/`、`docs/ops/`）下新建 `.md`，复制现有页的 front matter（level / tags / summary）。
2. 在 `assets/nav.js` 里登记路径与标题。
3. 运行 `python tools/build_index.py && python tools/check.py && python tools/svgcheck.py`。
4. 推送后站点自动更新，搜索索引自动收录。
