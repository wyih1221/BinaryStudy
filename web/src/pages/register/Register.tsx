import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { authApi } from '../../api/auth'
import { ApiError } from '../../api/http'
import { Button } from '../../components/Button/Button'
import { Field } from '../../components/Field/Field'
import { AuthFieldIcon, AuthLayout, PasswordVisibility } from '../../layouts/AuthLayout'
import authStyles from '../../layouts/AuthLayout.module.css'
import { useAuth } from '../../stores/auth'
import styles from './Register.module.css'

const schema = z
  .object({
    username: z
      .string()
      .trim()
      .min(2, '用户名至少 2 个字符')
      .max(20, '用户名最多 20 个字符'),
    email: z.string().trim().email('邮箱格式不对'),
    password: z.string().min(6, '密码至少 6 位'),
    confirm: z.string().min(1, '请再输入一次密码'),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: '两次输入的密码不一致',
  })

type FormValues = z.infer<typeof schema>

export function RegisterPage() {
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
    defaultValues: { username: '', email: '', password: '', confirm: '' },
  })

  const signup = useMutation({
    mutationFn: (values: FormValues) =>
      authApi.register({
        username: values.username,
        email: values.email,
        password: values.password,
      }),
    onSuccess: (result) => {
      setSession(result)
      navigate('/', { replace: true })
    },
    onError: (err) => {
      setError('root', {
        message: err instanceof ApiError ? err.message : '注册失败，请稍后重试',
      })
    },
  })

  return (
    <AuthLayout
      title="创建账号"
      subtitle="开始记录你的复习进度"
      formCard
      passwordLength={Math.max(watch('password').length, watch('confirm').length)}
      showPassword={showPassword}
      footer={
        <>
          <span>已经有账号了？</span>
          <Link to="/login">去登录</Link>
        </>
      }
    >
      <form className={authStyles.form} onSubmit={handleSubmit((values) => signup.mutate(values))} noValidate>
        <Field
          label="用户名"
          leading={<AuthFieldIcon kind="user" />}
          placeholder="2～20 个字符"
          autoComplete="username"
          error={errors.username?.message}
          {...register('username')}
        />
        <Field
          label="邮箱"
          leading={<AuthFieldIcon kind="email" />}
          type="email"
          placeholder="用于找回密码"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Field
          label="密码"
          leading={<AuthFieldIcon kind="password" />}
          type={showPassword ? 'text' : 'password'}
          trailing={<PasswordVisibility visible={showPassword} toggle={() => setShowPassword(!showPassword)} />}
          placeholder="至少 6 位"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Field
          label="确认密码"
          leading={<AuthFieldIcon kind="password" />}
          type={showPassword ? 'text' : 'password'}
          placeholder="再输入一次"
          autoComplete="new-password"
          error={errors.confirm?.message}
          {...register('confirm')}
        />

        {errors.root?.message ? (
          <p className={styles.rootError} role="alert">
            {errors.root.message}
          </p>
        ) : null}

        <Button type="submit" size="lg" block loading={signup.isPending}>
          {signup.isPending ? '创建中…' : '创建账号'}
        </Button>
      </form>
    </AuthLayout>
  )
}
