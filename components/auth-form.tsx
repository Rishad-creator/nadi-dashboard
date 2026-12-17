'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { ArrowRight, LockKeyhole, Mail } from 'lucide-react'
import { authClient } from '@/lib/auth/client'

type AuthFormProps = { mode: 'sign-in' | 'sign-up' }

export default function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const isSignUp = mode === 'sign-up'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')

    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email') ?? '').trim()
    const password = String(formData.get('password') ?? '')

    try {
      if (isSignUp) {
        const name = String(formData.get('name') ?? '').trim()
        await authClient.signUp.email({ name, email, password })
      } else {
        await authClient.signIn.email({ email, password })
      }
      router.replace('/')
      router.refresh()
    } catch {
      setError(isSignUp
        ? 'We could not create your account. Check the details and try again.'
        : 'We could not sign you in with those details. Check them and try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <section className="auth-brand-panel" aria-label="NADI Portal">
          <Link href="/sign-in" className="auth-brand-link" aria-label="NADI Portal sign in">
            <Image src="/logo-danantara.webp" alt="Danantara Indonesia" width={120} height={120} priority />
          </Link>
          <div className="auth-brand-copy">
            <span className="auth-eyebrow">DANANTARA · NADI</span>
            <h1>Daily operations, in sync.</h1>
            <p>A shared workspace for daily reporting and coordination across NADI operations.</p>
          </div>
          <div className="auth-brand-foot"><span />Secure internal reporting workspace</div>
        </section>

        <section className="auth-form-panel" aria-labelledby="auth-title">
          <div className="auth-form-content">
            <div className="auth-mobile-brand"><Image src="/logo-danantara.webp" alt="Danantara Indonesia" width={70} height={70} priority /></div>
            <span className="auth-kicker">NADI REPORTING PORTAL</span>
            <h2 id="auth-title">{isSignUp ? 'Create your account' : 'Welcome back'}</h2>
            <p className="auth-description">{isSignUp ? 'Create an account to access the daily operations dashboard.' : 'Sign in to continue to the daily operations dashboard.'}</p>

            <form className="auth-form" onSubmit={handleSubmit} onKeyDown={(event) => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault() }}>
              {isSignUp && (
                <label className="auth-field">
                  <span>Full name</span>
                  <span className="auth-input-wrap"><input name="name" type="text" autoComplete="name" required maxLength={100} placeholder="Your name" /></span>
                </label>
              )}
              <label className="auth-field">
                <span>Email address</span>
                <span className="auth-input-wrap"><Mail aria-hidden="true" size={16} /><input name="email" type="email" autoComplete="email" required maxLength={254} placeholder="name@company.com" /></span>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <span className="auth-input-wrap"><LockKeyhole aria-hidden="true" size={16} /><input name="password" type="password" autoComplete={isSignUp ? 'new-password' : 'current-password'} required minLength={8} maxLength={128} placeholder="At least 8 characters" /></span>
              </label>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button className="auth-submit" type="submit" disabled={pending}>
                {pending ? 'Please wait…' : isSignUp ? 'Create account' : 'Sign in'}
                {!pending && <ArrowRight aria-hidden="true" size={16} />}
              </button>
            </form>

            <p className="auth-switch">
              {isSignUp ? 'Already have an account?' : 'New to the portal?'}{' '}
              <Link href={isSignUp ? '/sign-in' : '/sign-up'}>{isSignUp ? 'Sign in' : 'Create an account'}</Link>
            </p>
            <p className="auth-permission">All signed-in accounts can edit shared daily notes.</p>
          </div>
        </section>
      </div>
    </main>
  )
}
