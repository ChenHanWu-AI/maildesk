<div align="center">

# MailDesk ✉️

**外贸邮件工作台 · A self-hosted inbox for independent exporters**

![Node.js](https://img.shields.io/badge/Node.js-24-096e5c) ![Next.js](https://img.shields.io/badge/Next.js-15-142a42) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-3067ae) ![MIT](https://img.shields.io/badge/License-MIT-67509a)

[简体中文](README.md) · [Try a template](#try-a-template) · [Customize your fork](docs/fork.md) · [Development](CONTRIBUTING.md)

<a href="https://github.com/ChenHanWu-AI/maildesk/fork"><img src="docs/fork.svg" width="200" alt="Fork MailDesk on GitHub"></a>

</div>

![MailDesk Community · Your contacts, inbox and next reply](docs/cover.png)

Keep the contact, conversation, notes and draft reply together. MailDesk is a single-operator workspace for supplier enquiries and follow-ups. The interface is primarily in Chinese. The template preview has bilingual controls.

## Try a template

[**Fork MailDesk**](https://github.com/ChenHanWu-AI/maildesk/fork), clone your copy and run this command with Node.js 24.

```sh
node scripts/preview.mjs
```

Open `dist/maildesk-preview.html`. Change the contact and company, choose a sample review or a quote request, then check the phone-width layout. The offline preview has no package dependencies, mailbox or API key. It sends nothing and saves no input.

![Four email layouts for quotes, samples, follow-ups and meetings](docs/templates.png)

Four more starter letters cover English, German, Dutch and Norwegian. Edit [the catalog](lib/manual-offers.json) and rerun the command to preview your changes. [Customize your first template](docs/fork.md).

## Ask a coding assistant to run your fork

```text
Read README.en.md and SECURITY.md in my MailDesk checkout. Preserve local changes.
If no checkout exists, ask for my fork URL and clone into a new folder.
Check Node.js 24 and run node scripts/preview.mjs. Open the offline preview.
If Docker Compose v2 is available, check for conflicts before running the setup commands below.
Check the health endpoint, then open http://127.0.0.1:3210/campaigns.
Do not enable sending or AI, connect a real inbox, overwrite .env or remove any volume.
```

## Inside MailDesk

Review an enquiry alongside your previous messages and internal notes. Keep sensitive questions for a human. Optional AI assistance can use a configured provider for research and drafting.

![Inbox with a fictional conversation](docs/inbox.png)

Import a spreadsheet, filter recipients and review a personalized message. The queue tracks bounces and opt-outs. All screenshot data is fictional.

![Campaign editor with the quotation layout](docs/campaigns.png)

## Run locally

With Node.js 24, Docker and Compose v2 installed, run these commands from the checkout.

```sh
node scripts/init.mjs
docker compose build migrate
docker compose up -d
docker compose ps
```

Open [Setup](http://127.0.0.1:3210/setup). Start with a dedicated test account. The worker scans INBOX history on first connection. Restart the worker after changing mailbox settings. Sending and inbound AI processing are disabled by default. Review permissions, signatures and opt-outs before setting `MAIL_SEND_ENABLED=true` and recreating services. Only email people who requested or agreed to receive your messages.

> **Local single-user beta.** The admin UI has no login. Keep it on loopback. Protect .env and both data volumes. Never commit real messages, credentials or customer lists. Optional AI tools can send data to your chosen provider.

Email opt-out is the default. For HTTPS opt-out configure an HTTPS origin in `UNSUBSCRIBE_BASE_URL`, then run `docker compose --profile unsubscribe up -d`. Proxy only the /unsubscribe/ path to 127.0.0.1:3212 and redact tokens in access logs.

[Create a fork](https://github.com/ChenHanWu-AI/maildesk/fork) · [Development](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT](LICENSE) · [Third-party notices](THIRD_PARTY.md)
