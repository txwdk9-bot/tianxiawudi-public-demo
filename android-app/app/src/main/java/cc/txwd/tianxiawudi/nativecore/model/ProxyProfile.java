package cc.txwd.tianxiawudi.nativecore.model;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.regex.Pattern;

/**
 * A locally stored proxy endpoint.
 *
 * <p>This model deliberately separates the upstream proxy endpoint from the Android VPN
 * interface. A SOCKS/HTTP endpoint is not itself a packet tunnel; a compatible, reviewed
 * tunnel backend still has to translate packets from the TUN interface.</p>
 */
public final class ProxyProfile {
    private static final Pattern SAFE_ID = Pattern.compile("[A-Za-z0-9._-]{1,80}");

    public enum Protocol {
        SOCKS5,
        HTTP_CONNECT,
        SHADOWSOCKS,
        VMESS,
        VLESS,
        TROJAN
    }

    public enum AppRoutingMode {
        /**
         * Only explicitly selected packages use the tunnel. An empty list is rejected rather
         * than silently becoming an all-app VPN.
         */
        ALLOW_LIST,

        /**
         * Every application uses the tunnel. This must be selected explicitly.
         */
        ALL_APPS
    }

    private final String id;
    private final String displayName;
    private final String provider;
    private final Protocol protocol;
    private final String host;
    private final int port;
    private final String username;
    private final String password;
    /** Protocol-specific secret connection data, encrypted with the profile. */
    private final String connectionConfig;
    private final String countryCode;
    private final AppRoutingMode appRoutingMode;
    private final List<String> allowedPackages;
    private final long sessionByteLimit;
    private final long dailyByteLimit;
    private final long planByteLimit;

    public ProxyProfile(
            String id,
            String displayName,
            String provider,
            Protocol protocol,
            String host,
            int port,
            String username,
            String password,
            String countryCode,
            AppRoutingMode appRoutingMode,
            List<String> allowedPackages,
            long sessionByteLimit,
            long dailyByteLimit,
            long planByteLimit
    ) {
        this(
                id,
                displayName,
                provider,
                protocol,
                host,
                port,
                username,
                password,
                "",
                countryCode,
                appRoutingMode,
                allowedPackages,
                sessionByteLimit,
                dailyByteLimit,
                planByteLimit
        );
    }

    public ProxyProfile(
            String id,
            String displayName,
            String provider,
            Protocol protocol,
            String host,
            int port,
            String username,
            String password,
            String connectionConfig,
            String countryCode,
            AppRoutingMode appRoutingMode,
            List<String> allowedPackages,
            long sessionByteLimit,
            long dailyByteLimit,
            long planByteLimit
    ) {
        this.id = requireSafeId(id);
        this.displayName = requireText(displayName, "displayName");
        this.provider = nullToEmpty(provider).trim();
        this.protocol = Objects.requireNonNull(protocol, "protocol");
        this.host = requireHost(host);
        if (port < 1 || port > 65_535) {
            throw new IllegalArgumentException("port must be between 1 and 65535");
        }
        this.port = port;
        this.username = nullToEmpty(username);
        this.password = nullToEmpty(password);
        this.connectionConfig = nullToEmpty(connectionConfig);
        this.countryCode = normalizeCountryCode(countryCode);
        this.appRoutingMode = Objects.requireNonNull(appRoutingMode, "appRoutingMode");
        this.allowedPackages = immutablePackages(allowedPackages);
        requireNonNegative(sessionByteLimit, "sessionByteLimit");
        requireNonNegative(dailyByteLimit, "dailyByteLimit");
        requireNonNegative(planByteLimit, "planByteLimit");
        this.sessionByteLimit = sessionByteLimit;
        this.dailyByteLimit = dailyByteLimit;
        this.planByteLimit = planByteLimit;
    }

    public String getId() {
        return id;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getProvider() {
        return provider;
    }

    public Protocol getProtocol() {
        return protocol;
    }

    public String getHost() {
        return host;
    }

    public int getPort() {
        return port;
    }

    public String getUsername() {
        return username;
    }

    public String getPassword() {
        return password;
    }

    public String getConnectionConfig() {
        return connectionConfig;
    }

    public String getCountryCode() {
        return countryCode;
    }

    public AppRoutingMode getAppRoutingMode() {
        return appRoutingMode;
    }

    public List<String> getAllowedPackages() {
        return allowedPackages;
    }

    public long getSessionByteLimit() {
        return sessionByteLimit;
    }

    public long getDailyByteLimit() {
        return dailyByteLimit;
    }

    public long getPlanByteLimit() {
        return planByteLimit;
    }

    public JSONObject toJson() throws JSONException {
        JSONArray packages = new JSONArray();
        for (String packageName : allowedPackages) {
            packages.put(packageName);
        }

        return new JSONObject()
                .put("schema", 1)
                .put("id", id)
                .put("displayName", displayName)
                .put("provider", provider)
                .put("protocol", protocol.name())
                .put("host", host)
                .put("port", port)
                .put("username", username)
                .put("password", password)
                .put("connectionConfig", connectionConfig)
                .put("countryCode", countryCode)
                .put("appRoutingMode", appRoutingMode.name())
                .put("allowedPackages", packages)
                .put("sessionByteLimit", sessionByteLimit)
                .put("dailyByteLimit", dailyByteLimit)
                .put("planByteLimit", planByteLimit);
    }

    public static ProxyProfile fromJson(JSONObject json) throws JSONException {
        JSONArray packagesJson = json.optJSONArray("allowedPackages");
        List<String> packages = new ArrayList<>();
        if (packagesJson != null) {
            for (int index = 0; index < packagesJson.length(); index += 1) {
                String packageName = packagesJson.optString(index, "").trim();
                if (!packageName.isEmpty()) {
                    packages.add(packageName);
                }
            }
        }

        return new ProxyProfile(
                json.getString("id"),
                json.getString("displayName"),
                json.optString("provider", ""),
                Protocol.valueOf(json.getString("protocol")),
                json.getString("host"),
                json.getInt("port"),
                json.optString("username", ""),
                json.optString("password", ""),
                json.optString("connectionConfig", ""),
                json.optString("countryCode", ""),
                AppRoutingMode.valueOf(
                        json.optString("appRoutingMode", AppRoutingMode.ALLOW_LIST.name())
                ),
                packages,
                json.optLong("sessionByteLimit", 0),
                json.optLong("dailyByteLimit", 0),
                json.optLong("planByteLimit", 0)
        );
    }

    private static String requireSafeId(String value) {
        String normalized = requireText(value, "id");
        if (!SAFE_ID.matcher(normalized).matches()) {
            throw new IllegalArgumentException("id contains unsupported characters");
        }
        return normalized;
    }

    private static String requireHost(String value) {
        String normalized = requireText(value, "host");
        if (normalized.contains("/") || normalized.contains(" ") || normalized.contains("\t")) {
            throw new IllegalArgumentException("host must not contain a path or whitespace");
        }
        return normalized;
    }

    private static String requireText(String value, String name) {
        String normalized = nullToEmpty(value).trim();
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException(name + " is required");
        }
        return normalized;
    }

    private static String normalizeCountryCode(String value) {
        String normalized = nullToEmpty(value).trim().toUpperCase(Locale.US);
        if (!normalized.isEmpty() && !normalized.matches("[A-Z]{2}")) {
            throw new IllegalArgumentException("countryCode must be empty or ISO alpha-2");
        }
        return normalized;
    }

    private static List<String> immutablePackages(List<String> values) {
        List<String> normalized = new ArrayList<>();
        if (values != null) {
            for (String value : values) {
                String packageName = nullToEmpty(value).trim();
                if (!packageName.isEmpty() && !normalized.contains(packageName)) {
                    normalized.add(packageName);
                }
            }
        }
        return Collections.unmodifiableList(normalized);
    }

    private static void requireNonNegative(long value, String name) {
        if (value < 0) {
            throw new IllegalArgumentException(name + " must not be negative");
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }
}
