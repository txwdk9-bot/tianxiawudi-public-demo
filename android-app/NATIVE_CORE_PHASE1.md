# Android 原生代理核心：第一阶段边界

当前 Android 项目仍以 WebView 作为主界面，已经加入原生 VPN 生命周期、加密
配置、本地流量账本，以及一个固定版本的 arm64 libXray 实验后端。第一阶段的
“失败时不接管流量”原则不变：默认 Debug 和全部 Release 构建都不会启用尚未
通过实机验收的数据平面。

## 已完成

- `TianxiaVpnService`
  - 使用系统 `VpnService` 与受 `BIND_VPN_SERVICE` 保护的服务声明。
  - 遵守 Android 14+ 的前台服务类型要求，通知提供断开入口。
  - 状态覆盖准备、等待核心、连接、已连接、流量限额暂停、错误、撤权和停止。
  - 用户撤销 VPN 权限、服务退出或达到限额时会关闭 TUN 描述符。
- 按应用路由
  - `ALLOW_LIST` 与 `ALL_APPS` 必须明确二选一。
  - 空白名单不会退化成“全局代理”，而是拒绝连接。
  - 未安装应用会被识别；第一阶段禁止代理客户端自身进入白名单，避免上游回环。
- 本地加密配置
  - 代理配置和密码使用 Android Keystore 中不可导出的 AES-256-GCM 密钥加密。
  - 每条密文绑定自己的存储键，避免密文条目被调换。
  - 加密配置文件被 Android 云备份和设备迁移排除。
  - 日志和状态存储不写入代理密码。
- 本地流量账本
  - SQLite 按会话、分钟、应用、用途与归因质量保存上传/下载字节。
  - 区分普通流量、IP 探针、测速、隧道开销和未知流量。
  - 应用归因明确标记为精确、推断或未知，不把推断值包装成精确值。
  - 支持单次、每日和套餐总量上限；达到上限会请求停止隧道。
- 核心适配边界
  - `TunnelBackend` 将 Android 生命周期与第三方数据平面隔离。
  - 普通构建的 `TunnelBackendFactory` 仍返回失败关闭的
    `UnavailableTunnelBackend`。
  - 只有显式使用 `-PnativeTunnelPoc=true` 编译 Debug APK，且设备为
    `arm64-v8a` 时，才会选择 `XrayTunnelBackend`。
  - Release 的 `NATIVE_TUNNEL_POC` 被硬编码为 `false`，即使构建命令传入实验
    参数也不会开启。
- 固定版本的实验数据平面
  - AAR 只包含 `arm64-v8a/libgojni.so`，运行时不下载二进制。
  - Xray 配置只在内存生成和传入，日志关闭，不落盘代理密码。
  - TUN fd 通过 `XRAY_TUN_FD` 交给 Xray；核心全部 dial/listen socket 均通过
    `VpnService.protect()` 回调。
  - SOCKS5 支持 TCP/UDP；HTTP CONNECT 的非 DNS UDP 明确丢弃，不回退直连。
  - 应用 DNS 进入 Xray DNS outbound，再通过所选代理访问远程 DoH。
  - 本地 metrics 每 500 ms 读取 TUN inbound 的上传/下载累计值并写入账本；
    计数重置或连续三次读取失败会关闭连接。
  - 构建锁、MIT/MPL-2.0 许可证和 Go module 锁文件随 APK assets 一起打包。

## 尚未完成，不能对外宣称可用

- Xray TUN、SOCKS5/HTTP CONNECT、DNS 和 IPv6 的真实 Android 设备验收。
- DNS/IPv6/WebRTC 泄漏防护及断线 fail-closed 的实机证明。
- 逐应用精确归因。TUN 数据包本身不携带 Android 包名，后端必须维护可靠的
  UID/连接映射；无法证明时只能记为 `UNKNOWN` 或 `INFERRED`。
- 通知权限、VPN 用户授权和按应用选择的正式原生 UI。
- 后端字节计数与服务商计费口径的对账。

## 接入真实核心前的硬门槛

1. 许可证审查：确认公开发布、闭源部分、修改分发和源码提供义务。
2. 可复现构建：固定源码版本、校验值和 ABI，禁止运行时下载未验证二进制。
3. 上游回环测试：核心的所有 TCP/UDP 套接字必须调用 `VpnService.protect()`。
4. 流量测试：总字节必须在 TUN/转发边界计量，并验证协议开销的展示口径。
5. 泄漏测试：覆盖 DNS、IPv6、断线、网络切换、待机恢复和系统撤权。
6. 限额测试：高并发流量下达到上限必须及时关闭，不能只依赖 UI 定时刷新。
7. 生命周期测试：Android 8–16、厂商省电、前台服务、来电/锁屏和进程重启。

## 构建基线

- JDK 17
- Android Gradle Plugin 8.13.2
- compileSdk / targetSdk 36
- minSdk 26
- 固定 AAR：`app/libs/libXray-arm64.aar`
- AAR SHA-256：
  `d32301572722b48d82600c06632727ff16bbac98ee13263846747720f840e4a4`
- 普通失败关闭 Debug：`./gradlew assembleDebug`
- 显式实验 Debug：`./gradlew assembleDebug -PnativeTunnelPoc=true`
- Release 签名材料位于被 Git 忽略的本地文件；任何密码不得写入源码或文档。
