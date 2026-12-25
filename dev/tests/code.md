# 代码块测试

## JavaScript

```javascript
class EventEmitter {
  constructor() {
    this._events = new Map();
  }

  on(event, listener) {
    if (!this._events.has(event)) {
      this._events.set(event, []);
    }
    this._events.get(event).push(listener);
    return this;
  }

  emit(event, ...args) {
    const listeners = this._events.get(event) || [];
    listeners.forEach(fn => fn(...args));
    return this;
  }
}
```

## Python

```python
from dataclasses import dataclass
from typing import List, Optional

@dataclass
class Article:
    title: str
    content: str
    tags: List[str]
    author: Optional[str] = None

    def summary(self, max_length: int = 100) -> str:
        if len(self.content) <= max_length:
            return self.content
        return self.content[:max_length] + "..."
```

## JSON

```json
{
  "name": "markdown-renderer",
  "version": "1.0.0",
  "dependencies": {
    "marked": "^16.3.0",
    "papaparse": "^5.5.3"
  }
}
```

## SQL

```sql
SELECT u.id, u.name, COUNT(o.id) AS order_count
FROM users u
LEFT JOIN orders o ON u.id = o.user_id
WHERE u.created_at >= '2024-01-01'
GROUP BY u.id, u.name
HAVING COUNT(o.id) > 5
ORDER BY order_count DESC;
```

## Bash

```bash
#!/bin/bash
set -euo pipefail

echo "Building project..."
npm run build
echo "Done!"
```

## Java

```java
public class HelloWorld {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}
```

## TypeScript

```typescript
interface Config {
  theme: 'light' | 'dark';
  locale: string;
  features: string[];
}

function createConfig(overrides?: Partial<Config>): Config {
  return {
    theme: 'light',
    locale: 'zh-CN',
    features: [],
    ...overrides,
  };
}
```

## YAML

```yaml
server:
  port: 3000
  host: localhost

database:
  url: postgresql://localhost:5432/mydb
  pool:
    min: 5
    max: 20
```
