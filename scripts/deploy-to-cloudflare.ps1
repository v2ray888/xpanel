# XPanel 部署到 Cloudflare 脚本
# 适用于 Windows 系统

Write-Host "🚀 开始部署 XPanel 到 Cloudflare..." -ForegroundColor Green

# 检查是否安装了必要的工具
if (!(Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "❌ 未找到 npm，请先安装 Node.js" -ForegroundColor Red
    exit 1
}

if (!(Get-Command wrangler -ErrorAction SilentlyContinue)) {
    Write-Host "⚠️  未找到 Wrangler，正在安装..." -ForegroundColor Yellow
    npm install -g wrangler
}

# 1. 安装依赖
Write-Host "🔧 安装项目依赖..." -ForegroundColor Green
npm ci

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ 依赖安装失败" -ForegroundColor Red
    exit 1
}

Write-Host "✅ 依赖安装完成" -ForegroundColor Green

# 2. 构建项目
Write-Host "🏗️  构建项目..." -ForegroundColor Green
npm run build

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ 项目构建失败" -ForegroundColor Red
    exit 1
}

Write-Host "✅ 项目构建完成" -ForegroundColor Green

# 3. 部署到 Cloudflare Pages
Write-Host "🌐 部署到 Cloudflare Pages..." -ForegroundColor Green
npx wrangler pages deploy dist

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ 部署失败" -ForegroundColor Red
    exit 1
}

Write-Host "✅ 部署完成" -ForegroundColor Green

# 4. 数据库初始化（如果需要）
Write-Host "💾 初始化数据库..." -ForegroundColor Green
Write-Host "请确保已创建 D1 数据库并更新 wrangler.toml 中的 database_id" -ForegroundColor Yellow

$confirmation = Read-Host "是否需要初始化数据库？(y/N)"
if ($confirmation -eq 'y' -or $confirmation -eq 'Y') {
    Write-Host "执行数据库初始化..." -ForegroundColor Green
    npm run db:generate
    npm run db:seed
    
    if ($LASTEXITCODE -ne 0) {
        Write-Host "⚠️  数据库初始化失败，请手动检查" -ForegroundColor Yellow
    } else {
        Write-Host "✅ 数据库初始化完成" -ForegroundColor Green
    }
}

Write-Host "🎉 XPanel 部署完成！" -ForegroundColor Green
Write-Host "请访问 Cloudflare Dashboard 查看部署状态和获取访问地址" -ForegroundColor Yellow