package com.blockforge;

import com.blockforge.server.ApiServer;

import java.awt.Desktop;
import java.net.URI;

/**
 * BlockForge — 积木代码工坊 entry point.
 *
 * Usage: java -jar blockforge.jar [--port 18080] [--workspace /some/dir]
 */
public final class Main {

    public static void main(String[] args) throws Exception {
        int port = 18321;
        String workspace = null;
        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--port" -> port = Integer.parseInt(args[++i]);
                case "--workspace" -> workspace = args[++i];
                default -> { }
            }
        }

        ApiServer server = new ApiServer();
        server.start(port);

        String url = "http://localhost:" + server.port() + "/";
        System.out.println("==================================================");
        System.out.println("  BlockForge 积木代码工坊");
        System.out.println("  " + url);
        System.out.println("  Ctrl+C 退出");
        System.out.println("==================================================");

        if (workspace != null) {
            try {
                server.openWorkspace(workspace);
            } catch (Exception e) {
                System.err.println("警告: 无法打开 --workspace: " + e.getMessage());
            }
        }

        openBrowserQuietly(url);

        // Keep the JVM alive (HttpServer threads are non-daemon, but be explicit).
        Thread.currentThread().join();
    }

    private static void openBrowserQuietly(String url) {
        try {
            if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                Desktop.getDesktop().browse(URI.create(url));
                return;
            }
        } catch (Throwable ignore) {
            // fall through to xdg-open
        }
        try {
            new ProcessBuilder("xdg-open", url).start();
        } catch (Throwable ignore) {
            // headless environment — user opens the URL manually
        }
    }
}
