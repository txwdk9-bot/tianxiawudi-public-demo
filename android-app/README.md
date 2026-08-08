# 天下无敌 Android

这是“天下无敌”私人资源中心的安卓外壳，包名固定为
`cc.txwd.tianxiawudi`。主界面加载正式地址
`https://demo.example.invalid`，网站功能更新后无需重新安装 APK。

## 更新规则

- 网站界面、卡片、流量监控和云端功能：发布网站后自动更新。
- 图标、启动逻辑、安卓权限和原生功能：提高 `versionCode` 与
  `versionName`，使用同一个签名文件重新构建并覆盖安装。
- `release-signing.keystore` 和对应密码是后续升级的唯一凭据，必须备份。

## 应用内更新模块

`update/AndroidUpdateManager` 是独立的原生更新模块，正式清单固定读取
`https://demo.example.invalid/api/android-update`。它不会静默安装，完整流程为：

1. 最多读取 32KB JSON，并只接受正式 HTTPS 域名和当前版本对应的下载路径；
2. 仅当远端 `versionCode` 高于当前安装版本时显示更新；
3. 下载到 `cache/updates`，连接、读取和总下载时间均有限制，最大 500MB；
4. 流式核对字节数与 SHA-256，再核对 APK 包名、内部版本号和当前应用签名证书；
5. 通过只暴露 `cache/updates` 的 `FileProvider` 唤起系统安装器，由用户确认安装。

界面接入钩子保持简单：Activity 创建时持有一个
`AndroidUpdateManager`；用户点击“检查更新”后调用 `checkForUpdate`，确认更新
说明后调用 `downloadUpdate`。下载成功会返回 `VerifiedApk`。如果
`canRequestPackageInstalls()` 为 `false`，先由用户点击并打开
`createInstallPermissionIntent()`；返回应用后再次调用
`requestSystemInstall(verifiedApk)`。Activity 销毁时调用 `close()`。

临时包只位于应用私有缓存；已安装的旧版本、超过 48 小时的完整包和超过 1
小时的残留 `.part` 会由 `cleanupOldUpdateFiles` 安全清理。Debug 包使用不同
包名和签名，因此会按设计拒绝正式 Release APK。

更新策略的纯 JVM 规则及同源限制位于 `UpdatePolicy`，测试命令：

```shell
./gradlew :app:testDebugUnitTest
```

## 构建

项目使用 JDK 17、Android SDK 36、Android Gradle Plugin 8.13.2。
本机签名参数保存在未纳入版本控制的 `signing.properties` 中。

## 手机快速开发

项目另有一个独立包名 `cc.txwd.tianxiawudi.debug` 的调试版。它只允许通过
ADB USB 回环访问电脑的 `127.0.0.1:5173`，正式包仍只接受
`https://demo.example.invalid`。调试版的原生代理桥不会向 HTTP 页面开放。

连接并授权一台手机后，在项目根目录运行：

```shell
./scripts/phone-dev.sh
```

第一次会构建并安装“天下无敌 · 调试”，以后只有 Android 原生文件变化时才会
重新安装。保持命令运行，修改网页界面后手机会热刷新；调试版第一次需要登录一次，
真实 API、资源和壁纸继续由正式 Worker 鉴权提供，本地不复制正式数据库或密钥。

需要记录真机界面和流畅度时：

```shell
./scripts/phone-qa.sh start
# 在手机完成要检查的操作
./scripts/phone-qa.sh capture 检查名称
```

产物位于忽略提交的 `outputs/phone-qa/`，不需要时可直接删除；调试版和正式版可
同时安装，停止本地服务不会影响正式版。

## 原生代理状态

第一阶段已经加入 VPN 生命周期、加密代理配置、按应用白名单和本地流量账本
骨架，但尚未接入经过许可证与安全审查的数据平面，因此当前版本不会建立可用
代理隧道。实现边界与真实核心接入门槛见
[`NATIVE_CORE_PHASE1.md`](NATIVE_CORE_PHASE1.md)。第二阶段已经完成官方核心和
许可证选型，唯一推荐为 Xray-core + libXray；比较、合规义务及 POC 验收门槛见
[`TUNNEL_CORE_SELECTION.md`](TUNNEL_CORE_SELECTION.md)。
