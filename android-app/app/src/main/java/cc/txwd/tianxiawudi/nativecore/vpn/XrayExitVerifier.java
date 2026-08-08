package cc.txwd.tianxiawudi.nativecore.vpn;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/** Verifies a real HTTPS exit through Xray's loopback-only CONNECT inbound. */
final class XrayExitVerifier {
    private static final String EXIT_PROBE_HOST = "api.ipify.org";
    private static final int CONNECT_TIMEOUT_MILLIS = 8_000;
    private static final int READ_TIMEOUT_MILLIS = 8_000;
    private static final int MAX_RESPONSE_CHARS = 96;
    private static final Pattern IPV4 = Pattern.compile(
            "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)){3}"
    );
    private static final Pattern IPV6 = Pattern.compile("[0-9A-Fa-f:]{2,45}");

    private XrayExitVerifier() {
    }

    static String verify() throws TunnelConfigurationException {
        String stage = "LOCAL";
        try (Socket localProxy = new Socket()) {
            localProxy.connect(
                    new InetSocketAddress(LocalProxyEndpoint.HOST, LocalProxyEndpoint.HTTP_PORT),
                    CONNECT_TIMEOUT_MILLIS
            );
            localProxy.setSoTimeout(READ_TIMEOUT_MILLIS);
            localProxy.getOutputStream().write((
                    "CONNECT " + EXIT_PROBE_HOST + ":443 HTTP/1.1\r\n"
                            + "Host: " + EXIT_PROBE_HOST + ":443\r\n"
                            + "Proxy-Connection: Keep-Alive\r\n\r\n"
            ).getBytes(StandardCharsets.US_ASCII));
            localProxy.getOutputStream().flush();
            stage = "CONNECT";
            BufferedReader connectReader = asciiReader(localProxy.getInputStream());
            String connectStatus = connectReader.readLine();
            drainHeaders(connectReader);
            if (connectStatus == null || !connectStatus.matches("HTTP/1\\.[01] 200(?: .*)?")) {
                throw failure(
                        "XRAY_EXIT_CONNECT_REJECTED",
                        "Xray 未建立远程 HTTPS 出口",
                        null
                );
            }

            SSLSocketFactory sslFactory = (SSLSocketFactory) SSLSocketFactory.getDefault();
            stage = "TLS";
            try (SSLSocket tls = (SSLSocket) sslFactory.createSocket(
                    localProxy,
                    EXIT_PROBE_HOST,
                    443,
                    false
            )) {
                tls.setSoTimeout(READ_TIMEOUT_MILLIS);
                tls.startHandshake();
                stage = "HTTP";
                tls.getOutputStream().write((
                        "GET / HTTP/1.1\r\n"
                                + "Host: " + EXIT_PROBE_HOST + "\r\n"
                                + "Accept: text/plain\r\n"
                                + "Connection: close\r\n"
                                + "User-Agent: TianxiaNativeTunnelPoc/1\r\n\r\n"
                ).getBytes(StandardCharsets.US_ASCII));
                tls.getOutputStream().flush();
                BufferedReader responseReader = asciiReader(tls.getInputStream());
                String responseStatus = responseReader.readLine();
                if (responseStatus == null || !responseStatus.matches("HTTP/1\\.[01] 200(?: .*)?")) {
                    throw failure(
                            "XRAY_EXIT_PROBE_HTTP",
                            "出口验证服务未返回成功结果",
                            null
                    );
                }
                drainHeaders(responseReader);
                String address = readSmallBody(responseReader).trim();
                if (!isIpLiteral(address)) {
                    throw failure(
                            "XRAY_EXIT_PROBE_INVALID",
                            "出口验证未返回有效 IP",
                            null
                    );
                }
                return address;
            }
        } catch (TunnelConfigurationException error) {
            throw error;
        } catch (IOException | RuntimeException error) {
            throw failure(
                    "XRAY_EXIT_" + stage + "_"
                            + error.getClass().getSimpleName().toUpperCase(),
                    "无法确认流量已进入代理隧道",
                    error
            );
        }
    }

    static boolean isIpLiteral(String value) {
        if (value == null || value.isEmpty()) return false;
        return IPV4.matcher(value).matches()
                || (value.indexOf(':') >= 0 && IPV6.matcher(value).matches());
    }

    private static BufferedReader asciiReader(InputStream stream) {
        return new BufferedReader(new InputStreamReader(stream, StandardCharsets.US_ASCII));
    }

    private static void drainHeaders(BufferedReader reader) throws IOException {
        String line;
        int count = 0;
        while ((line = reader.readLine()) != null && !line.isEmpty()) {
            if (++count > 32) throw new IOException("too many response headers");
        }
        if (line == null) throw new IOException("incomplete response headers");
    }

    private static String readSmallBody(BufferedReader reader) throws IOException {
        StringBuilder value = new StringBuilder();
        int next;
        while ((next = reader.read()) != -1) {
            if (value.length() >= MAX_RESPONSE_CHARS) {
                throw new IOException("exit probe response is too large");
            }
            value.append((char) next);
        }
        return value.toString();
    }

    private static TunnelConfigurationException failure(
            String code,
            String safeMessage,
            Throwable cause
    ) {
        return cause == null
                ? new TunnelConfigurationException(code, safeMessage)
                : new TunnelConfigurationException(code, safeMessage, cause);
    }
}
