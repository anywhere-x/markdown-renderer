# HTML 预览测试

## 基础 HTML

```html
<div style="padding: 20px; font-family: sans-serif;">
  <h1 style="color: #598FFA;">Hello HTML Preview</h1>
  <p style="color: #666; font-size: 14px;">这是一个 HTML 预览组件的测试页面。</p>
  <ul>
    <li>支持 <strong>富文本</strong></li>
    <li>支持 <em>斜体</em></li>
    <li>支持内联样式</li>
  </ul>
</div>
```

## 带样式的卡片

```html
<style>
  .card {
    max-width: 400px;
    margin: 16px;
    padding: 24px;
    border-radius: 12px;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    font-family: sans-serif;
    box-shadow: 0 8px 24px rgba(102, 126, 234, 0.4);
  }
  .card h2 { margin: 0 0 8px; font-size: 20px; }
  .card p { margin: 0; opacity: 0.85; font-size: 14px; line-height: 1.6; }
  .card .tag {
    display: inline-block;
    margin-top: 12px;
    padding: 4px 10px;
    background: rgba(255,255,255,0.2);
    border-radius: 4px;
    font-size: 12px;
  }
  .card .tag {
      display: inline-block;
      margin-top: 12px;
      padding: 4px 10px;
      background: rgba(255,255,255,0.2);
      border-radius: 4px;
      font-size: 12px;
  }
  .card .tag {
      display: inline-block;
      margin-top: 12px;
      padding: 4px 10px;
      background: rgba(255,255,255,0.2);
      border-radius: 4px;
      font-size: 12px;
  }
</style>
<div class="card">
  <h2>Gradient Card</h2>
  <p>HTML 组件支持 CSS 样式和布局。</p>
  <span class="tag">CSS</span>
  <span class="tag">HTML</span>
</div>
```

## 表单与交互

```html
<style>
  .form-demo { padding: 20px; font-family: sans-serif; }
  .form-demo label { display: block; margin-bottom: 4px; font-size: 13px; color: #555; }
  .form-demo input, .form-demo select {
    width: 100%; padding: 8px 12px; margin-bottom: 12px;
    border: 1px solid #ddd; border-radius: 6px; font-size: 14px;
    box-sizing: border-box;
  }
  .form-demo button {
    padding: 8px 20px; background: #598FFA; color: white;
    border: none; border-radius: 6px; cursor: pointer; font-size: 14px;
  }
  .form-demo button:hover { background: #4a7de6; }
</style>
<div class="form-demo">
  <label for="name">姓名</label>
  <input id="name" placeholder="请输入姓名" />
  <label for="role">角色</label>
  <select id="role">
    <option>开发者</option>
    <option>设计师</option>
    <option>产品经理</option>
  </select>
  <button onclick="alert('提交成功')">提交</button>
</div>
```
