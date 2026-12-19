import { Hono } from 'hono'
import * as index from './index'
import { customApp } from './custom/app'

const app = new Hono()

// 自定义路由（/baiduyun/custom/*）优先匹配，其余仍走上游原路由
app.route('/', customApp)
app.route('/', index.app)

// 未匹配到 API 路由时，回退到静态资源（ASSETS 绑定）
app.notFound(async (c) => {
    return c.env.ASSETS.fetch(c.req.raw)
})

export default app
