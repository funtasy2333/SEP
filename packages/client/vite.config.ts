import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'path'

// 开发和预览代理只能代表本机调用后端。
function restrictToLocal(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((req, res, next) => {
    const ip = req.socket.remoteAddress
    if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') return next()
    res.writeHead(403).end()
  })
}

export default defineConfig({
  plugins: [vue({
    // MathLive 的 <math-field> 是 Web Component（式中符号输入弹窗），不按 Vue 组件解析。
    template: { compilerOptions: { isCustomElement: tag => tag === 'math-field' } },
  }), {
    name: 'ses-local-development',
    configureServer: restrictToLocal,
    configurePreviewServer: restrictToLocal,
  }],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Only the local launcher can probe this exact GET. Also check this Vite
      // checkout's marker, since all development copies proxy to port 3000.
      '^/api/mcp-view/instance$': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
        rewrite: () => '/mcp/instance',
        bypass(req, res) {
          const ip = req.socket.remoteAddress
          if (!res || req.method !== 'GET' || (ip !== '127.0.0.1' && ip !== '::1')) return false
          try {
            const id = readFileSync(resolve(__dirname, '../../.ses-run/mcp-instance'), 'utf8')
            res.setHeader('X-SES-Editor-Instance', id)
          } catch {
            return false
          }
        },
      },
      // 兑换票据时服务端要核对编辑器的实际 Host。仅此路由保留浏览器请求的 5173 端口。
      '^/api/mcp-view/consume$': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
      '/api': {
        // 用 127.0.0.1 而不是 localhost：服务端默认只监听 IPv4 回环（127.0.0.1），而在 macOS / Windows 上
        // localhost 可能先解析成 ::1，代理就连不上。
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        configure(proxy) {
          // 变更推送（SSE，/api/documents/:id/events）是长连接。后端重启或崩溃时上游连接被异常切断，
          // 代理不会结束已经发给浏览器的响应：EventSource 既收不到数据，也不会触发 error 和重连，
          // 编辑器就此悄悄失去推送。上游响应在没有完成时就关闭，则同步断开浏览器一侧，让 EventSource 重连。
          proxy.on('proxyRes', (proxyRes, _req, res) => {
            proxyRes.on('close', () => {
              if (!proxyRes.complete && !res.destroyed) res.destroy()
            })
          })
        },
      },
    },
  },
})
