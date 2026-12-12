package com.jochercard.server;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * Embedded HTTP server: serves the Blockly frontend (bundled in the jar under /web)
 * and a small REST API for VS Code-style file handling.
 */
public final class ApiServer {

    private final FileService files = new FileService();
    private HttpServer server;

    public void start(int port) throws IOException {
        server = HttpServer.create(new InetSocketAddress("0.0.0.0", port), 0);
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.createContext("/", this::dispatch);
        server.start();
    }

    public int port() {
        return server.getAddress().getPort();
    }

    /** Opens a workspace folder programmatically (used by the --workspace CLI arg). */
    public void openWorkspace(String dir) throws IOException {
        files.openWorkspace(dir);
    }

    // ---------- Routing ----------

    private void dispatch(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        try {
            if (path.startsWith("/api/")) {
                routeApi(ex, path);
            } else {
                serveStatic(ex, path);
            }
        } catch (JsonParseException e) {
            sendJson(ex, 400, Map.of("ok", false, "error", "请求体不是合法 JSON"));
        } catch (FileService.TooLargeException e) {
            sendJson(ex, 413, Map.of("ok", false, "error", e.getMessage()));
        } catch (FileService.BinaryFileException e) {
            sendJson(ex, 415, Map.of("ok", false, "error", e.getMessage()));
        } catch (java.nio.file.NoSuchFileException e) {
            String name = e.getMessage() == null ? "" : e.getMessage();
            sendJson(ex, 404, Map.of("ok", false, "error", "文件不存在: " + name));
        } catch (Exception e) {
            String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            sendJson(ex, 500, Map.of("ok", false, "error", msg));
        } finally {
            ex.close();
        }
    }

    private void routeApi(HttpExchange ex, String path) throws IOException {
        String method = ex.getRequestMethod();
        Map<String, String> q = query(ex);

        if ("/api/state".equals(path) && method.equals("GET")) {
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("ok", true);
            resp.put("workspace", files.workspace() == null ? null : files.workspace().toString());
            resp.put("lastWorkspace", files.lastWorkspace());
            sendJson(ex, 200, resp);
            return;
        }
        if ("/api/workspace/open".equals(path) && method.equals("POST")) {
            Map<String, Object> body = readJsonBody(ex);
            java.nio.file.Path ws = files.openWorkspace(Json.str(body, "path"));
            sendJson(ex, 200, Map.of("ok", true, "workspace", ws.toString()));
            return;
        }
        if ("/api/browse".equals(path) && method.equals("GET")) {
            FileService.MapResult r = files.browse(q.get("path"));
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("ok", true);
            resp.put("path", r.path());
            resp.put("parent", r.parent());
            resp.put("dirs", r.dirs());
            sendJson(ex, 200, resp);
            return;
        }
        if ("/api/tree".equals(path) && method.equals("GET")) {
            sendJson(ex, 200, Map.of("ok", true, "tree", files.tree()));
            return;
        }
        if ("/api/file".equals(path) && method.equals("GET")) {
            String content = files.readFile(q.get("path"));
            byte[] body = content.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
            ex.sendResponseHeaders(200, body.length == 0 ? -1 : body.length);
            try (OutputStream os = ex.getResponseBody()) {
                os.write(body);
            }
            return;
        }
        if ("/api/file".equals(path) && method.equals("POST")) {
            Map<String, Object> body = readJsonBody(ex);
            files.writeFile(Json.str(body, "path"), Json.str(body, "content"));
            sendJson(ex, 200, Map.of("ok", true));
            return;
        }
        if ("/api/file/rename".equals(path) && method.equals("POST")) {
            Map<String, Object> body = readJsonBody(ex);
            files.rename(Json.str(body, "from"), Json.str(body, "to"));
            sendJson(ex, 200, Map.of("ok", true));
            return;
        }
        if ("/api/file/delete".equals(path) && method.equals("POST")) {
            Map<String, Object> body = readJsonBody(ex);
            files.delete(Json.str(body, "path"));
            sendJson(ex, 200, Map.of("ok", true));
            return;
        }
        if ("/api/export".equals(path) && method.equals("POST")) {
            Map<String, Object> body = readJsonBody(ex);
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> fileList = (List<Map<String, Object>>) body.get("files");
            List<String> written = files.exportFiles(Json.str(body, "dir"), fileList);
            sendJson(ex, 200, Map.of("ok", true, "written", written));
            return;
        }

        sendJson(ex, 404, Map.of("ok", false, "error", "未知接口: " + method + " " + path));
    }

    // ---------- Static files (from jar resources /web) ----------

    private void serveStatic(HttpExchange ex, String path) throws IOException {
        if (path.equals("/")) path = "/index.html";
        String resPath = "/web" + path;
        String contentType = contentType(path);
        InputStream in = getClass().getResourceAsStream(resPath);
        if (in == null) {
            // SPA fallback for unknown non-asset paths
            if (!path.contains(".")) in = getClass().getResourceAsStream("/web/index.html");
            if (in == null) {
                sendJson(ex, 404, Map.of("ok", false, "error", "Not found: " + path));
                return;
            }
        }
        byte[] body = in.readAllBytes();
        in.close();
        ex.getResponseHeaders().set("Content-Type", contentType);
        ex.sendResponseHeaders(200, body.length == 0 ? -1 : body.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(body);
        }
    }

    private String contentType(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    // ---------- IO helpers ----------

    private static class JsonParseException extends RuntimeException {}

    private Map<String, Object> readJsonBody(HttpExchange ex) throws IOException {
        byte[] raw = ex.getRequestBody().readAllBytes();
        String text = new String(raw, StandardCharsets.UTF_8);
        try {
            return Json.parseObject(text);
        } catch (RuntimeException e) {
            throw new JsonParseException();
        }
    }

    private Map<String, String> query(HttpExchange ex) {
        Map<String, String> m = new HashMap<>();
        String q = ex.getRequestURI().getRawQuery();
        if (q == null || q.isBlank()) return m;
        for (String pair : q.split("&")) {
            int i = pair.indexOf('=');
            if (i < 0) {
                m.put(URLDecoder.decode(pair, StandardCharsets.UTF_8), "");
            } else {
                m.put(URLDecoder.decode(pair.substring(0, i), StandardCharsets.UTF_8),
                      URLDecoder.decode(pair.substring(i + 1), StandardCharsets.UTF_8));
            }
        }
        return m;
    }

    private void sendJson(HttpExchange ex, int status, Object body) throws IOException {
        byte[] raw = Json.write(body).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.sendResponseHeaders(status, raw.length == 0 ? -1 : raw.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(raw);
        }
    }
}
