export default function ConfigMissing() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card max-w-xl space-y-4 p-6 sm:p-8">
        <h1 className="text-xl font-bold">Connect Supabase to get started</h1>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>Create a free project at <b>supabase.com</b>.</li>
          <li>In <b>SQL Editor</b>, run each file in <code>supabase/migrations/</code> in order (001, 002, 003…).</li>
          <li>Copy <code>.env.example</code> to <code>.env.local</code> and paste your Project URL and anon key
            (Project Settings → API).</li>
          <li>Restart <code>npm run dev</code>.</li>
        </ol>
        <p className="text-xs text-slate-500">Full instructions are in README.md.</p>
      </div>
    </div>
  )
}
