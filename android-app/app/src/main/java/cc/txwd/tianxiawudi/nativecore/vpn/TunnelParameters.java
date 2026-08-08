package cc.txwd.tianxiawudi.nativecore.vpn;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Network parameters negotiated by a future tunnel backend before the TUN interface is created.
 */
public final class TunnelParameters {
    public static final class IpPrefix {
        private final String address;
        private final int prefixLength;

        public IpPrefix(String address, int prefixLength) {
            if (address == null || address.trim().isEmpty()) {
                throw new IllegalArgumentException("IP address is required");
            }
            this.address = address.trim();
            this.prefixLength = prefixLength;
        }

        public String getAddress() {
            return address;
        }

        public int getPrefixLength() {
            return prefixLength;
        }
    }

    private final String sessionName;
    private final int mtu;
    private final List<IpPrefix> addresses;
    private final List<IpPrefix> routes;
    private final List<String> dnsServers;

    public TunnelParameters(
            String sessionName,
            int mtu,
            List<IpPrefix> addresses,
            List<IpPrefix> routes,
            List<String> dnsServers
    ) {
        this.sessionName = requireText(sessionName, "sessionName");
        if (mtu < 1_280 || mtu > 32_767) {
            throw new IllegalArgumentException("MTU is outside the safe supported range");
        }
        this.mtu = mtu;
        this.addresses = immutablePrefixes(addresses, "addresses");
        this.routes = immutablePrefixes(routes, "routes");
        this.dnsServers = immutableStrings(dnsServers);
        if (this.addresses.isEmpty() || this.routes.isEmpty()) {
            throw new IllegalArgumentException("At least one address and route are required");
        }
    }

    public String getSessionName() {
        return sessionName;
    }

    public int getMtu() {
        return mtu;
    }

    public List<IpPrefix> getAddresses() {
        return addresses;
    }

    public List<IpPrefix> getRoutes() {
        return routes;
    }

    public List<String> getDnsServers() {
        return dnsServers;
    }

    private static List<IpPrefix> immutablePrefixes(
            List<IpPrefix> values,
            String name
    ) {
        if (values == null) {
            throw new IllegalArgumentException(name + " are required");
        }
        return Collections.unmodifiableList(new ArrayList<>(values));
    }

    private static List<String> immutableStrings(List<String> values) {
        List<String> result = new ArrayList<>();
        if (values != null) {
            for (String value : values) {
                String normalized = requireText(value, "DNS server");
                if (!result.contains(normalized)) {
                    result.add(normalized);
                }
            }
        }
        return Collections.unmodifiableList(result);
    }

    private static String requireText(String value, String name) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException(name + " is required");
        }
        return normalized;
    }
}
