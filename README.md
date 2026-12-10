# Java Ops Notes · Java 运维部署监控笔记

在线阅读：https://hhb97.github.io/java-ops-notes/

面向 Java 工程师的运维部署监控笔记。**一篇全景主线**给判断依据，**四条分支**往下挖到可以跟着算一遍的程度，另配两篇速查附录供故障现场检索。

共 **4 个顶部标签 / 5 个分类 / 18 篇 / 37 张图解 / 73 道自测题**。

## 仓库目录说明

```
java-ops-notes/
├── index.html                # 站点入口与首页
├── docs/
│   ├── index.md              # 首页内容（学习地图 / 阅读路线）
│   ├── ops/                  # 主线与速查（3 篇）
│   │   ├── java-ops-monitoring.md   # 核心：运维部署监控全景笔记
│   │   ├── arthas-cheatsheet.md     # 速查：Arthas 命令与排障场景
│   │   └── grafana-promql.md        # 速查：Grafana 面板与 PromQL
│   ├── jvm/                  # JVM 与内存（5 篇）
│   │   ├── memory-layout.md  # 内存构成与容器 limit 怎么算
│   │   ├── params.md         # 启动参数怎么定
│   │   ├── gc.md             # GC 选型与 GC 日志怎么读
│   │   ├── oom.md            # 八种 OOM 与堆转储分析
│   │   └── thread-dump.md    # 线程栈怎么读
│   ├── deploy/               # 部署与发布（3 篇）
│   │   ├── container.md      # 镜像层缓存与 PID 1 信号
│   │   ├── k8s.md            # 探针、优雅停机时序、资源配额
│   │   └── release.md        # 发布策略与回滚判据
│   ├── observe/              # 监控与告警（4 篇）
│   │   ├── micrometer.md     # 指标类型与基数
│   │   ├── alerting.md       # 错误预算与燃烧率
│   │   ├── logging.md        # 结构化、TraceId 串联与成本
│   │   └── tracing.md        # span、采样与定位
│   └── trouble/              # 排障与容量（3 篇）
│       ├── cpu.md            # CPU 飙高的定位路径
│       ├── slow.md           # 接口变慢的四类原因
│       └── capacity.md       # 容量规划与压测
├── assets/
│   ├── nav.js                # 目录登记（新增笔记必改）
│   ├── app.js                # 站点逻辑：顶部标签 / 搜索 / 主题 / 掌握度
│   └── style.css             # 主题样式（含明暗主题）
├── tools/
│   ├── build_index.py        # 重建搜索索引
│   ├── check.py              # 结构与链接校验
│   └── svgcheck.py           # SVG 图解排版校验
├── .github/workflows/check.yml  # CI：推送时自动校验
└── .nojekyll                 # 让 GitHub Pages 保留下划线开头文件
```

## 内容组织

**主线**（`docs/ops/java-ops-monitoring.md`）按「部署 → 监控 → 告警 → 排障 → 可视化 → 最佳实践」给全景和判断依据，每节点到为止。

**四条分支**各自回答一类具体问题，都带可以跟着算一遍的数字：

| 分类 | 回答什么 | 典型内容 |
| --- | --- | --- |
| JVM 与内存 | 内存不够、GC 不对、进程没了 | 2 GB 容器为什么只能给 1 GB 堆、GC 开销怎么算、八种 OOM 分别查哪里 |
| 部署与发布 | 怎么稳定送上线 | 层缓存顺序、`sh -c` 吃掉 TERM、摘流量与 SIGTERM 并行、加列分两次发 |
| 监控与告警 | 怎么知道它好不好 | 指标基数是乘出来的、错误预算与燃烧率、日志量算账、采样率怎么定 |
| 排障与容量 | 出事了怎么定位 | us/sy/wa/si 各指一个方向、四类变慢的指纹、利用率过 80% 的排队曲线 |

**速查附录**按用途分类，故障现场直接检索。

## 本地预览与校验

```bash
python -m http.server 8000     # 浏览器打开 http://localhost:8000
python tools/build_index.py    # 修改笔记后重建搜索索引
python tools/check.py          # 结构校验（H1 / front matter / 链接 / 孤儿页）
python tools/svgcheck.py       # SVG 图解排版校验
```

## 如何持续补充

1. 在对应分类目录下新建 `.md`，复制现有页的 front matter（level / tags / summary）。
2. 在 `assets/nav.js` 对应分类下登记标题与 path。
3. 运行三条校验命令，确认 `NO PROBLEMS`。
4. 提交推送，GitHub Pages 自动更新，搜索索引自动收录。

## 写作约定

- 不罗列定义：讲清「解决什么问题、怎么判断、代价是什么」。
- 每页至少两张 SVG 图解，颜色走 CSS 变量，适配明暗主题。
- 页尾保留「常见坑」与「自测题」；自测题支持掌握度跟踪与首页提醒。
- 工具版本与参数以所用环境为准，示例中的类名、指标名仅作示意。
