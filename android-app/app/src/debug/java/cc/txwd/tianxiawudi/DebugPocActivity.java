package cc.txwd.tianxiawudi;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

import cc.txwd.tianxiawudi.nativecore.crypto.SecureConfigException;
import cc.txwd.tianxiawudi.nativecore.crypto.SecureConfigStore;
import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;
import cc.txwd.tianxiawudi.nativecore.vpn.VpnController;

/** ADB-only entry point for the explicitly gated Debug native-tunnel POC. */
public final class DebugPocActivity extends Activity {
    private static final int VPN_PERMISSION_REQUEST = 41_017;
    private static final String EXTRA_PROTOCOL = "protocol";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (!BuildConfig.NATIVE_TUNNEL_POC) {
            finish();
            return;
        }
        try {
            SecureConfigStore store = new SecureConfigStore(this);
            boolean protocolRequested = hasRequestedProtocol();
            ProxyProfile.Protocol requestedProtocol = requestedProtocol();
            if (protocolRequested && requestedProtocol == null) {
                Log.i("TianxiaDebugPoc", "active protocol=invalid");
                finish();
                return;
            }
            ProxyProfile profile = requestedProtocol == null ? store.loadActiveProfile() : null;
            for (String profileId : store.listProfileIds()) {
                ProxyProfile candidate = store.loadProfile(profileId);
                if (candidate == null) {
                    continue;
                }
                boolean selected = requestedProtocol == null
                        ? candidate.getProtocol() == ProxyProfile.Protocol.VLESS
                        : candidate.getProtocol() == requestedProtocol;
                if (selected) {
                    store.setActiveProfileId(candidate.getId());
                    profile = candidate;
                    break;
                }
            }
            Log.i(
                    "TianxiaDebugPoc",
                    "active protocol=" + (profile == null ? "none" : profile.getProtocol().name())
            );
            if (profile == null) {
                finish();
                return;
            }
        } catch (SecureConfigException error) {
            Log.i("TianxiaDebugPoc", "active protocol=unreadable");
            finish();
            return;
        }
        Intent permission = VpnController.permissionIntent(this);
        if (permission != null) {
            startActivityForResult(permission, VPN_PERMISSION_REQUEST);
            return;
        }
        VpnController.startPrepared(this);
        finish();
    }

    private ProxyProfile.Protocol requestedProtocol() {
        String value = getIntent().getStringExtra(EXTRA_PROTOCOL);
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        try {
            return ProxyProfile.Protocol.valueOf(value.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private boolean hasRequestedProtocol() {
        String value = getIntent().getStringExtra(EXTRA_PROTOCOL);
        return value != null && !value.trim().isEmpty();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == VPN_PERMISSION_REQUEST) {
            if (resultCode == RESULT_OK) VpnController.startPrepared(this);
            finish();
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }
}
