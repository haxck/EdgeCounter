# 网页访问计数器边缘函数

## 功能说明

这是一个功能完善的阿里云边缘函数网页访问计数器，具有以下特性：

- 记录调用函数的网址访问次数
- 使用哈希算法将 URL 转换为固定长度的键
- 支持跨域访问，方便前端页面调用
- 包含速率限制，防止滥用
- URL 验证和清理，提高安全性
- 完善的错误处理和降级机制
- 支持自定义配置

函数返回详细的访问计数信息，便于进行二次开发和数据分析。

## 技术实现

- 使用阿里云边缘函数运行环境
- 使用分层架构设计，代码结构清晰
- 使用 SHA-256 哈希算法将 URL 转换为固定长度的键
- 使用阿里云边缘存储（EdgeKV）作为数据存储方案
- 支持跨域访问
- 返回 JSON 格式的响应数据

## 代码结构

函数采用模块化设计，主要包含以下部分：

```
├── 主入口函数 (fetch)
├── EdgeKV 操作封装
│   ├── updateUrlCounter() - 更新 URL 计数
│   ├── getEdgeKVValue() - 获取值
│   └── putEdgeKVValue() - 写入值
├── 响应处理
│   └── createResponse() - 创建标准响应
└── 哈希生成
    ├── generateHash() - 生成哈希值
    └── simpleHash() - 备选哈希算法
```

## 函数说明

### 主入口函数

处理 HTTP 请求，协调各模块完成计数功能。

### EdgeKV 操作封装

提供简洁的接口操作 EdgeKV，包含错误处理和超时机制。

### 响应处理

统一创建响应格式，处理 JSON 序列化错误，添加跨域头。

### 哈希生成

自适应哈希策略，确保在所有边缘节点环境中正常工作。

## 配置步骤

### 1. 创建边缘存储命名空间

在阿里云控制台创建 EdgeKV 命名空间：
1. 登录阿里云边缘安全加速控制台
2. 导航到「边缘存储」
3. 创建命名空间，名称为 `counter-namespace`
4. 确保命名空间已正确配置并启用

### 2. 配置参数（可选）

函数支持通过修改 `CONFIG` 对象进行自定义配置：

| 参数名称 | 默认值 | 说明 |
|---------|--------|------|
| EDGEKV_NAMESPACE | counter-namespace | EdgeKV 命名空间名称 |
| HASH_ALGORITHM | SHA-256 | 哈希算法（仅支持 SHA-256） |
| TIMEOUT | 2000 | EdgeKV 操作超时时间（毫秒） |
| RATE_LIMIT_WINDOW | 60000 | 速率限制窗口（毫秒） |
| RATE_LIMIT_MAX | 100 | 每个窗口最大请求数 |

### 4. 哈希算法说明

函数使用自适应哈希策略：

1. **优先使用 SHA-256 算法**：
   - 使用 Web Crypto API 生成 64 字符的十六进制哈希值
   - 适用于支持现代 Web API 的边缘节点
   - 提供强哈希保证，极低冲突概率

2. **备选简单哈希算法**：
   - 当 Web Crypto API 不可用时自动切换
   - 生成相同长度（64 字符）的哈希值
   - 确保在所有边缘节点环境中都能正常工作
   - 性能高效，适合边缘计算环境

哈希算法优势：
- 确保键长度固定（64 字符），避免 EdgeKV 限制
- 相同 URL 始终生成相同哈希值
- 提高 EdgeKV 存储和检索效率
- 支持跨边缘节点环境的一致性

### 5. 部署边缘函数

在阿里云控制台部署边缘函数：
1. 导航到「边缘函数」
2. 创建新函数，选择「自定义函数」
3. 上传项目文件（index.js、edge.json）
4. 配置函数触发规则（HTTP 触发）
5. 确保函数具有访问 EdgeKV 的权限

## 使用方法

### 直接调用

通过 HTTP GET 请求调用函数：

```bash
curl https://your-function-url
```

### 在网页中调用

```javascript
fetch('https://your-function-url')
  .then(response => response.json())
  .then(data => {
    console.log('URL:', data.url);
    console.log('访问次数:', data.count);
    console.log('哈希值:', data.hash);
    console.log('时间戳:', data.timestamp);
  })
  .catch(error => {
    console.error('调用失败:', error);
  });
```

### 跨域调用

函数支持跨域访问，可以直接在前端页面中调用：

```html
<!DOCTYPE html>
<html>
<head>
  <title>URL计数器测试</title>
</head>
<body>
  <h1>URL访问计数器</h1>
  <div id="result"></div>
  
  <script>
    fetch('https://your-function-url')
      .then(response => response.json())
      .then(data => {
        document.getElementById('result').innerHTML = `
          <p>当前页面URL: ${data.url}</p>
          <p>访问次数: <strong>${data.count}</strong></p>
          <p>哈希值: ${data.hash}</p>
        `;
      })
      .catch(error => {
        document.getElementById('result').innerHTML = `<p>错误: ${error.message}</p>`;
      });
  </script>
</body>
</html>
```

## 返回格式

```json
{
  "url": "https://example.com",
  "hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "count": 42,
  "timestamp": "2025-12-19T10:00:00.000Z",
  "storage": "EdgeKV",
  "status": "success"
}
```

## 字段说明

- `url`: 被计数的原始网址
- `hash`: URL的SHA-256哈希值（EdgeKV的实际键）
- `count`: 当前访问次数
- `timestamp`: 响应时间戳（ISO格式）
- `storage`: 使用的存储类型
- `status`: 请求处理状态

## 错误处理

如果发生错误，函数会返回 500 状态码和错误信息：

```json
{
  "error": "错误描述"
}
```

## 注意事项

1. 确保在阿里云控制台创建了正确的 EdgeKV 命名空间 `counter-namespace`
2. 函数需要具有访问 EdgeKV 的权限
3. EdgeKV 数据会在全球边缘节点间自动同步
4. 建议定期备份 EdgeKV 中的重要数据
5. 可以根据需要调整命名空间名称，但需同时修改代码中的配置

本项目由阿里云ESA提供加速、计算和保护

![aliyun](https://img.alicdn.com/imgextra/i3/O1CN01H1UU3i1Cti9lYtFrs_!!6000000000139-2-tps-7534-844.png)