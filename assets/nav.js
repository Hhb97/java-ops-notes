// Java 运维部署监控笔记：部署 → 监控 → 告警 → 排障 → 可视化 → 最佳实践
window.NAV = [
  {
    id: 'ops', title: '运维实战', desc: 'Java 服务部署运维、监控告警、Arthas 排障与 Grafana 可视化',
    children: [
      { title: '主线笔记', children: [
        { title: 'Java 服务运维部署监控全景笔记', path: 'ops/java-ops-monitoring' }
      ]},
      { title: '速查附录', children: [
        { title: 'Arthas 命令与排障场景速查', path: 'ops/arthas-cheatsheet' },
        { title: 'Grafana 面板与 PromQL 速查', path: 'ops/grafana-promql' }
      ]}
    ]
  }
];
