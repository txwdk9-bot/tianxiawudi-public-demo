package cc.txwd.tianxiawudi.nativecore.vpn;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.VpnService;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class VpnInterfaceConfigurator {
    public static final class Result {
        private final List<String> missingPackages;

        private Result(List<String> missingPackages) {
            this.missingPackages = Collections.unmodifiableList(missingPackages);
        }

        public List<String> getMissingPackages() {
            return missingPackages;
        }
    }

    private VpnInterfaceConfigurator() {
    }

    public static Result configure(
            Context context,
            VpnService.Builder builder,
            ProxyProfile profile,
            TunnelParameters parameters
    ) throws TunnelConfigurationException {
        builder.setSession(parameters.getSessionName());
        builder.setMtu(parameters.getMtu());

        for (TunnelParameters.IpPrefix address : parameters.getAddresses()) {
            builder.addAddress(address.getAddress(), address.getPrefixLength());
        }
        for (TunnelParameters.IpPrefix route : parameters.getRoutes()) {
            builder.addRoute(route.getAddress(), route.getPrefixLength());
        }
        for (String dnsServer : parameters.getDnsServers()) {
            builder.addDnsServer(dnsServer);
        }

        if (profile.getAppRoutingMode() == ProxyProfile.AppRoutingMode.ALL_APPS) {
            // Keep the VPN owner's process outside its own TUN. This guarantees that Xray's
            // outbound socket can reach the selected server without recursively re-entering the
            // tunnel even on vendor Android builds whose protect(fd) callback races connection
            // setup. MainActivity explicitly routes its WebView through Xray's loopback-only HTTP
            // inbound, so dashboard probes still observe the selected exit.
            try {
                builder.addDisallowedApplication(context.getPackageName());
            } catch (PackageManager.NameNotFoundException error) {
                throw new TunnelConfigurationException(
                        "VPN_OWNER_EXCLUSION_FAILED",
                        "无法隔离代理核心自身流量",
                        error
                );
            }
            return new Result(new ArrayList<>());
        }
        if (profile.getAllowedPackages().isEmpty()) {
            throw new TunnelConfigurationException(
                    "EMPTY_ALLOW_LIST",
                    "按应用代理没有选择任何应用；为避免误走全局流量，连接已拒绝"
            );
        }

        PackageManager packageManager = context.getPackageManager();
        List<String> missing = new ArrayList<>();
        int configured = 0;
        for (String packageName : profile.getAllowedPackages()) {
            try {
                packageManager.getApplicationInfo(packageName, 0);
                builder.addAllowedApplication(packageName);
                configured += 1;
            } catch (PackageManager.NameNotFoundException error) {
                missing.add(packageName);
            }
        }
        if (configured == 0) {
            throw new TunnelConfigurationException(
                    "NO_INSTALLED_ALLOWED_APPS",
                    "白名单中的应用均未安装；连接已拒绝"
            );
        }
        return new Result(missing);
    }
}
