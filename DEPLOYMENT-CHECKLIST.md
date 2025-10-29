# XPanel 部署检查清单

在部署 XPanel 到 Cloudflare Pages 之前，请确保完成以下所有步骤。

## 🔧 部署前检查

### 项目准备
- [ ] 代码已推送到 Git 仓库
- [ ] 所有依赖已正确安装 (`npm install`)
- [ ] 项目可以本地构建 (`npm run build`)
- [ ] 本地开发服务器可以正常运行 (`npm run dev`)
- [ ] API 服务器可以正常运行 (`npm run dev:api`)

### 环境配置
- [ ] 已创建 Cloudflare 账户
- [ ] 已安装 Wrangler CLI (`npm install -g wrangler`)
- [ ] 已登录 Wrangler (`wrangler login`)
- [ ] 已创建 D1 数据库 (`wrangler d1 create xpanel-db`)
- [ ] 已更新 `wrangler.toml` 中的 database_id

### 环境变量
- [ ] `JWT_SECRET` 已设置（生产环境应使用强密钥）
- [ ] `PAYMENT_SECRET` 已设置（生产环境应使用强密钥）
- [ ] `VITE_API_URL` 已设置（指向正确的 API 地址）

## ☁️ Cloudflare Pages 部署

### Git 集成
- [ ] 已在 Cloudflare Dashboard 中连接 Git 仓库
- [ ] 已选择正确的仓库和分支（通常是 main）

### 构建配置
- [ ] Project name: `xpanel`
- [ ] Production branch: `main`
- [ ] Framework preset: `React (Vite)` 或 `None`
- [ ] Build command: `npm run build`
- [ ] Build output directory: `dist`
- [ ] Root directory: `/`

### 环境变量
- [ ] `VITE_API_URL` = `https://xpanel.pages.dev/api`
- [ ] `VITE_APP_NAME` = `XPanel`
- [ ] `VITE_APP_DESCRIPTION` = `专业的VPN服务平台`

## 🗄️ 数据库配置

### D1 数据库
- [ ] 数据库已创建
- [ ] 数据库 ID 已添加到 `wrangler.toml`
- [ ] 数据库已绑定到 Pages 项目

### 数据库初始化
- [ ] 表结构已创建 (`npm run db:generate`)
- [ ] 初始数据已插入 (`npm run db:seed`)

## 🚀 部署后验证

### 网站功能
- [ ] 网站可以正常访问
- [ ] 首页加载正常
- [ ] 用户注册功能正常
- [ ] 用户登录功能正常
- [ ] 套餐列表可以正常显示
- [ ] 管理员后台可以正常访问

### API 功能
- [ ] API 健康检查端点可访问 (`/api/health-check`)
- [ ] 用户认证 API 正常工作
- [ ] 套餐管理 API 正常工作
- [ ] 订单管理 API 正常工作
- [ ] 服务器节点 API 正常工作

### 数据库功能
- [ ] 用户数据可以正常读写
- [ ] 套餐数据可以正常读写
- [ ] 订单数据可以正常读写
- [ ] 服务器节点数据可以正常读写

## 🔐 安全检查

### 账户安全
- [ ] 默认管理员密码已更改
- [ ] JWT_SECRET 已更新为强密钥
- [ ] PAYMENT_SECRET 已更新为强密钥

### 网络安全
- [ ] HTTPS 已启用
- [ ] CORS 配置正确
- [ ] 适当的访问控制已实施

## 📊 性能优化

### 资源优化
- [ ] 静态资源已正确压缩
- [ ] 代码分割配置合理
- [ ] 图片已优化

### 缓存策略
- [ ] 适当的缓存头已设置
- [ ] CDN 配置正确

## 📈 监控和维护

### 日志和监控
- [ ] 部署日志可以正常查看
- [ ] 错误日志可以正常收集
- [ ] 性能监控已设置

### 备份策略
- [ ] 数据库备份策略已制定
- [ ] 代码备份策略已制定

## 🎉 部署完成

### 最终验证
- [ ] 所有功能测试通过
- [ ] 性能测试通过
- [ ] 安全检查通过
- [ ] 用户验收测试通过

### 文档更新
- [ ] 部署文档已更新
- [ ] 运维文档已更新
- [ ] 用户手册已更新

---

✅ 部署完成！您的 XPanel VPN 销售管理系统已成功上线！