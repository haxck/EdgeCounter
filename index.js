// 边缘函数入口文件 - ES Module 格式

// ------------------------------
// 配置常量
// ------------------------------
const CONFIG = {
  EDGEKV_NAMESPACE: 'counter-namespace',
  HASH_ALGORITHM: 'SHA-256',
  TIMEOUT: 2000, // EdgeKV 操作超时时间（毫秒）
  RATE_LIMIT_WINDOW: 60000, // 速率限制窗口（毫秒）
  RATE_LIMIT_MAX: 100 // 每个窗口最大请求数
};

export default {
  async fetch(request) {
    try {
      // 1. 检查请求方法
      if (request.method === 'OPTIONS') {
        return handleOptions(request);
      }
      
      // 2. 速率限制检查
      if (!await checkRateLimit(request)) {
        return createResponse({
          error: 'Rate limit exceeded. Please try again later.',
          timestamp: new Date().toISOString(),
          status: 'error'
        }, 429);
      }
      
      // 3. 获取调用者的 URL
      const originalUrl = request.headers.get('referer') || request.url;
      
      // 4. URL 验证和清理
      const validatedUrl = validateAndCleanUrl(originalUrl);
      
      // 5. 使用哈希算法生成唯一 key
      const urlHash = await generateHash(validatedUrl);
      
      // 6. 获取并更新计数
      const count = await updateUrlCounter(urlHash);
      
      // 7. 构造响应，返回原始 URL 和计数信息
      const responseData = {
        url: validatedUrl,
        hash: urlHash,
        count: count,
        timestamp: new Date().toISOString(),
        storage: 'EdgeKV',
        status: 'success',
        algorithm: CONFIG.HASH_ALGORITHM
      };
      
      // 8. 返回响应
      return createResponse(responseData, 200);
      
    } catch (globalError) {
      console.error('Global error:', { 
        message: globalError.message, 
        name: globalError.name,
        stack: globalError.stack?.substring(0, 500)
      });
      
      return createResponse({
        error: 'Internal server error',
        code: globalError.name,
        timestamp: new Date().toISOString(),
        status: 'error'
      }, 500);
    }
  }
};

// ------------------------------
// 工具函数 - 安全与验证
// ------------------------------

/**
 * 处理 OPTIONS 请求（CORS 预检）
 * @param {Request} request - 请求对象
 * @returns {Response} 响应对象
 */
function handleOptions(request) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
    'Access-Control-Max-Age': '86400' // 24小时
  };
  
  return new Response(null, { status: 204, headers });
}

/**
 * URL 验证和清理
 * @param {string} url - 原始 URL
 * @returns {string} 验证和清理后的 URL
 */
function validateAndCleanUrl(url) {
  try {
    // 解析 URL 确保格式正确
    const parsedUrl = new URL(url);
    
    // 只保留协议、主机名、路径和查询参数
    const cleanedUrl = `${parsedUrl.protocol}//${parsedUrl.hostname}${parsedUrl.pathname}${parsedUrl.search}`;
    
    // 限制长度
    return cleanedUrl.substring(0, 2000);
  } catch (error) {
    console.error('URL validation error:', error.message);
    // 如果 URL 格式无效，返回原始值的安全版本
    return url.substring(0, 2000).replace(/[<>&"'\x00-\x1F\x7F]/g, '');
  }
}

/**
 * 速率限制检查
 * @param {Request} request - 请求对象
 * @returns {Promise<boolean>} 是否允许请求
 */
async function checkRateLimit(request) {
  try {
    const clientIp = request.headers.get('x-forwarded-for') || request.headers.get('cf-connecting-ip') || 'unknown';
    const rateLimitKey = `rate-limit:${clientIp}`;
    
    const edgeKV = new EdgeKV({
      namespace: CONFIG.EDGEKV_NAMESPACE
    });
    
    // 获取当前速率限制数据
    const rateLimitData = await getEdgeKVValue(edgeKV, rateLimitKey);
    const now = Date.now();
    
    let requests = [];
    if (rateLimitData) {
      try {
        requests = JSON.parse(rateLimitData);
      } catch (e) {
        requests = [];
      }
    }
    
    // 过滤掉窗口外的请求
    requests = requests.filter(timestamp => now - timestamp < CONFIG.RATE_LIMIT_WINDOW);
    
    // 检查是否超过限制
    if (requests.length >= CONFIG.RATE_LIMIT_MAX) {
      return false;
    }
    
    // 添加当前请求时间戳
    requests.push(now);
    
    // 更新速率限制数据
    await putEdgeKVValue(edgeKV, rateLimitKey, JSON.stringify(requests));
    
    return true;
  } catch (error) {
    console.error('Rate limit check error:', error.message);
    // 速率限制检查失败时允许请求继续
    return true;
  }
}

// ------------------------------
// 工具函数 - EdgeKV 操作封装
// ------------------------------

/**
 * 更新 URL 访问计数
 * @param {string} urlHash - URL 的哈希值
 * @returns {Promise<number>} 更新后的访问计数
 */
async function updateUrlCounter(urlHash) {
  // 初始化 EdgeKV 客户端
  const edgeKV = new EdgeKV({
    namespace: CONFIG.EDGEKV_NAMESPACE
  });
  
  // 获取当前计数
  let count = await getEdgeKVValue(edgeKV, urlHash);
  
  // 增加计数
  count = parseInt(count) + 1;

  
  // 更新计数
  await putEdgeKVValue(edgeKV, urlHash, count.toString());
  
  return count;
}

/**
 * 从 EdgeKV 获取值
 * @param {EdgeKV} edgeKV - EdgeKV 实例
 * @param {string} key - 键名
 * @returns {Promise<any>} 当前值
 */
async function getEdgeKVValue(edgeKV, key) {
  try {
    const result = await Promise.race([
      edgeKV.get(key, { type: 'text' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('EdgeKV.get timeout')), CONFIG.TIMEOUT))
    ]);
    
    console.log('EdgeKV.get success:', { key, value: result });
    return result !== null ? result : 0;
  } catch (error) {
    console.error('EdgeKV.get error:', { 
      message: error.message, 
      cause: error.cause,
      name: error.name,
      key: key
    });
    return 0;
  }
}

/**
 * 向 EdgeKV 写入值
 * @param {EdgeKV} edgeKV - EdgeKV 实例
 * @param {string} key - 键名
 * @param {string} value - 键值
 * @returns {Promise<boolean>} 是否成功
 */
async function putEdgeKVValue(edgeKV, key, value) {
  try {
    await Promise.race([
      edgeKV.put(key, value, { type: 'text' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('EdgeKV.put timeout')), CONFIG.TIMEOUT))
    ]);
    
    console.log('EdgeKV.put success:', { key, value: value });
    return true;
  } catch (error) {
    console.error('EdgeKV.put error:', { 
      message: error.message, 
      cause: error.cause,
      name: error.name,
      key: key
    });
    return false;
  }
}

// ------------------------------
// 工具函数 - 响应处理
// ------------------------------

/**
 * 创建标准响应
 * @param {Object} data - 响应数据
 * @param {number} status - HTTP 状态码
 * @returns {Response} Response 对象
 */
function createResponse(data, status) {
  let responseBody;
  
  try {
    responseBody = JSON.stringify(data);
  } catch (jsonError) {
    console.error('JSON.stringify error:', jsonError.message);
    responseBody = JSON.stringify({
      error: 'Failed to serialize response',
      timestamp: new Date().toISOString(),
      status: 'error'
    });
    status = 500;
  }
  
  const headers = {
    'Content-Type': 'application/json',
    'X-Response-Time': new Date().toISOString()
  };
  
  // 添加跨域头
  if (status === 200) {
    headers['Access-Control-Allow-Origin'] = '*';
    headers['Cache-Control'] = 'no-store';
    headers['X-Count-Algorithm'] = CONFIG.HASH_ALGORITHM;
  }
  
  // 添加速率限制头
  if (status === 429) {
    headers['Retry-After'] = Math.ceil(CONFIG.RATE_LIMIT_WINDOW / 1000).toString();
  }
  
  return new Response(responseBody, { status, headers });
}

// ------------------------------
// 工具函数 - 哈希生成
// ------------------------------

/**
 * 生成 URL 的哈希值
 * @param {string} input - 输入字符串
 * @returns {Promise<string>} 哈希值
 */
async function generateHash(input) {
  try {
    // 优先使用 Web Crypto API
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoder = new TextEncoder();
      const data = encoder.encode(input);
      const hashBuffer = await crypto.subtle.digest(CONFIG.HASH_ALGORITHM, data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    } else {
      // 备选方案：使用简单的哈希算法
      console.log('Using fallback hash algorithm');
      return simpleHash(input);
    }
  } catch (error) {
    // 发生错误时使用备选方案
    console.error('Web Crypto API error:', error.message);
    return simpleHash(input);
  }
}

/**
 * 简单哈希算法（备选方案）
 * @param {string} input - 输入字符串
 * @returns {string} 哈希值
 */
function simpleHash(input) {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  
  let hashStr = Math.abs(hash).toString(16);
  // 补零到 64 位
  while (hashStr.length < 64) {
    hashStr = '0' + hashStr;
  }
  return hashStr;
}