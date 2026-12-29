<script lang="ts">
  import { LogIn, ShieldCheck } from 'lucide-svelte';
  let { form } = $props();
</script>

<svelte:head><title>Sign in · KitabSetu</title><meta name="description" content="Sign in to your KitabSetu library account." /></svelte:head>
<main class="mx-auto grid min-h-[75vh] max-w-7xl items-center gap-10 px-5 py-14 md:grid-cols-2 md:px-8">
  <div><p class="text-xs font-black uppercase tracking-[.18em] text-emerald-700">Welcome back</p><h1 class="mt-3 text-4xl font-black tracking-tight text-forest-950 md:text-5xl">Your library is waiting.</h1><p class="mt-4 max-w-lg leading-7 text-slate-600">Sign in with your KitabSetu account to view memberships, attendance and library updates.</p><div class="mt-8 flex items-center gap-3 text-sm text-slate-600"><ShieldCheck size={20} class="text-emerald-700"/> Your sign-in stays protected with a secure session.</div></div>
  <section class="rounded-[2rem] border border-emerald-950/10 bg-white p-7 shadow-xl shadow-emerald-950/5 md:p-9">
    <h2 class="text-2xl font-black text-forest-950">Sign in</h2>
    <p class="mt-2 text-sm text-slate-500">Use your mobile number, username or email.</p>
    {#if form?.error}<p role="alert" class="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{form.error}</p>{/if}
    <form method="POST" class="mt-6 grid gap-4">
      <label class="grid gap-2 text-sm font-bold text-slate-700">Account ID<input name="identifier" autocomplete="username" required class="rounded-xl border border-slate-300 px-4 py-3 font-normal outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15" /></label>
      <label class="grid gap-2 text-sm font-bold text-slate-700">Password or PIN<input name="password" type="password" autocomplete="current-password" required class="rounded-xl border border-slate-300 px-4 py-3 font-normal outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15" /></label>
      <button class="mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-forest-900 px-5 py-3.5 font-bold text-white hover:bg-forest-800"><LogIn size={18}/> Sign in</button>
    </form>
    <div class="my-5 flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-slate-400"><span class="h-px flex-1 bg-slate-200"></span>or<span class="h-px flex-1 bg-slate-200"></span></div>
    <a href="/login/google" class="flex items-center justify-center gap-3 rounded-xl border border-slate-300 px-5 py-3 font-bold text-slate-700 hover:bg-slate-50"><span class="text-lg font-black text-blue-600">G</span> Continue with Google</a>
  </section>
</main>
