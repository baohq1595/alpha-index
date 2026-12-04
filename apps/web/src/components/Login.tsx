import { useState, type FormEvent } from 'react';

export function Login({ onToken, notice }: { onToken: (t: string) => void; notice?: string | null }) {
  const [value, setValue] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = value.trim();
    if (t) onToken(t);
  };
  return (
    <div className="flex h-full items-center justify-center">
      <form onSubmit={submit} className="w-80 space-y-3 rounded-lg border border-zinc-800 bg-zinc-900 p-5">
        <h1 className="text-lg font-semibold">Alpha Index</h1>
        <p className="text-xs text-zinc-400">Enter the admin token. It stays in this browser&apos;s local storage.</p>
        {notice && <p className="text-xs text-amber-400">{notice}</p>}
        <input
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="ADMIN_TOKEN"
          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-sky-600"
        />
        <button type="submit" className="w-full rounded bg-sky-700 py-1.5 text-sm font-medium hover:bg-sky-600">
          Open desk
        </button>
      </form>
    </div>
  );
}
