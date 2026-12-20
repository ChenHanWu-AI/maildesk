# MailDesk Community

[English](README.en.md) · MIT · 0.1.0-beta.1 · 单人自托管

MailDesk 把联系人、会话、批次投递和退订集中在本地管理。适合希望自己持有客户资料、自己配置邮箱的小型外贸团队中的单个操作员。界面主要为中文。管理台没有登录系统，只供受信任的个人电脑使用。

## 首次启动

准备 Node.js 24、Docker 和 Compose v2，在项目根目录执行以下命令。初始化只在没有 .env 时生成随机数据库密码和退订密钥。

```sh
node scripts/init.mjs
docker compose build migrate
docker compose up -d
docker compose ps
```

打开 [本机配置向导](http://127.0.0.1:3210/setup)，先用虚构联系人检查模板和预览。服务名 migrate 代表一次性数据库迁移任务，成功后正常退出。查看服务状态可用 `docker compose logs --tail 60 web worker migrate`。停止时执行 `docker compose down`，保留数据卷。

## 收发与自动化

1. 配置自己的 SMTP、IMAP 和签名。证书需有效。修改邮箱配置后执行 `docker compose restart worker`。首次连接会扫描收件箱历史邮件，请先用独立测试邮箱验证。垃圾箱不自动同步。
2. 原始设置关闭实际发信。先确认邮箱接收退订邮件正常，审核模板、授权收件人、发件主体和联系方式，再在 .env 设置 `MAIL_SEND_ENABLED=true`。重新执行 `docker compose up -d`，先给自己发一封。示例配置中队列每日上限为 20，间隔至少 5 秒。
3. 自动回复默认关闭。使用 AI 功能需要兼容 OpenAI Chat Completions 的服务。默认接口是 DeepSeek，可在设置中修改。设置前先看 [数据边界](SECURITY.md)。用 OFFER_CONTEXT 简短描述自家业务，勿写密钥和客户隐私。初次建议选草稿模式。AI_AUTO_REPLY 控制收到邮件后的自动处理，开启后请同时核对设置页的草稿或自动发送模式。
4. 通讯录支持 Excel/CSV 导入、客户画像及英文定制草稿。群发页包含英、德、荷、挪四个通用模板和空白模板。批次记录可查退信，明确无效的地址进入停发名单，其他失败转人工。多收件人退信仍需人工核对。
5. 只联系明确要求或同意接收相关信息的收件人。发送成功表示邮件服务器接受，不代表进入收件箱。

## 可选 HTTPS 退订

默认使用邮件退订。若需要 HTTPS 一键退订，准备独立域名及 TLS 反向代理，在 .env 将 UNSUBSCRIBE_BASE_URL 设置为你控制的 HTTPS 源地址，不要附加路径。执行 `docker compose --profile unsubscribe up -d`。仅将该域名的 /unsubscribe/ 路径代理到本机 3212 端口，保留原始路径和 POST。不要代理管理端口 3210。关闭代理访问日志中的完整 URL，避免记录退订令牌。GET 仅显示确认按钮，POST 执行退订。更换密钥会使以前的链接失效。

## 数据与维护

- pg 卷保存 PostgreSQL，files 卷保存附件、原始邮件、配置密文和解密密钥。请将 .env 和两份卷的备份加密保管，并定期在隔离机器验证恢复。不要使用 `docker compose down -v` 清理生产实例。
- 更新前备份，重新构建 migrate 镜像，再启动服务。数据库启动或迁移失败时先看日志，不要删除卷。不要共用数据库目录或同时启动多个 worker。
- [本地开发与测试](CONTRIBUTING.md) · [安全和隐私](SECURITY.md) · [许可](LICENSE) · [第三方说明](THIRD_PARTY.md)

本仓库不附带邮箱账号、商业产品目录、历史客户名单或业务数据。
