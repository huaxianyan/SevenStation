// 工具步骤的展示适配：步骤名、摘要和展开后的字段都用用户能直接读懂的中文，
// 只有 Codemode 保留英文品牌写法；原始工具名和参数键不出现在界面上。
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__meta = (name) => stepMeta({ block: { name } });
  window.__summary = (name, args) => stepSummaryText({ block: { name, args } });
  window.__sections = (name, args, output = '') => toolSections({ name, args, output });
  window.__setCwd = (cwd) => {
    app.byKey.set('cwd', { key: 'cwd', cwd, state: {}, items: [] });
    app.currentKey = 'cwd';
  };
`);

const { ok, done } = checker();

const labels = {
  codemode: 'Codemode',
  subagent: '分派子任务',
  sevenstation_delegate: '交给其他对话',
  source_check: '核对来源',
  lsp_diagnostics: '检查代码',
  lsp_fix: '修复代码',
  get_search_content: '查看搜索结果',
};

for (const [name, label] of Object.entries(labels)) {
  const meta = window.__meta(name);
  ok(meta.label === label, `${name} 步骤名是「${label}」`);
  ok(meta.icon !== 'other', `${name} 有对应图标`);
}

window.__setCwd('E:/Dev/SevenStation');

// Codemode: show what tools the script calls; fall back to the first code line.
const code = [
  "const a = await tools.read({ path: 'a.cs' });",
  "await tools.read({ path: 'b.cs' });",
  "return await tools['bash']({ command: 'git status' });",
].join('\n');
let summary = window.__summary('codemode', { code });
ok(summary.text === '调用工具 3 次：read 2 次、bash', 'Codemode 摘要显示调用工具与次数：' + summary.text);
ok(summary.mono === false, 'Codemode 摘要用正文，不整行等宽');
let sections = window.__sections('codemode', { code }, 'done');
ok(sections.map((item) => item.label).join(',') === '调用的工具,代码,输出', 'Codemode 详情字段完整');
ok(sections[0].text === 'read 2 次、bash', 'Codemode 详情列出调用的工具');

summary = window.__summary('codemode', { code: 'return 42;' });
ok(summary.text === 'return 42;', '识别不到工具调用时退回代码第一行');
ok(summary.mono === true, '代码第一行用等宽字体');

// Subagent: single / parallel / chain each get a readable summary and detail shape.
summary = window.__summary('subagent', { agent: 'explorer', task: '查一下登录逻辑', cwd: 'E:/Dev/SevenStation' });
ok(summary.text === 'explorer · 查一下登录逻辑', '单个子任务摘要');
sections = window.__sections('subagent', { agent: 'explorer', task: '查一下登录逻辑', cwd: 'E:/Dev/SevenStation' }, 'ok');
ok(sections.map((item) => item.label).join(',') === '执行者,任务,目录,结果', '单个子任务详情字段');

summary = window.__summary('subagent', { tasks: [{ agent: 'explorer', task: '查代码' }, { agent: 'reviewer', task: '审差异' }] });
ok(summary.text === '并行 2 个 · explorer、reviewer', '并行子任务摘要');
sections = window.__sections('subagent', { tasks: [{ agent: 'explorer', task: '查代码' }, { agent: 'reviewer', task: '审差异' }] }, 'ok');
ok(sections.map((item) => item.label).join(',') === '方式,任务,结果', '并行子任务详情字段');
ok(sections[1].text.includes('1. explorer：查代码') && sections[1].text.includes('2. reviewer：审差异'), '并行任务逐条列出执行者和任务');

summary = window.__summary('subagent', { chain: [{ agent: 'explorer', task: '查代码' }, { agent: 'reviewer', task: '复核 {previous}' }] });
ok(summary.text === '依次 2 步 · explorer → reviewer', '串行子任务摘要');

// Delegate to another Seven Station conversation.
summary = window.__summary('sevenstation_delegate', { conversation: '运营记录', message: '补齐 10 月的发布记录' });
ok(summary.text === '「运营记录」 · 补齐 10 月的发布记录', '交给其他对话的摘要带对话名和任务');
sections = window.__sections('sevenstation_delegate', { conversation: '运营记录', message: '补齐 10 月的发布记录' }, '做完了');
ok(sections.map((item) => item.label).join(',') === '对话,内容,回复', '交给其他对话的详情字段');

// Source check.
summary = window.__summary('source_check', { claim: '新版本支持 Windows 10', queries: ['Windows 10 发布', '0.5.35 安装包'] });
ok(summary.text === '新版本支持 Windows 10', '核对来源摘要显示待核对说法');
sections = window.__sections('source_check', { claim: '新版本支持 Windows 10', queries: ['Windows 10 发布', '0.5.35 安装包'] }, 'ok');
ok(sections.map((item) => item.label).join(',') === '说法,查询,结果', '核对来源详情字段');
ok(sections[1].text === 'Windows 10 发布、0.5.35 安装包', '多条查询合并展示');

// LSP diagnostics.
summary = window.__summary('lsp_diagnostics', { paths: ['E:\\Dev\\SevenStation\\src\\A.cs'], server: 'roslyn' });
ok(summary.text === 'src/A.cs · roslyn', '诊断摘要显示相对路径和服务：' + summary.text);
sections = window.__sections('lsp_diagnostics', { paths: ['E:\\Dev\\SevenStation\\src\\A.cs'], server: 'roslyn' }, '0 errors');
ok(sections.map((item) => item.label).join(',') === '路径,服务,结果', '诊断详情字段');
summary = window.__summary('lsp_diagnostics', { server: 'typescript' });
ok(summary.text === '整个工作区 · typescript', '未传路径时诊断摘要显示整个工作区');

// LSP fix.
summary = window.__summary('lsp_fix', { path: 'E:\\Dev\\SevenStation\\src\\A.cs', kind: 'source.organizeImports', write: true });
ok(summary.text === 'src/A.cs · source.organizeImports', '修复摘要显示路径和显式类型');
sections = window.__sections('lsp_fix', { path: 'E:\\Dev\\SevenStation\\src\\A.cs', kind: 'source.organizeImports', write: true }, 'ok');
ok(sections.map((item) => item.label).join(',') === '文件,操作,写入,结果', '修复详情字段');
ok(sections.find((item) => item.label === '操作').text === '整理导入', '常见修复类型显示中文');
ok(sections.find((item) => item.label === '写入').text === '是', '写入状态显示是');
sections = window.__sections('lsp_fix', { path: 'E:\\Dev\\SevenStation\\src\\A.cs', write: false }, 'ok');
ok(sections.find((item) => item.label === '操作').text === '自动修复', '未传类型时显示自动修复');
ok(sections.find((item) => item.label === '写入').text === '否', '未写入时显示否');

// Stored search content: don't show opaque response ids in summaries or details.
summary = window.__summary('get_search_content', { responseId: 'opaque-id-123', findText: '登录' });
ok(summary.text === '登录', '读搜索结果摘要显示查找词');
sections = window.__sections('get_search_content', { responseId: 'opaque-id-123', findText: '登录' }, 'ok');
ok(sections.map((item) => item.label).join(',') === '查找,结果', '读搜索结果详情字段');
ok(!JSON.stringify(sections).includes('opaque-id-123'), '详情不展示内部 responseId');

summary = window.__summary('get_search_content', { responseId: 'opaque-id-123', url: 'https://example.com/page', offset: 200, limit: 500 });
ok(summary.text === 'https://example.com/page', '没有查找词时显示来源地址');
sections = window.__sections('get_search_content', { responseId: 'opaque-id-123', url: 'https://example.com/page', offset: 200, limit: 500 }, 'ok');
ok(sections.find((item) => item.label === '位置').text === '从第 201 个字符开始，最多读取 500 个字符', '继续读取时说明字符范围');

summary = window.__summary('get_search_content', { responseId: 'opaque-id-123', urlIndex: 1 });
ok(summary.text === '第 2 个来源', '按来源序号读取时摘要显示第几个来源');

done();
