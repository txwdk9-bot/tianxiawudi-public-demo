# Android 原生代理核心：第三阶段实验竖切

日期：2026-07-29。

本阶段把固定的 arm64 libXray AAR 接到现有 `TunnelBackend` 边界，目标是获得
一个可编译、可在明确实验构建中调用、出现不确定性即关闭的完整竖切。它尚未在
真实 Android 设备上验证，因此默认构建和 Release 均保持不可连接。

## 构建门

| 构建方式 | `NATIVE_TUNNEL_POC` | Factory 结果 |
| --- | ---: | --- |
| `./gradlew assembleDebug` | `false` | `UnavailableTunnelBackend` |
| `./gradlew assembleDebug -PnativeTunnelPoc=true` | `true` | arm64 设备选择 `XrayTunnelBackend` |
| 任意 Release 构建 | `false` | `UnavailableTunnelBackend` |

Release 的值在 build type 中硬编码，不能被 Gradle 属性覆盖。实验 Debug 只让
后端可调用，不代表 `vpnAvailable` 或 `enforcementReady` 已经可以对外报告为真。

## 数据路径

```text
Android 应用
  -> VpnService.Builder / 按应用 allow-list 或明确的 all-apps
  -> Android TUN fd
  -> Xray TUN inbound
  -> SOCKS5(TCP/UDP) 或 HTTP CONNECT(TCP)
  -> 上游代理

应用 DNS :53
  -> Xray DNS outbound
  -> Xray 内部 DNS
  -> 远程 DoH
  -> 所选代理 outbound

Xray TUN inbound metrics
  -> 500 ms 差值
  -> SessionTrafficRecorder
  -> 本地 TrafficLedger
```

HTTP CONNECT 不能承载普通 UDP。路由规则先接管 TCP/UDP DNS，再把其余 UDP
送入 blackhole；绝不静默走物理网络。SOCKS5 的普通 TCP/UDP 均送往上游。

## 安全与失败关闭

- 代理配置只在内存用 `JSONObject` 生成，直接交给 `runXrayFromJson`；不写文件、
  不输出请求或响应，Xray access/error/loglevel 均为 `none`。
- Android TUN fd 通过 `XRAY_TUN_FD` 传入；退出时移除环境变量。
- dialer 与 listener controller 都调用 `VpnService.protect(fd)`；宿主 WebView
  也可进入 TUN，因此应用内 IP 探针测到的是代理出口。任何 core socket 保护失败
  都按失败关闭处理。
- 启动前从当前物理网络取得 bootstrap DNS，并为 Go resolver 注册受 protect
  的 DNS dialer；停止时调用 `resetDNS()`。
- 一个进程一次只允许一个 Xray core claim，避免全局 DNS、回调和环境变量互相
  覆盖。
- 核心启动、状态、metrics、计数单调性任一无法确认，连接都不会进入或继续保持
  `CONNECTED`。
- metrics 连续三次读取失败或累计值回退会终止连接。500 ms 轮询意味着达到限额
  后可能存在约一个轮询周期加在途数据的超量，必须在实机压力测试中量化。
- 当前总量是 Xray TUN handler **转发 payload 边界**的精确累计值，但不等同于
  服务商计费字节，后者可能另含 IP/TCP、SOCKS/HTTP/TLS 等协议开销。应用归因
  仍写为 `AttributionQuality.UNKNOWN`；不得包装成逐应用或供应商账单精确计量。

## 固定产物与许可

- AAR：`app/libs/libXray-arm64.aar`
- ABI：仅 `arm64-v8a`
- SHA-256：
  `d32301572722b48d82600c06632727ff16bbac98ee13263846747720f840e4a4`
- 构建锁：`third_party/libxray/BUILD_LOCK.md`
- 随 APK 打包：
  - `assets/libxray/LICENSE`
  - `assets/libxray/XRAY_CORE_LICENSE`
  - `assets/libxray/BUILD_LOCK.md`
  - `assets/libxray/go.mod`
  - `assets/libxray/go.sum`
  - `assets/libxray/xray-core.go.mod`

公开分发前仍需生成并人工审阅完整传递依赖 SBOM/NOTICE，并提供与 AAR 完全对应
的源码获取方式。

## 实机放行清单

1. SOCKS5：正确/错误凭据、TCP、UDP、IPv4、IPv6、上游中断。
2. HTTP CONNECT：正确/错误凭据、TCP，以及普通 UDP 确实失败且无直连。
3. 出口 IP：代理前后对比，确认选择的供应商出口生效。
4. DNS：系统 DNS、DoH、Private DNS、IPv4/IPv6 泄漏测试。
5. 回环：验证每类 core socket 均受 protect，连接/断开后无流量风暴。
6. 按应用：仅本 App、白名单、全应用、空白名单和未安装包。
7. 计量：与可控服务端和服务商面板分别对账上传、下载、总量及协议开销。
8. 限额：高速并发下测试单次/每日/套餐限额的最坏超量。
9. 生命周期：重复连接、网络切换、飞行模式、锁屏、Doze、撤权、进程被杀、
   24 小时连续运行。
10. 性能：冷启动、吞吐、CPU、内存、耗电、温度和 APK/AAB 体积。

全部通过并记录证据前，不能删除 Factory 的默认失败关闭门，也不能把前端能力
字段改成可用。
