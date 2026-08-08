package cc.txwd.tianxiawudi.nativecore.vpn;

public final class TunnelConfigurationException extends Exception {
    private final String code;

    public TunnelConfigurationException(String code, String message) {
        super(message);
        this.code = code;
    }

    public TunnelConfigurationException(String code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
