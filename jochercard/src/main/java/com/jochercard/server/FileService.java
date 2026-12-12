package com.jochercard.server;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Properties;

/**
 * Workspace + file operations. All workspace-relative paths are checked to stay
 * inside the workspace root (no traversal outside it).
 */
public final class FileService {

    private static final int MAX_TREE_DEPTH = 12;
    /** 文本文件打开上限: 超过则拒绝(预览/编辑保护)。 */
    private static final long MAX_TEXT_BYTES = 2L * 1024 * 1024;
    /** 写入上限: 防止异常内容写爆磁盘。 */
    private static final long MAX_WRITE_BYTES = 8L * 1024 * 1024;
    /** 二进制嗅探字节数。 */
    private static final int BINARY_SNIFF = 8192;

    /** 文件超过文本上限。 */
    public static final class TooLargeException extends IOException {
        public TooLargeException(String msg) { super(msg); }
    }

    /** 内容疑似二进制, 不能按文本打开。 */
    public static final class BinaryFileException extends IOException {
        public BinaryFileException(String msg) { super(msg); }
    }

    private volatile Path workspace; // null until a folder is opened
    private final Path configFile;

    public FileService() {
        this.configFile = Paths.get(System.getProperty("user.home"), ".jochercard", "config.properties");
    }

    // ---------- Workspace ----------

    public Path workspace() {
        return workspace;
    }

    /** Opens a folder as the workspace. Returns the resolved absolute path. */
    public synchronized Path openWorkspace(String dir) throws IOException {
        if (dir == null || dir.isBlank()) throw new IOException("路径不能为空");
        Path p = Paths.get(dir.trim()).toAbsolutePath().normalize();
        if (!Files.exists(p)) throw new IOException("目录不存在: " + p);
        if (!Files.isDirectory(p)) throw new IOException("不是目录: " + p);
        this.workspace = p;
        saveLastWorkspace(p.toString());
        return p;
    }

    private void saveLastWorkspace(String dir) {
        try {
            Files.createDirectories(configFile.getParent());
            Properties props = new Properties();
            props.setProperty("workspace", dir);
            try (var out = Files.newOutputStream(configFile)) {
                props.store(out, "JocherCard last workspace");
            }
        } catch (IOException ignore) {
            // non-fatal
        }
    }

    /** Restores last opened workspace if it still exists. */
    public String lastWorkspace() {
        try {
            if (!Files.exists(configFile)) return null;
            Properties props = new Properties();
            try (var in = Files.newInputStream(configFile)) {
                props.load(in);
            }
            String dir = props.getProperty("workspace");
            if (dir != null && Files.isDirectory(Paths.get(dir))) return dir;
        } catch (IOException ignore) {
            // non-fatal
        }
        return null;
    }

    // ---------- Browsing (for the open-folder dialog) ----------

    /** Lists subdirectories of an absolute path for the folder picker. */
    public MapResult browse(String dir) throws IOException {
        Path p;
        if (dir == null || dir.isBlank()) {
            p = Paths.get(System.getProperty("user.home")).toAbsolutePath();
        } else {
            p = Paths.get(dir).toAbsolutePath().normalize();
        }
        if (!Files.isDirectory(p)) throw new IOException("不是目录: " + p);
        List<String> dirs = new ArrayList<>();
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(p)) {
            for (Path child : ds) {
                String name = child.getFileName() == null ? "" : child.getFileName().toString();
                if (name.startsWith(".")) continue;
                if (Files.isDirectory(child)) dirs.add(name);
            }
        }
        dirs.sort(Comparator.naturalOrder());
        Path parent = p.getParent();
        return new MapResult(p.toString(), parent == null ? null : parent.toString(), dirs);
    }

    public record MapResult(String path, String parent, List<String> dirs) {}

    // ---------- Tree ----------

    public Map<String, Object> tree() throws IOException {
        Path root = requireWorkspace();
        return treeNode(root, "", 0);
    }

    private Map<String, Object> treeNode(Path abs, String rel, int depth) throws IOException {
        Map<String, Object> node = new java.util.LinkedHashMap<>();
        String name = rel.isEmpty() ? abs.getFileName().toString()
                : abs.getFileName().toString();
        node.put("name", name);
        node.put("path", rel);
        node.put("type", Files.isDirectory(abs) ? "dir" : "file");
        if (Files.isDirectory(abs) && depth < MAX_TREE_DEPTH) {
            List<Map<String, Object>> children = new ArrayList<>();
            try (DirectoryStream<Path> ds = Files.newDirectoryStream(abs)) {
                for (Path child : ds) {
                    String cn = child.getFileName().toString();
                    if (cn.startsWith(".")) continue;
                    if (cn.equals("node_modules") || cn.equals("target")) continue;
                    String cr = rel.isEmpty() ? cn : rel + "/" + cn;
                    children.add(treeNode(child, cr, depth + 1));
                }
            }
            children.sort(Comparator
                    .comparing((Map<String, Object> m) -> (String) m.get("type")).reversed() // dirs first
                    .thenComparing(m -> ((String) m.get("name")).toLowerCase()));
            node.put("children", children);
        }
        return node;
    }

    // ---------- File read/write ----------

    public String readFile(String rel) throws IOException {
        Path p = resolveInWorkspace(rel);
        if (!Files.exists(p)) throw new java.nio.file.NoSuchFileException(rel);
        if (!Files.isRegularFile(p)) throw new IOException("不是普通文件: " + rel);
        long size = Files.size(p);
        if (size > MAX_TEXT_BYTES) {
            throw new TooLargeException("文件过大(" + Math.round(size / 1024.0) + " KB)，超过 2 MB 上限: " + rel);
        }
        if (looksBinary(p)) {
            throw new BinaryFileException("二进制文件无法以文本打开: " + rel);
        }
        return Files.readString(p, StandardCharsets.UTF_8);
    }

    /** 读前 8KB 检测 NUL 字节, 判断是否二进制文件。 */
    private boolean looksBinary(Path p) throws IOException {
        byte[] buf = new byte[BINARY_SNIFF];
        try (var in = Files.newInputStream(p)) {
            int n = in.readNBytes(buf, 0, BINARY_SNIFF);
            for (int i = 0; i < n; i++) {
                if (buf[i] == 0) return true;
            }
        }
        return false;
    }

    public Path writeFile(String rel, String content) throws IOException {
        if (rel == null || rel.isBlank()) throw new IOException("路径不能为空");
        String text = content == null ? "" : content;
        long size = text.getBytes(StandardCharsets.UTF_8).length;
        if (size > MAX_WRITE_BYTES) {
            throw new TooLargeException("内容过大(" + Math.round(size / 1024.0) + " KB)，超过 8 MB 上限: " + rel);
        }
        Path p = resolveInWorkspace(rel);
        Files.createDirectories(p.getParent());
        Files.writeString(p, text, StandardCharsets.UTF_8);
        return p;
    }

    public Path rename(String fromRel, String toRel) throws IOException {
        Path from = resolveInWorkspace(fromRel);
        Path to = resolveInWorkspace(toRel);
        if (!Files.exists(from)) throw new IOException("源不存在: " + fromRel);
        if (Files.exists(to)) throw new IOException("目标已存在: " + toRel);
        Files.createDirectories(to.getParent());
        return Files.move(from, to);
    }

    public void delete(String rel) throws IOException {
        Path p = resolveInWorkspace(rel);
        if (!Files.exists(p)) return;
        if (Files.isDirectory(p)) {
            try (var walk = Files.walk(p)) {
                walk.sorted(Comparator.reverseOrder()).forEach(f -> {
                    try { Files.delete(f); } catch (IOException e) { throw new RuntimeException(e); }
                });
            }
        } else {
            Files.delete(p);
        }
    }

    /** Writes generated source files under workspace/relDir/. Returns written relative paths. */
    public List<String> exportFiles(String relDir, List<Map<String, Object>> files) throws IOException {
        Path root = requireWorkspace();
        Path base = relDir == null || relDir.isBlank() ? root : resolveInWorkspace(relDir);
        List<String> written = new ArrayList<>();
        for (Map<String, Object> f : files) {
            String rel = (String) f.get("path");
            String content = (String) f.get("content");
            Path p = base.resolve(rel).normalize();
            if (!p.startsWith(root)) throw new IOException("导出路径越界: " + rel);
            Files.createDirectories(p.getParent());
            Files.writeString(p, content == null ? "" : content, StandardCharsets.UTF_8);
            written.add(root.relativize(p).toString());
        }
        return written;
    }

    // ---------- Helpers ----------

    private Path requireWorkspace() throws IOException {
        Path ws = workspace;
        if (ws == null) throw new IOException("尚未打开工作区");
        return ws;
    }

    private Path resolveInWorkspace(String rel) throws IOException {
        Path root = requireWorkspace();
        if (rel == null || rel.isBlank()) throw new IOException("路径不能为空");
        Path p = root.resolve(rel).normalize();
        if (!p.startsWith(root)) throw new IOException("路径越界: " + rel);
        return p;
    }
}
