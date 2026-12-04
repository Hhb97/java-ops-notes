<div class="hero">
<div class="eyebrow">Java Ops Notes · 运维 · 部署 · 监控</div>
<h1>让 Java 服务上线后，睡得着觉</h1>
<p>从构建部署、监控告警，到用 Arthas 排障、用 Grafana 看清全局，沿一条主线串起 Java 服务运维的完整链路。核心一篇全景笔记，配两篇速查附录，便于持续补充与检索。</p>
<div class="hero-actions">
<a class="btn btn-primary" href="#/ops/java-ops-monitoring">从全景笔记开始</a>
<a class="btn btn-ghost" href="#/ops/arthas-cheatsheet">直接看 Arthas 速查</a>
</div>
</div>

<div id="reviewBox"></div>
<div id="home-stats"></div>

## 学习地图

<figure class="fig">
<svg viewBox="0 0 760 250" class="dg" role="img" aria-label="Java 运维部署监控学习地图：部署、监控、告警、Arthas 排障、Grafana 可视化、最佳实践">
<a href="#/ops/java-ops-monitoring"><rect class="b1" x="20" y="50" width="165" height="48" rx="9"/><text class="ts" x="102" y="74" text-anchor="middle" dominant-baseline="middle">① 部署与运维</text></a>
<a href="#/ops/java-ops-monitoring"><rect class="b2" x="205" y="50" width="165" height="48" rx="9"/><text class="ts" x="287" y="74" text-anchor="middle" dominant-baseline="middle">② 监控指标</text></a>
<a href="#/ops/java-ops-monitoring"><rect class="b3" x="390" y="50" width="165" height="48" rx="9"/><text class="ts" x="472" y="74" text-anchor="middle" dominant-baseline="middle">③ 告警设计</text></a>
<a href="#/ops/arthas-cheatsheet"><rect class="b5" x="575" y="50" width="165" height="48" rx="9"/><text class="ts" x="657" y="74" text-anchor="middle" dominant-baseline="middle">④ Arthas 排障</text></a>
<line class="l" x1="185" y1="74" x2="205" y2="74" marker-end="url(#arr)"/>
<line class="l" x1="370" y1="74" x2="390" y2="74" marker-end="url(#arr)"/>
<line class="l" x1="555" y1="74" x2="575" y2="74" marker-end="url(#arr)"/>
<text class="ts" x="380" y="26" text-anchor="middle">服务上线之后的工作，才是运维的主场</text>
<a href="#/ops/grafana-promql"><rect class="b1" x="205" y="130" width="165" height="44" rx="9"/><text class="ts" x="287" y="152" text-anchor="middle" dominant-baseline="middle">⑤ Grafana 可视化</text></a>
<a href="#/ops/java-ops-monitoring"><rect class="b2" x="390" y="130" width="165" height="44" rx="9"/><text class="ts" x="472" y="152" text-anchor="middle" dominant-baseline="middle">⑥ 常见问题与最佳实践</text></a>
<line class="l" x1="657" y1="98" x2="472" y2="130" marker-end="url(#arr-a)"/>
<line class="la" x1="390" y1="152" x2="372" y2="152" marker-end="url(#arr-a)"/>
<rect class="bg" x="20" y="196" width="720" height="40" rx="10"/>
<text class="ts" x="380" y="216" text-anchor="middle" dominant-baseline="middle">统一 service / instance / version 标识，把三段链路拧成一根绳</text>
</svg>
<figcaption>图 1：从部署到排障的运维闭环，两篇速查附录随时取用</figcaption>
</figure>

## 阅读路线

| 目标 | 怎么读 |
| --- | --- |
| **第一次负责线上服务** | [全景笔记](#/ops/java-ops-monitoring) 从头读一遍，重点看部署要点与告警设计 |
| **CPU 飙高 / 接口慢了** | [Arthas 速查](#/ops/arthas-cheatsheet) → 按症状找命令组合 |
| **要搭一套监控大盘** | [全景笔记·监控章节](#/ops/java-ops-monitoring) → [Grafana 速查](#/ops/grafana-promql) |
| **配置告警规则** | [全景笔记·告警设计](#/ops/java-ops-monitoring) → 按症状分级、附 runbook |
| **复盘与沉淀** | [全景笔记·最佳实践](#/ops/java-ops-monitoring) → 把经验写回仓库 |

<div id="home-cats"></div>

## 阅读约定

- **全景笔记**：按「部署 → 监控 → 告警 → 排障 → 可视化 → 最佳实践」组织，标题分级清晰，便于定位。
- **速查附录**：命令与 PromQL 按用途分类，故障现场可直接检索。
- **深化 / 进阶**：讲边界条件与工程取舍，不是定义罗列。
- **自测题**：可标记掌握程度，按 1/3/7/14/30 天复习。
- 快捷键：<kbd>Ctrl</kbd> + <kbd>K</kbd> 或 <kbd>/</kbd> 打开搜索。

## 如何补充笔记

1. 在 `docs/ops/` 下新建 `.md`，复制现有页的 front matter（level / tags / summary）。
2. 在 `assets/nav.js` 里登记路径与标题。
3. 运行 `python tools/build_index.py && python tools/check.py && python tools/svgcheck.py`。
4. 推送后站点自动更新，搜索索引自动收录。
