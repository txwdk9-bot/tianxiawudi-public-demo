package cc.txwd.tianxiawudi.nativecore.vpn;

import android.content.Context;
import android.content.Intent;
import android.net.VpnService;

/**
 * UI-facing entry point. The caller must launch the result of {@link #permissionIntent(Context)}
 * and only call {@link #startPrepared(Context)} after consent succeeds.
 */
public final class VpnController {
    private VpnController() {
    }

    public static Intent permissionIntent(Context context) {
        return VpnService.prepare(context);
    }

    public static boolean startPrepared(Context context) {
        if (VpnService.prepare(context) != null) {
            return false;
        }
        Intent intent = new Intent(context, TianxiaVpnService.class)
                .setAction(TianxiaVpnService.ACTION_START);
        context.startForegroundService(intent);
        return true;
    }

    public static void stop(Context context) {
        Intent intent = new Intent(context, TianxiaVpnService.class)
                .setAction(TianxiaVpnService.ACTION_STOP);
        context.startService(intent);
    }
}
