<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `packages/web/node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## 注意事项

- 没有主动要求的情况下，不需要编写单元测试代码来测试
- 用浏览器排查交互问题时，优先访问 `http://localhost:3000`；如果 Next dev server 已在该地址运行，直接复用现有服务，不要再启动新的 dev server。
