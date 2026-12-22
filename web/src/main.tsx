import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { App, createAppRouteLoader, shouldRevalidateRoute } from './App'
import { queryClient } from './lib/queryClient'
import './styles/site-base.css'
import './styles/fredoka.css'
import './styles/global.css'
import './styles/choice-input.css'
import './styles/text-input.css'

const router: ReturnType<typeof createBrowserRouter> = createBrowserRouter([
  {
    path: '*',
    element: <App />,
    loader: createAppRouteLoader((to, state) => {
      void router.navigate(to, { replace: true, state })
    }),
    shouldRevalidate: shouldRevalidateRoute,
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} future={{ v7_startTransition: true }} />
    </QueryClientProvider>
  </StrictMode>,
)
