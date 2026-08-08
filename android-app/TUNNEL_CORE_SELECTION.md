# Android 真实隧道核心选型

评估日期：2026-07-29。本文确定数据平面的技术方向和验证门槛。固定版本的
arm64 libXray AAR 与实验后端已经接入，但普通 Debug 和全部 Release 构建仍然
失败关闭；只有显式实验 Debug 构建可调用它，且尚未通过实机验收。

## 结论

唯一推荐：**Xray-core + libXray**。

它不是候选中最小的方案，但在本项目同时要求 Android `VpnService`、SOCKS5、
HTTP CONNECT、按应用、可核对的流量计量、以后扩展更多代理协议，以及公开分发
时保留自有应用代码授权空间的前提下，综合风险最低。

预定数据路径：

```text
Android VpnService
  -> VpnService.Builder 建立 TUN 和按应用白名单
  -> TUN fd 交给 libXray / Xray TUN inbound
  -> SOCKS5 或 HTTP outbound
  -> 上游代理

Xray socket controller -> VpnService.protect()，防止代理回环
TUN/Core 总字节 + Xray metrics -> 本地 TrafficLedger
```

以下职责不能混淆：

- `VpnService.Builder.addAllowedApplication()` 决定哪些应用进入 TUN，是正式的
  按应用代理边界。
- Xray/libXray 的进程识别只用于路由或流量归因。Android 11（API 30）及以上
  可使用 `ConnectivityManager.getConnectionOwnerUid()`；旧系统的 `/proc/net`
  回退不能包装成同等精确。
- 套餐限额依据 TUN/转发边界的总字节执行；Xray metrics 用于分方向、分
  inbound/outbound 展示和对账，不能只靠一分钟一次的界面刷新来阻断流量。
- HTTP outbound 是 HTTP CONNECT，官方文档明确为 TCP；需要 UDP 的配置必须
  使用支持 UDP 的 SOCKS5 或其他协议，UI 不能暗示 HTTP 上游支持 UDP。

## 候选对比

| 核心 | Android `VpnService` | SOCKS5 / HTTP 上游 | 按应用 | 流量计量 | 体积判断 | 公开分发与维护 |
| --- | --- | --- | --- | --- | --- | --- |
| sing-box | 官方 Android 客户端与 TUN 支持成熟 | 两者均支持；SOCKS5 支持 TCP/UDP，HTTP 为 CONNECT | TUN 支持 Android 包名 include/exclude | 核心有统计能力，但仍需在本项目验证计费口径 | 官方 Android 成品按 ABI 已是数十 MB，Universal 更大 | GPL-3.0-or-later；与闭源/不同授权的整包分发目标冲突风险最高 |
| **Xray-core + libXray** | 官方 TUN 文档支持把 `VpnService` fd 交给 gomobile 库 | 两者均支持；HTTP 仅 TCP | Android Builder 精确控制进入 TUN 的应用；libXray 可辅助 UID 识别 | metrics 可提供 inbound/outbound 字节；可与 TUN 总量双重对账 | 官方 Android core 压缩包约 19–20 MB/ABI；AAR 和 APK 实际增量待 POC | Xray MPL-2.0 + libXray MIT；可以作为 Larger Work 保留独立应用文件的其他授权 |
| hev-socks5-tunnel | 官方 NDK、现有 TUN fd、JNI 与 Android 用例完整 | **只有 SOCKS5**，支持 TCP/UDP | 依赖 Android Builder | 原生 stats 返回收发包与字节 | 官方本机二进制为数百 KB 级，最小 | MIT，最宽松；但缺 HTTP 会迫使再加桥接或第二核心 |
| xjasonlyu/tun2socks | 有 FD 驱动和 Android 示例线索，但没有可直接采用的正式 Android AAR/VpnService 封装 | HTTP、SOCKS、Shadowsocks、SSH 等 | 依赖 Android Builder | 有 netstats，但 Android 生命周期与接口仍需自建封装 | 桌面压缩包约 4 MB；Android AAR 未实测 | v2.6.0 起 MIT；需自行承担 gomobile、protect、DNS 与生命周期封装 |

### 为什么不选 sing-box

sing-box 技术能力很强，也是 Android 成熟度最高的候选之一；未选择它的主要原因
是分发模型。它采用 GPL-3.0-or-later，并额外声明衍生作品不得未经许可使用其名称
或暗示关联。把其库链接进同一 APK 后，通常需要把组合程序按 GPL 兼容方式提供
完整对应源码和构建/安装信息。本项目目前没有决定把整个 Android 应用按 GPL
开放，因此不能把这个合规风险留到发布前再处理。

如果未来明确决定把完整 Android 客户端按 GPL-3.0-or-later 开源，可重新评估；
在此之前不接入。

### 为什么不选 hev-socks5-tunnel

它是“小、快、成熟、MIT”的优秀 SOCKS5 专用实现，并直接提供 TUN fd 和统计
接口。但本项目已经要求同时接入供应商的 SOCKS5 和 HTTP 代理。额外增加
HTTP-to-SOCKS 桥或第二套核心会增加 socket protect、DNS、故障恢复、字节重复
统计和许可证清单的复杂度，抵消它的体积优势。

若以后拆出一个“仅 SOCKS5 极简版”，它应当是第一备选。

### 为什么不选 xjasonlyu/tun2socks

v2.6.0 起许可证已经切换为 MIT，协议覆盖也满足需求，但当前官方项目仍以通用
命令行/Go 核心为主。本项目需要自行拥有 Android gomobile 封装、TUN fd 生命周期、
`VpnService.protect()` 回调、DNS 行为、崩溃恢复和 ABI 发布链。它可行，但第一版
承担的自研数据平面风险明显高于 libXray。

只允许评估 v2.6.0 及以后版本；若未来采用，必须重新审计固定版本的全部 Go
传递依赖，不能仅凭主仓库 MIT 标签判断整个产物。

## Xray/libXray 版本与接入规则

评估时 libXray `main` 的 README：

- Android 最低 API 21，使用 `python3 build/main.py android` 与 gomobile。
- 明确不保证 API 稳定，只兼容最新 Xray-core。
- 当前构建脚本通过 Go module 固定 Xray-core `v26.7.28` 的对应伪版本。
- Android TUN fd 通过进程环境变量 `XRAY_TUN_FD` 传入；
  不使用已移除的旧 `SetTunFd` 接口。
- socket controller 用于解决 Android `VpnService.protect()`。
- 启用 metrics 时 Xray 实例需要在子进程运行。

因此正式接入不得使用浮动的 `main` 或 `latest`：

1. 固定 libXray commit、其 `go.mod`/`go.sum` 中的 Xray-core 伪版本、Go、
   gomobile、Android NDK 和构建脚本校验值。
2. 在仓库保存依赖锁定清单、源代码下载地址、许可证文本、源码提供方式和
   可复现构建命令；运行时不得下载第三方二进制。
3. 先只生成 `arm64-v8a` POC；验证后再决定是否加入 `armeabi-v7a`、
   `x86_64`，正式发布优先使用 AAB 或 ABI split，避免 Universal APK 膨胀。
4. libXray API 只通过本项目自己的 `XrayTunnelBackend` 适配层访问，UI、
   `VpnService` 和账本不得直接依赖其可变 API。
5. 当前 POC 的 `VpnService` 与 libXray 在同一应用进程中运行，TUN fd 不跨
   进程传递，并用进程级 claim 串行化 Go 的全局 DNS、回调和环境状态。若以后
   迁移到专用 `:vpn` 进程，必须先补齐状态 IPC 和跨进程存储一致性；测速和临时
   配置测试不得与活动隧道并发修改这些全局状态。

## 许可证义务

这部分是工程合规清单，不是法律意见；公开发布前仍需做一次最终版本审查。

### Xray-core：MPL-2.0

- 在应用“开源许可/第三方组件”页面和分发材料中保留版权、许可证与免责声明。
- 向 APK 接收者提供所分发 Xray-core **Covered Software** 的 Source Code Form，
  或给出一个有效且可持续访问的源码地址，并明确如何取得。
- 对 MPL 覆盖文件的修改仍按 MPL-2.0 提供源代码；不得删除原通知。
- 自有 Java/Kotlin、资源和其他独立文件可作为 Larger Work 使用不同许可证，
  但必须继续满足其中 MPL 覆盖部分的源码提供和通知义务。
- 保存实际构建的 commit、补丁、Go module 锁定文件和构建说明，避免提供的源码
  与 APK 内二进制不一致。

### libXray：MIT

- 在所有副本或实质部分中保留 MIT 版权和许可文本。
- 将实际使用版本的完整许可证放入应用和发布包的第三方通知中。

### 传递依赖

- 生成并审阅 Go module SBOM/许可证清单；MPL+MIT 并不自动覆盖所有传递依赖。
- 每个 Release 保存 SBOM、源码归档/链接、NOTICE、构建哈希和 ABI 清单。
- 若商店或下载页没有附件位置，应用内必须提供“第三方开源许可”和“获取对应
  源码”入口，且下载地址不能随临时构建目录失效。

## 最小 POC 验收门槛

POC 只有全部通过后，正式构建的 `TunnelBackendFactory` 才能从
`UnavailableTunnelBackend` 切到真实实现。当前的显式 Debug 实验门仅用于
执行以下验收，不能作为发布开关：

1. **SOCKS5**：用户名/密码、TCP、UDP、上游断开和错误凭据；不得 DNS 泄漏。
2. **HTTP CONNECT**：用户名/密码和 TCP；明确拒绝/提示 UDP，不静默直连。
3. **回环**：核心创建的全部 TCP、UDP、DNS 套接字均经
   `VpnService.protect()`；断开后无残留直连。
4. **按应用**：白名单应用走代理，非白名单应用不进入 TUN；空白名单继续
   fail closed。
5. **网络边界**：IPv4、IPv6、私有 DNS、Wi‑Fi/蜂窝切换、飞行模式、锁屏、
   Doze、撤销 VPN 权限和进程重启。
6. **计量**：上传/下载、TUN 总量、Xray metrics 与一个本地可控服务端计数器
   对账；记录差异和协议开销，限额在数据线程触发而不是等 UI 刷新。
7. **生命周期**：重复连接/断开、异常配置、核心 panic、服务被杀、连续运行
   24 小时均不留下 TUN、通知或子进程。
8. **性能与体积**：记录冷启动、内存、CPU、耗电、吞吐、APK/AAB 的逐 ABI
   增量；未实测前不宣传“轻量”。
9. **合规**：APK 内第三方许可页、对应源码地址、SBOM、版本和构建哈希均可
   离线核对。

## 当前 POC 状态

- `app/libs/libXray-arm64.aar` 已由隔离工具链构建并固定 SHA-256。
- `third_party/libxray/BUILD_LOCK.md` 记录 libXray/Xray-core commit、Go、
  gomobile、NDK、AAR 哈希、构建限制和对应源码地址。
- Gradle 只打包 `arm64-v8a`；AAR、构建锁、Go module 锁和 MIT/MPL-2.0
  许可证共同保存在仓库，许可材料进入 APK assets。
- `XrayTunnelBackend` 已接上 TUN fd、socket protect、DNS set/reset、
  SOCKS5/HTTP CONNECT、start/stop/state 和本地 metrics 总量。
- `./gradlew assembleDebug` 默认关闭；只有
  `./gradlew assembleDebug -PnativeTunnelPoc=true` 生成可调用实验后端的
  Debug APK。Release 始终关闭。
- 当前结论仍是“可编译的实验竖切”，不是“代理已通过验证”。必须完成上面的
  实机矩阵后，才可修改正式开关或对外声称可用。

## 官方依据

- [Xray-core 仓库与 MPL-2.0](https://github.com/XTLS/Xray-core)
- [libXray Android 构建、版本规则与 MIT](https://github.com/XTLS/libXray)
- [Xray TUN 的 Android fd 接入](https://github.com/XTLS/Xray-core/blob/main/proxy/tun/README.md)
- [Xray outbound 列表](https://xtls.github.io/en/config/outbounds/)
- [Xray HTTP outbound](https://xtls.github.io/en/config/outbounds/http.html)
- [Xray metrics](https://xtls.github.io/en/config/metrics.html)
- [sing-box 仓库、GPL 与命名附加声明](https://github.com/SagerNet/sing-box)
- [sing-box SOCKS outbound](https://sing-box.sagernet.org/configuration/outbound/socks/)
- [sing-box HTTP outbound](https://sing-box.sagernet.org/configuration/outbound/http/)
- [sing-box TUN](https://sing-box.sagernet.org/configuration/inbound/tun/)
- [hev-socks5-tunnel Android、stats 与 MIT](https://github.com/heiher/hev-socks5-tunnel)
- [xjasonlyu/tun2socks](https://github.com/xjasonlyu/tun2socks)
- [xjasonlyu/tun2socks releases 与 v2.6.0 MIT 切换](https://github.com/xjasonlyu/tun2socks/releases)
