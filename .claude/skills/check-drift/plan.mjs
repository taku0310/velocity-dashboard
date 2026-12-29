// superpowers のプラン（Markdown）を読む。スキルと画面のサーバーの両方が使う。

/** @param {string} path @returns {string[]} */
function expandBraces(path) {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(path);
  return m ? m[2].split(',').flatMap((x) => expandBraces(m[1] + x.trim() + m[3])) : [path];
}

/**
 * @typedef {{ task: number, title: string, line: number, done: number, total: number, open: { line: number, text: string }[] }} PlanTask
 * @param {string} text
 * @returns {{ title: string | null, spec: string | null, tasks: PlanTask[], files: { path: string, line: number }[] }}
 */
export function parsePlan(text) {
  /** @type {PlanTask[]} */
  const tasks = [];
  /** @type {{ path: string, line: number }[]} */
  const files = [];
  /** @type {string | null} */
  let title = null;
  /** @type {string | null} */
  let spec = null;
  let inFiles = false;
  let inFence = false;
  text.split('\n').forEach((row, i) => {
    if (/^\s*(```|~~~)/.test(row)) inFence = !inFence;
    if (inFence) return;
    title ??= /^#\s+(.+)$/.exec(row)?.[1].trim() ?? null;
    if (/^\**Spec\**\s*[:：]/i.test(row)) spec ??= /[\w./-]+\.md/.exec(row)?.[0] ?? null;
    const heading = /^#{2,4}\s+Task\s+(\d+)\s*[:：]?\s*(.*)$/.exec(row);
    if (heading) tasks.push({ task: Number(heading[1]), title: heading[2].trim(), line: i + 1, done: 0, total: 0, open: [] });
    const check = /^\s*- \[([ xX])\]\s*(.*)$/.exec(row);
    if (check) {
      if (tasks.length === 0) tasks.push({ task: 0, title: '（Task の外）', line: i + 1, done: 0, total: 0, open: [] });
      const task = tasks[tasks.length - 1];
      task.total += 1;
      if (check[1] === ' ') task.open.push({ line: i + 1, text: check[2] });
      else task.done += 1;
    }
    if (/^\*\*Files:?\*\*/.test(row)) inFiles = true;
    else if (/^(\*\*|#|\s*- \[[ xX]\])/.test(row)) inFiles = false;
    if (!inFiles) return;
    for (const [, code] of row.matchAll(/`([^`]+)`/g)) {
      const path = code.trim().replace(/:\d[\d,-]*$/, '');
      if (/\s/.test(path) || !/[./]/.test(path)) continue;
      for (const one of expandBraces(path)) files.push({ path: one, line: i + 1 });
    }
  });
  return { title, spec, tasks, files };
}
