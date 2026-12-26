import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  analyzeFile,
  buildMcpScaffoldJson,
  buildMigrationReportMarkdown,
  buildSarifReport
} = require('../src/migrator.js');

test('flags direct Gmail/Drive REST endpoints, legacy SDK in AI agent, broad scopes, and missing 30-day vector TTL', () => {
  const sample = `
    import OpenAI from 'openai';
    import { google } from 'googleapis';
    import { Pinecone } from '@pinecone-database/pinecone';

    const SCOPES = ['https://mail.google.com/', 'https://www.googleapis.com/auth/drive'];
    const gmail = google.gmail({ version: 'v1' });
    async function syncInbox() {
      const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages');
      await pinecone.upsert([{ id: 'msg1', values: [0.1] }]);
    }
  `;
  const { findings, summary } = analyzeFile(sample, { fileName: 'src/email-agent.ts' });
  const codes = new Set(findings.map((f) => f.code));
  assert.ok(codes.has('GWS_2027_DIRECT_REST_ENDPOINT'));
  assert.ok(codes.has('GWS_2027_AGENT_LEGACY_SDK'));
  assert.ok(codes.has('GWS_2027_BROAD_OAUTH_SCOPE'));
  assert.ok(codes.has('GWS_2027_VECTOR_NO_30D_TTL'));
  assert.ok(summary.critical >= 3);
});

test('passes when vector store enforces explicit 30-day TTL and uses official MCP client', () => {
  const sample = `
    import { Client } from '@modelcontextprotocol/sdk/client/index.js';
    const retentionDays = 30;
    const ttlSeconds = 2592000;
    async function indexNotes(qdrant) {
      await qdrant.upsert({ ttlSeconds, points: [] });
    }
  `;
  const { findings } = analyzeFile(sample, { fileName: 'src/workspace-mcp-agent.ts' });
  assert.equal(findings.length, 0);
});

test('flags legacy Google credentials in mcp.json', () => {
  const sample = JSON.stringify({
    mcpServers: {
      gmail: { env: { GMAIL_REFRESH_TOKEN: 'placeholder', GOOGLE_CLIENT_SECRET: 'placeholder' } }
    }
  });
  const { findings } = analyzeFile(sample, { fileName: '.cursor/mcp.json' });
  assert.equal(findings.filter((f) => f.code === 'GWS_2027_LEGACY_MCP_CREDENTIAL').length, 2);
});

test('generates valid MCP scaffold JSON, Markdown report, and SARIF 2.1.0', () => {
  const scaffold = JSON.parse(buildMcpScaffoldJson());
  assert.equal(scaffold.mcpServers['google-workspace-official'].env.DERIVED_DATA_RETENTION_MAX_DAYS, '30');
  const md = buildMigrationReportMarkdown(2, [{ file: 'agent.py', line: 10, severity: 'CRITICAL', code: 'GWS_2027_DIRECT_REST_ENDPOINT', message: 'Test' }]);
  assert.ok(md.includes('Feb 1, 2027'));
  const sarif = buildSarifReport([{ file: 'agent.py', line: 10, col: 0, severity: 'CRITICAL', code: 'GWS_2027_DIRECT_REST_ENDPOINT', message: 'Test' }]);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results.length, 1);
});
