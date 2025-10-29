# XPanel 部署完整指南

本指南将帮助您将 XPanel VPN 销售管理系统部署到 Cloudflare Pages。

## 📋 部署前准备

### 1. 系统要求
- Node.js 18 或更高版本
- npm 或 yarn 包管理器
- Git 版本控制系统
- Cloudflare 账户

### 2. 获取项目代码
```bash
git clone <your-repo-url>
cd cloudflare_xpanel
```

### 3. 安装依赖
```bash
npm install
```

## 🚀 部署方式

### 方式一：通过 Cloudflare Dashboard（推荐）

#### 1. 连接 Git 仓库
1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com)
2. 导航到 **Pages** > **Create a project**
3. 选择 **Connect to Git**
4. 连接您的 GitHub/GitLab 账户
5. 选择包含 XPanel 项目的仓库

#### 2. 配置构建设置
在 "Set up builds and deployments" 页面中填写：

```
Project name: xpanel
Production branch: main
Framework preset: React (Vite) 或 None
Build command: npm run build
Build output directory: dist
Root directory: / (保持默认)
```

#### 3. 配置环境变量
添加以下环境变量：

| 变量名 | 值 | 说明 |
|--------|-----|------|
| `VITE_API_URL` | `https://xpanel.pages.dev/api` | API 接口地址 |
| `VITE_APP_NAME` | `XPanel` | 应用名称 |
| `VITE_APP_DESCRIPTION` | `专业的VPN服务平台` | 应用描述 |

#### 4. 部署
点击 **Save and Deploy** 开始部署。

### 方式二：使用 GitHub Actions（自动化部署）

项目已包含 GitHub Actions 配置文件 `.github/workflows/deploy.yml`。

#### 1. 配置 Secrets
在 GitHub 仓库设置中添加以下 Secrets：

- `CLOUDFLARE_API_TOKEN`: Cloudflare API 令牌
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare 账户 ID

#### 2. 触发部署
推送代码到 `main` 分支将自动触发部署。

### 方式三：手动部署

#### 1. 构建项目
```bash
npm run build
```

#### 2. 部署到 Cloudflare Pages
```bash
npm run deploy
```

或者使用完整部署命令：
```bash
npm run deploy:all
```

## 🗄️ 数据库配置

### 1. 创建 D1 数据库
```bash
wrangler d1 create xpanel-db
```

### 2. 更新配置
将生成的数据库 ID 添加到 `wrangler.toml`:

```toml
[[env.production.d1_databases]]
binding = "DB"
database_name = "xpanel-db"
database_id = "your-database-id-here"
```

### 3. 初始化数据库
```bash
# 创建表结构
npm run db:generate

# 插入初始数据
npm run db:seed
```

## 🔧 环境变量配置

### 必需的环境变量

| 变量名 | 说明 | 示例值 |
|--------|------|--------|
| `JWT_SECRET` | JWT 签名密钥 | 长随机字符串 |
| `PAYMENT_SECRET` | 支付回调验证密钥 | 长随机字符串 |
| `VITE_API_URL` | 前端 API 地址 | https://your-domain.pages.dev/api |

### 本地开发环境变量
复制 `.env.example` 到 `.env.local` 并根据需要修改：

```bash
cp .env.example .env.local
```

## 🌐 自定义域名

### 1. 添加自定义域名
1. 在 Cloudflare Dashboard 中进入 Pages 项目
2. 导航到 **Custom domains**
3. 点击 **Add custom domain**
4. 输入您的域名并按照指示操作

### 2. DNS 配置
Cloudflare 会自动为您配置 DNS 记录。如果使用其他 DNS 提供商，请按照指示添加 CNAME 记录。

## 🔒 安全配置

### 1. 更新默认管理员密码
部署后立即登录并更改默认管理员账户密码：
- 邮箱: `admin@xpanel.com`
- 密码: `admin123`

### 2. 配置 HTTPS
Cloudflare Pages 自动为所有站点提供 HTTPS，无需额外配置。

### 3. CORS 配置
项目已包含适当的 CORS 配置，通常无需额外设置。

## 📊 监控和日志

### 1. 部署状态
在 Cloudflare Dashboard 的 Pages 项目中查看部署状态和历史。

### 2. 函数日志
```bash
wrangler pages deployment tail
```

### 3. 数据库查询
```bash
wrangler d1 execute xpanel-db --command="SELECT * FROM users LIMIT 5"
```

##  troubleshoot 常见问题

### 构建失败
1. 检查 Node.js 版本是否 >= 18
2. 确认所有依赖已正确安装
3. 查看构建日志中的具体错误信息

### API 404 错误
1. 确认 `_routes.json` 配置正确
2. 检查 D1 数据库绑定是否正确
3. 验证环境变量配置

### 数据库连接错误
1. 确认 D1 数据库已创建
2. 检查 `wrangler.toml` 中的数据库配置
3. 验证数据库初始化是否成功

### 部署超时
1. 检查网络连接
2. 确认 Git 仓库大小合理
3. 尝试重新部署

## 🔄 更新和维护

### 1. 代码更新
推送新代码到 `main` 分支将触发自动部署。

### 2. 数据库迁移
对于数据库结构更改：
1. 更新 `database/schema.sql`
2. 创建迁移脚本（如果需要）
3. 重新运行 `npm run db:generate`

### 3. 环境变量更新
在 Cloudflare Dashboard 中更新环境变量后，需要重新部署以应用更改。

## 📈 性能优化

### 1. 资源压缩
Vite 默认启用资源压缩，无需额外配置。

### 2. CDN 缓存
Cloudflare Pages 自动利用全球 CDN 网络。

### 3. 代码分割
项目已配置合理的代码分割策略。

## 🆘 技术支持

如遇问题，请：

1. 检查 [Cloudflare Pages 文档](https://developers.cloudflare.com/pages/)
2. 查看项目 [Issues](../../issues)
3. 联系开发者

## 📞 联系方式

- 项目维护者: [Your Name]
- 邮箱: [your-email@example.com]
- GitHub: [your-github-username]

---

🎉 恭喜！您已成功部署 XPanel VPN 销售管理系统到 Cloudflare Pages！