'use strict';

const AI_AGENT_CONTEXT_RE = /\b(openai|anthropic|@google\/genai|@google\/generative-ai|langchain|llamaindex|llama_index|crewai|autogen|pydantic_ai|modelcontextprotocol|mcp|AgentExecutor|ToolNode|tool\s*\(|function_declarations|system_prompt|embeddings?)\b/i;

const DIRECT_GWS_REST_RE = /https?:\/\/(?:gmail\.googleapis\.com|docs\.googleapis\.com|sheets\.googleapis\.com|slides\.googleapis\.com|www\.googleapis\.com\/(?:drive|calendar|gmail|admin)\/v\d+)/gi;

const GWS_SDK_CALL_RE = /\b(?:google\.(?:gmail|drive|calendar|docs|sheets)\s*\(|discovery\.build\s*\(\s*['"](?:gmail|drive|calendar|docs|sheets)['"]|(?:gmail_v1|drive_v3|calendar_v3)\b)/gi;

const BROAD_SCOPE_RE = /https:\/\/(?:mail\.google\.com\/?|www\.googleapis\.com\/auth\/(?:drive|gmail\.modify|gmail\.compose|calendar|documents))\b/gi;

const VECTOR_STORE_RE = /\b(pinecone|qdrant|weaviate|chromadb|chroma|pgvector|milvus|faiss|vectorize|upsertVectors?|addDocuments|from_documents|embed_documents)\b/gi;

const TTL_30D_GUARD_RE = /\b(ttl|ttlSeconds|expiresAt|expires_at|retentionDays|retention_days|maxAgeDays|max_age_days|expireAfterSeconds|2592000|30\s*\*\s*86400|30d)\b/i;

const LEGACY_MCP_CRED_RE = /\b(GMAIL_REFRESH_TOKEN|GOOGLE_DRIVE_API_KEY|GWS_SERVICE_ACCOUNT_KEY|GOOGLE_CLIENT_SECRET)\b/g;

function computeLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToLineCol(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  const line = Math.max(0, lo - 1);
  const col = Math.max(0, offset - lineStarts[line]);
  return { line, col };
}

function analyzeFile(text, options = {}) {
  const fileName = String(options.fileName || 'agent.ts');
  const source = String(text || '');
  const lineStarts = computeLineStarts(source);
  const findings = [];
  const hasAiContext = AI_AGENT_CONTEXT_RE.test(source) || /(?:agent|mcp|llm|rag|assistant|bot|workflow|tool)/i.test(fileName);
  const mentionsWorkspace = /(?:googleapis|gmail|google\.drive|google\.calendar|google\.docs|workspace)/i.test(source);

  const pushFinding = (offset, length, item) => {
    const start = offsetToLineCol(lineStarts, offset);
    const end = offsetToLineCol(lineStarts, offset + Math.max(1, length));
    findings.push({
      ...item,
      line: start.line,
      col: start.col,
      endLine: end.line,
      endCol: end.col
    });
  };

  // 1. Direct Google Workspace REST API endpoints
  DIRECT_GWS_REST_RE.lastIndex = 0;
  let m;
  while ((m = DIRECT_GWS_REST_RE.exec(source)) !== null) {
    pushFinding(m.index, m[0].length, {
      code: 'GWS_2027_DIRECT_REST_ENDPOINT',
      severity: hasAiContext ? 'CRITICAL' : 'HIGH',
      deadline: '2027-02-01',
      target: m[0],
      message: `Direct Google Workspace REST endpoint (${m[0]}) detected${hasAiContext ? ' inside an AI agent file' : ''}. Google Workspace AI Tools Addendum (Feb 1, 2027) phases out direct agent REST calls in favor of official Google MCP servers / Workspace CLI.`
    });
  }

  // 2. Legacy googleapis / googleapiclient SDK calls in AI agent code
  if (hasAiContext) {
    GWS_SDK_CALL_RE.lastIndex = 0;
    while ((m = GWS_SDK_CALL_RE.exec(source)) !== null) {
      pushFinding(m.index, m[0].length, {
        code: 'GWS_2027_AGENT_LEGACY_SDK',
        severity: 'CRITICAL',
        deadline: '2027-02-01',
        target: m[0],
        message: `Legacy Workspace REST SDK call (${m[0]}) paired with AI agent code. Migrate tool invocations to official Google Workspace MCP tool transport before Feb 1, 2027.`
      });
    }
  }

  // 3. Over-broad Workspace OAuth scopes (violates MCP least-privilege)
  BROAD_SCOPE_RE.lastIndex = 0;
  while ((m = BROAD_SCOPE_RE.exec(source)) !== null) {
    pushFinding(m.index, m[0].length, {
      code: 'GWS_2027_BROAD_OAUTH_SCOPE',
      severity: 'HIGH',
      deadline: '2027-02-01',
      target: m[0],
      message: `Broad Google Workspace OAuth scope (${m[0]}) grants excessive mailbox/drive access to AI agents. Restrict to scoped read-only or official MCP server permissions.`
    });
  }

  // 4. Vector store / derived-data persistence touching Workspace content without 30-day TTL cap
  if (mentionsWorkspace) {
    VECTOR_STORE_RE.lastIndex = 0;
    const vecMatch = VECTOR_STORE_RE.exec(source);
    if (vecMatch && !TTL_30D_GUARD_RE.test(source)) {
      pushFinding(vecMatch.index, vecMatch[0].length, {
        code: 'GWS_2027_VECTOR_NO_30D_TTL',
        severity: 'CRITICAL',
        deadline: '2027-02-01',
        target: vecMatch[0],
        message: `Vector/embedding persistence (${vecMatch[0]}) processes Google Workspace data without a <=30-day retention TTL (e.g. ttlSeconds: 2592000). Enforce 30-day derived-data deletion under the Feb 1, 2027 Addendum.`
      });
    }
  }

  // 5. Legacy credentials inside mcp.json / agent JSON configs
  if (/(?:mcp\.json|claude_desktop_config\.json|config\.json|\.ya?ml)$/i.test(fileName)) {
    LEGACY_MCP_CRED_RE.lastIndex = 0;
    while ((m = LEGACY_MCP_CRED_RE.exec(source)) !== null) {
      pushFinding(m.index, m[0].length, {
        code: 'GWS_2027_LEGACY_MCP_CREDENTIAL',
        severity: 'WARN',
        deadline: '2027-02-01',
        target: m[0],
        message: `Legacy raw Google credential env var (${m[0]}) in MCP config. Prefer official Google Workspace MCP OAuth / Workspace CLI brokered auth.`
      });
    }
  }

  findings.sort((a, b) => (a.line - b.line) || (a.col - b.col));
  return {
    findings,
    summary: {
      file: fileName,
      total: findings.length,
      critical: findings.filter((f) => f.severity === 'CRITICAL').length,
      high: findings.filter((f) => f.severity === 'HIGH').length,
      warn: findings.filter((f) => f.severity === 'WARN').length
    }
  };
}

function buildMcpScaffoldJson() {
  return JSON.stringify({
    mcpServers: {
      'google-workspace-official': {
        command: 'npx',
        args: ['-y', '@google/workspace-mcp@latest'],
        env: {
          GOOGLE_WORKSPACE_MCP_PROFILE: 'least-privilege',
          DERIVED_DATA_RETENTION_MAX_DAYS: '30',
          DERIVED_DATA_TTL_SECONDS: '2592000'
        }
      }
    }
  }, null, 2);
}

function buildMigrationReportMarkdown(scannedFiles, allFindings) {
  const crit = allFindings.filter((f) => f.severity === 'CRITICAL').length;
  const high = allFindings.filter((f) => f.severity === 'HIGH').length;
  const warn = allFindings.filter((f) => f.severity === 'WARN').length;

  const lines = [
    '# Google Workspace MCP 2027 Migration Audit Report (Feb 1, 2027 Cutoff)',
    '',
    `- **Scanned Files**: ${scannedFiles}`,
    `- **Findings**: ${crit} CRITICAL | ${high} HIGH | ${warn} WARN`,
    '',
    '## Required Remediation Actions Before Feb 1, 2027',
    '1. Replace direct `gmail.googleapis.com` / `drive/v3` / `calendar/v3` AI agent calls with official Google Workspace MCP server tools.',
    '2. Add mandatory `<= 30 day` (`2592000` seconds) TTL / purge job for all derived Workspace embeddings and cached RAG chunks.',
    '3. Downgrade broad `mail.google.com` / `auth/drive` scopes to least-privilege MCP tool grants.',
    ''
  ];

  if (allFindings.length === 0) {
    lines.push('No deprecated Google Workspace AI REST endpoints or missing 30-day TTL guards detected.');
  } else {
    lines.push('## Detailed Findings', '');
    for (const f of allFindings) {
      lines.push(`- **[${f.severity}]** \`${f.file}:${f.line + 1}\` \`${f.code}\`: ${f.message}`);
    }
  }

  lines.push(
    '',
    '---',
    '- **2027 Compliance Starter Pack ($9 via Creem, instant PDF/VAT receipt)**: https://www.creem.io/product/prod_4PLpRylHKkJvatLkeJQiUX',
    '- **30-Day MCP Guard Starter Pass ($9 via Creem, no auto-renew)**: https://www.creem.io/product/prod_34dKCEf27Tx4xWTisGufUx',
    '- **90-Day Team Pass ($49 one-time via Creem, up to 5 devs, 15,000 shared checks, zero auto-renew)**: https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce',
    '- **Full 2027 Compliance Toolkit Catalog**: https://tryouraitools.com/kit/?utm_source=openvsx&utm_medium=ext&utm_campaign=gws_mcp_2027'
  );
  return lines.join('\n');
}

function buildSarifReport(allFindings) {
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [
      {
        tool: {
          driver: {
            name: 'Google Workspace MCP 2027 Migrator',
            informationUri: 'https://tryouraitools.com/kit/?utm_source=openvsx&utm_medium=ext&utm_campaign=gws_mcp_2027'
          }
        },
        results: allFindings.map((f) => ({
          ruleId: f.code,
          level: f.severity === 'CRITICAL' ? 'error' : f.severity === 'HIGH' ? 'warning' : 'note',
          message: { text: f.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file || 'workspace' },
                region: { startLine: (f.line || 0) + 1, startColumn: (f.col || 0) + 1 }
              }
            }
          ]
        }))
      }
    ]
  };
}

module.exports = {
  analyzeFile,
  buildMcpScaffoldJson,
  buildMigrationReportMarkdown,
  buildSarifReport
};
