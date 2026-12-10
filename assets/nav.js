// Java 运维部署监控笔记：主线 + JVM / 部署 / 监控 / 排障 四条分支
window.NAV = [
  {
    id: 'ops', title: '主线与速查', desc: '一篇全景主线串起整条运维链路，两篇速查供故障现场检索',
    children: [
      { title: '主线笔记', children: [
        { title: 'Java 服务运维部署监控全景笔记', path: 'ops/java-ops-monitoring' }
      ]},
      { title: '速查附录', children: [
        { title: 'Arthas 命令与排障场景速查', path: 'ops/arthas-cheatsheet' },
        { title: 'Grafana 面板与 PromQL 速查', path: 'ops/grafana-promql' }
      ]}
    ]
  },
  {
    id: 'jvm', title: 'JVM 与内存', desc: '内存构成、启动参数、GC 选型、OOM 与线程栈，线上问题大半出在这里',
    children: [
      { title: '内存与参数', children: [
        { title: 'JVM 内存都花在哪', path: 'jvm/memory-layout' },
        { title: '启动参数怎么定', path: 'jvm/params' }
      ]},
      { title: '回收与故障', children: [
        { title: 'GC 选型与 GC 日志怎么读', path: 'jvm/gc' },
        { title: '八种 OutOfMemoryError 与堆转储分析', path: 'jvm/oom' },
        { title: '线程栈怎么读', path: 'jvm/thread-dump' }
      ]}
    ]
  },
  {
    id: 'deploy', title: '部署与发布', desc: '镜像怎么打、K8s 上怎么配、发布与回滚判据怎么定',
    children: [
      { title: '打包与运行', children: [
        { title: '容器镜像怎么打', path: 'deploy/container' },
        { title: 'K8s 上的 Java 服务', path: 'deploy/k8s' }
      ]},
      { title: '上线与回退', children: [
        { title: '发布策略与回滚判据', path: 'deploy/release' }
      ]}
    ]
  },
  {
    id: 'observe', title: '监控与告警', desc: '指标怎么埋、告警怎么设计才不吵、日志与链路怎么串',
    children: [
      { title: '指标与告警', children: [
        { title: 'Micrometer 埋点与指标基数', path: 'observe/micrometer' },
        { title: '告警设计：从阈值到燃烧率', path: 'observe/alerting' }
      ]},
      { title: '日志与链路', children: [
        { title: '日志体系：结构化、串联与成本', path: 'observe/logging' },
        { title: '链路追踪：span、采样与定位', path: 'observe/tracing' }
      ]}
    ]
  },
  {
    id: 'trouble', title: '排障与容量', desc: 'CPU 飙高、接口变慢怎么归因，容量与压测怎么算',
    children: [
      { title: '现场排查', children: [
        { title: 'CPU 飙高：从百分比到那一行代码', path: 'trouble/cpu' },
        { title: '接口变慢：慢在哪一段', path: 'trouble/slow' }
      ]},
      { title: '容量', children: [
        { title: '容量规划与压测', path: 'trouble/capacity' }
      ]}
    ]
  }
];
