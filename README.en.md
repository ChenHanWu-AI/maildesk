# MailDesk Community

[简体中文](README.md) · MIT · Single operator · Beta

A self-hosted contact manager, mail inbox and campaign queue for supplier communications. The UI is primarily Chinese. It includes spreadsheet import, SMTP/IMAP, conversation handoff, optional AI-assisted research, English draft generation and bounce tracking. The four built-in campaign templates cover English, German, Dutch and Norwegian.

## Run locally

Install Node.js 24 and Docker Compose v2. Run these commands in the checkout.

```sh
node scripts/init.mjs
docker compose build migrate
docker compose up -d
docker compose ps
```

Open [Setup](http://127.0.0.1:3210/setup). Start with a dedicated test mailbox. Restart the worker after updating mailbox settings. Only INBOX is synchronized. Sending and automatic inbound AI processing are off by default. Set MAIL_SEND_ENABLED=true in .env and rerun docker compose up -d only after testing configuration, recipient authorization, signatures and opt-outs. Test with your own address first. Review AI mode before enabling AI_AUTO_REPLY.

Mail-based unsubscribe is the default. For HTTPS one-click unsubscribe, set UNSUBSCRIBE_BASE_URL to your own HTTPS origin and run `docker compose --profile unsubscribe up -d`. Reverse proxy only /unsubscribe/ to 127.0.0.1:3212. Protect your secret and redact request paths from logs.

The admin app has no user authentication. Keep it on a trusted loopback interface. Back up .env and both named volumes securely. Never put production data or credentials in source control. Read [Security](SECURITY.md) and [Development](CONTRIBUTING.md) before deployment.
