# Changelog

## 1.0.4 - 2026-12-29

- Aligned all active pricing, README comparison table, expense note, and notifications to unified Track B one-time passes: `2 free calls/day per IP`, `$9` 30-Day Solo Pass (`prod_34dKCEf27Tx4xWTisGufUx`, 1,000 checks, zero auto-renew), and `$49` 90-Day Team Pass (`prod_1CENIyBiLdpYRZkObnGTce`, up to 5 devs, 15,000 shared checks, zero auto-renew). Removed legacy `$19/mo` (`prod_6NCT`) and `$49/yr` (`prod_4jslo`) active offers.

## 1.0.3 - 2026-12-26

- Upgraded StatusBar click into an interactive Google Workspace Feb 1, 2027 MCP Migration Webview Panel (`createWebviewPanel`) featuring CSS `blur(4px)` MCP scaffold & audit preview, live `secops-api.tryouraitools.com` verification, `$9` 30d Solo / `$49` 90d Team Pass (`prod_1CENIyBiLdpYRZkObnGTce`), and inline `ch_...` license activation.

## 1.0.2 - 2026-12-26

- Upgraded StatusBar click into an interactive QuickPick with local Markdown Google MCP migration report + JSON scaffold preview, alongside `$9` Creem Starter Pass options.
- Tightened marketplace metadata (`<=180` char description, 10 focused keywords) for VS Code Marketplace + Open VSX parity.

## 1.0.1 - 2026-12-26

- Added lazy `workspaceContains` (`package.json`, `pyproject.toml`, `requirements.txt`) and command triggers for automatic status bar cutoff alerting on workspace open.
- Added above-the-fold Free vs `$9/$19/$49` comparison table with Open VSX UTM attribution and `tryouraitools.com` web tool links.

## 1.0.0 - 2026-12-26

- Initial release of Google Workspace MCP 2027 Migrator for VS Code, Cursor, Windsurf, and VSCodium.
- Zero-upload static scanner for the Feb 1, 2027 Google Workspace AI Tools Addendum (direct Gmail/Drive/Calendar REST calls, legacy Workspace SDKs in AI agents, missing 30-day vector TTL caps, broad OAuth scopes, and legacy MCP credentials).
- Added 1-click `.gws-mcp-migration/` exporter (Google MCP JSON scaffold, Markdown audit report, and SARIF 2.1.0), Inline CodeLens, Status Bar counter, and 60s Manager Expense Note.
- Added zero-injection GitHub Action (`action.yml`) and CLI runner (`src/cli.js`).
