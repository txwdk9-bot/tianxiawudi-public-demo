package cc.txwd.tianxiawudi.nativecore.vpn;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.IBinder;
import android.os.ParcelFileDescriptor;
import android.os.Process;

import cc.txwd.tianxiawudi.MainActivity;
import cc.txwd.tianxiawudi.R;
import cc.txwd.tianxiawudi.nativecore.crypto.SecureConfigException;
import cc.txwd.tianxiawudi.nativecore.crypto.SecureConfigStore;
import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;
import cc.txwd.tianxiawudi.nativecore.model.TunnelState;
import cc.txwd.tianxiawudi.nativecore.model.TunnelStatusStore;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficLedger;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficTotals;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Android VPN and foreground-service lifecycle owner.
 *
 * <p>Phase one intentionally ships with an unavailable backend. The service validates consent,
 * encrypted configuration, foreground-service rules, and per-app policy, but it never establishes
 * a TUN interface until a reviewed backend is supplied by {@link TunnelBackendFactory}.</p>
 */
public final class TianxiaVpnService extends VpnService {
    public interface ProcessStateListener {
        void onTunnelStateChanged(boolean connected);
    }

    public static final String ACTION_START =
            "cc.txwd.tianxiawudi.action.START_NATIVE_VPN";
    public static final String ACTION_STOP =
            "cc.txwd.tianxiawudi.action.STOP_NATIVE_VPN";

    private static final String NOTIFICATION_CHANNEL = "native_vpn_status";
    private static final int NOTIFICATION_ID = 2048;
    private static volatile TunnelState processState = TunnelState.IDLE;
    private static volatile ProcessStateListener processStateListener;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean startInFlight = new AtomicBoolean();
    private final AtomicBoolean stopRequested = new AtomicBoolean();
    private final Object tunnelLock = new Object();

    private SecureConfigStore secureConfigStore;
    private TunnelStatusStore statusStore;
    private TrafficLedger trafficLedger;
    private TunnelBackend backend;
    private NotificationManager notificationManager;
    private ParcelFileDescriptor tunnelInterface;
    private volatile SessionTrafficRecorder trafficRecorder;
    private volatile UidTrafficSampler relayTrafficSampler;
    private long sessionId = -1;
    private String activeProfileId = "";
    private volatile TunnelState requestedFinalState = TunnelState.IDLE;
    private volatile String requestedErrorCode = "";
    private volatile String requestedMessage = "";

    /** Same-process status used by the activity without relying on stale preference caches. */
    public static boolean isConnectedInProcess() {
        return processState == TunnelState.CONNECTED;
    }

    /** Prevents persisted pre-crash states from being presented as a live tunnel. */
    public static boolean isTunnelActiveInProcess() {
        return processState == TunnelState.PREPARING
                || processState == TunnelState.STARTING
                || processState == TunnelState.CONNECTING
                || processState == TunnelState.CONNECTED
                || processState == TunnelState.STOPPING;
    }

    public static void setProcessStateListener(ProcessStateListener listener) {
        processStateListener = listener;
        if (listener != null) listener.onTunnelStateChanged(isConnectedInProcess());
    }

    @Override
    public void onCreate() {
        super.onCreate();
        secureConfigStore = new SecureConfigStore(this);
        statusStore = new TunnelStatusStore(this);
        trafficLedger = new TrafficLedger(this);
        backend = TunnelBackendFactory.create();
        notificationManager = getSystemService(NotificationManager.class);
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? "" : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            requestStop(TunnelState.IDLE, "", "代理已断开");
            return START_NOT_STICKY;
        }
        if (!ACTION_START.equals(action)) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (!startInFlight.compareAndSet(false, true)) {
            refreshNotification(statusStore.read().getState(), "连接任务已在运行");
            return START_NOT_STICKY;
        }

        stopRequested.set(false);
        requestedFinalState = TunnelState.IDLE;
        requestedErrorCode = "";
        requestedMessage = "";
        transition(TunnelState.PREPARING, "", "正在检查本地代理配置", "", TrafficTotals.ZERO);
        if (!promoteToForeground()) {
            startInFlight.set(false);
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        worker.execute(() -> connect(startId));
        return START_NOT_STICKY;
    }

    private void connect(int startId) {
        try {
            if (VpnService.prepare(this) != null) {
                throw new TunnelConfigurationException(
                        "VPN_PERMISSION_REQUIRED",
                        "需要先在系统对话框中允许 VPN 连接"
                );
            }

            ProxyProfile profile = secureConfigStore.loadActiveProfile();
            if (profile == null) {
                throw new TunnelConfigurationException(
                        "NO_ACTIVE_PROFILE",
                        "尚未选择本地代理配置"
                );
            }
            activeProfileId = profile.getId();

            if (!backend.isAvailable()) {
                transition(
                        TunnelState.WAITING_FOR_CORE,
                        activeProfileId,
                        backend.getUnavailableReason(),
                        "CORE_UNAVAILABLE",
                        TrafficTotals.ZERO
                );
                finishStoppedService(startId);
                return;
            }

            transition(
                    TunnelState.STARTING,
                    activeProfileId,
                    "正在初始化代理核心",
                    "",
                    TrafficTotals.ZERO
            );
            TunnelParameters parameters = backend.prepare(this, profile);
            if (stopRequested.get()) {
                finishStoppedService(startId);
                return;
            }

            Builder builder = new Builder();
            VpnInterfaceConfigurator.configure(this, builder, profile, parameters);
            synchronized (tunnelLock) {
                tunnelInterface = builder.establish();
            }
            if (tunnelInterface == null) {
                throw new TunnelConfigurationException(
                        "TUN_ESTABLISH_FAILED",
                        "系统没有建立 VPN 接口，权限可能已被撤销"
                );
            }

            sessionId = trafficLedger.beginSession(
                    profile.getId(),
                    System.currentTimeMillis()
            );
            trafficRecorder = new SessionTrafficRecorder(
                    trafficLedger,
                    sessionId,
                    profile,
                    (code, used, limit) -> requestStop(
                            TunnelState.PAUSED_LIMIT,
                            code,
                            "已达到流量保护上限，代理已暂停"
                    )
            );

            transition(
                    TunnelState.CONNECTING,
                    activeProfileId,
                    "正在连接上游代理",
                    "",
                    TrafficTotals.ZERO
            );
            backend.run(
                    tunnelInterface,
                    trafficRecorder,
                    new TunnelBackend.Listener() {
                        @Override
                        public void onConnected(String verifiedExitAddress) {
                            if (!stopRequested.get()) {
                                startRelayTrafficSampler();
                                transition(
                                        TunnelState.CONNECTED,
                                        activeProfileId,
                                        "已验证真实出口 " + verifiedExitAddress,
                                        "",
                                        currentTotals()
                                );
                            }
                        }

                        @Override
                        public void onFatalError(String code, String safeMessage) {
                            requestStop(TunnelState.ERROR, code, safeMessage);
                        }
                    }
            );
            if (!stopRequested.get()) {
                throw new TunnelConfigurationException(
                        "CORE_STOPPED_UNEXPECTEDLY",
                        "代理核心意外停止"
                );
            }
        } catch (SecureConfigException error) {
            fail("SECURE_CONFIG_ERROR", "无法读取加密代理配置", startId);
            return;
        } catch (TunnelConfigurationException error) {
            fail(error.getCode(), error.getMessage(), startId);
            return;
        } catch (RuntimeException error) {
            fail("NATIVE_RUNTIME_ERROR", "原生代理发生内部错误", startId);
            return;
        } finally {
            startInFlight.set(false);
        }
        finishStoppedService(startId);
    }

    private boolean promoteToForeground() {
        try {
            Notification notification = buildNotification(
                    TunnelState.PREPARING,
                    "正在准备本地代理"
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return true;
        } catch (RuntimeException error) {
            transition(
                    TunnelState.ERROR,
                    "",
                    "系统拒绝启动 VPN 前台服务",
                    "FOREGROUND_SERVICE_REJECTED",
                    TrafficTotals.ZERO
            );
            return false;
        }
    }

    private void requestStop(
            TunnelState finalState,
            String errorCode,
            String message
    ) {
        if (!stopRequested.compareAndSet(false, true)) {
            return;
        }
        requestedFinalState = finalState;
        requestedErrorCode = errorCode == null ? "" : errorCode;
        requestedMessage = message == null ? "" : message;
        transition(
                finalState == TunnelState.PAUSED_LIMIT
                        ? TunnelState.PAUSED_LIMIT
                        : TunnelState.STOPPING,
                activeProfileId,
                message,
                errorCode,
                currentTotals()
        );
        stopRelayTrafficSampler();
        backend.stop();
        closeTunnelInterface();

        if (!startInFlight.get()) {
            completeSession(finalState, errorCode);
            transition(finalState, activeProfileId, message, errorCode, currentTotals());
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
        }
    }

    private void fail(String code, String message, int startId) {
        stopRequested.set(true);
        requestedFinalState = TunnelState.ERROR;
        requestedErrorCode = code == null ? "" : code;
        requestedMessage = message == null ? "" : message;
        stopRelayTrafficSampler();
        backend.stop();
        closeTunnelInterface();
        TrafficTotals totals = currentTotals();
        completeSession(TunnelState.ERROR, code);
        transition(TunnelState.ERROR, activeProfileId, message, code, totals);
        finishStoppedService(startId);
    }

    private void finishStoppedService(int startId) {
        stopRelayTrafficSampler();
        closeTunnelInterface();
        if (sessionId >= 0) {
            completeSession(requestedFinalState, requestedErrorCode);
        }
        if (stopRequested.get()) {
            transition(
                    requestedFinalState,
                    activeProfileId,
                    requestedMessage,
                    requestedErrorCode,
                    currentTotals()
            );
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf(startId);
    }

    private void completeSession(TunnelState state, String errorCode) {
        long finishedSessionId = sessionId;
        if (finishedSessionId < 0) {
            return;
        }
        sessionId = -1;
        trafficLedger.finishSession(
                finishedSessionId,
                System.currentTimeMillis(),
                state.name(),
                errorCode,
                currentTotals()
        );
    }

    private TrafficTotals currentTotals() {
        SessionTrafficRecorder recorder = trafficRecorder;
        return recorder == null ? TrafficTotals.ZERO : recorder.snapshot();
    }

    private void startRelayTrafficSampler() {
        stopRelayTrafficSampler();
        SessionTrafficRecorder recorder = trafficRecorder;
        if (recorder == null || stopRequested.get()) {
            return;
        }
        UidTrafficSampler sampler = UidTrafficSampler.forUid(
                Process.myUid(),
                new UidTrafficSampler.Listener() {
                    @Override
                    public void onDelta(long transmittedBytes, long receivedBytes) {
                        SessionTrafficRecorder activeRecorder = trafficRecorder;
                        if (activeRecorder == null || stopRequested.get()) {
                            return;
                        }
                        activeRecorder.recordRelayEstimate(transmittedBytes, receivedBytes);
                        // The WebView polls this store for its live traffic display. Do not update
                        // the foreground notification once per second; it would create needless
                        // user-facing churn and work on slower phones.
                        statusStore.transition(
                                TunnelState.CONNECTED,
                                activeProfileId,
                                "代理已连接；出口流量计量中",
                                "",
                                activeRecorder.snapshot().getTransmittedBytes(),
                                activeRecorder.snapshot().getReceivedBytes()
                        );
                    }

                    @Override
                    public void onUnavailable() {
                        if (!stopRequested.get()) {
                            statusStore.transition(
                                    TunnelState.CONNECTED,
                                    activeProfileId,
                                    "代理已连接；此设备无法读取实时出口字节",
                                    "UID_TRAFFIC_UNAVAILABLE",
                                    currentTotals().getTransmittedBytes(),
                                    currentTotals().getReceivedBytes()
                            );
                        }
                    }
                }
        );
        relayTrafficSampler = sampler;
        sampler.start();
    }

    private void stopRelayTrafficSampler() {
        UidTrafficSampler sampler = relayTrafficSampler;
        relayTrafficSampler = null;
        if (sampler != null) {
            sampler.stop();
        }
    }

    private void closeTunnelInterface() {
        synchronized (tunnelLock) {
            if (tunnelInterface == null) {
                return;
            }
            try {
                tunnelInterface.close();
            } catch (IOException ignored) {
                // Closing an already-broken TUN descriptor is still a successful shutdown.
            }
            tunnelInterface = null;
        }
    }

    private void transition(
            TunnelState state,
            String profileId,
            String message,
            String errorCode,
            TrafficTotals totals
    ) {
        processState = state;
        statusStore.transition(
                state,
                profileId,
                message,
                errorCode,
                totals.getTransmittedBytes(),
                totals.getReceivedBytes()
        );
        refreshNotification(state, message);
        ProcessStateListener listener = processStateListener;
        if (listener != null) listener.onTunnelStateChanged(state == TunnelState.CONNECTED);
    }

    private void refreshNotification(TunnelState state, String message) {
        if (notificationManager != null) {
            notificationManager.notify(
                    NOTIFICATION_ID,
                    buildNotification(state, message)
            );
        }
    }

    private Notification buildNotification(TunnelState state, String message) {
        Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                10,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent stopIntent = PendingIntent.getService(
                this,
                11,
                new Intent(this, TianxiaVpnService.class).setAction(ACTION_STOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = new Notification.Builder(this, NOTIFICATION_CHANNEL);
        builder.setSmallIcon(R.drawable.ic_stat_shield)
                .setContentTitle(notificationTitle(state))
                .setContentText(message == null || message.isEmpty() ? "本地代理服务" : message)
                .setContentIntent(contentIntent)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setOngoing(state == TunnelState.CONNECTED || state == TunnelState.CONNECTING)
                .setOnlyAlertOnce(true)
                .setShowWhen(false);
        if (
                state == TunnelState.PREPARING
                        || state == TunnelState.STARTING
                        || state == TunnelState.CONNECTING
                        || state == TunnelState.CONNECTED
        ) {
            builder.addAction(
                    new Notification.Action.Builder(
                            null,
                            "断开",
                            stopIntent
                    ).build()
            );
        }
        return builder.build();
    }

    private static String notificationTitle(TunnelState state) {
        switch (state) {
            case CONNECTED:
                return "天下无敌 · 代理已连接";
            case PAUSED_LIMIT:
                return "天下无敌 · 流量保护已暂停";
            case ERROR:
                return "天下无敌 · 代理连接失败";
            case WAITING_FOR_CORE:
                return "天下无敌 · 等待代理核心";
            case STOPPING:
                return "天下无敌 · 正在断开";
            default:
                return "天下无敌 · 正在准备代理";
        }
    }

    private void createNotificationChannel() {
        if (notificationManager == null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                NOTIFICATION_CHANNEL,
                "代理连接状态",
                NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("显示本地代理、流量保护和断开状态");
        channel.setShowBadge(false);
        notificationManager.createNotificationChannel(channel);
    }

    @Override
    public void onRevoke() {
        requestStop(TunnelState.REVOKED, "VPN_PERMISSION_REVOKED", "VPN 权限已被系统撤销");
        super.onRevoke();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return super.onBind(intent);
    }

    @Override
    public void onDestroy() {
        TunnelState stateBeforeDestroy = processState;
        stopRequested.set(true);
        stopRelayTrafficSampler();
        backend.stop();
        closeTunnelInterface();
        completeSession(TunnelState.IDLE, "");
        worker.shutdownNow();
        trafficLedger.close();
        if (stateBeforeDestroy == TunnelState.PREPARING
                || stateBeforeDestroy == TunnelState.STARTING
                || stateBeforeDestroy == TunnelState.CONNECTING
                || stateBeforeDestroy == TunnelState.CONNECTED
                || stateBeforeDestroy == TunnelState.STOPPING) {
            statusStore.transition(
                    TunnelState.ERROR,
                    activeProfileId,
                    "VPN 服务已停止，未保留连接",
                    "VPN_SERVICE_STOPPED",
                    currentTotals().getTransmittedBytes(),
                    currentTotals().getReceivedBytes()
            );
        }
        processState = TunnelState.IDLE;
        ProcessStateListener listener = processStateListener;
        if (listener != null) listener.onTunnelStateChanged(false);
        super.onDestroy();
    }
}
