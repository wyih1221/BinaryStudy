export interface PortedRoute {
  route: string
  component: string
  shell: boolean
}

export const portedRoutes: PortedRoute[] = [
  {
    "route": "schedule",
    "component": "SchedulePage",
    "shell": true
  },
  {
    "route": "demo",
    "component": "DemoPage",
    "shell": true
  },
  {
    "route": "landing",
    "component": "IndexPage",
    "shell": false
  },
  {
    "route": "forgot",
    "component": "ForgotPasswordPage",
    "shell": false
  },
  {
    "route": "terms",
    "component": "TermsPage",
    "shell": false
  },
  {
    "route": "privacy",
    "component": "PrivacyPage",
    "shell": false
  },
  {
    "route": "admin",
    "component": "AdminPage",
    "shell": false
  },
  {
    "route": "ai-usage",
    "component": "AiUsagePage",
    "shell": false
  },
  {
    "route": "content",
    "component": "ContentPage",
    "shell": false
  },
  {
    "route": "events",
    "component": "EventsPage",
    "shell": false
  },
  {
    "route": "reports",
    "component": "ReportsPage",
    "shell": false
  },
  {
    "route": "users",
    "component": "UsersPage",
    "shell": false
  }
]
