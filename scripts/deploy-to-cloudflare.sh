#!/bin/bash

# XPanel 部署到 Cloudflare 脚本
# 适用于 Linux 和 macOS 系统

echo "🚀 开始部署 XPanel 到 Cloudflare..."

# 检查是否安装了必要的工具
if ! command -v npm &> /dev/null
then
    echo "❌ 未找到 npm，请先安装 Node.js"
    exit 1
fi

if ! command -v wrangler &> /dev/null
then
    echo "⚠️  未找到 Wrangler，正在安装..."
    npm install -g wrangler
fi

# 1. 安装依赖
echo "🔧 安装项目依赖..."
npm ci

if [ $? -ne 0 ]; then
    echo "❌ 依赖安装失败"
    exit 1
fi

echo "✅ 依赖安装完成"

# 2. 构建项目
echo "🏗️  构建项目..."
npm run build

if [ $? -ne 0 ]; then
    echo "❌ 项目构建失败"
    exit 1
fi

echo "✅ 项目构建完成"

# 3. 部署到 Cloudflare Pages
echo "🌐 部署到 Cloudflare Pages..."
npx wrangler pages deploy dist

if [ $? -ne 0 ]; then
    echo "❌ 部署失败"
    exit 1
fi

echo "✅ 部署完成"

# 4. 数据库初始化（如果需要）
echo "💾 初始化数据库..."
echo "请确保已创建 D1 数据库并更新 wrangler.toml 中的 database_id"

read -p "是否需要初始化数据库？(y/N): " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]
then
    echo "执行数据库初始化..."
    npm run db:generate
    npm run db:seed
    
    if [ $? -ne 0 ]; then
        echo "⚠️  数据库初始化失败，请手动检查"
    else
        echo "✅ 数据库初始化完成"
    fi
fi

echo "🎉 XPanel 部署完成！"
echo "请访问 Cloudflare Dashboard 查看部署状态和获取访问地址"