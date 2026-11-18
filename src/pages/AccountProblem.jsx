import { useAuth } from '../context/AuthContext'

export default function AccountProblem({ message }) {
  const { signOut } = useAuth()
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card max-w-md space-y-4 p-6 text-center">
        <h1 className="text-lg font-semibold">Can't open your account</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
        <button className="btn-secondary" onClick={signOut}>Sign out</button>
      </div>
    </div>
  )
}
