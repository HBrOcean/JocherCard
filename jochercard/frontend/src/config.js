// JocherCard 前端全局常量 — 文件名后缀、上限、防抖等在此统一定义, 避免多处字面量不一致

/** 应用版本, 必须与 package.json 的 version 一致（由 test/config.test.mjs 守护）。 */
export const APP_VERSION = '0.1.0';

/** 积木工程文件格式版本。 */
export const FORGE_VERSION = 1;

/** 工作区根目录下的项目设置文件名。 */
export const PROJECT_SETTINGS_FILE = 'project.jochercard.json';

/** 积木文件后缀。 */
export const CLASS_FILE_SUFFIX = '.bfclass.json';
export const MAIN_FILE_SUFFIX = '.bfmain.json';

/** 匹配积木文件名, 用于从文件名推导类名。 */
export const FORGE_FILE_RE = new RegExp(`\\.bf(class|main)\\.json$`);

/** 新建/缺省项目设置。每次返回新对象, 避免共享引用被修改。 */
export function createDefaultProject() {
  return { forge: FORGE_VERSION, targetLanguage: 'cpp', blockMode: 'unified' };
}

/** 自动保存: localStorage 键前缀与防抖延迟。 */
export const AUTOSAVE_PREFIX = 'jc.autosave:';
export const AUTOSAVE_DELAY_MS = 3000;

/** 代码预览防抖与单文件最大渲染字符数。 */
export const PREVIEW_DEBOUNCE_MS = 250;
export const MAX_PREVIEW_CHARS = 200000;

/** Toast 停留时长。 */
export const TOAST_DURATION_MS = 2600;
