import clsx from 'clsx'
import { Link } from 'react-router-dom'
import buttonStyles from '../../components/Button/Button.module.css'
import { AuthLayout } from '../../layouts/AuthLayout'
import authStyles from '../../layouts/AuthLayout.module.css'

export function ForgotPasswordPage() {
  return (
    <AuthLayout title="找回密码" subtitle="邮箱找回密码功能暂未开放。">
      <Link
        to="/login"
        className={clsx(buttonStyles.btn, buttonStyles.primary, buttonStyles.lg, buttonStyles.block, authStyles.action)}
      >
        返回登录
      </Link>
    </AuthLayout>
  )
}
