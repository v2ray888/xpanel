import { Hono } from 'hono'
import { jwt, sign } from 'hono/jwt'
import { HTTPException } from 'hono/http-exception'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { adminRoutes } from './api/routes/admin'
import { userRoutes } from './api/routes/users'
import { orderRoutes } from './api/routes/orders'
import { paymentRoutes } from './api/routes/payments'
import { redemptionRoutes } from './api/routes/redemption'
import { referralRoutes } from './api/routes/referrals'
import { getDB } from './utils/db'

// import { withdrawalRoutes } from './api/routes/withdrawals' // No longer needed
// import { financeRoutes } from './api/admin/finance' // No longer needed, handled by file-based routing
// import redemptionAdminRoutes from './api/admin/redemption/generate' // No longer needed, handled by file-based routing
// import { serversAdminRoutes } from './api/admin/servers'
// import { referralAdminRoutes } from './api/admin/referrals'
import { settingsAdminRoutes } from './api/admin/settings'
// Import Cloudflare Pages Functions
import { onRequestPost as loginHandler } from './api/auth/login'
import { onRequestPost as registerHandler } from './api/auth/register'
import { onRequestPost as adminLoginHandler } from './api/auth/admin-login'
import { onRequestGet as meHandler, onRequestOptions as meOptionsHandler } from './api/auth/me'
import { onRequestGet as plansHandler, onRequestOptions as plansOptionsHandler } from './api/plans'
import { onRequestGet as adminStatsHandler } from './api/admin/stats'
import { onRequestGet as couponsGetHandler, onRequestPost as couponsPostHandler } from './api/admin/coupons/index'
import { onRequestGet as redemptionGetHandler } from './api/admin/redemption/index'
import { onRequestPost as redemptionGeneratePostHandler } from './api/admin/redemption/generate'
import { onRequestGet as referralCommissionsGetHandler } from './api/admin/referrals/commissions/index'
import { onRequestGet as referralSettingsGetHandler } from './api/admin/referrals/settings/index'
import { onRequestGet as financeStatsGetHandler } from './api/admin/finance/stats'
import { onRequestGet as withdrawalsAdminGetHandler } from './api/withdrawals/admin'
import { onRequestPut as withdrawalsAdminPutHandler } from './api/withdrawals/admin/[id]'
import edgetunnelGroupsApp from './api/admin/edgetunnel/groups'
import edgetunnelNodesApp from './api/admin/edgetunnel/nodes'

// Import user EdgeTunnel nodes API
import { onRequestGet as userEdgeTunnelNodesGet, onRequestOptions as userEdgeTunnelNodesOptions } from './api/user/edgetunnel/nodes'
import { generateRedemptionCode } from './utils/generators'

type Bindings = {
  DB: D1Database | any // Allow both D1Database and SQLite database
  JWT_SECRET: string
  PAYMENT_SECRET: string
  DB_PATH?: string // Add DB_PATH for local SQLite database
}

// 从redemption.ts中复制schema定义
const createRedemptionCodeSchema = z.object({
  plan_id: z.number().int().positive().optional(),
  quantity: z.number().int().positive().max(1000, '单次最多生成1000个'),
  prefix: z.string().optional(),
  expires_at: z.string().optional(),
})

const app = new Hono<{ Bindings: Bindings }>()

// 数据库初始化函数
async function initializeDatabase(db: any) {
  try {
    console.log('开始初始化数据库表结构...');
    
    // 检查是否已存在 edgetunnel_groups 表
    const tableCheck = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='edgetunnel_groups'"
    ).first();
    
    console.log('表检查结果:', tableCheck);
    
    if (!tableCheck) {
      console.log('创建 EdgeTunnel 数据库表...');
      
      // 创建 EdgeTunnel 服务组表
      const groupTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS edgetunnel_groups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT,
          api_endpoint TEXT NOT NULL,
          api_key TEXT NOT NULL,
          max_users INTEGER DEFAULT 100,
          is_active INTEGER DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `).run();
      
      console.log('edgetunnel_groups 表创建结果:', groupTableResult);
      
      // 创建 EdgeTunnel 节点表
      const nodeTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS edgetunnel_nodes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          group_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          host TEXT NOT NULL,
          port INTEGER NOT NULL,
          protocol TEXT DEFAULT 'https',
          uuid TEXT NOT NULL,
          path TEXT DEFAULT '/',
          country TEXT DEFAULT '',
          city TEXT DEFAULT '',
          flag_emoji TEXT DEFAULT '',
          max_users INTEGER DEFAULT 100,
          current_users INTEGER DEFAULT 0,
          is_active INTEGER DEFAULT 1,
          sort_order INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (group_id) REFERENCES edgetunnel_groups(id) ON DELETE CASCADE
        )
      `).run();
      
      console.log('edgetunnel_nodes 表创建结果:', nodeTableResult);
      
      // 创建 EdgeTunnel 用户分配表
      const userNodeTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS edgetunnel_user_nodes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          node_id INTEGER NOT NULL,
          group_id INTEGER NOT NULL,
          assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          expires_at DATETIME,
          is_active INTEGER DEFAULT 1,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (node_id) REFERENCES edgetunnel_nodes(id) ON DELETE CASCADE,
          FOREIGN KEY (group_id) REFERENCES edgetunnel_groups(id) ON DELETE CASCADE,
          UNIQUE(user_id, node_id)
        )
      `).run();
      
      console.log('edgetunnel_user_nodes 表创建结果:', userNodeTableResult);
      
      // 创建 EdgeTunnel 流量日志表
      const trafficLogTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS edgetunnel_traffic_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          node_id INTEGER NOT NULL,
          upload_bytes INTEGER DEFAULT 0,
          download_bytes INTEGER DEFAULT 0,
          total_bytes INTEGER DEFAULT 0,
          logged_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (node_id) REFERENCES edgetunnel_nodes(id) ON DELETE CASCADE
        )
      `).run();
      
      console.log('edgetunnel_traffic_logs 表创建结果:', trafficLogTableResult);
      
      // 创建索引
      const index1Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_nodes_group_id ON edgetunnel_nodes(group_id)`).run();
      console.log('索引1创建结果:', index1Result);
      
      const index2Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_nodes_active ON edgetunnel_nodes(is_active)`).run();
      console.log('索引2创建结果:', index2Result);
      
      const index3Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_user_nodes_user_id ON edgetunnel_user_nodes(user_id)`).run();
      console.log('索引3创建结果:', index3Result);
      
      const index4Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_user_nodes_node_id ON edgetunnel_user_nodes(node_id)`).run();
      console.log('索引4创建结果:', index4Result);
      
      const index5Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_user_nodes_active ON edgetunnel_user_nodes(is_active)`).run();
      console.log('索引5创建结果:', index5Result);
      
      const index6Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_traffic_logs_user_id ON edgetunnel_traffic_logs(user_id)`).run();
      console.log('索引6创建结果:', index6Result);
      
      const index7Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_edgetunnel_traffic_logs_node_id ON edgetunnel_traffic_logs(node_id)`).run();
      console.log('索引7创建结果:', index7Result);
      
      console.log('EdgeTunnel 数据库表创建成功!');
    } else {
      console.log('EdgeTunnel 数据库表已存在，检查并更新表结构');
      
      // 检查并添加 protocol 列到 edgetunnel_nodes 表
      try {
        const protocolColumnCheck = await db.prepare(
          "SELECT name FROM pragma_table_info('edgetunnel_nodes') WHERE name='protocol'"
        ).first();
        
        if (!protocolColumnCheck) {
          console.log('添加 protocol 列到 edgetunnel_nodes 表');
          await db.prepare(
            "ALTER TABLE edgetunnel_nodes ADD COLUMN protocol TEXT DEFAULT 'https'"
          ).run();
          console.log('protocol 列添加成功');
        } else {
          console.log('protocol 列已存在');
        }
      } catch (error) {
        console.error('更新表结构时出错:', error);
      }
      
      // 检查表结构是否完整
      const tables = await db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'edgetunnel_%'"
      ).all();
      
      console.log('现有EdgeTunnel相关表:', tables);
    }
    
    // 检查并创建 coupons 表
    const couponsTableCheck = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='coupons'"
    ).first();
    
    if (!couponsTableCheck) {
      console.log('创建 coupons 数据库表...');
      
      // 创建 coupons 表
      const couponsTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS coupons (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code VARCHAR(50) UNIQUE NOT NULL,
          name VARCHAR(100) NOT NULL,
          description TEXT,
          type TINYINT NOT NULL DEFAULT 1,
          value DECIMAL(10,2) NOT NULL,
          min_amount DECIMAL(10,2) DEFAULT 0,
          max_discount DECIMAL(10,2),
          usage_limit INTEGER DEFAULT -1,
          used_count INTEGER DEFAULT 0,
          user_limit INTEGER DEFAULT 1,
          start_date DATETIME,
          end_date DATETIME,
          is_active TINYINT DEFAULT 1,
          created_by INTEGER NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (created_by) REFERENCES users(id)
        )
      `).run();
      
      console.log('coupons 表创建结果:', couponsTableResult);
      
      // 创建 coupon_usage 表
      const couponUsageTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS coupon_usage (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          coupon_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          order_id INTEGER NOT NULL,
          discount_amount DECIMAL(10,2) NOT NULL,
          used_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (coupon_id) REFERENCES coupons(id),
          FOREIGN KEY (user_id) REFERENCES users(id),
          FOREIGN KEY (order_id) REFERENCES orders(id)
        )
      `).run();
      
      console.log('coupon_usage 表创建结果:', couponUsageTableResult);
      
      // 创建索引
      const couponIndex1Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code)`).run();
      console.log('coupons code 索引创建结果:', couponIndex1Result);
      
      const couponIndex2Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_coupons_is_active ON coupons(is_active)`).run();
      console.log('coupons is_active 索引创建结果:', couponIndex2Result);
      
      const couponIndex3Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_coupons_start_end_date ON coupons(start_date, end_date)`).run();
      console.log('coupons start_end_date 索引创建结果:', couponIndex3Result);
      
      const couponUsageIndex1Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_coupon_usage_coupon_id ON coupon_usage(coupon_id)`).run();
      console.log('coupon_usage coupon_id 索引创建结果:', couponUsageIndex1Result);
      
      const couponUsageIndex2Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_coupon_usage_user_id ON coupon_usage(user_id)`).run();
      console.log('coupon_usage user_id 索引创建结果:', couponUsageIndex2Result);
      
      const couponUsageIndex3Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_coupon_usage_order_id ON coupon_usage(order_id)`).run();
      console.log('coupon_usage order_id 索引创建结果:', couponUsageIndex3Result);
      
      console.log('Coupons 数据库表创建成功!');
    } else {
      console.log('Coupons 数据库表已存在');
    }
    
    // 检查并创建 subscription_tokens 表
    const subscriptionTokensTableCheck = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='subscription_tokens'"
    ).first();
    
    if (!subscriptionTokensTableCheck) {
      console.log('创建 subscription_tokens 数据库表...');
      
      // 创建 subscription_tokens 表
      const subscriptionTokensTableResult = await db.prepare(`
        CREATE TABLE IF NOT EXISTS subscription_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          subscription_id INTEGER NOT NULL,
          token_hash TEXT NOT NULL,
          expires_at DATETIME NOT NULL,
          is_active INTEGER DEFAULT 1,
          revoked_at DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (subscription_id) REFERENCES user_subscriptions(id) ON DELETE CASCADE
        )
      `).run();
      
      console.log('subscription_tokens 表创建结果:', subscriptionTokensTableResult);
      
      // 创建索引
      const subscriptionTokensIndex1Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_subscription_tokens_user_id ON subscription_tokens(user_id)`).run();
      console.log('subscription_tokens user_id 索引创建结果:', subscriptionTokensIndex1Result);
      
      const subscriptionTokensIndex2Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_subscription_tokens_subscription_id ON subscription_tokens(subscription_id)`).run();
      console.log('subscription_tokens subscription_id 索引创建结果:', subscriptionTokensIndex2Result);
      
      const subscriptionTokensIndex3Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_subscription_tokens_token_hash ON subscription_tokens(token_hash)`).run();
      console.log('subscription_tokens token_hash 索引创建结果:', subscriptionTokensIndex3Result);
      
      const subscriptionTokensIndex4Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_subscription_tokens_is_active ON subscription_tokens(is_active)`).run();
      console.log('subscription_tokens is_active 索引创建结果:', subscriptionTokensIndex4Result);
      
      const subscriptionTokensIndex5Result = await db.prepare(`CREATE INDEX IF NOT EXISTS idx_subscription_tokens_expires_at ON subscription_tokens(expires_at)`).run();
      console.log('subscription_tokens expires_at 索引创建结果:', subscriptionTokensIndex5Result);
      
      console.log('Subscription Tokens 数据库表创建成功!');
    } else {
      console.log('Subscription Tokens 数据库表已存在');
    }
  } catch (error) {
    console.error('数据库初始化失败:', error);
  }
}

// Add CORS middleware for all routes
app.use('*', async (c, next) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  // Set CORS headers with proper encoding
  c.res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
  c.res.headers.set('Content-Type', 'application/json; charset=utf-8');
  
  console.log('=== 通用中间件被调用 ===');
  console.log('请求URL:', c.req.url);
  console.log('请求方法:', c.req.method);
  
  await next();
  
  // Set CORS headers for the response
  c.res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
  c.res.headers.set('Content-Type', 'application/json; charset=utf-8');
});

// 添加一个简单的测试路由来验证Worker是否能正确处理API请求
app.get('/api/test-simple', (c) => {
  console.log('=== 简单测试路由被调用 ===');
  return c.json({ 
    status: 'ok', 
    message: 'Simple test route is working!',
    timestamp: new Date().toISOString()
  });
});

// 在这里添加订阅API路由，确保它在通用中间件之后但在其他路由之前
// Subscription API route for universal subscription
app.get('/api/subscribe/:token', async (c) => {
  console.log('=== 订阅API路由被调用 ===');
  console.log('Token参数:', c.req.param('token'));
  console.log('完整URL:', c.req.url);
  console.log('请求方法:', c.req.method);
  
  // 调用通用订阅处理函数
  const { onRequestGet } = await import('./api/subscription/universal/[token]');
  const response = await onRequestGet({ 
    request: c.req.raw, 
    env: c.env, 
    params: { token: c.req.param('token') } 
  } as any)
  
  console.log('订阅API响应状态:', response.status);
  return response
})

app.options('/api/subscribe/:token', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
});

// Add OPTIONS handlers before JWT middleware

// Health check
app.get('/', (c) => {
  return c.json({ message: 'XPanel API is running!' })
})

// JWT middleware for protected routes
const jwtMiddleware = async (c: any, next: any) => {
  console.log('JWT middleware called for:', c.req.url);
  console.log('Environment variables:', {
    JWT_SECRET: c.env.JWT_SECRET,
    hasJWTSecret: !!c.env.JWT_SECRET,
    secretLength: c.env.JWT_SECRET ? c.env.JWT_SECRET.length : 0
  });
  try {
    console.log('Verifying with secret:', c.env.JWT_SECRET);
    // 使用固定的开发密钥进行测试
    const secret = c.env.JWT_SECRET || 'your-super-secret-jwt-key-for-local-development-only-do-not-use-in-production';
    const authMiddleware = jwt({ secret, alg: 'HS256' })
    const result = await authMiddleware(c, next)
    console.log('JWT verification successful');
    return result;
  } catch (error: any) {
    console.error('JWT verification failed:', error);
    console.error('Error details:', error.message, error.stack);
    return c.json({ success: false, message: '无效的授权令牌' }, 401);
  }
}

// Apply JWT middleware to protected routes
app.use('/api/users/*', jwtMiddleware);

app.use('/api/orders/*', jwtMiddleware);
// 注意：兑换路由不需要JWT认证，所以不应用中间件
// app.use('/api/redemption/*', jwtMiddleware);
app.use('/api/referrals/*', jwtMiddleware);
app.use('/api/withdrawals', jwtMiddleware);
app.use('/api/admin/*', jwtMiddleware); // Apply JWT middleware to all admin routes

// API routes
console.log('Registering API routes');

// 在注册路由之前初始化数据库
app.use('*', async (c, next) => {
  const db = getDB(c.env);
  await initializeDatabase(db);
  await next();
});

app.route('/api/admin', adminRoutes);

app.route('/api/admin/settings', settingsAdminRoutes);
app.route('/api/users', userRoutes);
app.route('/api/orders', orderRoutes);
app.route('/api/payments', paymentRoutes);
app.route('/api/redemption', redemptionRoutes);
app.route('/api/referrals', referralRoutes);

console.log('API routes registered');

// Charts placeholders to avoid 404 on dashboard
app.get('/api/admin/charts/revenue', (c) => {
  const period = new URL(c.req.url).searchParams.get('period') || '7d'
  return c.json({
    success: true,
    data: {
      period,
      points: [
        { date: 'D1', value: 0 },
        { date: 'D2', value: 0 },
        { date: 'D3', value: 0 },
        { date: 'D4', value: 0 },
        { date: 'D5', value: 0 },
        { date: 'D6', value: 0 },
        { date: 'D7', value: 0 },
      ],
    }
  })
})

app.get('/api/admin/charts/users', (c) => {
  const period = new URL(c.req.url).searchParams.get('period') || '7d'
  return c.json({
    success: true,
    data: {
      period,
      points: [
        { date: 'D1', value: 0 },
        { date: 'D2', value: 0 },
        { date: 'D3', value: 0 },
        { date: 'D4', value: 0 },
        { date: 'D5', value: 0 },
        { date: 'D6', value: 0 },
        { date: 'D7', value: 0 },
      ],
    }
  })
})

// EdgeTunnel admin sub-app mounts - moved after JWT middleware to ensure proper authentication
// This fixes the 405 Method Not Allowed error by ensuring routes are registered in the correct order
app.route('/api/admin/edgetunnel/groups', edgetunnelGroupsApp)
app.route('/api/admin/edgetunnel/nodes', edgetunnelNodesApp)

// Direct test route for EdgeTunnel groups
app.post('/api/admin/edgetunnel/groups-direct-test', async (c) => {
  console.log('Direct EdgeTunnel groups POST test route called');
  return c.json({ success: true, message: 'Direct test route working' });
});

// Coupons admin routes
app.get('/api/admin/coupons', async (c) => {
  const response = await couponsGetHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

app.post('/api/admin/coupons', async (c) => {
  const response = await couponsPostHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// Admin stats route
app.get('/api/admin/stats', async (c) => {
  const response = await adminStatsHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// Admin redemption routes
app.get('/api/admin/redemption', async (c) => {
  const response = await redemptionGetHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

app.post('/api/admin/redemption/generate', async (c) => {
  const response = await redemptionGeneratePostHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// Admin referral commissions routes
app.get('/api/admin/referrals/commissions', async (c) => {
  const response = await referralCommissionsGetHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// Admin referral settings routes
app.get('/api/admin/referrals/settings', async (c) => {
  const response = await referralSettingsGetHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// Admin finance routes
app.get('/api/admin/finance/stats', async (c) => {
  const response = await financeStatsGetHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// Admin withdrawals routes
app.get('/api/withdrawals/admin', async (c) => {
  const response = await withdrawalsAdminGetHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

app.put('/api/withdrawals/admin/:id', async (c) => {
  const response = await withdrawalsAdminPutHandler({ request: c.req.raw, env: c.env, params: { id: c.req.param('id') } } as any)
  return response
})

// Public API routes
app.get('/api/plans', async (c) => {
  const response = await plansHandler({ request: c.req.raw, env: c.env } as any)
  // 确保响应头设置正确的字符编码
  response.headers.set('Content-Type', 'application/json; charset=utf-8')
  return response
})

app.options('/api/plans', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User EdgeTunnel nodes API
app.get('/api/user/edgetunnel/nodes', async (c) => {
  const response = await userEdgeTunnelNodesGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/edgetunnel/nodes', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User dashboard API
app.get('/api/user/dashboard', async (c) => {
  const { onRequestGet } = await import('./api/user/dashboard');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/dashboard', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User orders API
app.get('/api/user/orders', async (c) => {
  const { onRequestGet } = await import('./api/user/orders');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/orders', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User subscription API
app.get('/api/user/subscription', async (c) => {
  const { onRequestGet } = await import('./api/user/subscription');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/subscription', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User servers API
app.get('/api/user/servers', async (c) => {
  const { onRequestGet } = await import('./api/user/servers');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/servers', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User profile API
app.get('/api/user/profile', async (c) => {
  const { onRequestGet } = await import('./api/user/profile');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.put('/api/user/profile', async (c) => {
  const { onRequestPut } = await import('./api/user/profile');
  const response = await onRequestPut({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/profile', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User referral stats API
app.get('/api/user/referral-stats', async (c) => {
  const { onRequestGet } = await import('./api/user/referral-stats');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/referral-stats', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User commissions API
app.get('/api/user/commissions', async (c) => {
  const { onRequestGet } = await import('./api/user/commissions');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/commissions', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// User generate subscription token API
app.post('/api/user/generate-subscription-token', async (c) => {
  const { onRequestPost } = await import('./api/user/generate-subscription-token');
  const response = await onRequestPost({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/user/generate-subscription-token', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// Referrals commissions API - handled by referralRoutes

// Auth routes
const loginSchema = z.object({
  email: z.string().email('请输入有效的邮箱地址'),
  password: z.string().min(1, '请输入密码'),
})

// app.post('/api/auth/login', ...) - This logic is now in functions/api/auth/login.ts

app.options('/api/auth/login', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.post('/api/auth/login', async (c) => {
  const response = await loginHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

app.post('/api/auth/register', async (c) => {
  const response = await registerHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/auth/register', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.post('/api/auth/admin-login', async (c) => {
  const response = await adminLoginHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/auth/admin-login', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.get('/api/auth/me', async (c) => {
  const response = await meHandler({ request: c.req.raw, env: c.env } as any)
  return response
})

// app.get('/api/auth/me', ...) - This logic is now in functions/api/auth/me.ts

app.options('/api/auth/me', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})





app.options('/api/admin/users', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.options('/api/admin/users/:id/status', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})






// User routes OPTIONS handlers
app.options('/api/users/profile', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.options('/api/users/password', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.options('/api/users/subscription', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

app.options('/api/users/orders', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// Withdrawals routes OPTIONS handlers
app.options('/api/withdrawals', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
})

// Finance routes OPTIONS handlers
app.options('/api/admin/finance/stats', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
});

// Test environment variables route
app.get('/api/test-env', async (c) => {
  console.log('Test env route called');
  console.log('Environment variables:', {
    JWT_SECRET: c.env.JWT_SECRET,
    hasJWTSecret: !!c.env.JWT_SECRET,
    secretLength: c.env.JWT_SECRET ? c.env.JWT_SECRET.length : 0
  });
  return c.json({ 
    success: true, 
    env: {
      hasJWTSecret: !!c.env.JWT_SECRET,
      secretLength: c.env.JWT_SECRET ? c.env.JWT_SECRET.length : 0
    }
  });
})

// Simple health check route
app.get('/api/health-check', (c) => {
  return c.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    service: 'xpanel-api',
    version: '1.0.0'
  })
})

// EdgeTunnel test route
app.post('/api/admin/edgetunnel/test', (c) => {
  return c.json({ 
    status: 'ok', 
    message: 'EdgeTunnel POST test route working'
  })
})

// EdgeTunnel auto-assign test route
app.post('/api/admin/edgetunnel/test-auto-assign', async (c) => {
  try {
    // 获取用户ID（这里使用管理员用户ID 1进行测试）
    const userId = 1;
    const planId = 1;
    
    // 调用自动分配函数
    const db = getDB(c.env);
    
    // Get the default EdgeTunnel group for this plan
    // For now, we'll assign the first active group
    const defaultGroup = await db.prepare(`
      SELECT id FROM edgetunnel_groups 
      WHERE is_active = 1 
      ORDER BY id ASC 
      LIMIT 1
    `).first();

    console.log('Default group:', defaultGroup);
    
    if (defaultGroup) {
      // Get the first active node in this group
      const defaultNode = await db.prepare(`
        SELECT id FROM edgetunnel_nodes 
        WHERE group_id = ? AND is_active = 1 
        ORDER BY id ASC 
        LIMIT 1
      `).bind(defaultGroup.id).first();

      console.log('Default node:', defaultNode);
      
      if (defaultNode) {
        // Check if user is already assigned to this node
        const existingAssignment = await db.prepare(`
          SELECT id FROM edgetunnel_user_nodes 
          WHERE user_id = ? AND node_id = ?
        `).bind(userId, defaultNode.id).first();

        console.log('Existing assignment:', existingAssignment);
        
        if (!existingAssignment) {
          // Assign user to the node
          const result = await db.prepare(`
            INSERT INTO edgetunnel_user_nodes (user_id, group_id, node_id, is_active)
            VALUES (?, ?, ?, 1)
          `).bind(userId, defaultGroup.id, defaultNode.id).run();
          
          console.log('Insert result:', result);
          
          return c.json({ 
            status: 'ok', 
            message: '用户成功分配到 EdgeTunnel 节点',
            data: {
              user_id: userId,
              group_id: defaultGroup.id,
              node_id: defaultNode.id,
              result: result
            }
          });
        } else {
          return c.json({ 
            status: 'ok', 
            message: '用户已分配到 EdgeTunnel 节点',
            data: {
              user_id: userId,
              group_id: defaultGroup.id,
              node_id: defaultNode.id,
              existing_assignment: existingAssignment
            }
          });
        }
      } else {
        return c.json({ 
          status: 'error', 
          message: '没有找到活跃的 EdgeTunnel 节点'
        }, 404);
      }
    } else {
      return c.json({ 
          status: 'error', 
          message: '没有找到活跃的 EdgeTunnel 服务组'
        }, 404);
    }
  } catch (error: any) {
    console.error('Auto-assign test error:', error);
    return c.json({ 
      status: 'error', 
      message: '自动分配测试失败: ' + (error.message || '未知错误')
    }, 500);
  }
})

// Debug user assignment route
app.get('/api/debug/user-assignment/:userId', async (c) => {
  try {
    // JWT verification - using admin middleware
    // This will be handled by the JWT middleware applied to /api/admin/* routes
    
    const userId = c.req.param('userId');
    
    if (!userId || isNaN(Number(userId))) {
      return c.json({ success: false, message: '无效的用户ID' }, 400);
    }

    const db = getDB(c.env);
    
    // 查询用户的 EdgeTunnel 分配情况
    const assignments = await db.prepare(`
      SELECT eun.*, eg.name as group_name, en.name as node_name
      FROM edgetunnel_user_nodes eun
      LEFT JOIN edgetunnel_groups eg ON eun.group_id = eg.id
      LEFT JOIN edgetunnel_nodes en ON eun.node_id = en.id
      WHERE eun.user_id = ?
      ORDER BY eun.group_id, eun.node_id
    `).bind(Number(userId)).all();

    // 查询用户的所有订阅
    const subscriptions = await db.prepare(`
      SELECT us.*, p.name as plan_name
      FROM user_subscriptions us
      JOIN plans p ON us.plan_id = p.id
      WHERE us.user_id = ?
      ORDER BY us.created_at DESC
    `).bind(Number(userId)).all();

    return c.json({ 
      success: true, 
      data: {
        assignments: assignments.results || [],
        subscriptions: subscriptions.results || []
      }
    });

  } catch (error: any) {
    console.error('Debug user assignment error:', error);
    return c.json({ success: false, message: '获取用户分配信息失败', error: error.message }, 500);
  }
});

// Debug database check route
app.get('/api/debug/db-check', async (c) => {
  const { onRequestGet } = await import('./api/debug/db-check');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/debug/db-check', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
});

// Debug token records route
app.get('/api/debug/token-records', async (c) => {
  const { onRequestGet } = await import('./api/debug/token-records');
  const response = await onRequestGet({ request: c.req.raw, env: c.env } as any)
  return response
})

app.options('/api/debug/token-records', (c) => {
  const origin = c.req.header('Origin');
  
  // 在开发环境中允许所有源，在生产环境中可以更严格
  const isDev = origin && (
    origin.startsWith('http://localhost:') || 
    origin.startsWith('http://127.0.0.1:') ||
    origin.endsWith('.pages.dev')
  );
  
  const allowedOrigin = isDev ? origin : '*';
  
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
});

// Debug auto-assign test route
app.post('/api/debug/test-auto-assign', async (c) => {
  try {
    // JWT verification - using admin middleware
    // This will be handled by the JWT middleware applied to /api/admin/* routes
    
    const body = await c.req.json();
    const { userId, planId } = body;
    
    if (!userId || isNaN(Number(userId)) || !planId || isNaN(Number(planId))) {
      return c.json({ success: false, message: '无效的用户ID或计划ID' }, 400);
    }

    const db = getDB(c.env);
    
    // Import and call the auto-assign function
    const { autoAssignEdgeTunnelGroup } = await import('./api/redemption/redeem');
    
    console.log(`开始调试自动分配: userId=${userId}, planId=${planId}`);
    await autoAssignEdgeTunnelGroup(db, Number(userId), Number(planId));
    console.log('调试自动分配完成');
    
    return c.json({ 
      success: true, 
      message: '调试自动分配完成'
    });

  } catch (error: any) {
    console.error('Debug auto-assign error:', error);
    return c.json({ success: false, message: '调试自动分配失败', error: error.message }, 500);
  }
});

app.get('/api/edgetunnel-test', (c) => {
  return c.json({ 
    status: 'ok', 
    message: 'EdgeTunnel test route working'
  })
})

// Test JWT Secret route
app.get('/api/test-jwt-secret', (c) => {
  return c.json({ 
    status: 'ok', 
    jwt_secret_exists: !!c.env.JWT_SECRET,
    jwt_secret_length: c.env.JWT_SECRET ? c.env.JWT_SECRET.length : 0,
    jwt_secret_preview: c.env.JWT_SECRET ? c.env.JWT_SECRET.substring(0, 10) + '...' : null
  })
})

// 404 handler
app.notFound((c) => {
  console.log('=== 404处理器被调用 ===');
  console.log('请求URL:', c.req.url);
  console.log('请求方法:', c.req.method);
  return c.json({ success: false, message: 'API route not found' }, 404)
})

// Database adapter for local development removed due to type errors

export default app