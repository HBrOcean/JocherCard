// ─────────────────────────────────────────────────────────────
// Cast：与 C# 原解释器 / scratch-vm cast.js 对齐的宽松类型转换
// ─────────────────────────────────────────────────────────────

export function toNumber(v: unknown): number {
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "string") {
        const t = v.trim();
        if (t === "") return 0;
        const n = Number(t);
        return Number.isNaN(n) ? 0 : n;
    }
    return 0;
}

export function toString(v: unknown): string {
    if (typeof v === "string") return v;
    if (typeof v === "number") return formatNumber(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    if (v === null || v === undefined) return "";
    return String(v);
}

/** 4 → "4"，0.5 → "0.5"，1/3 → "0.3333"（和 C# 侧 "0.####" 对齐） */
export function formatNumber(d: number): string {
    if (!Number.isFinite(d)) return d > 0 ? "∞" : d < 0 ? "-∞" : "NaN";
    if (Number.isInteger(d)) return String(d);
    const rounded = Math.round(d * 10000) / 10000;
    return String(rounded);
}

/** 真值判定：数字非 0、字符串非空、布尔取本身（与旧解释器 Truthy 一致） */
export function toBoolean(v: unknown): boolean {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return Math.abs(v) > 1e-9;
    if (typeof v === "string") return v.length > 0;
    return false;
}
