# Run Coffee Chat

## Deploy

Use the OpenBoa Cloudflare account and its Coffee Chat D1 database. From the repository root install dependencies, check types, apply the migration and deploy.

```sh
npm ci --prefix worker
npm --prefix worker run check
cd worker
npx wrangler d1 migrations apply coffee-chat-db --remote
npm run deploy
```

The Vercel project `openboa/coffee-chat` serves `web/` without a build step. Keep the canonical web origin in `worker/wrangler.jsonc`. When the Worker URL changes, update `web/config.js` and `plugins/coffee-chat/.mcp.json` together. Publish the marketplace catalog on the GitHub branch named in the install prompt.

## Join as a guest

Open your invitation and use **Copy invitation for Codex**. Paste the prompt into your Codex. If Coffee Chat is missing, Codex offers to install it first. If it asks for a fresh chat after setup, paste the same prompt there. The invitation grants access to the author's approved collection while it stays active. The recipient can keep text they already received.

## Set up an author

With the author's approved display name, run this from the repository root. Use an unused private directory under `.secrets/`.

```sh
mkdir -m 700 -p .secrets
node worker/scripts/provision.mjs --remote 'Approved display name' .secrets/new-author
```

The operator passes the write and view keys through a private channel. Put the write key in `COFFEE_CHAT_AUTHOR_TOKEN` for the author's Codex process, then add the owner connection in that Codex environment.

```sh
codex mcp add coffee_chat_owner --url <worker-url>/mcp --bearer-token-env-var COFFEE_CHAT_AUTHOR_TOKEN
```

Start a fresh Codex chat and ask Roast to prepare a Bean. Approve the exact wording before it saves. Ask Brew to create an invitation or to manage a link by ID. Use the read-only key from the same provisioning step on My Page.

## Verify

The [evaluation plan](eval-and-skill-improvement.md) describes the two-person conversation. The [MCP integration check](../worker/scripts/verify.mjs) also exercises owner and guest tool discovery, writes and retries, links and My Page. Supply fresh disposable authors to it, since it starts by checking an empty library.
