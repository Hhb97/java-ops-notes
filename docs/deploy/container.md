---
level: 进阶
tags: [Docker, 镜像, 多阶段构建, PID1, 信号]
summary: 层缓存怎么排才不每次重下依赖、镜像里不该放什么，以及 sh -c 吃掉 TERM 导致优雅停机全部失效
---

# 容器镜像怎么打

> [!ABSTRACT] 一句话版本
> - Dockerfile 的行序就是缓存策略：变得越少的内容放得越靠前。
> - 镜像里不该有配置和密钥——同一个镜像要能跑所有环境。
> - 用 `sh -c` 当入口，`SIGTERM` 到不了 JVM，所有优雅停机配置都白配。

> [!NOTE] 分工
> 本页讲**镜像怎么构建**；K8s 上的探针、资源与停机时序在 [K8s 上的 Java 服务](#/deploy/k8s)；JVM 参数本身在 [启动参数怎么定](#/jvm/params)。

## 一、多阶段构建与层缓存

容器镜像是一层层叠起来的，每条 `COPY` / `RUN` 产生一层。构建时 Docker 从上往下比对：某一层的输入没变就复用缓存，一旦某层失效，**它下面的所有层全部重建**。

所以顺序决定了构建速度：

```dockerfile
# ---- 构建阶段 ----
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /src

# 1) 只先拷依赖描述，这一层只在 pom 变化时失效
COPY pom.xml .
RUN mvn -B dependency:go-offline

# 2) 再拷源码，改业务代码只会让这一层往下重建
COPY src ./src
RUN mvn -B -o package -DskipTests

# ---- 运行阶段 ----
FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /src/target/app.jar ./app.jar
```

把 `COPY pom.xml` 和 `COPY src` 分开写，就是为了让依赖下载那一层能被缓存。这一下的差别很实在：依赖层通常 200 MB 以上、下载要几分钟，代码层只有几十 MB。

<figure class="fig">
<svg viewBox="0 0 760 300" class="dg" role="img" aria-label="图 1：两种 COPY 顺序下改一行代码要重建的镜像层对比">
<text class="th" x="380" y="28" text-anchor="middle">改一行业务代码，要重建哪几层</text>
<rect class="bg" x="30" y="52" width="330" height="180" rx="10"/>
<text class="th" x="195" y="74" text-anchor="middle">写法 A：一次 COPY 全部</text>
<rect class="b4" x="60" y="92" width="270" height="30" rx="6"/>
<text class="ts" x="195" y="107" text-anchor="middle" dominant-baseline="middle">拷源码与构建，要重建</text>
<rect class="b4" x="60" y="126" width="270" height="30" rx="6"/>
<text class="ts" x="195" y="141" text-anchor="middle" dominant-baseline="middle">下载依赖，也要重建</text>
<rect class="b2" x="60" y="160" width="270" height="30" rx="6"/>
<text class="ts" x="195" y="175" text-anchor="middle" dominant-baseline="middle">基础镜像，命中缓存</text>
<text class="ta" x="195" y="212" text-anchor="middle">每次改代码都重下一遍依赖</text>
<rect class="bg" x="400" y="52" width="330" height="180" rx="10"/>
<text class="th" x="565" y="74" text-anchor="middle">写法 B：先 COPY pom</text>
<rect class="b4" x="430" y="92" width="270" height="30" rx="6"/>
<text class="ts" x="565" y="107" text-anchor="middle" dominant-baseline="middle">拷源码与构建，要重建</text>
<rect class="b2" x="430" y="126" width="270" height="30" rx="6"/>
<text class="ts" x="565" y="141" text-anchor="middle" dominant-baseline="middle">下载依赖，命中缓存</text>
<rect class="b2" x="430" y="160" width="270" height="30" rx="6"/>
<text class="ts" x="565" y="175" text-anchor="middle" dominant-baseline="middle">基础镜像，命中缓存</text>
<text class="ta" x="565" y="212" text-anchor="middle">只重建最后一层</text>
<text class="ta" x="380" y="250" text-anchor="middle">依赖层 200 MB，代码层 30 MB，差的是每次构建的几分钟</text>
<rect class="bg" x="40" y="262" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="279" text-anchor="middle" dominant-baseline="middle">Dockerfile 的行序就是缓存策略：变得越少的，放得越靠前</text>
</svg>
<figcaption>图 1：一层失效会连带下面所有层，所以顺序不是风格问题</figcaption>
</figure>

## 二、镜像里不该有什么

| 不该有 | 为什么 | 放哪 |
| --- | --- | --- |
| 配置文件 | 同一个镜像要跑测试、预发、生产 | 环境变量或配置中心 |
| 密钥、证书 | 镜像会被推到仓库、被很多人拉取 | Secret 挂载或密钥管理服务 |
| 完整 JDK | 运行期用不到 javac 和一堆工具 | 用 `-jre` 标签，省 200 MB 左右 |
| 构建产物之外的东西 | 源码、测试资源、`.git` 都是攻击面 | 多阶段构建只拷 jar，配 `.dockerignore` |
| root 用户 | 容器逃逸时权限太大 | `USER 1001`，注意挂载卷的属主 |

> [!CAUTION] 删掉的文件还在镜像里
> `RUN wget secret.conf && ... && rm secret.conf` 并不能让它消失——删除只是在新的一层里标记了「这个文件不存在」，原始内容仍然躺在下层，任何人 `docker save` 之后都能翻出来。敏感内容只能用多阶段构建或 BuildKit 的 secret mount，不能靠删。

另外三项成本很低但经常漏：

- **时区**：`ENV TZ=Asia/Shanghai`，不然日志时间和真实时间差 8 小时，排障时对不上。
- **字符集**：`ENV LANG=C.UTF-8`，不然中文日志变问号。
- **基础镜像锁版本**：用 `eclipse-temurin:17.0.11_9-jre` 而不是 `17-jre`，否则同一份 Dockerfile 在不同时间构建出的镜像不一样，「不可变制品」就无从谈起。

## 三、入口脚本的三件事

这一节是本页最值得记住的部分，因为它导致的问题最隐蔽。

**一、参数要能从外面注入。** 把 `-Xmx` 写死在 Dockerfile 里，等于换规格就要重新构建镜像。正确写法是留一个环境变量：

```dockerfile
ENV JAVA_OPTS=""
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
```

**二、信号必须能到 JVM。** 注意上面那条命令里的 `exec`——没有它就会出事。

容器里 `ENTRYPOINT` 的第一个进程是 PID 1。写成 `sh -c "java ..."` 时，PID 1 是 `sh`，`java` 是它的子进程。K8s 删 Pod 时把 `SIGTERM` 发给 PID 1，而 **`sh` 不会把信号转发给子进程**。结果是：JVM 完全不知道要关闭，`terminationGracePeriodSeconds` 耗尽（默认 30 秒）之后整个容器被 `SIGKILL`。

症状是「优雅停机配了一堆参数，发布时还是有一批 502」。查了 Spring Boot 配置、查了探针、查了 Ingress，最后发现是 Dockerfile 里少了四个字母。

加上 `exec` 之后，`java` 直接取代 `sh` 成为 PID 1，信号直达。

**三、验证方法很简单。** `kubectl exec` 进去执行 `ps -ef`，看 PID 1 是不是 `java`。

<figure class="fig">
<svg viewBox="0 0 760 294" class="dg" role="img" aria-label="图 2：入口写法决定 SIGTERM 能否送达 JVM">
<text class="th" x="380" y="28" text-anchor="middle">K8s 发的 TERM，到底有没有到 JVM</text>
<rect class="bg" x="30" y="52" width="330" height="160" rx="10"/>
<text class="th" x="195" y="74" text-anchor="middle">入口写成 sh -c</text>
<rect class="b4" x="60" y="92" width="270" height="30" rx="7"/>
<text class="ts" x="195" y="107" text-anchor="middle" dominant-baseline="middle">PID 1 是 sh，java 是子进程</text>
<line class="la" x1="195" y1="122" x2="195" y2="140" marker-end="url(#arr-a)"/>
<rect class="b4" x="60" y="144" width="270" height="30" rx="7"/>
<text class="ts" x="195" y="159" text-anchor="middle" dominant-baseline="middle">sh 不转发信号</text>
<text class="ta" x="195" y="192" text-anchor="middle">JVM 收不到，30 秒后被 KILL</text>
<rect class="bg" x="400" y="52" width="330" height="160" rx="10"/>
<text class="th" x="565" y="74" text-anchor="middle">入口写成 exec java</text>
<rect class="b2" x="430" y="92" width="270" height="30" rx="7"/>
<text class="ts" x="565" y="107" text-anchor="middle" dominant-baseline="middle">PID 1 就是 java 自己</text>
<line class="la" x1="565" y1="122" x2="565" y2="140" marker-end="url(#arr-a)"/>
<rect class="b2" x="430" y="144" width="270" height="30" rx="7"/>
<text class="ts" x="565" y="159" text-anchor="middle" dominant-baseline="middle">TERM 直达 JVM</text>
<text class="ta" x="565" y="192" text-anchor="middle">优雅停机正常生效</text>
<text class="ta" x="380" y="238" text-anchor="middle">优雅停机配了一堆却不生效，九成栽在这四个字母上</text>
<rect class="bg" x="40" y="252" width="680" height="34" rx="9"/>
<text class="ts" x="380" y="269" text-anchor="middle" dominant-baseline="middle">验证方法：exec 进容器跑 ps，看 PID 1 是不是 java</text>
</svg>
<figcaption>图 2：少一个 exec，后面所有优雅停机的工作都归零</figcaption>
</figure>

## 深化：镜像小不是目的，可重建才是

「镜像瘦身」经常被当成一个独立目标去做，用 alpine、用 jlink、把层合并。但镜像大小真正影响的只有两件事：拉取耗时（影响扩容和故障恢复速度）和存储成本。对一个 300 MB 的镜像来说，这两项都不算瓶颈。

更值得投入的是**可重建性**：同一份代码，今天构建和三个月后构建，能不能得到字节级一致的镜像？这件事影响的是排障——线上出了问题，你想在本地复现，结果本地构建出来的镜像和线上那个不一样，于是什么都对不上。

做到可重建要三件事：基础镜像锁到具体版本（不用 `latest`，不用 `17-jre` 这种会滚动的标签）、依赖锁文件入库、构建产物里不要嵌入构建时间戳这类变动内容。

顺带一提 alpine 的坑：它用 musl libc 而不是 glibc，某些依赖本地库的 Java 组件（部分加密实现、某些 JNI 库）在上面会有兼容性或性能问题。省那一百多兆不值得冒这个险，`eclipse-temurin:17-jre` 这类基于 Ubuntu 的镜像更稳妥。

## 进阶：构建缓存在 CI 上为什么总是不命中

本地 `docker build` 第二次很快，到了 CI 上每次都全量重建——这是个很常见的困惑。原因是 CI 的构建节点通常是一次性的容器或虚机，**本地层缓存根本不存在**。

三种解法，复杂度递增：

**一、用远程缓存。** BuildKit 支持把缓存推到镜像仓库：

```bash
docker buildx build \
  --cache-from type=registry,ref=myrepo/app:buildcache \
  --cache-to   type=registry,ref=myrepo/app:buildcache,mode=max \
  -t myrepo/app:1.4.0 .
```

第一次仍然全量，之后每次从仓库拉缓存层。对依赖层大的 Java 项目收益明显。

**二、缓存依赖目录而不是镜像层。** 很多 CI 平台提供目录级缓存，把 `~/.m2/repository` 或 `~/.gradle/caches` 缓存起来，在构建阶段挂进去。BuildKit 的写法是：

```dockerfile
RUN --mount=type=cache,target=/root/.m2 mvn -B package -DskipTests
```

注意这种缓存不会进入最终镜像，所以也顺带解决了「构建缓存把镜像撑大」的问题。

**三、把构建和打镜像分开。** 先在 CI 里正常跑 `mvn package`（享受 CI 原生的依赖缓存），再用一个极简的 Dockerfile 只做 `COPY app.jar`。这样镜像构建本身只有一层，快到可以忽略。代价是构建环境不再被 Dockerfile 固化，「在哪都能构建」这个好处没了。

三种里第一种最通用，第三种最快但最不可移植。按团队情况选。

## 常见坑

1. **`ENTRYPOINT` 用 `sh -c` 且没有 `exec`。** 信号到不了 JVM，优雅停机全部失效，而且症状完全不指向 Dockerfile。
2. **把 `-Xmx` 写死在镜像里。** 换容器规格要重新构建，破坏「一个制品跑所有环境」。
3. **基础镜像用滚动标签。** `17-jre` 会随上游更新，同一份 Dockerfile 在不同时间构建出不同镜像，无法复现。
4. **以为 `rm` 能删掉镜像里的密钥。** 删除只是在上层做了标记，原文件仍在下层，可以被还原。
5. **没写 `.dockerignore`。** `.git`、`target`、本地配置全被 `COPY .` 带进构建上下文，既慢又是攻击面。
6. **`USER 1001` 之后挂载卷写不进去。** 卷的属主还是 root，容器里的非 root 用户没有写权限——堆转储路径最容易栽在这。

## 自测题

> [!QUESTION] 为什么要把 `COPY pom.xml` 和 `COPY src` 分成两条？
> 为了让依赖下载那一层能命中缓存。镜像层是自上而下比对的，某层失效则其下所有层重建。分开之后，改业务代码只会让源码层往下重建，依赖层（通常 200 MB、要下载几分钟）仍然复用。

> [!QUESTION] 优雅停机的参数都配了，发布时还是有一批 502，先查什么？
> 查容器的 PID 1 是不是 `java`。入口写成 `sh -c "java ..."` 时 PID 1 是 `sh`，它不转发 `SIGTERM`，JVM 根本不知道要关闭，直到宽限期耗尽被 `SIGKILL`。加 `exec` 即可。

> [!QUESTION] 用 `RUN ... && rm secret.conf` 能把密钥从镜像里删干净吗？
> 不能。删除只是在新层里标记文件不存在，原始内容仍在下层，`docker save` 之后可以还原。要用多阶段构建或 BuildKit 的 secret mount。

> [!QUESTION] CI 上镜像构建缓存总是不命中，怎么办？
> CI 节点通常是一次性的，没有本地层缓存。可以用 BuildKit 的 registry 远程缓存，或用 `--mount=type=cache` 缓存 `~/.m2`，或者干脆先在 CI 里 `mvn package` 再用极简 Dockerfile 只 `COPY` jar。
