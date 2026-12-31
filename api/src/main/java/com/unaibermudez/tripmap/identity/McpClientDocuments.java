package com.unaibermudez.tripmap.identity;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.URI;
import java.time.Duration;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Predicate;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocketFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Descarga el documento de un cliente (ADR 0011): solo HTTPS, a una IP pública, sin seguir
 * redirecciones y con tope de tiempo y de tamaño.
 */
@Component
class McpClientDocuments {

    static final int MAX_BYTES = 5 * 1024;

    private final SSLSocketFactory tls;
    private final Predicate<InetAddress> allowed;
    private final Duration timeout;

    @Autowired
    McpClientDocuments() {
        this((SSLSocketFactory) SSLSocketFactory.getDefault(), McpClientDocuments::isPublic, Duration.ofSeconds(5));
    }

    McpClientDocuments(SSLSocketFactory tls, Predicate<InetAddress> allowed, Duration timeout) {
        this.tls = tls;
        this.allowed = allowed;
        this.timeout = timeout;
    }

    byte[] fetch(URI uri) throws IOException {
        if (!"https".equals(uri.getScheme())) {
            throw new IOException("El documento de un cliente tiene que ir por https");
        }
        GuardedSocket socket = new GuardedSocket();
        FutureTask<byte[]> download = new FutureTask<>(() -> download(uri, socket));
        Thread.ofVirtual().start(download);
        try {
            // El tope es del total: con solo el de cada lectura, un servidor que gotea lo alargaría sin fin.
            return download.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            throw new IOException("El documento del cliente tarda demasiado");
        } catch (ExecutionException e) {
            throw new IOException("No se ha podido descargar el documento del cliente", e.getCause());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Descarga interrumpida", e);
        } finally {
            socket.close();
        }
    }

    private byte[] download(URI uri, Socket socket) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) uri.toURL().openConnection(Proxy.NO_PROXY);
        connection.setSSLSocketFactory(new Tls(socket));
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout((int) timeout.toMillis());
        connection.setReadTimeout((int) timeout.toMillis());
        connection.setRequestProperty("Accept", "application/json");
        if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
            throw new IOException("Respuesta " + connection.getResponseCode());
        }
        try (InputStream in = connection.getInputStream()) {
            byte[] body = in.readNBytes(MAX_BYTES + 1);
            if (body.length > MAX_BYTES) {
                throw new IOException("Demasiado grande");
            }
            return body;
        }
    }

    /** Ni la propia máquina, ni la red privada, ni los metadatos de la nube (169.254.169.254 y fd00:ec2::254). */
    static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] bytes = address.getAddress();
        int a = bytes[0] & 0xff;
        int b = bytes[1] & 0xff;
        int c = bytes[2] & 0xff;
        if (address instanceof Inet4Address) {
            return a != 0 && a < 240
                    && !(a == 100 && b >= 64 && b < 128)
                    && !(a == 192 && b == 0 && (c == 0 || c == 2))
                    && !(a == 198 && (b == 18 || b == 19 || b == 51 && c == 100))
                    && !(a == 203 && b == 0 && c == 113);
        }
        // Solo las globales (2000::/3), sin las que llevan dentro una IPv4 (Teredo y 6to4) ni las de ejemplo.
        return (a & 0xe0) == 0x20 && !(a == 0x20 && b == 0x02)
                && !(a == 0x20 && b == 0x01 && (c == 0 || c == 0x0d && (bytes[3] & 0xff) == 0xb8));
    }

    /**
     * Mira la IP a la que se conecta de verdad. Resolver el nombre antes y comprobarlo aparte no
     * basta: el DNS puede contestar otra cosa la segunda vez.
     */
    private class GuardedSocket extends Socket {

        @Override
        public void connect(SocketAddress endpoint, int timeoutMillis) throws IOException {
            InetAddress address = ((InetSocketAddress) endpoint).getAddress();
            if (address == null || !allowed.test(address)) {
                throw new IOException("Dirección no permitida");
            }
            super.connect(endpoint, timeoutMillis);
        }
    }

    /** El TLS de siempre sobre ese socket. */
    private class Tls extends SSLSocketFactory {

        private final Socket socket;

        Tls(Socket socket) {
            this.socket = socket;
        }

        @Override
        public Socket createSocket() {
            return socket;
        }

        @Override
        public Socket createSocket(Socket plain, String host, int port, boolean autoClose) throws IOException {
            return tls.createSocket(plain, host, port, autoClose);
        }

        @Override
        public String[] getDefaultCipherSuites() {
            return tls.getDefaultCipherSuites();
        }

        @Override
        public String[] getSupportedCipherSuites() {
            return tls.getSupportedCipherSuites();
        }

        // Estos se conectan por su cuenta, sin pasar por la comprobación.
        @Override
        public Socket createSocket(String host, int port) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Socket createSocket(String host, int port, InetAddress localHost, int localPort) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Socket createSocket(InetAddress host, int port) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Socket createSocket(InetAddress address, int port, InetAddress localAddress, int localPort) {
            throw new UnsupportedOperationException();
        }
    }
}
