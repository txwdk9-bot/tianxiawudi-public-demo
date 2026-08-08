package cc.txwd.tianxiawudi.nativecore.vpn;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.InetAddresses;
import android.os.Build;
import android.system.OsConstants;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Locale;

import libXray.ProcessFinder;

/**
 * Supplies UID ownership to Xray on Android 11+. It is not used as a byte counter.
 */
final class AndroidProcessFinder implements ProcessFinder {
    interface FlowObserver {
        void onConnection(
                String applicationLabel,
                String protocol,
                String destinationAddress,
                int destinationPort
        );
    }

    private final ConnectivityManager connectivityManager;
    private final PackageManager packageManager;
    private final FlowObserver flowObserver;

    AndroidProcessFinder(Context context, FlowObserver flowObserver) {
        this.connectivityManager = context.getSystemService(ConnectivityManager.class);
        this.packageManager = context.getPackageManager();
        this.flowObserver = flowObserver;
    }

    @Override
    public long findProcessByConnection(
            String network,
            String srcIP,
            long srcPort,
            String destIP,
            long destPort
    ) {
        if (
                Build.VERSION.SDK_INT < Build.VERSION_CODES.R
                        || connectivityManager == null
                        || !validPort(srcPort)
                        || !validPort(destPort)
        ) {
            return -1;
        }
        int protocol = protocolNumber(network);
        if (protocol < 0) {
            return -1;
        }
        try {
            InetAddress source = InetAddresses.parseNumericAddress(srcIP);
            InetAddress destination = InetAddresses.parseNumericAddress(destIP);
            int uid = connectivityManager.getConnectionOwnerUid(
                    protocol,
                    new InetSocketAddress(source, (int) srcPort),
                    new InetSocketAddress(destination, (int) destPort)
            );
            if (uid < 0) {
                return -1;
            }
            publishFlow(uid, network, destIP, (int) destPort);
            return uid;
        } catch (RuntimeException error) {
            return -1;
        }
    }

    private void publishFlow(
            int uid,
            String network,
            String destinationAddress,
            int destinationPort
    ) {
        if (flowObserver == null) return;
        try {
            flowObserver.onConnection(
                    applicationLabelForUid(uid),
                    network == null ? "IP" : network,
                    destinationAddress == null ? "" : destinationAddress,
                    destinationPort
            );
        } catch (RuntimeException ignored) {
            // Flow diagnostics may never interrupt packet forwarding.
        }
    }

    private String applicationLabelForUid(int uid) {
        if (packageManager == null) {
            return "UID " + uid;
        }
        String[] packages = packageManager.getPackagesForUid(uid);
        if (packages == null || packages.length == 0) {
            return "UID " + uid;
        }
        String packageName = packages[0];
        try {
            ApplicationInfo info = packageManager.getApplicationInfo(packageName, 0);
            CharSequence label = packageManager.getApplicationLabel(info);
            String resolved = label == null ? "" : label.toString().trim();
            return resolved.isEmpty() ? packageName : resolved;
        } catch (PackageManager.NameNotFoundException ignored) {
            return packageName;
        }
    }

    private static boolean validPort(long port) {
        return port > 0 && port <= 65_535;
    }

    private static int protocolNumber(String network) {
        String normalized = network == null
                ? ""
                : network.toLowerCase(Locale.US);
        if (normalized.startsWith("tcp")) {
            return OsConstants.IPPROTO_TCP;
        }
        if (normalized.startsWith("udp")) {
            return OsConstants.IPPROTO_UDP;
        }
        return -1;
    }
}
