import { redirect } from 'next/navigation'
import AuthForm from '@/components/auth-form'
import { auth } from '@/lib/auth/server'

export default async function SignUpPage() {
  const { data: session } = await auth.getSession()
  if (session?.user) redirect('/')
  return <AuthForm mode="sign-up" />
}
