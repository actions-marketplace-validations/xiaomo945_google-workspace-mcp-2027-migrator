#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { analyzeFile, buildMcpScaffoldJson, buildMigrationReportMarkdown, buildSarifReport } = require('./migrator');

const ALLOWED_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx', '.py', '.json', '.jsonc', '.yml', '.yaml']);
const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', 'coverage', '.gws-mcp-migration']);

function walk(target, out = []) {
  const st = fs.statSync(target);
  if (st.isFile()) {
    if (ALLOWED_EXTS.has(path.extname(target).toLowerCase())) out.push(target);
    return out;
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) walk(path.join(target, entry.name), out);
    } else if (entry.isFile()) {
      if (ALLOWED_EXTS.has(path.extname(entry.name).toLowerCase())) out.push(path.join(target, entry.name));
    }
  }
  return out;
}

function parseArgs(argv) {
  const opts = { path: '.', failOn: 'critical', sarif: '', scaffoldDir: '', json: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--path' && argv[i + 1]) opts.path = argv[++i];
    else if (a === '--fail-on' && argv[i + 1]) opts.failOn = String(argv[++i]).toLowerCase();
    else if (a === '--sarif' && argv[i + 1]) opts.sarif = argv[++i];
    else if (a === '--scaffold-dir' && argv[i + 1]) opts.scaffoldDir = argv[++i];
    else if (a === '--json') opts.json = true;
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv);
  const absRoot = path.resolve(process.cwd(), opts.path);
  if (!fs.existsSync(absRoot)) {
    console.error(`[gws-mcp-2027-migrator] Path not found: ${absRoot}`);
    process.exit(2);
  }

  const files = walk(absRoot);
  const allFindings = [];
  for (const file of files) {
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
    const res = analyzeFile(text, { fileName: rel });
    for (const f of res.findings) allFindings.push({ file: rel, ...f });
  }

  if (opts.sarif) {
    const outPath = path.resolve(process.cwd(), opts.sarif);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(buildSarifReport(allFindings), null, 2), 'utf8');
  }

  if (opts.scaffoldDir) {
    const dir = path.resolve(process.cwd(), opts.scaffoldDir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'google-workspace-mcp-scaffold.json'), buildMcpScaffoldJson(), 'utf8');
    fs.writeFileSync(path.join(dir, 'migration-audit-report.md'), buildMigrationReportMarkdown(files.length, allFindings), 'utf8');
  }

  const critical = allFindings.filter((f) => f.severity === 'CRITICAL').length;
  const high = allFindings.filter((f) => f.severity === 'HIGH').length;
  const warn = allFindings.filter((f) => f.severity === 'WARN').length;

  if (opts.json) {
    console.log(JSON.stringify({
      tool: 'flyinghippo.google-workspace-mcp-2027-migrator',
      deadline: '2027-02-01',
      scannedFiles: files.length,
      totals: { total: allFindings.length, critical, high, warn },
      findings: allFindings
    }, null, 2));
  } else {
    console.log(buildMigrationReportMarkdown(files.length, allFindings));
  }

  const shouldFail =
    (opts.failOn === 'critical' && critical > 0) ||
    (opts.failOn === 'high' && (critical > 0 || high > 0)) ||
    (opts.failOn === 'warn' && allFindings.length > 0);
  process.exit(shouldFail ? 1 : 0);
}

main();
