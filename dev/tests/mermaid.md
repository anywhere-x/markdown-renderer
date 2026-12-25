# Mermaid 流程图测试

## 流程图

```mermaid
graph TD
    A[开始] --> B{判断条件}
    B -->|是| C[执行操作A]
    B -->|否| D[执行操作B]
    C --> E[处理结果]
    D --> E
    E --> F[结束]
```

## 未引用括号文本兼容

```mermaid
flowchart TD
    A[读取数据] --> B[按资产编号分组<br/>取MAX(DATA_TIME)<br/>正向有功]
    B --> C[完成]
```

## 时序图

```mermaid
sequenceDiagram
    participant 用户
    participant 前端
    participant 后端
    participant 数据库

    用户->>前端: 发送请求
    前端->>后端: API调用
    后端->>数据库: 查询数据
    数据库-->>后端: 返回结果
    后端-->>前端: JSON响应
    前端-->>用户: 渲染页面
```

## 甘特图

```mermaid
gantt
    title 项目开发计划
    dateFormat YYYY-MM-DD
    section 设计
    需求分析 :done, des1, 2024-01-01, 2024-01-15
    UI设计 :active, des2, 2024-01-10, 2024-01-25
    section 开发
    前端开发 :dev1, 2024-01-20, 2024-02-20
    后端开发 :dev2, 2024-01-20, 2024-02-25
    section 测试
    集成测试 :test1, 2024-02-20, 2024-03-01
```
