# Java Ops Notes · Java 运维部署监控笔记

在线阅读：https://hhb97.github.io/java-ops-notes/

面向 Java 工程师的运维部署监控笔记。以**一篇结构化全景笔记**为主线，覆盖 Java 服务部署与运维要点、监控指标与告警设计、Arthas 排障场景、Grafana 展示思路、常见问题与最佳实践；另配两篇速查附录，便于故障现场检索与后续持续补充。

## 仓库目录说明

```
java-ops-notes/
├── index.html                # 站点入口与首页
├── docs/
│   ├── index.md              # 首页内容（学习地图 / 阅读路线）
│   └── ops/
│       ├── java-ops-monitoring.md   # 核心：运维部署监控全景笔记
│       ├── arthas-cheatsheet.md     # 速查：Arthas 命令与排障场景
│       └── grafana-promql.md        # 速查：Grafana 面板与 PromQL
├── assets/
│   ├── nav.js                # 目录登记（新增笔记必改）
│   ├── app.js                # 站点逻辑：搜索 / 主题 / 自测掌握度
│   └── style.css             # 主题样式（含明暗主题）
├── tools/
│   ├── build_index.py        # 重建搜索索引
│   ├── check.py              # 结构与链接校验
│   └── svgcheck.py           # SVG 图解排版校验
├── .github/workflows/check.yml  # CI：推送时自动校验
└── .nojekyll                 # 让 GitHub Pages 保留下划线开头文件
```

## 核心笔记结构

`docs/ops/java-ops-monitoring.md` 的分级结构：

1. **仓库说明与阅读方式** —— 这份笔记解决什么、目录结构、三个贯穿概念
2. **Java 服务部署与运维要点** —— 发布链路、制品镜像、配置与 JVM 参数、发布策略、健康检查与优雅上下线
3. **监控指标与告警设计** —— 三支柱、RED/USE、告警原则、可用告警规则示例
4. **Arthas 排查问题的常见场景** —— 使用前提、症状与命令对照、CPU 飙高排障流程
5. **Grafana 展示监控数据的思路** —— 面板分层、设计经验、PromQL 套路
6. **常见问题与最佳实践** —— FAQ 表、最佳实践清单
7. **深化 / 进阶 / 常见坑 / 自测题** —— 工程取舍与自测闭环

## 本地预览与校验

```bash
python -m http.server 8000     # 浏览器打开 http://localhost:8000
python tools/build_index.py    # 修改笔记后重建搜索索引
python tools/check.py          # 结构校验（H1 / front matter / 链接 / 孤儿页）
python tools/svgcheck.py       # SVG 图解排版校验
```

## 如何持续补充

1. `docs/ops/` 下新建 `.md`，复制现有页的 front matter（level / tags / summary）。
2. 在 `assets/nav.js` 对应分类下登记标题与 path。
3. 运行三条校验命令，确认 `NO PROBLEMS`。
4. 提交推送，GitHub Pages 自动更新，搜索索引自动收录。

## 写作约定

- 不罗列定义：讲清「解决什么问题、怎么判断、代价是什么」。
- 每页至少一个 SVG 图解，颜色走 CSS 变量，适配明暗主题。
- 页尾保留「常见坑」与「自测题」；自测题支持掌握度跟踪与首页提醒。
- 工具版本与参数以所用环境为准，示例中的类名、指标名仅作示意。
