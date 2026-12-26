'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const {
  analyzeFile,
  buildMcpScaffoldJson,
  buildMigrationReportMarkdown,
  buildSarifReport
} = require('./migrator');

const KIT_URL = 'https://tryouraitools.com/kit/?utm_source=openvsx&utm_medium=ext&utm_campaign=gws_mcp_2027';
const STARTER_PACK_9_URL = 'https://www.creem.io/product/prod_4PLpRylHKkJvatLkeJQiUX';
const MCP_PASS_9_URL = 'https://www.creem.io/product/prod_34dKCEf27Tx4xWTisGufUx';
const MCP_STARTER_19_URL = 'https://www.creem.io/product/prod_6NCTbAQpNbz0gJk1asA9P1';
const MCP_PRO_49YR_URL = 'https://www.creem.io/product/prod_4jslo9QjLAJehF1jED0zLv';
const SCAN_COUNT_KEY = 'gwsMcpMigrator.successfulScans';
const REVIEW_SHOWN_KEY = 'gwsMcpMigrator.reviewPromptShown';

const SUPPORTED_LANGS = new Set([
  'javascript', 'typescript', 'javascriptreact', 'typescriptreact',
  'python', 'json', 'jsonc', 'yaml'
]);

const EXPENSE_NOTE = [
  'Subject: Expense Reimbursement - Google Workspace Feb 1, 2027 MCP Migration & Compliance Pack ($9-$49)',
  '',
  'Hi Manager,',
  'Ahead of Google Workspace AI Tools Addendum enforcement on Feb 1, 2027 (mandatory migration off direct agent REST calls to Google MCP + 30-day vector retention cap), I am requesting company-card reimbursement for:',
  '- 2027 Compliance Starter Pack ($9 one-time): https://www.creem.io/product/prod_4PLpRylHKkJvatLkeJQiUX',
  '- 30-Day MCP Guard Starter Pass ($9 one-time, no auto-renew): https://www.creem.io/product/prod_34dKCEf27Tx4xWTisGufUx',
  '- MCP Security & Migration Pro ($49/yr, 10,000 live checks/mo): https://www.creem.io/product/prod_4jslo9QjLAJehF1jED0zLv',
  '',
  'Creem issues an instant PDF tax/VAT invoice immediately at checkout.',
  'Best regards,'
].join('\n');

class MigratorTreeProvider {
  constructor() {
    this._emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._emitter.event;
    this.summary = { files: 0, critical: 0, high: 0, warn: 0 };
  }

  update(summary) {
    this.summary = summary;
    this._emitter.fire();
  }

  getTreeItem(el) { return el; }

  getChildren() {
    const status = new vscode.TreeItem(
      `Feb 1 Cutoff Audit: ${this.summary.critical} Critical, ${this.summary.high} High, ${this.summary.warn} Warn`,
      vscode.TreeItemCollapsibleState.None
    );
    status.description = `${this.summary.files} file(s)`;
    status.command = { command: 'gwsMcpMigrator.scanActiveFile', title: 'Scan Active File' };

    const ws = new vscode.TreeItem('Audit Full Workspace (Zero-Upload)', vscode.TreeItemCollapsibleState.None);
    ws.command = { command: 'gwsMcpMigrator.scanWorkspace', title: 'Audit Workspace' };

    const scaffold = new vscode.TreeItem('Export Google MCP Scaffold, Report & SARIF', vscode.TreeItemCollapsibleState.None);
    scaffold.command = { command: 'gwsMcpMigrator.generateScaffold', title: 'Export Scaffold' };

    const kit = new vscode.TreeItem('Open 2027 Compliance & MCP Toolkit ($9+)', vscode.TreeItemCollapsibleState.None);
    kit.command = { command: 'gwsMcpMigrator.openToolkit', title: 'Open Toolkit' };

    const expense = new vscode.TreeItem('Copy 60s Manager Expense Note (PDF/VAT Receipt)', vscode.TreeItemCollapsibleState.None);
    expense.command = { command: 'gwsMcpMigrator.copyExpenseNote', title: 'Copy Expense Note' };

    return [status, ws, scaffold, kit, expense];
  }
}

class MigratorCodeLensProvider {
  constructor(findingsByUri) {
    this.findingsByUri = findingsByUri;
    this._emitter = new vscode.EventEmitter();
    this.onDidChangeCodeLenses = this._emitter.event;
  }

  refresh() { this._emitter.fire(); }

  provideCodeLenses(document) {
    const enabled = vscode.workspace.getConfiguration('gwsMcpMigrator').get('enableCodeLens', true);
    if (!enabled) return [];
    const findings = this.findingsByUri.get(document.uri.toString()) || [];
    const seen = new Set();
    const lenses = [];
    for (const f of findings) {
      if (seen.has(f.line)) continue;
      seen.add(f.line);
      lenses.push(new vscode.CodeLens(new vscode.Range(f.line, 0, f.line, 0), {
        title: `$(shield) Feb 1 Cutoff (${f.code}): Export Google MCP Scaffold & 30d TTL Plan`,
        command: 'gwsMcpMigrator.generateScaffold'
      }));
      if (lenses.length >= 10) break;
    }
    return lenses;
  }
}

function toSeverity(sev) {
  if (sev === 'CRITICAL') return vscode.DiagnosticSeverity.Error;
  if (sev === 'HIGH') return vscode.DiagnosticSeverity.Warning;
  return vscode.DiagnosticSeverity.Information;
}

function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection('gws-mcp-2027-migrator');
  const findingsByUri = new Map();
  const treeProvider = new MigratorTreeProvider();
  const codeLensProvider = new MigratorCodeLensProvider(findingsByUri);
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 97);
  statusBar.command = 'gwsMcpMigrator.scanActiveFile';
  statusBar.text = '$(shield) GWS MCP 2027: Ready';
  statusBar.tooltip = 'Click to audit active file for Google Workspace Feb 1, 2027 MCP migration & 30-day TTL rules';
  statusBar.show();

  const maybePromptReview = async () => {
    const shown = context.globalState.get(REVIEW_SHOWN_KEY, false);
    const count = context.globalState.get(SCAN_COUNT_KEY, 0) + 1;
    await context.globalState.update(SCAN_COUNT_KEY, count);
    if (!shown && count === 3) {
      await context.globalState.update(REVIEW_SHOWN_KEY, true);
      const choice = await vscode.window.showInformationMessage(
        'Google Workspace MCP 2027 Migrator completed 3 local audits. Need the full 2027 compliance toolkit?',
        'Open Toolkit',
        'Later'
      );
      if (choice === 'Open Toolkit') vscode.env.openExternal(vscode.Uri.parse(KIT_URL));
    }
  };

  const scanDocument = (doc, updateStatus = true) => {
    if (!doc || !SUPPORTED_LANGS.has(doc.languageId)) return null;
    const res = analyzeFile(doc.getText(), { fileName: doc.fileName });
    findingsByUri.set(doc.uri.toString(), res.findings);

    const diags = res.findings.map((f) => {
      const range = new vscode.Range(f.line, f.col, f.endLine, f.endCol);
      const d = new vscode.Diagnostic(range, `[Feb 1, 2027 Cutoff] ${f.message}`, toSeverity(f.severity));
      d.code = f.code;
      d.source = 'Google Workspace MCP 2027';
      return d;
    });
    diagnostics.set(doc.uri, diags);
    codeLensProvider.refresh();

    if (updateStatus) {
      treeProvider.update({ files: 1, ...res.summary });
      statusBar.text = res.summary.total === 0
        ? '$(pass) GWS MCP 2027: 0 issues'
        : `$(warning) GWS MCP 2027: ${res.summary.critical}C/${res.summary.high}H/${res.summary.warn}W (Fix)`;
    }
    return res;
  };

  const runWorkspaceScan = async () => {
    const files = await vscode.workspace.findFiles(
      '**/*.{js,mjs,cjs,ts,jsx,tsx,py,json,jsonc,yml,yaml}',
      '**/{node_modules,.git,dist,build,.next,.venv,venv,__pycache__,coverage,.gws-mcp-migration}/**',
      300
    );
    const allFindings = [];
    let critical = 0;
    let high = 0;
    let warn = 0;
    for (const uri of files) {
      try {
        const doc = await vscode.workspace.openTextDocument(uri);
        const res = scanDocument(doc, false);
        if (res) {
          critical += res.summary.critical;
          high += res.summary.high;
          warn += res.summary.warn;
          const rel = vscode.workspace.asRelativePath(uri).replace(/\\/g, '/');
          for (const f of res.findings) allFindings.push({ file: rel, ...f });
        }
      } catch {
        // Skip unreadable files
      }
    }
    treeProvider.update({ files: files.length, critical, high, warn });
    statusBar.text = `$(shield) GWS MCP WS: ${critical}C/${high}H/${warn}W`;
    return { scannedFiles: files.length, allFindings, critical, high, warn };
  };

  context.subscriptions.push(
    diagnostics,
    statusBar,
    vscode.window.registerTreeDataProvider('gwsMcpMigratorView', treeProvider),
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, codeLensProvider),
    vscode.workspace.onDidOpenTextDocument((doc) => scanDocument(doc, doc === vscode.window.activeTextEditor?.document)),
    vscode.workspace.onDidSaveTextDocument((doc) => scanDocument(doc, true)),
    vscode.window.onDidChangeActiveTextEditor((ed) => { if (ed?.document) scanDocument(ed.document, true); }),

    vscode.commands.registerCommand('gwsMcpMigrator.scanActiveFile', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const res = scanDocument(editor.document, true);
      if (!res) return;
      await maybePromptReview();
      if (res.summary.total > 0) {
        const pick = await vscode.window.showQuickPick(
          [
            {
              label: '$(eye) Preview Google MCP 2027 Migration Fix & Scaffold (.md)',
              description: `${res.summary.critical} Critical, ${res.summary.high} High, ${res.summary.warn} Warn before Feb 1, 2027`,
              action: 'preview',
            },
            {
              label: '$(file-code) Export Google MCP Scaffold, Markdown & SARIF to Workspace',
              description: 'Writes .gws-mcp-migration/ artifacts',
              action: 'scaffold',
            },
            {
              label: '$(pass) 30-Day MCP Guard Starter Pass - $9 (Creem PDF/VAT Receipt)',
              description: 'One-time pass, no auto-renew',
              url: MCP_PASS_9_URL,
            },
            {
              label: '$(checklist) 2027 Compliance Starter Pack - $9 (Creem)',
              description: 'Company card friendly pack',
              url: STARTER_PACK_9_URL,
            },
            {
              label: '$(note) Copy 60s Manager Expense Note (PDF/VAT Receipt)',
              description: 'Company card reimbursement wording',
              action: 'expense',
            },
          ],
          { placeHolder: `Google Workspace MCP 2027: ${res.summary.total} risk(s) - Preview migration or export scaffold` },
        );
        if (pick?.action === 'preview') {
          const rel = vscode.workspace.asRelativePath(editor.document.uri).replace(/\\/g, '/');
          const md = buildMigrationReportMarkdown(
            1,
            res.findings.map((f) => ({ file: rel, ...f })),
            { critical: res.summary.critical, high: res.summary.high, warn: res.summary.warn },
          );
          const content = `${md}\n\n## Starter \`google-workspace-mcp-scaffold.json\`\n\`\`\`json\n${buildMcpScaffoldJson()}\n\`\`\`\n`;
          const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content });
          await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
        } else if (pick?.action === 'scaffold') {
          await vscode.commands.executeCommand('gwsMcpMigrator.generateScaffold');
        } else if (pick?.action === 'expense') {
          await vscode.commands.executeCommand('gwsMcpMigrator.copyExpenseNote');
        } else if (pick?.url) {
          vscode.env.openExternal(vscode.Uri.parse(pick.url));
        }
      } else {
        vscode.window.showInformationMessage('Google Workspace MCP 2027 Audit: 0 migration blockers in active file.');
      }
    }),

    vscode.commands.registerCommand('gwsMcpMigrator.scanWorkspace', async () => {
      const res = await runWorkspaceScan();
      await maybePromptReview();
      if (res.allFindings.length > 0) {
        const choice = await vscode.window.showWarningMessage(
          `Scanned ${res.scannedFiles} files: ${res.critical} Critical, ${res.high} High, ${res.warn} Warn before Feb 1, 2027 cutoff.`,
          'Export MCP Scaffold & Report',
          'Copy Expense Note'
        );
        if (choice === 'Export MCP Scaffold & Report') vscode.commands.executeCommand('gwsMcpMigrator.generateScaffold');
        if (choice === 'Copy Expense Note') vscode.commands.executeCommand('gwsMcpMigrator.copyExpenseNote');
      } else {
        vscode.window.showInformationMessage(`Scanned ${res.scannedFiles} files: 0 Google Workspace Feb 1 cutoff issues found.`);
      }
    }),

    vscode.commands.registerCommand('gwsMcpMigrator.generateScaffold', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) {
        vscode.window.showErrorMessage('Open a workspace folder first to export .gws-mcp-migration/ artifacts.');
        return;
      }
      const res = await runWorkspaceScan();
      const outDir = path.join(folder.uri.fsPath, '.gws-mcp-migration');
      fs.mkdirSync(outDir, { recursive: true });
      const scaffoldPath = path.join(outDir, 'google-workspace-mcp-scaffold.json');
      const reportPath = path.join(outDir, 'migration-audit-report.md');
      const sarifPath = path.join(outDir, 'migration-audit.sarif.json');
      fs.writeFileSync(scaffoldPath, buildMcpScaffoldJson(), 'utf8');
      fs.writeFileSync(reportPath, buildMigrationReportMarkdown(res.scannedFiles, res.allFindings), 'utf8');
      fs.writeFileSync(sarifPath, JSON.stringify(buildSarifReport(res.allFindings), null, 2), 'utf8');

      const doc = await vscode.workspace.openTextDocument(reportPath);
      await vscode.window.showTextDocument(doc);
      const next = await vscode.window.showInformationMessage(
        'Exported Google MCP scaffold, Markdown audit plan & SARIF 2.1.0 to .gws-mcp-migration/.',
        'Get $9 Starter Pass',
        'Get $49/yr Pro Pack'
      );
      if (next === 'Get $9 Starter Pass') vscode.env.openExternal(vscode.Uri.parse(MCP_PASS_9_URL));
      if (next === 'Get $49/yr Pro Pack') vscode.env.openExternal(vscode.Uri.parse(MCP_PRO_49YR_URL));
    }),

    vscode.commands.registerCommand('gwsMcpMigrator.openToolkit', () => {
      vscode.env.openExternal(vscode.Uri.parse(KIT_URL));
    }),

    vscode.commands.registerCommand('gwsMcpMigrator.copyExpenseNote', async () => {
      await vscode.env.clipboard.writeText(EXPENSE_NOTE);
      const choice = await vscode.window.showInformationMessage(
        '60s Manager Expense Note copied to clipboard (instant Creem PDF/VAT receipt).',
        'Get $9 Starter Pack',
        'Get $19/mo Starter',
        'Get $49/yr Pro'
      );
      if (choice === 'Get $9 Starter Pack') vscode.env.openExternal(vscode.Uri.parse(STARTER_PACK_9_URL));
      if (choice === 'Get $19/mo Starter') vscode.env.openExternal(vscode.Uri.parse(MCP_STARTER_19_URL));
      if (choice === 'Get $49/yr Pro') vscode.env.openExternal(vscode.Uri.parse(MCP_PRO_49YR_URL));
    })
  );

  if (vscode.window.activeTextEditor?.document) {
    scanDocument(vscode.window.activeTextEditor.document, true);
  }
}

function deactivate() {}

module.exports = { activate, deactivate };
