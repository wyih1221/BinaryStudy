import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { authApi } from '../../api/auth'
import { ApiError, USE_MOCK } from '../../api/http'
import { Button } from '../../components/Button/Button'
import { Field } from '../../components/Field/Field'
import { AuthFieldIcon, AuthLayout, PasswordVisibility } from '../../layouts/AuthLayout'
import authStyles from '../../layouts/AuthLayout.module.css'
import { useAuth } from '../../stores/auth'
import styles from './Login.module.css'

const schema = z.object({
  identifier: z.string().trim().min(1, '请输入邮箱或用户名'),
  password: z.string().min(6, '密码至少 6 位'),
})

type FormValues = z.infer<typeof schema>

export function LoginPage() {
  const navigate = useNavigate()
  const setSession = useAuth((s) => s.setSession)
  const [showPassword, setShowPassword] = useState(false)

  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { identifier: '', password: '' },
  })

  const login = useMutation({
    mutationFn: authApi.login,
    onSuccess: (result) => {
      setSession(result)
      navigate('/', { replace: true })
    },
    onError: (err) => {
      setError('root', {
        message: err instanceof ApiError ? err.message : '登录失败，请稍后重试',
      })
    },
  })

  return (
    <AuthLayout
      title="欢迎回来"
      formCard
      brandInCard
      showThemeToggle={false}
      passwordLength={watch('password').length}
      showPassword={showPassword}
      footer={
        <>
          <span>还没有账号？</span>
          <Link to="/register">去注册</Link>
        </>
      }
    >
      <form className={authStyles.form} onSubmit={handleSubmit((values) => login.mutate(values))} noValidate>
        <Field
          label="邮箱或用户名"
          leading={<AuthFieldIcon kind="email" />}
          placeholder="miyan@example.com"
          autoComplete="username"
          error={errors.identifier?.message}
          {...register('identifier')}
        />
        <Field
          label="密码"
          leading={<AuthFieldIcon kind="password" />}
          type={showPassword ? 'text' : 'password'}
          trailing={<PasswordVisibility visible={showPassword} toggle={() => setShowPassword(!showPassword)} />}
          placeholder="至少 6 位"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Link className={authStyles.forgotLink} to="/forgot">忘记密码</Link>

        {errors.root?.message ? (
          <p className={styles.rootError} role="alert">
            {errors.root.message}
          </p>
        ) : null}

        <Button type="submit" size="lg" block loading={login.isPending}>
          {login.isPending ? '登录中…' : '登录'}
        </Button>
      </form>

      {USE_MOCK ? (
        <p className={styles.demoHint}>
          演示账号：miyan@example.com / 123456
        </p>
      ) : null}
    </AuthLayout>
  )
}
