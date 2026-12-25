import { getEmbedSession, isEmbedded } from '@/mcp-embed/handshake'
import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('@/views/HomeView.vue'),
    },
    {
      path: '/editor/:id',
      name: 'editor',
      component: () => import('@/views/EditorView.vue'),
    },
    {
      path: '/templates/:id',
      name: 'template-editor',
      component: () => import('@/views/TemplateEditorView.vue'),
    },
  ],
})

router.beforeEach(to => {
  if (!isEmbedded()) return true
  const grant = getEmbedSession()
  return !!grant && to.path === `/editor/${grant.ref.documentId}`
    && to.query.embed === 'mcp-app' && !to.hash
    && Object.keys(to.query).every(key => key === 'embed' || key === 'node')
})

export default router
