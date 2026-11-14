package com.blockforge.server;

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

    private volatile Path workspace; // null until a folder is opened
    private final Path configFile;

    public FileService() {
        this.configFile = Paths.get(System.getProperty("user.home"), ".blockforge", "config.properties");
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
                props.store(out, "BlockForge last workspace");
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
        if (!Files.exists(p)) throw new IOException("文件不存在: " + rel);
        return Files.readString(p, StandardCharsets.UTF_8);
    }

    public Path writeFile(String rel, String content) throws IOException {
        if (rel == null || rel.isBlank()) throw new IOException("路径不能为空");
        Path p = resolveInWorkspace(rel);
        Files.createDirectories(p.getParent());
        Files.writeString(p, content == null ? "" : content, StandardCharsets.UTF_8);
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
