import { createRouter, createWebHistory } from 'vue-router'
import ImportsPage from './pages/ImportsPage.vue'
import MappingsPage from './pages/MappingsPage.vue'
import ProductsPage from './pages/ProductsPage.vue'
import TransactionPage from './pages/TransactionPage.vue'
import TransactionsPage from './pages/TransactionsPage.vue'
import { useSession, type MenuKey } from './stores/session'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/products', component: ProductsPage, meta: { menu: 'products' } },
    { path: '/transactions', component: TransactionsPage, meta: { menu: 'transactions' } },
    { path: '/transactions/:id(\\d+)', component: TransactionPage, meta: { menu: 'transactions' } },
    { path: '/imports', component: ImportsPage, meta: { menu: 'imports' } },
    { path: '/mappings', component: MappingsPage, meta: { menu: 'mappings' } },
    { path: '/:path(.*)*', component: ProductsPage },
  ],
})

// 設定にないメニューと未知のパスは、最初のメニューへ移す
router.beforeEach(async (to) => {
  const session = useSession()
  if (!session.config) await session.load()
  const menu = session.menu
  if (menu.length && !menu.includes(to.meta.menu as MenuKey)) return `/${menu[0]}`
})
